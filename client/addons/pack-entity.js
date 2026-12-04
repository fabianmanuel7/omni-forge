'use strict'

const { Reader, MAX_PACKET, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')
const { CART_TYPE } = require('./lootr-spawn')

const ENTITY_TYPES = 'minecraft:entity_type'
const ENTITY_SERIALIZERS = 'forge:entity_data_serializers'
const CARRIAGE = 'create:carriage_data'
const MAX_ENTRIES = 32768
const MAX_SPAWN_BYTES = MAX_PACKET - 64
const MAX_TSV_BYTES = 16 * 1024 * 1024
const atlases = new WeakMap()
const subset = new Map([
  [0, 'byte'], [1, 'int'], [2, 'long'], [3, 'float'], [4, 'string'], [5, 'component'],
  [6, 'optional_component'], [7, 'item_stack'], [8, 'boolean'], [9, 'rotations'],
  [10, 'block_pos'], [11, 'optional_block_pos'], [12, 'direction'],
  [13, 'optional_uuid'], [14, 'block_state'], [15, 'optional_block_state'],
  [16, 'compound_tag'], [17, 'particle'],
  [18, 'villager_data'], [19, 'optional_unsigned_int'], [20, 'pose'],
  [21, 'cat_variant'], [22, 'frog_variant'], [23, 'optional_global_pos'],
  [24, 'painting_variant'], [25, 'sniffer_state'], [26, 'vector3'], [27, 'quaternion']
])

function indexRegistry (snapshot, minimum, name) {
  if (!snapshot || !(snapshot.entries instanceof Map) || snapshot.entries.size > MAX_ENTRIES ||
      !(snapshot.aliases instanceof Map) || !(snapshot.overrides instanceof Map) ||
      snapshot.aliases.size || snapshot.overrides.size || !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unsupported ' + name + ' registry snapshot')
  }
  const ids = new Map()
  const byName = new Map()
  for (const [resource, id] of snapshot.entries) {
    if (typeof resource !== 'string' || !RESOURCE.test(resource) || !Number.isSafeInteger(id) ||
        id < minimum || id > 0x7fffffff || ids.has(id)) throw new Error('Invalid or duplicated ' + name + ' mapping')
    ids.set(id, resource)
    byName.set(resource, id)
  }
  return { ids, byName }
}

// Registry names and numeric IDs are data, not a claim that a mod's entity
// behavior or any additional spawn / metadata serializers are implemented.
function buildPackEntityAtlas (entitySnapshot, serializerSnapshot) {
  const entities = indexRegistry(entitySnapshot, 0, ENTITY_TYPES)
  const serializers = indexRegistry(serializerSnapshot, 256, ENTITY_SERIALIZERS)
  if (!entities.ids.size) throw new Error('Empty entity atlas')
  const atlas = Object.freeze({
    entityName: id => entities.ids.get(id),
    entityId: name => entities.byName.get(name),
    forgeSerializerName: id => serializers.ids.get(id),
    forgeSerializerId: name => serializers.byName.get(name),
    entityCount: entities.ids.size,
    forgeSerializerCount: serializers.ids.size
  })
  atlases.set(atlas, { entities, serializers })
  return atlas
}

// When testing the target pack, compare both received Forge snapshots
// against a separately pinned local atlas. Never treat a changed mapping
// as locally compatible merely because a numeric ID still exists.
function assertPackEntityAtlasMatch (received, expected) {
  const actual = atlases.get(received)
  const reference = atlases.get(expected)
  if (!actual || !reference) throw new Error('Two independently validated entity atlases are required')
  for (const [group, registry] of [['entities', ENTITY_TYPES], ['serializers', ENTITY_SERIALIZERS]]) {
    const got = actual[group].ids
    const want = reference[group].ids
    if (got.size !== want.size) throw new Error('Atlas snapshot mismatch for ' + registry + ': ' + got.size + ' vs ' + want.size + ' entries')
    for (const [id, name] of want) {
      if (got.get(id) !== name) throw new Error('Atlas snapshot mismatch for ' + registry + ' at ID ' + id)
    }
  }
  return received
}

function readPackEntityAtlasTsv (tsv) {
  if (typeof tsv !== 'string' || Buffer.byteLength(tsv) > MAX_TSV_BYTES) throw new Error('Invalid or oversized registry TSV')
  const blank = () => ({ entries: new Map(), aliases: new Map(), overrides: new Map(), blocked: [] })
  const entities = blank()
  const serializers = blank()
  for (const row of tsv.split('\n')) {
    if (!row) continue
    const columns = row.split('\t')
    const [registry, id, resource] = columns
    const snapshot = registry === ENTITY_TYPES ? entities : (registry === ENTITY_SERIALIZERS ? serializers : null)
    if (!snapshot) continue
    if (columns.length !== 3 || !/^\d+$/.test(id ?? '') || !RESOURCE.test(resource ?? '') ||
        snapshot.entries.size >= MAX_ENTRIES || snapshot.entries.has(resource)) throw new Error('Invalid or repeated entity TSV row')
    snapshot.entries.set(resource, Number(id))
  }
  return buildPackEntityAtlas(entities, serializers)
}

function readUuid (reader) {
  const h = reader.take(16).toString('hex')
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-')
}

function finite (n, where) {
  if (!Number.isFinite(n)) throw new Error('Non-finite ' + where)
  return n
}
const f32 = r => finite(r.take(4).readFloatBE(), 'entity f32')
const f64 = r => finite(r.take(8).readDoubleBE(), 'entity f64')
const vec = (r, item) => Object.freeze({ x: item(r), y: item(r), z: item(r) })
const unsigned = r => r.count(0x7fffffff)

function asSignedVarInt (r) {
  let n = 0
  for (let i = 0; i < 5; i++) {
    const b = r.byte()
    if (i === 4 && (b & 0xf0)) throw new Error('Invalid signed entity VarInt')
    n |= (b & 127) << (i * 7)
    if (!(b & 128)) {
      if (i && b === 0) throw new Error('Noncanonical signed entity VarInt')
      return n
    }
  }
  throw new Error('Oversized signed entity VarInt')
}

function readPackForgeSpawnEnvelope (packet, atlas) {
  if (!atlases.has(atlas)) throw new Error('A validated entity atlas is required')
  const r = new Reader(packet)
  if (r.count(255) !== 0) throw new Error('Only Forge fml:play SpawnEntity discriminator 0 is implemented')
  const typeId = unsigned(r)
  const type = atlas.entityName(typeId)
  if (!type) throw new Error('Unknown Forge entity ID ' + typeId)
  const entityId = r.take(4).readInt32BE()
  const uuid = readUuid(r)
  const pos = vec(r, f64)
  const angles = Object.freeze({ pitch: r.take(1).readInt8(), yaw: r.take(1).readInt8(), headYaw: r.take(1).readInt8() })
  const velocity = vec(r, p => p.take(2).readInt16BE())
  if (Object.values(velocity).some(value => Math.abs(value) > 31200)) throw new Error('Invalid Forge entity velocity')
  const spawnData = r.bytes(MAX_SPAWN_BYTES)
  r.finish()
  return Object.freeze({ kind: 'forge_spawn_envelope', typeId, type, entityId, uuid, pos, angles, velocity,
    spawnData: Buffer.from(spawnData) })
}

function decodePackForgeSpawn (packet, atlas, approvedReaders = new Map()) {
  const decoded = readPackForgeSpawnEnvelope(packet, atlas)
  const reader = approvedReaders.get(decoded.type)
  if (reader) {
    const result = reader(decoded.spawnData)
    if (!result || result.size !== decoded.spawnData.length) throw new Error('Forge subtype left unconsumed data: ' + decoded.type)
    const { spawnData, ...identity } = decoded
    return Object.freeze({ ...identity, kind: 'forge_spawn_verified', additional: result.value })
  }
  if (decoded.type !== CART_TYPE) throw new Error('Unimplemented Forge entity spawn semantics: ' + decoded.type)
  if (decoded.spawnData.length) throw new Error('Unexpected extra Lootr cart spawn data')
  const { spawnData, ...identity } = decoded
  return Object.freeze({ ...identity, kind: 'forge_spawn_verified', additional: null })
}

function readCarriageData (r) {
  const leadingCarriage = r.bool()
  if (r.bool()) return Object.freeze({ leadingCarriage, mode: 'fallback',
    positions: Object.freeze([vec(r, f64), vec(r, f64), vec(r, f64)]) })
  const wheelLocations = []
  for (let i = 0; i < 4 && !r.bool(); i++) {
    const first = r.take(4).readInt32BE()
    const second = r.take(4).readInt32BE()
    wheelLocations.push(Object.freeze({ first, second, offset: f32(r) }))
  }
  return Object.freeze({ leadingCarriage, mode: 'wheels',
    wheelLocations: Object.freeze(wheelLocations), distanceToDestination: f32(r) })
}

function blockPosition (r) {
  const n = r.take(8).readBigUInt64BE()
  return Object.freeze({ x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)),
    z: Number(BigInt.asIntN(26, n >> 12n)) })
}
function text (r) {
  const value = r.string(32767 * 3)
  if (value.length > 32767) throw new Error('Oversized entity text')
  return value
}

function signedVarLong (r) {
  let value = 0n
  for (let index = 0; index < 10; index++) {
    const byte = r.byte()
    if (index === 9 && byte > 1) throw new Error('Invalid entity signed VarLong')
    value |= BigInt(byte & 127) << BigInt(7 * index)
    if (!(byte & 128)) {
      if (index && byte === 0) throw new Error('Noncanonical entity VarLong')
      return BigInt.asIntN(64, value)
    }
  }
  throw new Error('Oversized entity VarLong')
}

function compound (r) {
  const start = r.pos
  const root = r.byte()
  if (root === 0) return null
  if (root !== 10) throw new Error('Expected entity metadata compound NBT')
  let nodes = 0
  const string = () => r.take(r.take(2).readUInt16BE())
  const length = () => {
    const n = r.take(4).readInt32BE()
    if (n < 0 || n > MAX_PACKET) throw new Error('Invalid entity metadata NBT length')
    return n
  }
  const walk = (tag, depth) => {
    if (++nodes > 32768 || depth > 48) throw new Error('Entity metadata NBT exceeds limits')
    if (tag >= 1 && tag <= 6) return r.take([0, 1, 2, 4, 8, 4, 8][tag])
    switch (tag) {
      case 7: return r.take(length())
      case 8: return string()
      case 9: {
        const inner = r.byte()
        const size = length()
        if (inner > 12 || (inner === 0 && size) || size > 32768) throw new Error('Invalid entity metadata NBT list')
        for (let i = 0; i < size; i++) walk(inner, depth + 1)
        return
      }
      case 10:
        for (let inner; (inner = r.byte());) {
          string()
          walk(inner, depth + 1)
        }
        return
      case 11: return r.take(length() * 4)
      case 12: return r.take(length() * 8)
      default: throw new Error('Invalid entity metadata NBT tag')
    }
  }
  string() // Real 1.20.1 network NBT includes the modified-UTF root name.
  walk(root, 0)
  return Buffer.from(r.buffer.subarray(start, r.pos))
}

function decodeSubset (r, type, readParticle) {
  const optional = callback => r.bool() ? callback(r) : null
  const optId = () => {
    const n = asSignedVarInt(r)
    return n === 0 ? null : (n - 1) | 0
  }
  switch (type) {
    case 'byte': return r.take(1).readInt8()
    case 'int': return asSignedVarInt(r)
    case 'long': return signedVarLong(r)
    case 'float': return f32(r)
    case 'string': case 'component': return text(r)
    case 'optional_component': return optional(text)
    case 'item_stack': {
      const next = readForgeSlot(r.buffer, r.pos)
      r.take(next.size)
      return next.value
    }
    case 'boolean': return r.bool()
    case 'rotations': return Object.freeze({ pitch: f32(r), yaw: f32(r), roll: f32(r) })
    case 'block_pos': return blockPosition(r)
    case 'optional_block_pos': return optional(blockPosition)
    case 'optional_uuid': return optional(readUuid)
    case 'optional_global_pos': return optional(p => Object.freeze({ dimension: p.resource(), position: blockPosition(p) }))
    case 'optional_block_state': {
      const id = unsigned(r)
      return id === 0 ? null : id
    }
    case 'optional_unsigned_int': return optId()
    case 'compound_tag': return compound(r)
    case 'particle': {
      if (typeof readParticle !== 'function') throw new Error('Unimplemented entity metadata serializer particle without audited registry')
      const item = readParticle(r.buffer, r.pos)
      if (!Number.isSafeInteger(item?.size) || item.size < 1 || item.size > r.buffer.length - r.pos) {
        throw new Error('Invalid entity particle payload size')
      }
      r.take(item.size)
      return item.value
    }
    case 'villager_data': return Object.freeze({ type: unsigned(r), profession: unsigned(r), level: unsigned(r) })
    case 'vector3': return vec(r, f32)
    case 'quaternion': return Object.freeze({ ...vec(r, f32), w: f32(r) })
    default: return unsigned(r)
  }
}

// Payload only (no packet discriminator): Java ClientboundSetEntityDataPacket
// is entity VarInt, entries under unique u8 keys, then ff sentinel.
function decodePackEntityMetadata (packet, atlas, { readParticle } = {}) {
  if (!atlases.has(atlas)) throw new Error('A validated entity atlas is required')
  const r = new Reader(packet)
  const entityId = asSignedVarInt(r)
  const entries = []
  const keys = new Set()
  for (;;) {
    const key = r.byte()
    if (key === 255) break
    if (keys.has(key)) throw new Error('Repeated entity metadata key ' + key)
    keys.add(key)
    const serializerId = unsigned(r)
    const type = serializerId >= 256 ? atlas.forgeSerializerName(serializerId) : subset.get(serializerId)
    if (type === CARRIAGE) entries.push(Object.freeze({ key, serializerId, type, value: readCarriageData(r) }))
    else if (serializerId < 256 && type) entries.push(Object.freeze({ key, serializerId, type, value: decodeSubset(r, type, readParticle) }))
    else throw new Error('Unimplemented entity metadata serializer ' + (type ?? serializerId))
  }
  r.finish()
  return Object.freeze({ entityId, entries: Object.freeze(entries) })
}

module.exports = { ENTITY_TYPES, ENTITY_SERIALIZERS, CARRIAGE, buildPackEntityAtlas, assertPackEntityAtlasMatch, readPackEntityAtlasTsv,
  readPackForgeSpawnEnvelope, decodePackForgeSpawn, decodePackEntityMetadata }
