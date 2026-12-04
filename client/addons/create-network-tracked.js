'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')
const { readTrackedCompound } = require('./create-network-tracked-nbt')

const IMPLEMENTED = Object.freeze([66, 68, 69, 70, 71, 72, 73, 74, 76, 77, 78, 79, 80, 81, 82, 83])
const DIRS = Object.freeze(['down', 'up', 'north', 'south', 'west', 'east'])
const AXES = Object.freeze(['x', 'y', 'z'])
const ROTATIONS = Object.freeze(['none', 'clockwise_90', 'clockwise_180', 'counterclockwise_90'])
const MIRRORS = Object.freeze(['none', 'left_right', 'front_back'])
const MAX_CONTRAPTIONS = 128
const MAX_TRACKED_BLOCKS = 1024

function finite (n) {
  if (!Number.isFinite(n)) throw new Error('Non-finite Create tracked value')
  return n
}
const i32 = r => r.take(4).readInt32BE()
const i16 = r => r.take(2).readInt16BE()
const f32 = r => finite(r.take(4).readFloatBE())
const f64 = r => finite(r.take(8).readDoubleBE())
const vec = (r, read) => Object.freeze({ x: read(r), y: read(r), z: read(r) })
const frozenList = x => Object.freeze(x)

function blockPos (r) {
  const packed = r.take(8).readBigUInt64BE()
  return Object.freeze({ x: Number(BigInt.asIntN(26, packed >> 38n)),
    y: Number(BigInt.asIntN(12, packed)), z: Number(BigInt.asIntN(26, packed >> 12n)) })
}

function bounded (value, limit) {
  if (!Number.isInteger(value) || value < 0 || value > limit) throw new Error('Invalid Create tracked list size')
  return value
}

function direction (r) {
  return DIRS[bounded(r.byte(), DIRS.length - 1)]
}

function optionalEnum (r, values) {
  // Native VarInt -1 marker (ff ff ff ff 0f); positive ordinals are a
  // single byte for each of these fixed-size enums.
  const first = r.byte()
  if (first === 255) {
    if (!r.take(4).equals(Buffer.of(255, 255, 255, 15))) throw new Error('Invalid Create structure sentinel')
    return null
  }
  return values[bounded(first, values.length - 1)]
}

function registryName (resolver, index, label) {
  const name = resolver?.(index)
  if (typeof name !== 'string' || !RESOURCE.test(name)) throw new Error('Unmapped Create ' + label + ': ' + index)
  return name
}

function structure (r) {
  return Object.freeze({ offset: blockPos(r), angle: i32(r), axis: optionalEnum(r, AXES),
    rotation: optionalEnum(r, ROTATIONS), mirror: optionalEnum(r, MIRRORS) })
}

function blockState (r, hasBlock) {
  const { value } = readTrackedCompound(r)
  const name = value.Name?.value
  if (value.Name?.type !== 8 || !RESOURCE.test(name) || typeof hasBlock !== 'function' || !hasBlock(name)) {
    throw new Error('Unmapped Create moved block state')
  }
  const properties = Object.create(null)
  for (const key of Object.keys(value)) {
    if (key !== 'Name' && key !== 'Properties') throw new Error('Unexpected Create block-state NBT field')
  }
  if (value.Properties) {
    if (value.Properties.type !== 10) throw new Error('Invalid Create moved block properties')
    for (const [key, tag] of Object.entries(value.Properties.value)) {
      if (!/^[a-z0-9_]+$/.test(key) || tag.type !== 8 || !/^[a-z0-9_.-]+$/.test(tag.value)) {
        throw new Error('Invalid Create moved block property')
      }
      properties[key] = tag.value
    }
  }
  return Object.freeze({ name, properties: Object.freeze(properties) })
}

function uuid (r) {
  const s = r.take(16).toString('hex')
  return s.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

function seats (r) {
  const seen = new Set()
  return frozenList(Array.from({ length: bounded(i16(r), 4096) }, () => {
    const passenger = uuid(r)
    if (seen.has(passenger)) throw new Error('Duplicate Create passenger mapping')
    seen.add(passenger)
    return Object.freeze({ passenger, seat: bounded(i16(r), 32767) })
  }))
}

function fluidStack (r, fluidName) {
  if (!r.bool()) return null
  if (r.resource() !== 'minecraft:fluid') throw new Error('Wrong registry in Create fluid splash')
  const fluidId = r.count(0x7fffffff)
  const fluid = registryName(fluidName, fluidId, 'fluid')
  const amount = r.count(0x7fffffff)
  if (amount === 0 || fluid === 'minecraft:empty') throw new Error('Invalid present Create splash fluid')
  return Object.freeze({ fluidId, fluid, amount, nbt: readTrackedCompound(r, true) })
}

function itemStack (r, itemName) {
  const { value, size } = readForgeSlot(r.buffer, r.pos)
  r.take(size)
  if (!value) return null
  const item = registryName(itemName, value.itemId, 'item')
  if (item === 'minecraft:air') throw new Error('Invalid present Create item')
  return Object.freeze({ itemId: value.itemId, item, count: value.count, nbtBytes: value.nbt?.length ?? 0 })
}

function exactKeys (value, expected) {
  if (Object.keys(value).some(key => !expected.includes(key))) throw new Error('Unexpected Create mounted-storage field')
}
function required (value, name, type) {
  if (value[name]?.type !== type) throw new Error('Invalid Create mounted-storage field: ' + name)
  return value[name].value
}
function namedStorageRef (value, name, check, label) {
  const ref = required(value, name, 8)
  if (!RESOURCE.test(ref) || typeof check !== 'function' || !check(ref)) {
    throw new Error('Unmapped Create mounted-storage ' + label)
  }
  return ref
}
function storageRecord (r, group, hasItem, hasFluid, budget) {
  const value = readTrackedCompound(r, false, budget).value
  const type = required(value, 'type', 8)
  if (group === 'item' && type === 'create:depot') {
    // Depot maps the ItemStack Codec with xmap, so DFU's KeyDispatchCodec
    // puts the item record under the separate value key.
    exactKeys(value, ['type', 'value'])
    const item = required(value, 'value', 10)
    exactKeys(item, ['id', 'Count', 'tag'])
    const id = namedStorageRef(item, 'id', hasItem, 'item')
    const count = bounded(required(item, 'Count', 3), 0x7fffffff)
    if (item.tag && item.tag.type !== 10) throw new Error('Invalid Create mounted item tag')
    return Object.freeze({ type, item: id, count, hasTag: Boolean(item.tag) })
  }
  if (group === 'fluid' && (type === 'create:fluid_tank' || type === 'railways:fuel_tank')) {
    exactKeys(value, ['type', 'capacity', 'fluid'])
    const capacity = bounded(required(value, 'capacity', 3), 0x7fffffff)
    const fluid = required(value, 'fluid', 10)
    exactKeys(fluid, ['FluidName', 'Amount', 'Tag'])
    const name = namedStorageRef(fluid, 'FluidName', hasFluid, 'fluid')
    const amount = bounded(required(fluid, 'Amount', 3), 0x7fffffff)
    if (fluid.Tag && fluid.Tag.type !== 10) throw new Error('Invalid Create mounted fluid tag')
    return Object.freeze({ type, capacity, fluid: name, amount, hasTag: Boolean(fluid.Tag) })
  }
  throw new Error('Unsupported Create mounted-storage codec: ' + type)
}
function storageMap (r, group, hasItem, hasFluid, budget) {
  const positions = new Set()
  return frozenList(r.list(() => {
    const localPos = blockPos(r)
    const key = keyForPos(localPos)
    if (positions.has(key)) throw new Error('Duplicate Create mounted-storage location')
    positions.add(key)
    return Object.freeze({ localPos, storage: storageRecord(r, group, hasItem, hasFluid, budget) })
  }, MAX_TRACKED_BLOCKS))
}
const keyForPos = ({ x, y, z }) => `${x},${y},${z}`

function gadget (r) {
  return { hand: r.bool() ? 'main' : 'off', self: r.bool(), location: vec(r, f64) }
}

function decodeCreateTracked (packet, { hasBlock, fluidName, itemName, hasItem, hasFluid } = {}) {
  const r = new Reader(packet)
  const id = r.byte()
  let event
  switch (id) {
    case 66: {
      const mirror = blockPos(r)
      event = { kind: 'symmetry_effect', mirror,
        positions: frozenList(Array.from({ length: bounded(i32(r), 8192) }, () => blockPos(r))) }
      break
    }
    case 68: event = { kind: 'zapper_beam', ...gadget(r), target: vec(r, f64) }; break
    case 69: event = { kind: 'contraption_stall', entityId: i32(r), position: vec(r, f64), angle: f32(r) }; break
    case 70: event = { kind: 'contraption_disassembly', entityId: i32(r), transform: structure(r) }; break
    case 71: event = { kind: 'contraption_block_changed', entityId: i32(r), localPos: blockPos(r), state: blockState(r, hasBlock) }; break
    case 72: event = { kind: 'glue_effect', pos: blockPos(r), direction: direction(r), fullBlock: r.bool() }; break
    case 73: event = { kind: 'seat_mapping', entityId: i32(r), dismountedId: i32(r), seats: seats(r) }; break
    case 74: event = { kind: 'limb_swing', entityId: i32(r), position: vec(r, f64), swing: f32(r) }; break
    case 76: event = { kind: 'fluid_splash', pos: blockPos(r), fluid: fluidStack(r, fluidName) }; break
    case 77: {
      const entityId = r.count(0x7fffffff)
      const budget = { nodes: 20000 }
      const items = storageMap(r, 'item', hasItem, hasFluid, budget)
      const fluids = storageMap(r, 'fluid', hasItem, hasFluid, budget)
      event = { kind: 'mounted_storage', entityId, items, fluids }
      break
    }
    case 78: event = { kind: 'gantry_update', entityId: i32(r), coordinate: f32(r), motion: f32(r), sequenceLimit: f32(r) }; break
    case 79: event = { kind: 'highlight', pos: blockPos(r) }; break
    case 80: {
      const pos = blockPos(r)
      event = { kind: 'tunnel_flap', pos, flaps: frozenList(Array.from({ length: bounded(r.byte(), 127) },
        () => Object.freeze({ direction: direction(r), inwards: r.bool() }))) }
      break
    }
    case 81: event = { kind: 'funnel_flap', pos: blockPos(r), inwards: r.bool() }; break
    case 82: event = { kind: 'potato_cannon_effect', ...gadget(r), pitch: f32(r), motion: vec(r, f32), item: itemStack(r, itemName) }; break
    case 83: event = { kind: 'soul_pulse', pos: blockPos(r), distance: bounded(i32(r), 0x7fffffff), canOverlap: r.bool() }; break
    default: throw new Error('Unsupported Create tracked message: ' + id)
  }
  r.finish()
  return Object.freeze({ id, ...event })
}

function keepBounded (map, key, value, limit) {
  map.delete(key)
  map.set(key, value)
  if (map.size > limit) map.delete(map.keys().next().value)
}

function createTrackedCreateObserver (options) {
  const contraptions = new Map()
  const latest = new Map()
  let updates = 0
  function observe (data, report = () => {}) {
    const event = decodeCreateTracked(data, options)
    const { kind, entityId } = event
    if (kind === 'contraption_disassembly') {
      contraptions.delete(entityId)
    } else if (['contraption_stall', 'seat_mapping', 'contraption_block_changed', 'gantry_update', 'mounted_storage'].includes(kind)) {
      const state = contraptions.get(entityId) ?? { blocks: new Map(), itemStorage: new Map(), fluidStorage: new Map() }
      if (kind === 'contraption_block_changed') {
        keepBounded(state.blocks, keyForPos(event.localPos), event.state, MAX_TRACKED_BLOCKS)
      } else if (kind === 'mounted_storage') {
        for (const row of event.items) keepBounded(state.itemStorage, keyForPos(row.localPos), row.storage, MAX_TRACKED_BLOCKS)
        for (const row of event.fluids) keepBounded(state.fluidStorage, keyForPos(row.localPos), row.storage, MAX_TRACKED_BLOCKS)
      } else state[kind] = event
      keepBounded(contraptions, entityId, state, MAX_CONTRAPTIONS)
    }
    latest.set(kind, event)
    updates++
    report('create_tracked_observed', { id: event.id, kind, updates })
    return event
  }
  return { observe, clear: () => { contraptions.clear(); latest.clear() },
    forgetEntity: id => contraptions.delete(id),
    state: () => ({ updates, latest: new Map(latest),
      contraptions: new Map([...contraptions].map(([id, cur]) => [id, { ...cur, blocks: new Map(cur.blocks), itemStorage: new Map(cur.itemStorage), fluidStorage: new Map(cur.fluidStorage) }])) }) }
}

module.exports = { IMPLEMENTED, decodeCreateTracked, createTrackedCreateObserver }
