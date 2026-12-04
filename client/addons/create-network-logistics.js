'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const IMPLEMENTED = Object.freeze(Array.from({ length: 13 }, (_, i) => i + 100))
const PANEL_SLOTS = ['top_left', 'top_right', 'bottom_left', 'bottom_right']
const TRAIN_STATES = ['running', 'running_manually', 'derailed', 'schedule_interrupted', 'conductor_missing', 'navigation_failed']
const SIGNAL_STATES = ['not_waiting', 'waiting_for_redstone', 'block_signal', 'chain_signal']
const MAX_STATE_BYTES = 4 * 1024 * 1024
const MAX_ENTRIES = 512
const int = r => r.take(4).readInt32BE()
const varInt = r => r.count(0x7fffffff)
const finite = n => {
  if (!Number.isFinite(n)) throw new Error('Non-finite Create logistics scalar')
  return n
}
const float = r => finite(r.take(4).readFloatBE())
const double = r => finite(r.take(8).readDoubleBE())

function signedVarInt (r) {
  let n = 0
  for (let i = 0; i < 5; i++) {
    const b = r.byte()
    if (i === 4 && b > 15) throw new Error('Invalid Create logistics signed VarInt')
    n += (b & 127) * 2 ** (7 * i)
    if (!(b & 128)) {
      if (i && !b) throw new Error('Noncanonical Create logistics signed VarInt')
      return n | 0
    }
  }
  throw new Error('Invalid Create logistics signed VarInt')
}

function utf (r) {
  const value = r.string(32767 * 3)
  if (value.length > 32767) throw new Error('Create logistics string exceeds Java UTF-16 limit')
  return value
}

function resource (r) {
  const raw = r.string(512)
  const value = raw.includes(':') ? raw : 'minecraft:' + raw
  if (!RESOURCE.test(value)) throw new Error('Invalid Create dimension resource')
  return value
}

function uuid (r) {
  const hex = r.take(16).toString('hex')
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20)
}

function blockPos (r) {
  const n = r.take(8).readBigUInt64BE()
  return { x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)), z: Number(BigInt.asIntN(26, n >> 12n)) }
}

function stack (r) {
  const result = readForgeSlot(r.buffer, r.pos)
  r.take(result.size)
  return result.value
}

function panel (r) {
  return { position: blockPos(r), slot: PANEL_SLOTS[r.count(PANEL_SLOTS.length - 1)] }
}

function debugSection (r, budget, depth = 0) {
  if (depth > 16 || --budget.nodes < 0) throw new Error('Oversized Create debug info tree')
  const name = utf(r)
  return { name, entries: r.list(r => {
    const section = r.bool()
    if (section) return debugSection(r, budget, depth + 1)
    if (--budget.nodes < 0) throw new Error('Oversized Create debug info tree')
    return { name: utf(r), value: utf(r) }
  }, 4096) }
}

function debugInfo (r) {
  const budget = { nodes: 8192 }
  return r.list(r => {
    if (!r.bool()) throw new Error('Expected Create debug info section')
    return debugSection(r, budget)
  }, 1024)
}

function trainMap (r) {
  const dimCount = int(r)
  if (dimCount < 0 || dimCount > 1024) throw new Error('Invalid Create train map dimension count')
  const dimensionPalette = Array.from({ length: dimCount }, () => resource(r))
  if (new Set(dimensionPalette).size !== dimCount) throw new Error('Duplicate Create train map dimension')
  const light = r.bool()
  const seen = new Set()
  const entries = r.list(r => {
    const id = uuid(r)
    if (seen.has(id)) throw new Error('Duplicate Create train map ID')
    seen.add(id)
    const positions = r.list(float, 24576)
    const dimensions = r.list(r => {
      const index = signedVarInt(r)
      if (index === -1) return null
      if (index < 0 || index >= dimCount) throw new Error('Invalid Create train map dimension index')
      return dimensionPalette[index]
    }, 8192)
    const trainState = TRAIN_STATES[r.count(TRAIN_STATES.length - 1)]
    const signalState = SIGNAL_STATES[r.count(SIGNAL_STATES.length - 1)]
    const entry = { id, positions, dimensions, trainState, signalState, fueled: r.bool(), backwards: r.bool(),
      targetStationDistance: signedVarInt(r) }
    if (!light) {
      entry.ownerName = utf(r)
      entry.targetStationName = utf(r)
      entry.waitingForTrain = r.bool() ? uuid(r) : null
    }
    return entry
  }, 4096)
  return { kind: 'train_map', light, dimensionPalette, entries }
}

function decodeCreateLogistics (payload) {
  const r = new Reader(payload)
  const id = r.byte()
  let event
  switch (id) {
    case 100: event = { kind: 'contraption_actor', entityId: int(r), enabled: r.bool(), filter: stack(r) }; break
    case 101: event = { kind: 'collider_lock', entityId: signedVarInt(r), offset: double(r), senderId: signedVarInt(r) }; break
    case 102: event = { kind: 'computer_attachment', position: blockPos(r), attached: r.bool() }; break
    case 103: event = { kind: 'server_debug', sections: debugInfo(r) }; break
    case 104: event = { kind: 'package_destroy', position: { x: double(r), y: double(r), z: double(r) }, package: stack(r) }; break
    case 105: event = { kind: 'stock_response', lastPacket: r.bool(), position: blockPos(r),
      items: r.list(r => ({ stack: stack(r), count: signedVarInt(r) }), 8192) }; break
    case 106: event = { kind: 'factory_panel_effect', from: panel(r), to: panel(r), success: r.bool() }; break
    case 107: event = { kind: 'wifi_effect', position: blockPos(r) }; break
    case 108: event = { kind: 'redstone_requester', position: blockPos(r), success: r.bool() }; break
    case 109: event = { kind: 'knockback', strength: float(r), yRot: float(r) }; break
    case 110: event = trainMap(r); break
    case 111: event = { kind: 'chain_conveyor_riders', riders: r.list(uuid, 8192) }; break
    case 112: event = { kind: 'shop_render_invalidation', position: blockPos(r) }; break
    default:
      if (id < 66) throw new Error('Unexpected serverbound-only Create message')
      throw new Error('Unsupported Create logistics discriminator ' + id)
  }
  r.finish()
  return event
}

function copy (value) {
  if (Buffer.isBuffer(value)) return Buffer.from(value)
  if (Array.isArray(value)) return value.map(copy)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]))
  return value
}

function createCreateLogisticsAdapter () {
  const entries = new Map()
  const attached = new WeakSet()
  let bytes = 0
  function remove (key) {
    const old = entries.get(key)
    if (old) {
      entries.delete(key)
      bytes -= old.size
    }
  }
  function resetLevel () { entries.clear(); bytes = 0 }
  function attach (client) {
    if (!client || typeof client.on !== 'function' || attached.has(client)) return
    attached.add(client)
    client.on('respawn', resetLevel)
    client.on('end', resetLevel)
    client.on('entity_destroy', ({ entityIds } = {}) => {
      if (!Array.isArray(entityIds) || entityIds.length > 16384) return
      const removed = new Set(entityIds)
      for (const [key, { event }] of entries) if (removed.has(event.entityId)) remove(key)
    })
  }
  function observe (payload, client, report = () => {}) {
    const event = decodeCreateLogistics(payload)
    attach(client)
    let secondary = event.entityId ?? null
    if (event.kind === 'computer_attachment' || event.kind === 'shop_render_invalidation' || event.kind === 'stock_response') {
      secondary = Object.values(event.position)
    }
    if (event.kind === 'collider_lock') secondary = [event.entityId, event.senderId]
    if (event.kind === 'train_map') secondary = event.light
    const key = JSON.stringify([event.kind, secondary])
    remove(key)
    // Debug command contents are not needed by a passive observer. The typed
    // decoder remains available for an explicitly authorized local diagnostic.
    const retained = event.kind === 'server_debug' ? { kind: event.kind, sectionCount: event.sections.length } : event
    entries.set(key, { event: retained, size: payload.length })
    bytes += payload.length
    while (entries.size > MAX_ENTRIES || bytes > MAX_STATE_BYTES) remove(entries.keys().next().value)
    report('create_logistics_observed', { kind: event.kind, count: event.riders?.length ?? event.entries?.length ?? event.items?.length ?? event.sections?.length })
    return copy(retained)
  }
  return Object.freeze({
    observe,
    resetLevel,
    state: () => ({ observed: [...entries.values()].map(({ event }) => copy(event)), retainedWireBytes: bytes })
  })
}

module.exports = { IMPLEMENTED, decodeCreateLogistics, createCreateLogisticsAdapter }
