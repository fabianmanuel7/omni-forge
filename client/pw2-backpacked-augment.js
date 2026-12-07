'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('./codecs')

const PW2_AUGMENT_REGISTRY = 'backpacked:augment_types'
const PATHS = Object.freeze([
  'empty', 'farmhand', 'funnelling', 'giant', 'hopper_bridge', 'imbued_hide', 'immortal',
  'lightweaver', 'lootbound', 'quiverlink', 'recall', 'reforge', 'seedflow'
])
const PW2_AUGMENT_NAMES = Object.freeze(PATHS.map(path => 'backpacked:' + path))
const PW2_AUGMENT_SPECIMENS = Object.freeze(PATHS.map(path => 'augment-' + path))
const PW2_AUGMENT_MAX_BODY = 128
const MAX_ID = 0x7fffffff
const installedViews = new WeakSet()
const UNIT = Object.freeze({})

function rows (body, header, fields, max, source) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > max) throw new Error('Invalid ' + source + ' size')
  // Native authority/witness text is ASCII; do not normalize BOMs, CRLF, or names.
  const lines = body.toString('latin1').split('\n')
  if (lines.pop() !== '' || lines.shift() !== header || lines.length !== PW2_AUGMENT_NAMES.length) {
    throw new Error('Invalid ' + source + ' table')
  }
  return lines.map((line, index) => {
    const row = line.split('\t')
    if (row.length !== fields || row[0] !== PW2_AUGMENT_NAMES[index]) {
      throw new Error('Invalid or out-of-order ' + source + ' name')
    }
    return row
  })
}

function natural (s, max, what) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(s) || Number(s) > max) throw new Error('Invalid ' + what)
  return Number(s)
}

function makePw2AugmentInstaller (body) {
  const byName = new Map()
  const byId = new Map()
  for (const [name, idText] of rows(body, 'name\tid', 2, 4096, 'PW2 augment authority')) {
    const id = natural(idText, MAX_ID, 'PW2 augment ID')
    if (byId.has(id)) throw new Error('Duplicate PW2 augment ID')
    const row = Object.freeze({ name, id })
    byId.set(id, row)
    byName.set(name, row)
  }
  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== byName.size ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
      throw new Error('Expected complete PW2 augment snapshot with no remaps')
    }
    for (const [name, id] of snapshot.entries) {
      if (!byName.has(name) || byName.get(name).id !== id) {
        throw new Error('PW2 augment snapshot differs from original authority')
      }
    }
    const view = Object.freeze({
      registry: PW2_AUGMENT_REGISTRY,
      count: byName.size,
      getByName: name => byName.get(name),
      getById: id => byId.get(id)
    })
    installedViews.add(view)
    return view
  }
}

function expected (actual, stock, label) {
  if (actual !== stock) throw new Error('Not an observed PW2 augment default: ' + label)
  return actual
}

// The proof supports only default detached data from the exact stock writers.
// Populated item collections, recall coordinates, and alternate settings have
// not been observed here. There is no general PLAY decoder or handler.
function readDefault (reader, path) {
  switch (path) {
    case 'empty':
    case 'farmhand':
    case 'giant':
    case 'imbued_hide':
    case 'immortal':
    case 'reforge':
      return UNIT
    case 'funnelling':
      return Object.freeze({
        filterCount: reader.count(0),
        mode: expected(reader.count(1), 0, 'funnelling.mode')
      })
    case 'hopper_bridge':
      return Object.freeze({
        insert: expected(reader.bool(), true, 'hopper_bridge.insert'),
        extract: expected(reader.bool(), true, 'hopper_bridge.extract'),
        filterMode: expected(reader.count(3), 0, 'hopper_bridge.filterMode'),
        filterCount: reader.count(0)
      })
    case 'lightweaver':
      return Object.freeze({
        minimumLight: expected(reader.take(4).readInt32BE(), 6, 'lightweaver.minimumLight'),
        sound: expected(reader.bool(), true, 'lightweaver.sound')
      })
    case 'lootbound':
      return Object.freeze({
        blocks: expected(reader.bool(), true, 'lootbound.blocks'),
        mobs: expected(reader.bool(), true, 'lootbound.mobs')
      })
    case 'quiverlink':
      return Object.freeze({ priority: expected(reader.count(1), 0, 'quiverlink.priority') })
    case 'recall':
      return Object.freeze({ hasShelfKey: expected(reader.bool(), false, 'recall.shelfKey') })
    case 'seedflow':
      return Object.freeze({
        randomizeSeeds: expected(reader.bool(), false, 'seedflow.randomizeSeeds'),
        useFilters: expected(reader.bool(), true, 'seedflow.useFilters'),
        filterCount: reader.count(0)
      })
    default: throw new Error('Unsupported PW2 augment name')
  }
}

function verifyPw2NativeAugments (manifest, specimens, view) {
  if (!installedViews.has(view)) throw new Error('Expected installed PW2 augment view')
  if (!specimens || Object.getPrototypeOf(specimens) !== Object.prototype ||
      Reflect.ownKeys(specimens).length !== PW2_AUGMENT_SPECIMENS.length) {
    throw new Error('Expected exactly 13 PW2 native augment specimens')
  }
  const table = rows(manifest, 'name\tposition\tbytes\tsha256', 4, 4096, 'PW2 augment writer')
  return Object.freeze(table.map(([name, pos, size, digest], index) => {
    const stockPosition = index % 4
    const byteLength = natural(size, PW2_AUGMENT_MAX_BODY, 'PW2 augment body length')
    const body = Object.getOwnPropertyDescriptor(specimens, PW2_AUGMENT_SPECIMENS[index])?.value
    if (natural(pos, 3, 'PW2 augment position') !== stockPosition || !byteLength ||
        !Buffer.isBuffer(body) || body.length !== byteLength || !/^[0-9a-f]{64}$/.test(digest) ||
        createHash('sha256').update(body).digest('hex') !== digest) {
      throw new Error('Invalid PW2 native augment writer evidence for ' + name)
    }
    const reader = new Reader(body)
    const position = reader.count(3)
    const wireName = reader.bytes(64).toString('latin1')
    const type = view.getByName(wireName)
    if (position !== stockPosition || wireName !== name || !type || view.getById(type.id) !== type) {
      throw new Error('PW2 augment writer position or type mismatch')
    }
    const fields = readDefault(reader, PATHS[index])
    reader.finish()
    return Object.freeze({ type, position, fields, byteLength, sha256: digest })
  }))
}

module.exports = {
  PW2_AUGMENT_REGISTRY,
  PW2_AUGMENT_NAMES,
  PW2_AUGMENT_SPECIMENS,
  PW2_AUGMENT_MAX_BODY,
  makePw2AugmentInstaller,
  verifyPw2NativeAugments
}
