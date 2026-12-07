'use strict'

const { createHash } = require('node:crypto')
const { Reader, integer } = require('./codecs')
const { isPw2ItemInventoryView } = require('./addons/pw2-item-inventory')
const { isPw2FluidSessionWitness } = require('./pw2-fluid-session-witness')

const PW2_AE_KEY_TYPES = 'ae2:keytypes'
const PW2_AE_KEY_MAX_AUTHORITY = 128
const PW2_AE_KEY_MAX_MANIFEST = 4096
const PW2_AE_KEY_MAX_BODY = 128
const FLUID_KEY = 'ae2:f'
const ITEM_KEY = 'ae2:i'
const names = Object.freeze([FLUID_KEY, ITEM_KEY])
const cases = Object.freeze({
  'ae-key-item.bin': Object.freeze({ shape: 'key', type: ITEM_KEY, resource: 'minecraft:stone', amount: null }),
  'ae-key-fluid.bin': Object.freeze({ shape: 'key', type: FLUID_KEY, resource: 'minecraft:water', amount: null }),
  'ae-stack-item.bin': Object.freeze({ shape: 'stack', type: ITEM_KEY, resource: 'minecraft:stone', amount: 300 }),
  'ae-stack-fluid.bin': Object.freeze({ shape: 'stack', type: FLUID_KEY, resource: 'minecraft:water', amount: 1000 }),
  'ae-stack-empty.bin': Object.freeze({ shape: 'stack', type: '-', resource: '-', amount: null })
})
const PW2_AE_KEY_SPECIMENS = Object.freeze(Object.keys(cases))
const typeViews = new WeakSet()
const digest = b => createHash('sha256').update(b).digest('hex')

function readTable (bytes, max, header, count, label) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > max) {
    throw new Error('Invalid PW2 AE2 ' + label + ' length')
  }
  const lines = bytes.toString('latin1').split('\n')
  if (lines.shift() !== header || lines.pop() !== '' || lines.length !== count) {
    throw new Error('Invalid PW2 AE2 ' + label + ' table')
  }
  return lines.map(line => line.split('\t'))
}

function decimal (s, max, label) {
  if (!/^(0|[1-9][0-9]{0,9})$/.test(s) || Number(s) > max) {
    throw new Error('Invalid PW2 AE2 ' + label)
  }
  return Number(s)
}

// Only the two stock key types. IDs come from the original Forge / AE2
// authority for this boot and are not inferred from their order or names.
function makePw2AeKeyTypeInstaller (authority) {
  const byName = new Map()
  const byId = new Map()
  for (const row of readTable(authority, PW2_AE_KEY_MAX_AUTHORITY, 'kind\tname\tid', names.length, 'authority')) {
    const [kind, name, idText] = row
    if (row.length !== 3 || !names.includes(name) || byName.has(name) ||
        (name === ITEM_KEY ? kind !== 'item' : kind !== 'fluid')) {
      throw new Error('Unexpected PW2 AE2 key type name')
    }
    const id = decimal(idText, 127, 'stock key type ID')
    if (byId.has(id)) throw new Error('Duplicate PW2 AE2 key type ID')
    const entry = Object.freeze({ name, id })
    byName.set(name, entry)
    byId.set(id, entry)
  }
  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== names.length ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
      throw new Error('Expected complete PW2 AE2 key type snapshot without remaps')
    }
    for (const name of names) {
      if (snapshot.entries.get(name) !== byName.get(name).id) {
        throw new Error('PW2 AE2 key type ID disagrees with original Forge authority: ' + name)
      }
    }
    const view = Object.freeze({
      registry: PW2_AE_KEY_TYPES,
      count: names.length,
      getByName: name => byName.get(name),
      getById: id => byId.get(id)
    })
    typeViews.add(view)
    return view
  }
}

// AEKey's own writer dispatches on the raw key type, then writes the
// chosen item's or fluid's BuiltIn object ID and nullable NBT. These
// specimens cover only absent tags, and never a storage/menu action.
function readKey (r, view, lookups, keyType, objectName, objectId) {
  const kind = view.getById(r.count(127))
  if (!kind || kind.name !== keyType || view.getByName(keyType) !== kind) {
    throw new Error('Unexpected PW2 native AE2 key type')
  }
  const id = r.count(0x7fffffff)
  const objectView = lookups[keyType === ITEM_KEY ? 'item' : 'fluid']
  const fromId = objectView.getById(id)
  const fromName = objectView.getByName(objectName)
  if (id !== objectId || fromId?.id !== id || fromId?.name !== objectName ||
      fromName?.id !== id || fromName?.name !== objectName) {
    throw new Error('PW2 AE2 object ID disagrees with original item or fluid evidence')
  }
  if (r.byte() !== 0) throw new Error('Unexpected PW2 AE2 key NBT (only native tagless specimens are supported)')
  return Object.freeze({ kind, object: Object.freeze({ id, name: objectName }) })
}

// These must be the verified item table already installed in this replay and
// a separately proved fluid witness. The latter is used read-only here;
// the fluid registry is not installed before its own Forge snapshot.
function verifyPw2NativeAeKeys (manifest, samples, view, lookups) {
  if (!typeViews.has(view) || !isPw2ItemInventoryView(lookups?.item) ||
      !isPw2FluidSessionWitness(lookups?.fluid)) {
    throw new Error('Expected bound PW2 AE2, installed item and detached fluid evidence')
  }
  if (!samples || Object.getPrototypeOf(samples) !== Object.prototype ||
      Reflect.ownKeys(samples).length !== PW2_AE_KEY_SPECIMENS.length) {
    throw new Error('Expected all five PW2 native AE2 bodies')
  }
  const seen = new Set()
  const rows = readTable(manifest, PW2_AE_KEY_MAX_MANIFEST,
    'specimen\tshape\ttype\tresource\tcontentId\tamount\tbytes\tsha256',
    PW2_AE_KEY_SPECIMENS.length, 'specimen')
  return Object.freeze(rows.map(row => {
    const [specimen, shape, keyType, resource, idText, amountText, lengthText, sha] = row
    const wanted = Object.hasOwn(cases, specimen) ? cases[specimen] : undefined
    if (row.length !== 8 || !wanted || seen.has(specimen) || wanted.shape !== shape ||
        wanted.type !== keyType || wanted.resource !== resource || (wanted.amount ?? '-').toString() !== amountText) {
      throw new Error('Unexpected PW2 AE2 specimen kind or metadata')
    }
    seen.add(specimen)
    const body = Object.getOwnPropertyDescriptor(samples, specimen)?.value
    const length = decimal(lengthText, PW2_AE_KEY_MAX_BODY, 'specimen size')
    if (!length || !Buffer.isBuffer(body) || body.length !== length ||
        !/^[0-9a-f]{64}$/.test(sha) || digest(body) !== sha) {
      throw new Error('Invalid PW2 AE2 native specimen bytes')
    }

    const r = new Reader(body)
    let key = null
    let amount = null
    const empty = keyType === '-'
    if (shape === 'stack' && r.bool() !== !empty) {
      throw new Error('Unexpected PW2 AE2 GenericStack presence marker')
    }
    if (empty) {
      if (idText !== '-') throw new Error('Unexpected PW2 AE2 empty stack ID metadata')
    } else {
      const id = decimal(idText, 0x7fffffff, 'native object ID')
      key = readKey(r, view, lookups, keyType, resource, id)
      if (shape === 'stack') {
        // Both observed VarLong amounts are positive and <= 1000, in which
        // range their canonical encodings are the same as VarInt. Do not
        // broaden this to negative, larger, or arbitrary runtime amounts.
        amount = r.count(1000)
        if (amount !== wanted.amount) throw new Error('Unexpected PW2 AE2 native stack amount')
      }
    }
    r.finish()
    const canonical = []
    if (shape === 'stack') canonical.push(Buffer.of(empty ? 0 : 1))
    if (key) canonical.push(integer(key.kind.id), integer(key.object.id), Buffer.of(0))
    if (amount !== null) canonical.push(integer(amount))
    if (!body.equals(Buffer.concat(canonical))) throw new Error('Noncanonical PW2 AE2 writer specimen')
    return Object.freeze({ specimen, shape, key, amount, byteLength: length, sha256: sha })
  }))
}

module.exports = {
  PW2_AE_KEY_TYPES, PW2_AE_KEY_MAX_AUTHORITY, PW2_AE_KEY_MAX_MANIFEST, PW2_AE_KEY_MAX_BODY, PW2_AE_KEY_SPECIMENS,
  makePw2AeKeyTypeInstaller, verifyPw2NativeAeKeys
}
