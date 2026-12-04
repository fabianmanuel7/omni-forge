'use strict'

// Experimental receive codec for one audited build. Import explicitly for
// local validation; this module does not register a network capability.
const { Reader } = require('../codecs')
const mc = require('minecraft-protocol')

const CHANNEL = 'tetra:main'
const CHANNEL_VERSION = '1'
const MODS = Object.freeze({
  tetra: Object.freeze({ version: '6.17.0', sha256: '261ea9e0a09b314f8db58d02e75a9f543238f2e3dfe950f605e592686f631e6f' }),
  mutil: Object.freeze({ version: '6.3.0', sha256: 'a027af93336e820e95072f3d9d913497e3883f7fa487f1381e42023fcd2ec3c8' })
})
const CLIENTBOUND = Object.freeze({ PISTON: 1, HONE: 7, SETTLE: 8, DATA: 9, MOTION: 14, REVENGE_ADD: 15, REVENGE_REMOVE: 16 })
const SERVERBOUND = new Set([0, 2, 3, 4, 5, 6, 10, 11, 12, 13, 17, 18, 19, 21, 22, 23, 24])
const DIRECTORIES = new Set([
  'tiers', 'tweaks', 'materials', 'improvements', 'modules', 'repairs', 'enchantments',
  'synergies', 'replacements', 'schematics', 'crafting_effects', 'actions', 'unlocks',
  'archetypes', 'item_effects', 'modifier_effects'
])
const MAX_ENTRIES = 8192
const MAX_JSON_CHARS = 32767
const MAX_STATE_BYTES = 16 * 1024 * 1024
const MAX_TELEMETRY_PER_KIND = 512
let slotProtocol

function freezeTree (value) {
  // Limit traversal, with no recursion through server-provided data. The
  // private store never exposes a mutable JSON or NBT object.
  const stack = [value]
  let seen = 0
  while (stack.length) {
    const element = stack.pop()
    if (element === null || typeof element !== 'object' || Object.isFrozen(element)) continue
    if (++seen > 100000) throw new Error('Tetra data tree exceeds complexity budget')
    for (const child of Object.values(element)) {
      if (typeof child === 'number' && !Number.isFinite(child)) throw new Error('Tetra data contains an invalid number')
      if (child !== null && typeof child === 'object') stack.push(child)
    }
    Object.freeze(element)
  }
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Tetra data contains an invalid number')
  return value
}

function readSlot (r) {
  // MC 1.20.1 FriendlyByteBuf.readItem matches its Play slot wire codec.
  // Keep the server-mapped item ID, not an assumed vanilla item name.
  if (r.buffer[r.pos] !== 0 && r.buffer[r.pos] !== 1) throw new Error('Invalid Tetra item-stack presence')
  slotProtocol ??= mc.createDeserializer({ state: 'play', isServer: false, version: '1.20.1' }).proto
  const { value, size } = slotProtocol.read(r.buffer, r.pos, 'slot')
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('Invalid Tetra item-stack length')
  r.take(size)
  if (!value.present) return null
  if (!Number.isInteger(value.itemId) || value.itemId < 0 || !Number.isInteger(value.itemCount) || value.itemCount < 1) {
    throw new Error('Invalid Tetra item stack ID or count')
  }
  return freezeTree({ wireItemId: value.itemId, count: value.itemCount, nbt: value.nbtData ?? null })
}

function readData (r) {
  const directory = r.string(128)
  if (!DIRECTORIES.has(directory)) throw new Error('Unsupported Tetra data directory: ' + directory)
  const count = r.take(4).readInt32BE(0)
  if (count < 0 || count > MAX_ENTRIES) throw new Error('Invalid Tetra data entry count')
  const entries = new Map()
  for (let i = 0; i < count; i++) {
    const key = r.resource()
    if (entries.has(key)) throw new Error('Duplicate Tetra data entry: ' + key)
    const raw = r.string(MAX_JSON_CHARS * 3)
    if (raw.length > MAX_JSON_CHARS) throw new Error('Tetra data value exceeds Java UTF-16 bound')
    let json
    try { json = JSON.parse(raw) } catch { throw new Error('Malformed Tetra JSON at ' + key) }
    entries.set(key, freezeTree(json))
  }
  return { kind: 'data', directory, entries }
}

function decodeTetraClientbound (packet) {
  const r = new Reader(packet)
  // Forge IndexedMessageCodec masks the discriminator to an unsigned byte.
  // Registration order is the exact runtime list, not a single setup method.
  const id = r.byte()
  let result
  switch (id) {
    case CLIENTBOUND.PISTON: {
      const x = r.take(4).readInt32BE(0)
      const y = r.take(4).readInt32BE(0)
      const z = r.take(4).readInt32BE(0)
      result = { kind: 'piston_end_time', x, y, z, time: r.take(8).readBigInt64BE(0) }
      break
    }
    case CLIENTBOUND.HONE:
      result = { kind: 'hone_toast', stack: readSlot(r) }
      break
    case CLIENTBOUND.SETTLE:
      result = { kind: 'settle_toast', stack: readSlot(r), slot: r.string(4096) }
      break
    case CLIENTBOUND.DATA:
      result = readData(r)
      break
    case CLIENTBOUND.MOTION: {
      const entityId = r.count(0x7fffffff)
      const velocity = [0, 1, 2].map(() => r.take(4).readFloatBE(0))
      if (velocity.some(value => !Number.isFinite(value))) throw new Error('Invalid Tetra projectile motion')
      result = { kind: 'projectile_motion', entityId, velocity: Object.freeze(velocity) }
      break
    }
    case CLIENTBOUND.REVENGE_ADD:
    case CLIENTBOUND.REVENGE_REMOVE:
      result = { kind: id === CLIENTBOUND.REVENGE_ADD ? 'revenge_add' : 'revenge_remove', entityId: r.count(0x7fffffff) }
      break
    case 20:
      throw new Error('Tetra particle payload requires validated active particle registry and its type-specific codec')
    default:
      if (SERVERBOUND.has(id)) throw new Error('Tetra packet ' + id + ' is serverbound-only in this implementation')
      throw new Error('Unimplemented Tetra packet ID ' + id)
  }
  r.finish()
  return Object.freeze(result)
}

function boundedSet (map, key, value) {
  map.delete(key)
  map.set(key, value)
  if (map.size > MAX_TELEMETRY_PER_KIND) map.delete(map.keys().next().value)
}

function createTetraReceiveAdapter () {
  const stores = new Map()
  const projectiles = new Map()
  const pistonTimes = new Map()
  const revenge = new Map()
  let lastToast = null
  let totalWireBytes = 0
  let dataSnapshots = 0
  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (packet, _client, report = () => {}) {
      const update = decodeTetraClientbound(packet)
      if (update.kind === 'data') {
        // DataStore.loadFromPacket replaces the named map. It does not merge
        // old resources on a reload. Preserve last valid state on rejection.
        const bytes = totalWireBytes - (stores.get(update.directory)?.wireBytes ?? 0) + packet.length
        if (bytes > MAX_STATE_BYTES) throw new Error('Tetra cached data exceeds receive budget')
        stores.set(update.directory, { entries: update.entries, wireBytes: packet.length })
        totalWireBytes = bytes
        dataSnapshots++
        report('tetra_data_synced', { directory: update.directory, entries: update.entries.size })
      } else if (update.kind === 'projectile_motion') {
        boundedSet(projectiles, update.entityId, update.velocity)
        report('tetra_projectile_motion_observed', { entityId: update.entityId })
      } else if (update.kind === 'piston_end_time') {
        boundedSet(pistonTimes, [update.x, update.y, update.z].join(','), update.time)
        report('tetra_piston_update_observed', { x: update.x, y: update.y, z: update.z })
      } else if (update.kind === 'revenge_add') {
        boundedSet(revenge, update.entityId, true)
        report('tetra_revenge_add_observed', { entityId: update.entityId })
      } else if (update.kind === 'revenge_remove') {
        revenge.delete(update.entityId)
        report('tetra_revenge_remove_observed', { entityId: update.entityId })
      } else {
        // A headless client retains the notification faithfully but does not
        // create GUI toasts or attempt a packet in the opposite direction.
        lastToast = update
        report('tetra_toast_observed', { kind: update.kind })
      }
    }
  })
  return Object.freeze({
    handler,
    data: directory => new Map(stores.get(directory)?.entries),
    state: () => Object.freeze({
      dataSnapshots, totalWireBytes, directories: [...stores.keys()], revengeTargets: [...revenge.keys()],
      projectiles: new Map(projectiles), pistonTimes: new Map(pistonTimes), lastToast
    })
  })
}

module.exports = { CHANNEL, CHANNEL_VERSION, MODS, CLIENTBOUND, decodeTetraClientbound, createTetraReceiveAdapter }
