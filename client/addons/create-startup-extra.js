'use strict'

const { Reader } = require('../codecs')
const { blockPos, freezeRecord, i32, uuid } = require('./create-rail-wire')
const RAIL_CHANNEL = 'railways:s2c'
const MINECART_OPCODE = 75
const RAIL_NETWORK_VERSION = 13
const RAIL_MOD_VERSION = '1.7.3'
const SIGNAL_STATES = ['red', 'yellow', 'green', 'invalid']
const SWITCH_STATES = ['normal', 'reverse_left', 'reverse_right']

function finite (n) {
  if (!Number.isFinite(n)) throw new Error('Invalid Create minecart number')
  return n
}

function readNbtName (r) {
  const n = r.take(2).readUInt16BE()
  if (n > 32) throw new Error('Unexpected Create minecart NBT key length')
  const bytes = r.take(n)
  if (bytes.some(b => b < 0x41 || b > 0x7a)) throw new Error('Unexpected Create minecart NBT key bytes')
  return bytes.toString('ascii')
}

function nbtCompound (r, fields, required = false) {
  const values = {}
  for (let type; (type = r.byte()) !== 0;) {
    const key = readNbtName(r)
    if (!Object.hasOwn(fields, key) || Object.hasOwn(values, key) || fields[key][0] !== type) {
      throw new Error('Unexpected Create minecart NBT field: ' + key)
    }
    values[key] = fields[key][1](r)
  }
  if (required && Object.keys(values).length !== Object.keys(fields).length) {
    throw new Error('Incomplete Create minecart NBT compound')
  }
  return Object.freeze(values)
}

const nbtVector = r => {
  if (r.byte() !== 6 || r.take(4).readInt32BE() !== 3) throw new Error('Invalid Create minecart vector')
  return Object.freeze(Array.from({ length: 3 }, () => finite(r.take(8).readDoubleBE())))
}

const nbtUUID = r => {
  if (r.take(4).readInt32BE() !== 4) throw new Error('Invalid Create minecart UUID')
  const h = r.take(16).toString('hex')
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-')
}
const nbtFloat = r => finite(r.take(4).readFloatBE())
const stall = r => nbtCompound(r, { Pos: [9, nbtVector], Motion: [9, nbtVector], Yaw: [5, nbtFloat], Pitch: [5, nbtFloat] }, true)
const coupling = r => nbtCompound(r, { Main: [11, nbtUUID], Connected: [11, nbtUUID], Length: [5, nbtFloat], Contraption: [1, r => r.bool()] }, true)

function decodeCreateMinecartUpdate (payload) {
  const r = new Reader(payload)
  if (r.byte() !== MINECART_OPCODE) throw new Error('Unexpected Create minecart discriminator')
  const entityId = r.take(4).readInt32BE()
  if (r.byte() !== 10 || readNbtName(r) !== '') throw new Error('Expected Create minecart compound NBT')
  const controller = nbtCompound(r, { InternalStallData: [10, stall], StallData: [10, stall],
    MainCoupling: [10, coupling], ConnectedCoupling: [10, coupling] })
  r.finish()
  return Object.freeze({ kind: 'minecart_controller_update', entityId, controller })
}

function createCreateMinecartObserver ({ maxEntries = 256 } = {}) {
  if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 4096) throw new Error('Invalid Create minecart capacity')
  const entries = new Map()
  return Object.freeze({
    observe (payload) {
      const event = decodeCreateMinecartUpdate(payload)
      entries.delete(event.entityId)
      if (entries.size === maxEntries) entries.delete(entries.keys().next().value)
      entries.set(event.entityId, event.controller)
      return event
    },
    forget (id) { entries.delete(id) },
    reset () { entries.clear() },
    state: () => new Map(entries)
  })
}

function decodeRailwaysStartup (payload) {
  const r = new Reader(payload)
  const id = r.count(127)
  if (id === 0) {
    const version = r.count(0x7fffffff)
    r.finish()
    if (version !== RAIL_NETWORK_VERSION) throw new Error('Unexpected Steam n Rails network version')
    return Object.freeze({ kind: 'railways_network_version', version })
  }
  if (id === 3) {
    const version = r.string(16)
    r.finish()
    if (version !== RAIL_MOD_VERSION) throw new Error('Unexpected Steam n Rails mod version')
    return Object.freeze({ kind: 'railways_mod_version', version })
  }
  function enumState (states) {
    const state = states[i32(r)]
    if (state === undefined) throw new Error('Unknown Steam n Rails state ordinal')
    return state
  }
  // Passive decoding only. No world state mutations, login capabilities, or
  // client-side actions are inferred from these clientbound notifications.
  let event
  switch (id) {
    case 4:
      event = { kind: 'railways_carriage_update', entityId: i32(r), carriageIndex: i32(r), trainId: uuid(r) }
      break
    case 5:
      event = { kind: 'railways_train_end_chopped', trainId: uuid(r), numberOfCarriages: i32(r), doubleEnded: r.bool() }
      break
    case 6:
      event = { kind: 'railways_train_end_added', trainId: uuid(r), backTrainId: uuid(r), middleSpacing: i32(r), doubleEnded: r.bool() }
      break
    case 8:
      event = { kind: 'railways_signal_override', blockPos: blockPos(r), signalPos: r.bool() ? blockPos(r) : null,
        signalState: enumState(SIGNAL_STATES), ticks: i32(r), distantSignal: r.bool() }
      break
    case 9:
      event = { kind: 'railways_switch_data', clear: r.bool() }
      if (!event.clear) Object.assign(event, {
        state: enumState(SWITCH_STATES), automatic: r.bool(), wrong: r.bool(), locked: r.bool()
      })
      break
    case 12:
      event = { kind: 'railways_dev_cape', uuid: uuid(r), useDevCape: r.bool() }
      break
    default:
      throw new Error('Unimplemented Steam n Rails clientbound discriminator ' + id + ' bytes=' + r.buffer.length)
  }
  r.finish()
  return freezeRecord(event)
}

module.exports = { MINECART_OPCODE, RAIL_CHANNEL, decodeCreateMinecartUpdate, createCreateMinecartObserver, decodeRailwaysStartup }
