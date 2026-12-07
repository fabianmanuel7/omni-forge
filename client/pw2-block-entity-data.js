'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer } = require('./codecs')

const BLOCK_ENTITY_TYPE = 'minecraft:block_entity_type'
const BLOCK_ENTITY_TYPE_COUNT = 667
const MAX_ID = 0x7fffffff
const MAX_AUTHORITY_BYTES = 128 * 1024
const MAX_MANIFEST_BYTES = 8 * 1024
const MAX_BODY_BYTES = 256
const CHEST = 'minecraft:chest'
const VAULT = 'create:item_vault'
const SPECIMENS = Object.freeze({
  'block-entity-chest-data': [CHEST, 'data'],
  'block-entity-chest-chunk': [CHEST, 'chunk'],
  'block-entity-vault-data': [VAULT, 'data'],
  'block-entity-vault-chunk': [VAULT, 'chunk']
})
const views = new WeakMap()
const decodedBodies = new WeakMap()

function lines (buf, header, count, maxBytes, label) {
  if (!Buffer.isBuffer(buf) || !buf.length || buf.length > maxBytes ||
      buf.some(b => b > 127)) throw new Error('Invalid PW2 block entity ' + label)
  const result = buf.toString('ascii').split('\n')
  if (result.shift() !== header || result.pop() !== '' || result.length !== count) {
    throw new Error('Invalid PW2 block entity ' + label + ' shape')
  }
  return result
}

function decimal (text, min, max) {
  if (typeof text !== 'string' || !/^(?:0|-?[1-9][0-9]{0,9})$/.test(text)) {
    throw new Error('Invalid PW2 block entity numeric field')
  }
  const value = Number(text)
  bounded(value, min, max)
  return value
}

function bounded (value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error('PW2 block entity numeric field out of range')
  }
  return value
}

function makePw2BlockEntityInstaller (nativeAuthority) {
  const byName = new Map()
  const byId = new Map()
  for (const line of lines(nativeAuthority, 'registryId\tname\tbuiltInId', BLOCK_ENTITY_TYPE_COUNT, MAX_AUTHORITY_BYTES, 'authority')) {
    const [forge, name, native, extra] = line.split('\t')
    if (extra !== undefined || typeof name !== 'string' || name.length > 256 ||
        !RESOURCE.test(name) || /\s/.test(name)) throw new Error('Invalid PW2 block entity authority row')
    const id = decimal(forge, 0, MAX_ID)
    if (id !== decimal(native, 0, MAX_ID) || byName.has(name) || byId.has(id)) {
      throw new Error('Duplicate or mismatched Forge/BuiltIn block entity ID')
    }
    const row = Object.freeze({ id, name })
    byName.set(name, row)
    byId.set(id, row)
  }
  if (!byName.has(CHEST) || !byName.has(VAULT)) throw new Error('Missing PW2 block entity specimen type')

  // Bind all packet IDs to the same boot's complete original mapping, never
  // to the older pack's fixtures or an ordinal inferred from the row number.
  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== BLOCK_ENTITY_TYPE_COUNT ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
      throw new Error('Unexpected PW2 block entity snapshot or remappings')
    }
    for (const [name, { id }] of byName) {
      if (snapshot.entries.get(name) !== id) {
        throw new Error('PW2 block entity differs from same-boot authority: ' + name)
      }
    }
    const view = Object.freeze({
      registry: BLOCK_ENTITY_TYPE,
      count: byName.size,
      getById: id => byId.get(id),
      getByName: name => byName.get(name)
    })
    views.set(view, Object.freeze({}))
    return view
  }
}

function readVaultTag (reader) {
  if (reader.byte() !== 10 || reader.take(2).readUInt16BE() !== 0) {
    throw new Error('Unexpected PW2 vault named NBT root')
  }
  let size
  let length
  let emptyForgeCaps = false
  const fields = []
  for (let type = reader.byte(); type !== 0; type = reader.byte()) {
    if (fields.length >= 3) throw new Error('Too many PW2 detached vault tags')
    const nameLength = reader.take(2).readUInt16BE()
    if (nameLength > 9) throw new Error('Unsupported PW2 vault tag name')
    const key = reader.take(nameLength).toString('latin1')
    if (key === 'Size' && type === 3 && size === undefined) {
      size = bounded(reader.take(4).readInt32BE(), 1, MAX_ID)
    } else if (key === 'Length' && type === 3 && length === undefined) {
      length = bounded(reader.take(4).readInt32BE(), 1, MAX_ID)
    } else if (key === 'ForgeCaps' && type === 10 && !emptyForgeCaps) {
      // Forge's superclass saver emits an empty capability-dispatcher marker
      // for this detached stock vault. This is not a capability-NBT reader.
      if (reader.byte() !== 0) throw new Error('Nonempty PW2 detached vault ForgeCaps')
      emptyForgeCaps = true
    } else throw new Error('Unsupported or duplicate PW2 detached vault tag: ' + key)
    fields.push(key)
  }
  if (size === undefined || length === undefined || !emptyForgeCaps) throw new Error('Missing PW2 detached vault fields')
  return { tag: Object.freeze({ size, length }), fields }
}

function decodePw2BlockEntitySpecimen (body, shape, view, chunk) {
  const token = views.get(view)
  if (!token) throw new Error('Expected installed PW2 block entity view')
  if (!Buffer.isBuffer(body) || !body.length || body.length > MAX_BODY_BYTES) {
    throw new Error('Invalid PW2 detached block entity body size')
  }
  const reader = new Reader(body)
  let x, y, z, position
  if (shape === 'data') {
    if (chunk !== undefined) throw new Error('Unexpected chunk context for PW2 block entity data')
    const packed = reader.take(8).readBigUInt64BE()
    x = Number(BigInt.asIntN(26, packed >> 38n))
    y = Number(BigInt.asIntN(12, packed))
    z = Number(BigInt.asIntN(26, packed >> 12n))
  } else if (shape === 'chunk') {
    const packed = reader.byte()
    const localX = packed >>> 4
    const localZ = packed & 15
    y = reader.take(2).readInt16BE()
    x = bounded(chunk?.x, -0x200000, 0x1fffff) * 16 + localX
    z = bounded(chunk?.z, -0x200000, 0x1fffff) * 16 + localZ
    position = Object.freeze({ localX, localZ })
  } else throw new Error('Unsupported PW2 block entity specimen shape')
  const type = view.getById(reader.count(MAX_ID))
  if (type?.name !== CHEST && type?.name !== VAULT) throw new Error('Unsupported PW2 block entity specimen type')
  let tag = null
  let fields = null
  if (type.name === CHEST) {
    if (reader.byte() !== 0) throw new Error('Unexpected NBT for detached PW2 chest')
  } else ({ tag, fields } = readVaultTag(reader))
  reader.finish()
  const decoded = Object.freeze({ shape, x, y, z, type, tag, ...(position && { position }) })
  decodedBodies.set(decoded, { token, fields })
  return decoded
}

function encodePw2BlockEntitySpecimen (decoded, view) {
  const prior = decodedBodies.get(decoded)
  if (!prior || prior.token !== views.get(view)) throw new Error('Unbound PW2 block entity specimen')
  let prefix
  if (decoded.shape === 'data') {
    const packed = (BigInt.asUintN(26, BigInt(decoded.x)) << 38n) |
      (BigInt.asUintN(26, BigInt(decoded.z)) << 12n) |
      BigInt.asUintN(12, BigInt(decoded.y))
    prefix = Buffer.alloc(8)
    prefix.writeBigUInt64BE(packed)
  } else {
    prefix = Buffer.alloc(3)
    prefix[0] = (decoded.position.localX << 4) | decoded.position.localZ
    prefix.writeInt16BE(decoded.y, 1)
  }
  const nbt = []
  if (decoded.tag) {
    nbt.push(Buffer.of(10, 0, 0))
    for (const key of prior.fields) {
      const marker = key === 'ForgeCaps'
      const header = Buffer.of(marker ? 10 : 3, 0, key.length)
      const value = Buffer.alloc(marker ? 1 : 4)
      if (!marker) value.writeInt32BE(key === 'Size' ? decoded.tag.size : decoded.tag.length)
      nbt.push(header, Buffer.from(key, 'ascii'), value)
    }
  }
  nbt.push(Buffer.of(0))
  return Buffer.concat([prefix, integer(decoded.type.id), ...nbt])
}

function verifyPw2NativeBlockEntities (manifest, samples, view) {
  if (!views.has(view) || !samples || ![Object.prototype, null].includes(Object.getPrototypeOf(samples)) ||
      Reflect.ownKeys(samples).length !== Object.keys(SPECIMENS).length) {
    throw new Error('Expected PW2 block entity native evidence')
  }
  const results = new Map()
  for (const line of lines(manifest, 'specimen\tshape\tname\tx\ty\tz\tsize\tlength\tbyteLength\tsha256', 4, MAX_MANIFEST_BYTES, 'manifest')) {
    const [label, shape, name, rx, ry, rz, size, length, bytes, hash, extra] = line.split('\t')
    if (extra !== undefined || !Object.hasOwn(SPECIMENS, label) || results.has(label) ||
        name !== SPECIMENS[label][0] || shape !== SPECIMENS[label][1] ||
        typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) {
      throw new Error('Invalid PW2 block entity specimen manifest row')
    }
    const x = decimal(rx, -0x2000000, 0x1ffffff)
    const y = decimal(ry, -0x800, 0x7ff)
    const z = decimal(rz, -0x2000000, 0x1ffffff)
    const body = Object.getOwnPropertyDescriptor(samples, label)?.value
    if (!Buffer.isBuffer(body) || body.length !== decimal(bytes, 1, MAX_BODY_BYTES) ||
        createHash('sha256').update(body).digest('hex') !== hash) {
      throw new Error('PW2 block entity specimen digest mismatch: ' + label)
    }
    const context = shape === 'chunk' ? { x: Math.floor(x / 16), z: Math.floor(z / 16) } : undefined
    const value = decodePw2BlockEntitySpecimen(body, shape, view, context)
    if (value.x !== x || value.y !== y || value.z !== z || value.type.name !== name ||
        (name === CHEST ? (size !== '-' || length !== '-' || value.tag !== null)
          : (size !== '1' || length !== '1' || value.tag?.size !== 1 || value.tag?.length !== 1)) ||
        !body.equals(encodePw2BlockEntitySpecimen(value, view))) {
      throw new Error('PW2 block entity specimen does not match native observation: ' + label)
    }
    results.set(label, value)
  }
  for (const kind of ['chest', 'vault']) {
    const data = results.get('block-entity-' + kind + '-data')
    const chunk = results.get('block-entity-' + kind + '-chunk')
    if (data.x !== chunk.x || data.y !== chunk.y || data.z !== chunk.z ||
        data.tag?.size !== chunk.tag?.size || data.tag?.length !== chunk.tag?.length) {
      throw new Error('PW2 block entity specimens disagree across native writer shapes')
    }
  }
  return Object.freeze([...results.values()])
}

module.exports = {
  BLOCK_ENTITY_TYPE, BLOCK_ENTITY_TYPE_COUNT, makePw2BlockEntityInstaller,
  decodePw2BlockEntitySpecimen, encodePw2BlockEntitySpecimen, verifyPw2NativeBlockEntities
}
