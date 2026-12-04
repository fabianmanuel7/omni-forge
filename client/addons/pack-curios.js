'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')
const { parseUncompressed } = require('prismarine-nbt')

const MOD_ID = 'curios'
const MOD_VERSION = '5.14.1+1.20.1'
const MOD_SHA256 = '1e817919a35b37cf30524aaec73f0ca5130452f23f168f844854df282eb8e51f'
const CHANNEL = 'curios:main'
const VERSION = '1'
const MAX_ROWS = 1024
const MAX_OBSERVATIONS = 512
const MAX_RETAINED_BYTES = 2 * 1024 * 1024
const int = r => r.take(4).readInt32BE()

function entityId (r) {
  const id = int(r)
  if (id < 0) throw new Error('Invalid Curios entity ID')
  return id
}

function slotIdentifier (r) {
  const value = r.string(512)
  if (!value.length) throw new Error('Empty Curios slot identifier')
  return value
}

function slotAddress (r) {
  const result = { entityId: entityId(r), slotType: slotIdentifier(r), slotIndex: int(r) }
  if (result.slotIndex < 0) throw new Error('Invalid Curios slot index')
  return result
}

function readStack (r) {
  const { size, value } = readForgeSlot(r.buffer, r.pos)
  r.take(size)
  return value
}

// Byte-validate Minecraft 1.20.1's named compound NBT (or null's END).
// Preserve the original bytes for mod-owned structures; they are observations,
// not simulated Curios handlers. Never allocate based on a wire array length.
function networkNbt (r, budget) {
  const start = r.pos
  const type = r.byte()
  if (type === 0) return null
  if (type !== 10) throw new Error('Expected Curios compound network NBT')
  const utf = () => { r.take(r.take(2).readUInt16BE()) }
  const count = (maximum) => {
    const n = int(r)
    if (n < 0 || n > maximum) throw new Error('Invalid Curios NBT count')
    return n
  }
  function visit (type, depth) {
    if (--budget.nodes < 0 || depth > 32) throw new Error('Oversized Curios NBT tree')
    switch (type) {
      case 1: r.take(1); break
      case 2: r.take(2); break
      case 3: case 5: r.take(4); break
      case 4: case 6: r.take(8); break
      case 7: r.take(count(1024 * 1024)); break
      case 8: utf(); break
      case 9: {
        const subtype = r.byte()
        const n = count(32768)
        if (subtype > 12 || (!subtype && n)) throw new Error('Invalid Curios NBT list type')
        for (let i = 0; i < n; i++) visit(subtype, depth + 1)
        break
      }
      case 10: {
        let subtype
        while ((subtype = r.byte()) !== 0) {
          utf()
          visit(subtype, depth + 1)
        }
        break
      }
      case 11: r.take(4 * count(262144)); break
      case 12: r.take(8 * count(131072)); break
      default: throw new Error('Invalid Curios NBT tag type')
    }
  }
  utf()
  visit(10, 0)
  return Buffer.from(r.buffer.subarray(start, r.pos))
}

function readRows (r, read) {
  const count = int(r)
  if (count < 0 || count > MAX_ROWS) throw new Error('Invalid Curios row count')
  const rows = new Map()
  for (let i = 0; i < count; i++) {
    const slotType = slotIdentifier(r)
    if (rows.has(slotType)) throw new Error('Duplicate Curios slot identifier')
    rows.set(slotType, { slotType, ...read() })
  }
  return [...rows.values()]
}

function registryData (nbt) {
  if (nbt === null) return { slotCount: 0, entityCount: 0 }
  const root = parseUncompressed(nbt, 'big')
  const compounds = (tag) => {
    if (tag?.type !== 'list') return 0
    return tag.value?.type === 'compound' ? tag.value.value.length : 0
  }
  return { slotCount: Object.hasOwn(root.value, 'SlotData') ? compounds(root.value.SlotData) : 0,
    entityCount: Object.hasOwn(root.value, 'EntityData') ? compounds(root.value.EntityData) : 0 }
}

function decodeCuriosClientbound (packet) {
  const r = new Reader(packet)
  const id = r.byte()
  const budget = { nodes: 32768 }
  let event
  switch (id) {
    case 7: {
      const address = slotAddress(r)
      const stack = readStack(r)
      const handlerType = ['equipment', 'cosmetic'][int(r)]
      if (!handlerType) throw new Error('Invalid Curios stack handler type')
      event = { kind: 'stack', ...address, stack, handlerType, curioNbt: networkNbt(r, budget) }
      break
    }
    case 8: event = { kind: 'scroll', windowId: int(r), index: int(r) }; break
    case 9: case 14:
      event = { kind: id === 9 ? 'curios_snapshot' : 'modifiers', entityId: entityId(r),
        slots: readRows(r, () => ({ nbt: networkNbt(r, budget) })) }
      break
    case 10: event = { kind: 'break', ...slotAddress(r) }; break
    case 11: event = { kind: 'grabbed_item', stack: readStack(r) }; break
    case 12:
      event = { kind: 'icons', icons: readRows(r, () => {
        const value = r.string(512)
        const icon = value.includes(':') ? value : 'minecraft:' + value
        if (!RESOURCE.test(icon)) throw new Error('Invalid Curios icon resource')
        return { icon }
      }) }
      break
    case 13: event = { kind: 'render', ...slotAddress(r), visible: r.bool() }; break
    case 15: {
      const nbt = networkNbt(r, budget)
      event = { kind: 'definition_data', ...registryData(nbt), nbt }
      break
    }
    case 16: event = { kind: 'page', windowId: int(r), page: int(r) }; break
    case 17: event = { kind: 'quick_move', windowId: int(r), moveIndex: int(r) }; break
    default:
      if (id < 7) throw new Error('Unexpected serverbound-only Curios message')
      throw new Error('Unknown Curios message discriminator ' + id)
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

function createCuriosAdapter () {
  const observed = new Map()
  const attached = new WeakSet()
  let bytes = 0
  let evictions = 0
  let lastKey = null
  const deleteObservation = (key) => {
    const previous = observed.get(key)
    if (previous) {
      bytes -= previous.size
      observed.delete(key)
    }
    if (key === lastKey) lastKey = null
  }
  function forget (predicate) {
    for (const [key, { event }] of observed) if (predicate(event)) deleteObservation(key)
  }
  function resetLevel () {
    forget(({ kind }) => kind !== 'icons' && kind !== 'definition_data')
  }
  function resetSession () {
    forget(() => true)
    evictions = 0
  }
  function attach (client) {
    if (!client || typeof client.on !== 'function' || attached.has(client)) return
    attached.add(client)
    client.on('respawn', resetLevel)
    client.on('end', resetSession)
    client.on('entity_destroy', ({ entityIds } = {}) => {
      if (!Array.isArray(entityIds) || entityIds.length > 16384) return
      const ids = new Set(entityIds)
      forget(event => ids.has(event.entityId))
    })
    client.on('close_window', ({ windowId } = {}) => {
      if (Number.isInteger(windowId)) forget(event => event.windowId === windowId || event.kind === 'grabbed_item')
    })
  }
  const handler = Object.freeze({
    version: VERSION,
    play (packet, client, report = () => {}) {
      const event = decodeCuriosClientbound(packet)
      attach(client)
      // A newly synced full entity snapshot supersedes prior slot and modifier
      // observations for that entity. Do not apply capabilities or menu actions.
      if (event.kind === 'curios_snapshot') forget(previous => previous.entityId === event.entityId)
      const key = JSON.stringify([event.kind, event.entityId, event.slotType, event.slotIndex, event.handlerType, event.windowId])
      deleteObservation(key)
      observed.set(key, { event, size: packet.length })
      bytes += packet.length
      lastKey = key
      while (observed.size > MAX_OBSERVATIONS || bytes > MAX_RETAINED_BYTES) {
        deleteObservation(observed.keys().next().value)
        evictions++
      }
      report('curios_observed', { kind: event.kind, entityId: event.entityId, windowId: event.windowId,
        entryCount: event.slots?.length ?? event.icons?.length, slotCount: event.slotCount, entityCount: event.entityCount })
    }
  })
  return Object.freeze({
    handler,
    resetLevel,
    resetSession,
    state () {
      return { last: copy(observed.get(lastKey)?.event ?? null), observed: [...observed.values()].map(({ event }) => copy(event)),
        retainedWireBytes: bytes, evictions }
    }
  })
}

module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, CHANNEL, VERSION, decodeCuriosClientbound, createCuriosAdapter }
