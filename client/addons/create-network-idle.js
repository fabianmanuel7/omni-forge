'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'create:main'
const VERSION = '3'
const IMPLEMENTED = Object.freeze([67, 84, 86, 95])
const COLORS = Object.freeze(['yellow', 'green', 'blue', 'orange', 'lavender', 'red', 'cyan', 'brown', 'white'])
const MAX_GROUPS = 16384
const MAX_GRAPHS = 16384
const MAX_NBT_ENTRIES = 8192
const MAX_NBT_DEPTH = 32
const NBT_TYPES = Object.freeze(['end', 'byte', 'short', 'int', 'long', 'float', 'double', 'byteArray',
  'string', 'list', 'compound', 'intArray', 'longArray'])

const i32 = r => r.take(4).readInt32BE(0)

function modifiedUtf (r) {
  const data = r.take(r.take(2).readUInt16BE(0))
  // Java DataInput's writeUTF encodes UTF-16 code units, including NUL as
  // C0 80 and supplementary characters as two 3-byte surrogate units.
  const chars = new Uint16Array(data.length)
  let used = 0
  for (let i = 0; i < data.length;) {
    const head = data[i++]
    let unit = head
    if ((head & 0xe0) === 0xc0) {
      if (i >= data.length || (data[i] & 0xc0) !== 0x80) throw new Error('Invalid Create NBT modified UTF')
      unit = ((head & 0x1f) << 6) | (data[i++] & 0x3f)
      if (unit < 0x80 && unit !== 0) throw new Error('Non-canonical Create NBT modified UTF')
    } else if ((head & 0xf0) === 0xe0) {
      if (i + 1 >= data.length || (data[i] & 0xc0) !== 0x80 || (data[i + 1] & 0xc0) !== 0x80) {
        throw new Error('Invalid Create NBT modified UTF')
      }
      unit = ((head & 0x0f) << 12) | ((data[i++] & 0x3f) << 6) | (data[i++] & 0x3f)
      if (unit < 0x800) throw new Error('Non-canonical Create NBT modified UTF')
    } else if (!head || head > 0x7f) throw new Error('Invalid Create NBT modified UTF')
    chars[used++] = unit
  }
  let output = ''
  for (let i = 0; i < used; i += 1024) output += String.fromCharCode(...chars.subarray(i, Math.min(i + 1024, used)))
  return output
}

function readCreatePersistentSnapshot (r) {
  const entityId = i32(r)
  if (r.byte() !== 10) throw new Error('Expected Create persistent compound NBT')
  const name = modifiedUtf(r)
  let remaining = MAX_NBT_ENTRIES
  const reserve = count => {
    if (!Number.isSafeInteger(count) || count < 0 || count > remaining) throw new Error('Oversized Create persistent NBT')
    remaining -= count
    return count
  }
  const arr = (count, read) => Object.freeze(Array.from({ length: reserve(count) }, read))
  const tag = (kind, depth) => {
    reserve(1)
    if (depth > MAX_NBT_DEPTH) throw new Error('Too deeply nested Create persistent NBT')
    switch (kind) {
      case 1: return r.take(1).readInt8(0)
      case 2: return r.take(2).readInt16BE(0)
      case 3: return i32(r)
      case 4: return r.take(8).readBigInt64BE(0).toString()
      case 5: return r.take(4).readFloatBE(0)
      case 6: return r.take(8).readDoubleBE(0)
      case 7: {
        const count = reserve(i32(r))
        return Object.freeze(Array.from(r.take(count), n => n << 24 >> 24))
      }
      case 8: return modifiedUtf(r)
      case 9: {
        const child = r.byte()
        const size = i32(r)
        if (child > 12 || (child === 0 && size !== 0) || size < 0 || size > remaining) {
          throw new Error('Invalid Create persistent NBT list')
        }
        return Object.freeze({
          elementType: NBT_TYPES[child],
          values: Object.freeze(Array.from({ length: size }, () => tag(child, depth + 1)))
        })
      }
      case 10: {
        const fields = Object.create(null)
        for (let child; (child = r.byte());) {
          if (child > 12) throw new Error('Unknown Create persistent NBT tag')
          const key = modifiedUtf(r)
          if (Object.hasOwn(fields, key)) throw new Error('Duplicate Create persistent NBT key')
          fields[key] = Object.freeze({ type: NBT_TYPES[child], value: tag(child, depth + 1) })
        }
        return Object.freeze(fields)
      }
      case 11: return arr(i32(r), () => i32(r))
      case 12: return arr(i32(r), () => r.take(8).readBigInt64BE(0).toString())
      default: throw new Error('Unknown Create persistent NBT tag')
    }
  }
  return { entityId, nbt: Object.freeze({ name, type: 'compound', value: tag(10, 0) }) }
}

function readUuid (r) {
  const h = r.take(16).toString('hex')
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20)
}

function readSignalGroups (r) {
  const add = r.bool()
  const ids = r.list(readUuid, MAX_GROUPS)
  const colors = r.list(reader => COLORS[reader.count(COLORS.length - 1)], MAX_GROUPS)
  if (new Set(ids).size !== ids.length || (add ? colors.length > ids.length : colors.length !== 0)) {
    throw new Error('Invalid Create signal-group IDs or colors')
  }
  const groups = ids.map((id, index) => Object.freeze(add ? { id, color: colors[index] ?? COLORS[0] } : { id }))
  return { add, groups: Object.freeze(groups) }
}

function readRailRollCall (r) {
  const numberOfInts = r.count(MAX_GRAPHS * 2)
  if (numberOfInts % 2) throw new Error('Odd Create rail roll-call integer count')
  const seen = new Set()
  const graphs = []
  for (let i = 0; i < numberOfInts; i += 2) {
    const netId = i32(r)
    const checksum = i32(r)
    if (seen.has(netId)) throw new Error('Duplicate Create rail graph ID')
    seen.add(netId)
    graphs.push(Object.freeze({ netId, checksum }))
  }
  return { graphs: Object.freeze(graphs) }
}

function decodeCreateIdle (payload) {
  const r = new Reader(payload)
  const discriminator = r.byte()
  let value
  switch (discriminator) {
    case 67: value = { kind: 'server_speed' }; break
    case 84: value = { kind: 'persistent_snapshot', ...readCreatePersistentSnapshot(r) }; break
    case 86: value = { kind: 'signal_groups', ...readSignalGroups(r) }; break
    case 95: value = { kind: 'rail_roll_call', ...readRailRollCall(r) }; break
    case 85: case 87: throw new Error('Unimplemented Create rail graph/train packet ' + discriminator)
    default:
      if (discriminator <= 65) throw new Error('Serverbound Create discriminator ' + discriminator)
      throw new Error('Unsupported Create passive discriminator ' + discriminator)
  }
  r.finish()
  return Object.freeze({ discriminator, ...value })
}

const isInt32 = value => Number.isInteger(value) && value >= -0x80000000 && value <= 0x7fffffff

// An observer without a verified, complete local graph replica must not
// infer that the server owes it graph packets. This helper has no sender.
function planGraphRepairs (rollCall, { complete = false, graphs } = {}) {
  if (complete !== true) return null
  if (!(graphs instanceof Map) || graphs.size > MAX_GRAPHS || rollCall?.kind !== 'rail_roll_call' ||
      !Array.isArray(rollCall.graphs) || rollCall.graphs.length > MAX_GRAPHS) throw new Error('Invalid Create rail verification state')
  const expected = new Map()
  for (const { netId, checksum } of rollCall.graphs) {
    if (!isInt32(netId) || !isInt32(checksum) || expected.has(netId)) throw new Error('Invalid Create rail roll-call record')
    expected.set(netId, checksum)
  }
  const local = new Map()
  const staleGraphNetIds = []
  let totalNodes = 0
  for (const [netId, nodes] of graphs) {
    if (!isInt32(netId) || !(nodes instanceof Set)) throw new Error('Invalid Create rail node-ID set')
    totalNodes += nodes.size
    if (totalNodes > 65536) throw new Error('Oversized Create rail node state')
    let checksum = 0
    for (const id of nodes) {
      if (!isInt32(id)) throw new Error('Invalid Create rail node ID')
      checksum = (checksum + id) | 0
    }
    if (!expected.has(netId)) staleGraphNetIds.push(netId)
    local.set(netId, checksum)
  }
  const repairGraphNetIds = []
  for (const [netId, checksum] of expected) {
    if (local.get(netId) !== checksum) repairGraphNetIds.push(netId)
  }
  return { repairGraphNetIds, staleGraphNetIds }
}

function createCreateIdleAdapter () {
  let observed = 0
  let speedSamples = 0
  let lastPersistentSnapshot = null
  let lastRollCall = null
  const signalGroups = new Map()
  const handler = Object.freeze({
    version: VERSION,
    play (payload, _client, report = () => {}) {
      const packet = decodeCreateIdle(payload)
      switch (packet.kind) {
        case 'server_speed': speedSamples++; break
        case 'persistent_snapshot': lastPersistentSnapshot = packet; break
        case 'signal_groups': {
          if (packet.add) {
            const newSize = signalGroups.size + packet.groups.filter(g => !signalGroups.has(g.id)).length
            if (newSize > MAX_GROUPS) throw new Error('Oversized retained Create signal groups')
            for (const g of packet.groups) signalGroups.set(g.id, g.color)
          } else {
            for (const g of packet.groups) signalGroups.delete(g.id)
          }
          break
        }
        case 'rail_roll_call': lastRollCall = packet; break
      }
      observed++
      // Retain the typed server snapshot in-process; logs don't expose its
      // arbitrarily modded entity NBT or the full rail data.
      const summary = packet.kind === 'persistent_snapshot' ? { entityId: packet.entityId }
        : packet.kind === 'signal_groups' ? { add: packet.add, count: packet.groups.length }
          : packet.kind === 'rail_roll_call' ? { count: packet.graphs.length } : { samples: speedSamples }
      report('create_' + packet.kind, { ...summary, observed })
    }
  })
  return {
    handler,
    state: () => ({ observed, speedSamples, lastPersistentSnapshot, lastRollCall, signalGroups: new Map(signalGroups) })
  }
}

module.exports = { CHANNEL, VERSION, IMPLEMENTED, decodeCreateIdle, createCreateIdleAdapter, planGraphRepairs }
