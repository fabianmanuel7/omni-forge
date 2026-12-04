'use strict'

const { Reader } = require('../codecs')
const { blockPos, finiteDouble, freezeRecord, i32, signedVarInt, uuid } = require('./create-rail-wire')

const CREATE_WORLD_IDS = Object.freeze([88, 89, 90, 91, 92, 93, 94, 96, 97, 98, 99])
const placement = new Map([[96, 'mechanical_arm'], [97, 'weighted_ejector'], [98, 'package_port']])

function text (r, limit) {
  const value = r.string(limit * 3)
  if (value.length > limit) throw new Error('Oversized Create world text')
  return value
}

function component (r) {
  const raw = text(r, 65536)
  let result
  try { result = JSON.parse(raw) } catch { throw new Error('Malformed Create train prompt component') }
  if (result === null || !['object', 'string'].includes(typeof result)) {
    throw new Error('Invalid Create train prompt component')
  }
  return result
}

function floors (r) {
  const entityId = i32(r)
  const count = i32(r)
  if (count < 0 || count > 1024) throw new Error('Invalid Create elevator floor count')
  return { entityId, floors: Array.from({ length: count }, () => ({
    y: i32(r), shortName: text(r, 1024), longName: text(r, 4096)
  })) }
}

function decodeCreateWorld (payload) {
  const r = new Reader(payload)
  const id = r.byte()
  let event
  switch (id) {
    case 88: event = { kind: 'block_entity_remove', position: blockPos(r) }; break
    case 89: event = { kind: 'train_edit_state', trainId: uuid(r), name: text(r, 256), icon: r.resource(), mapColor: signedVarInt(r) }; break
    case 90: event = { kind: 'controls_stop' }; break
    case 91: event = { kind: 'train_hud', trainId: uuid(r), throttle: r.bool() ? finiteDouble(r) : null,
      speed: finiteDouble(r), fuelTicks: i32(r) }; break
    case 92: event = { kind: 'train_honk', trainId: uuid(r), honk: r.bool() }; break
    case 93: event = { kind: 'train_prompt', component: component(r), shadow: r.bool(), displayTicks: 30 }; break
    case 94: event = { kind: 'contraption_relocation', entityId: i32(r) }; break
    case 96:
    case 97:
    case 98: event = { kind: 'placement_prompt', mechanism: placement.get(id), position: blockPos(r) }; break
    case 99: event = { kind: 'elevator_floors', ...floors(r) }; break
    default: throw new Error('Unsupported Create world packet discriminator')
  }
  r.finish()
  return freezeRecord({ id, ...event })
}

function createCreateWorldObserver () {
  const world = new Map()
  let bytes = 0
  function observe (payload) {
    const event = decodeCreateWorld(payload)
    let key = event.kind
    if (event.trainId) key += ':' + event.trainId
    if (event.entityId !== undefined) key += ':' + event.entityId
    if (event.mechanism) key += ':' + event.mechanism
    if (event.kind === 'block_entity_remove') {
      const { x, y, z } = event.position
      key += ':' + x + ',' + y + ',' + z
    }
    const old = world.get(key)
    if (old) { bytes -= old.bytes; world.delete(key) }
    world.set(key, { event, bytes: payload.length })
    bytes += payload.length
    while (world.size > 128 || bytes > 512 * 1024) {
      const first = world.keys().next().value
      bytes -= world.get(first).bytes
      world.delete(first)
    }
    return event
  }
  return Object.freeze({ observe, snapshot: () => Object.freeze([...world.values()].map(({ event }) => event)),
    reset: () => { world.clear(); bytes = 0 } })
}

module.exports = { CREATE_WORLD_IDS, decodeCreateWorld, createCreateWorldObserver }
