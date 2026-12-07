'use strict'

const { Reader } = require('../codecs')

const CITADEL_CHANNEL = 'citadel:main_channel'
const CITADEL_VERSION = '1'
const CITADEL_JAR_SHA256 = '56c7ab87348a5292583aac787b6cf11b5193e77f02af1d17ea75a96f8640b3ce'
const LIMIT = 8192
// Java's explicit StandardCharsets.UTF_8 keeps a leading U+FEFF in the value.
const PROPERTY_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const TYPES = ['global', 'celestial', 'local_position', 'local_entity']
const i32 = r => r.take(4).readInt32BE()
const finite = n => {
  if (!Number.isFinite(n)) throw new Error('Nonfinite Citadel number')
  return n
}

function blockPos (r) {
  const packed = r.take(8).readBigUInt64BE()
  return { x: Number(BigInt.asIntN(26, packed >> 38n)), y: Number(BigInt.asIntN(12, packed)),
    z: Number(BigInt.asIntN(26, packed >> 12n)) }
}

function boundedSet (r, read, budget) {
  const count = i32(r)
  if (count < 0 || count > budget.left) throw new Error('Citadel path node count exceeds limits')
  budget.left -= count
  const seen = new Set()
  const rows = []
  for (let n = 0; n < count; n++) {
    const row = read(r)
    const { x, y, z } = row.pos ?? row
    const key = `${x}:${y}:${z}`
    if (seen.has(key)) continue // Like Java's HashSet, including MNode equality by position.
    seen.add(key)
    rows.push(row)
  }
  return rows
}

function pathNode (r) {
  const parent = r.bool() ? blockPos(r) : null
  const pos = blockPos(r)
  const double = () => finite(r.take(8).readDoubleBE())
  return { pos, parent, cost: double(), heuristic: double(), score: double(), reached: r.bool() }
}

// Minecraft 1.20.1 uses Java modified UTF-8 for NBT, including separate
// surrogate code units and a two-byte encoding for the NUL character.
function modifiedUtf (r) {
  const data = r.take(r.take(2).readUInt16BE())
  let out = ''
  for (let i = 0; i < data.length;) {
    const a = data[i++]
    if (a > 0 && a < 128) { out += String.fromCharCode(a); continue }
    const count = a >= 0xc0 && a < 0xe0 ? 1 : a >= 0xe0 && a < 0xf0 ? 2 : 0
    if (!count || i + count > data.length) throw new Error('Invalid Citadel NBT modified UTF')
    let value = a & (count === 1 ? 31 : 15)
    for (let n = 0; n < count; n++) {
      const byte = data[i++]
      if ((byte & 192) !== 128) throw new Error('Invalid Citadel NBT modified UTF')
      value = (value << 6) | (byte & 63)
    }
    if ((count === 1 && value && value < 128) || (count === 2 && value < 2048)) {
      throw new Error('Noncanonical Citadel NBT modified UTF')
    }
    out += String.fromCharCode(value)
  }
  return out
}

function compound (r) {
  const root = r.byte()
  if (!root) return null
  if (root !== 10) throw new Error('Expected Citadel NBT compound')
  modifiedUtf(r)
  let remaining = 16384
  const length = () => {
    const n = i32(r)
    if (n < 0 || n > r.buffer.length - r.pos) throw new Error('Invalid Citadel NBT length')
    return n
  }
  const walk = (tag, depth) => {
    if (--remaining < 0 || depth > 32) throw new Error('Citadel NBT exceeds limits')
    switch (tag) {
      case 1: return r.take(1).readInt8()
      case 2: return r.take(2).readInt16BE()
      case 3: return i32(r)
      case 4: return r.take(8).readBigInt64BE()
      case 5: return r.take(4).readFloatBE()
      case 6: return r.take(8).readDoubleBE()
      case 7: return Buffer.from(r.take(length()))
      case 8: return modifiedUtf(r)
      case 9: {
        const item = r.byte()
        const size = length()
        if (item > 12 || (item === 0 && size) || size > remaining) throw new Error('Invalid Citadel NBT list')
        return Array.from({ length: size }, () => walk(item, depth + 1))
      }
      case 10: {
        const entries = new Map()
        for (let kind; (kind = r.byte());) {
          const name = modifiedUtf(r)
          if (entries.has(name)) throw new Error('Duplicate Citadel NBT key')
          entries.set(name, walk(kind, depth + 1))
        }
        return entries
      }
      case 11: return Buffer.from(r.take(length() * 4))
      case 12: return Buffer.from(r.take(length() * 8))
      default: throw new Error('Invalid Citadel NBT tag')
    }
  }
  return walk(root, 0)
}

function tickRateModifiers (tag) {
  if (!tag) throw new Error('Missing Citadel tick-rate NBT')
  const rows = tag.get('TickRateModifiers') ?? []
  if (!Array.isArray(rows) || rows.length > LIMIT) throw new Error('Invalid Citadel tick-rate modifiers')
  return rows.map(row => {
    if (!(row instanceof Map)) throw new Error('Invalid Citadel tick-rate record')
    const num = name => {
      const value = row.get(name)
      if (typeof value !== 'number') throw new Error('Invalid Citadel tick-rate field')
      return finite(value)
    }
    const str = (name, required = true) => {
      const value = row.get(name)
      if (value === undefined && !required) return null
      if (typeof value !== 'string') throw new Error('Invalid Citadel tick-rate field')
      return value
    }
    const type = TYPES[num('TickRateType')]
    if (!type) throw new Error('Unknown Citadel tick-rate modifier')
    const state = { type, maxDuration: num('MaxDuration'), duration: num('Duration'), multiplier: num('SpeedMultiplier') }
    if (type.startsWith('local_')) {
      // Java's writer uses Dimension. Preserve that value without applying a world scope,
      // as this release's own reader checks Dimension but then fetches lowercase dimension.
      state.encodedDimension = str('Dimension', false)
      state.range = num('Range')
    }
    if (type === 'local_position') state.center = { x: num('CenterX'), y: num('CenterY'), z: num('CenterZ') }
    if (type === 'local_entity') {
      state.entityId = num('EntityId')
      state.entityType = str('EntityType', false)
    }
    return state
  })
}

// Receive-side observation only. No network registration, reply, game tick
// mutation, renderer, or UI behavior is implied by wire decoding.
function decodePackCitadelPlay (payload) {
  const r = new Reader(payload)
  const id = r.byte() // Forge 47.4.10 and 47.4.20 IndexedMessageCodec use an unsigned byte.
  let event
  switch (id) {
    case 0: {
      const property = PROPERTY_UTF8.decode(r.bytes(16383))
      const tag = compound(r)
      const entityId = i32(r)
      event = { kind: 'properties', entityId, property, tag,
        appliesToLiving: tag !== null && (property === 'CitadelTagUpdate' || property === 'CitadelPatreonConfig') }
      break
    }
    case 1: {
      const entityId = i32(r)
      const index = i32(r)
      if (index < -1) throw new Error('Invalid Citadel animation index')
      event = { kind: 'animation', entityId, index: index === -1 ? null : index, tick: 0 }
      break
    }
    case 2: event = { kind: 'tick_rate_snapshot', modifiers: tickRateModifiers(compound(r)) }; break
    case 3: event = { kind: 'dance_jukebox', entityId: i32(r), dancing: r.bool(), jukebox: blockPos(r) }; break
    case 4: {
      const budget = { left: LIMIT }
      event = { kind: 'path_debug_snapshot', visited: boundedSet(r, pathNode, budget),
        notVisited: boundedSet(r, pathNode, budget), path: boundedSet(r, pathNode, budget) }
      break
    }
    case 5: event = { kind: 'path_debug_reached', reached: boundedSet(r, blockPos, { left: LIMIT }) }; break
    default: throw new Error('Unknown Citadel packet discriminator')
  }
  r.finish()
  return event
}

module.exports = { CITADEL_CHANNEL, CITADEL_VERSION, CITADEL_JAR_SHA256, decodePackCitadelPlay }
