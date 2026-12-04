'use strict'

const { Reader, RESOURCE } = require('../codecs')
const mc = require('minecraft-protocol')

const MOD_ID = 'alexsmobs'
const MOD_VERSION = '1.22.9'
const MOD_SHA256 = '16bc5bcc19db9029c24f951346ec71098e6f5b0afef96e61894a2e9407aad37c'
const CHANNEL = 'alexsmobs:main_channel'
const VERSION = '1'
const PASSIVE_LIMIT = 512
const WIRE_BYTES_LIMIT = 2 * 1024 * 1024
const SERVER_ONLY = new Set([9, 10, 13, 14, 18])
let slotCodec

const int = r => r.take(4).readInt32BE(0)
const entityId = r => {
  const n = int(r)
  if (n < 0) throw new Error('Invalid Alex’s Mobs entity ID')
  return n
}
function finite (n, label) {
  if (!Number.isFinite(n)) throw new Error('Invalid Alex’s Mobs ' + label)
  return n
}
function resource (r, emptyOk = false) {
  const raw = r.string(512)
  if (!raw && emptyOk) return null
  const normalized = raw.includes(':') ? raw : 'minecraft:' + raw
  if (!RESOURCE.test(normalized)) throw new Error('Invalid Alex’s Mobs registry name')
  return normalized
}
function blockPos (r) {
  const v = r.take(8).readBigUInt64BE(0)
  return Object.freeze({
    x: Number(BigInt.asIntN(26, v >> 38n)),
    y: Number(BigInt.asIntN(12, v)),
    z: Number(BigInt.asIntN(26, v >> 12n))
  })
}
function freezeNBT (node) {
  const stack = [node]
  let seen = 0
  while (stack.length) {
    const n = stack.pop()
    if (n == null || typeof n !== 'object' || Object.isFrozen(n)) continue
    if (++seen > 50000) throw new Error('Complex Alex’s Mobs item NBT')
    for (const child of Object.values(n)) {
      if (child && typeof child === 'object') stack.push(child)
    }
    Object.freeze(n)
  }
  return node
}
function slot (r) {
  // The mod, and Citadel's helper for capsid/transmutation, both use the
  // pinned version's ordinary FriendlyByteBuf.readItem/writer.
  if (r.buffer[r.pos] !== 0 && r.buffer[r.pos] !== 1) throw new Error('Invalid Alex’s Mobs item presence')
  slotCodec ??= mc.createDeserializer({ state: 'play', isServer: false, version: '1.20.1' }).proto
  const { value, size } = slotCodec.read(r.buffer, r.pos, 'slot')
  if (!Number.isSafeInteger(size) || size < 1) throw new Error('Invalid Alex’s Mobs stack length')
  r.take(size)
  if (!value.present) return null
  if (!Number.isInteger(value.itemId) || value.itemId < 0 ||
      !Number.isInteger(value.itemCount) || value.itemCount < 1 || value.itemCount > 127) {
    throw new Error('Invalid Alex’s Mobs item stack')
  }
  return Object.freeze({ wireItemId: value.itemId, count: value.itemCount, nbt: freezeNBT(value.nbtData ?? null) })
}

const RIDING = Object.freeze({
  0: ['mosquito_family', 'mount'],
  1: ['mosquito_family', 'dismount'],
  3: ['crow', 'mount'],
  4: ['crow', 'dismount']
})
function decodeAlexsMobsClientbound (payload) {
  const r = new Reader(payload)
  // Forge SimpleChannel encodes these registered indices as unsigned bytes.
  const id = r.byte()
  let event
  if (Object.hasOwn(RIDING, id)) {
    const [family, action] = RIDING[id]
    event = { kind: 'ride', family, action, riderId: entityId(r), mountId: entityId(r) }
  } else switch (id) {
    case 2:
      event = { kind: 'multipart_hurt', partId: entityId(r), parentId: entityId(r),
        damage: finite(r.take(4).readFloatBE(0), 'hurt amount'), damageType: resource(r, true) }
      break
    case 5: {
      const id = entityId(r)
      const x = int(r)
      const z = int(r)
      event = { kind: 'mungus_biome_change', entityId: id, x, z, chunkX: Math.floor(x / 16),
        chunkZ: Math.floor(z / 16), biome: resource(r) }
      break
    }
    case 6: {
      const id = entityId(r)
      const slotId = int(r)
      if (slotId < 0 || slotId >= 9) throw new Error('Invalid Alex’s Mobs kangaroo inventory slot')
      event = { kind: 'kangaroo_inventory', entityId: id, slotId, stack: slot(r) }
      break
    }
    case 7:
      event = { kind: 'kangaroo_eat', entityId: entityId(r), stack: slot(r) }
      break
    case 8:
      event = { kind: 'capsid_stack', position: blockPos(r), stack: slot(r) }
      break
    case 11:
      event = { kind: 'entity_position', entityId: entityId(r),
        x: finite(r.take(8).readDoubleBE(0), 'position X'),
        y: finite(r.take(8).readDoubleBE(0), 'position Y'),
        z: finite(r.take(8).readDoubleBE(0), 'position Z') }
      break
    case 12:
      event = { kind: 'tarantula_hawk_sting', hawkId: entityId(r), spiderId: entityId(r) }
      break
    case 15:
      event = { kind: 'visual_flag', entityId: entityId(r), flag: int(r) }
      break
    case 16:
      event = { kind: 'pupfish_chunk', chunkX: int(r), chunkZ: int(r) }
      break
    case 17:
      event = { kind: 'transmutation_options', playerId: entityId(r), stacks: Object.freeze([slot(r), slot(r), slot(r)]) }
      break
    default:
      if (SERVER_ONLY.has(id)) throw new Error('Unexpected serverbound-only Alex’s Mobs message')
      throw new Error('Unimplemented Alex’s Mobs message ID ' + id)
  }
  r.finish()
  return Object.freeze(event)
}

function createAlexsMobsAdapter () {
  const observed = new Map()
  const attached = new WeakSet()
  let last = null
  let bytes = 0
  let evictions = 0
  function remove (key) {
    const previous = observed.get(key)
    if (previous) {
      bytes -= previous.size
      observed.delete(key)
    }
  }
  function remember (key, event, size) {
    remove(key)
    observed.set(key, { event, size })
    bytes += size
    while (observed.size > PASSIVE_LIMIT || bytes > WIRE_BYTES_LIMIT) {
      remove(observed.keys().next().value)
      evictions++
    }
  }
  function resetLevel () {
    observed.clear()
    last = null
    bytes = 0
  }
  function forgetEntities (ids) {
    const removed = new Set(ids)
    const includes = event => [
      event.entityId, event.playerId, event.riderId, event.mountId, event.partId, event.parentId, event.hawkId, event.spiderId
    ].some(id => id != null && removed.has(id))
    for (const [key, { event }] of observed) if (includes(event)) remove(key)
    if (last && includes(last)) last = null
  }
  function attach (client) {
    if (typeof client?.on !== 'function' || attached.has(client)) return
    attached.add(client)
    client.on('entity_destroy', ({ entityIds } = {}) => {
      if (Array.isArray(entityIds) && entityIds.length <= 16384) forgetEntities(entityIds)
    })
    client.on('respawn', resetLevel)
    client.on('end', resetLevel)
  }
  const handler = Object.freeze({
    version: VERSION,
    play (packet, client, report = () => {}) {
      const event = decodeAlexsMobsClientbound(packet)
      attach(client)
      last = event
      // Store protocol observations, not inferred world or gameplay effects.
      // In particular, don't execute actions, emit mount commands, or mutate
      // a biome/inventory on the actual server.
      switch (event.kind) {
        case 'ride': {
          const key = 'ride:' + event.riderId
          if (event.action === 'mount') remember(key, event, packet.length)
          else if (observed.get(key)?.event.mountId === event.mountId) remove(key)
          break
        }
        case 'mungus_biome_change':
          remember('biome:' + event.chunkX + ',' + event.chunkZ, event, packet.length)
          break
        case 'kangaroo_inventory':
          remember('kangaroo:' + event.entityId + ',' + event.slotId, event, packet.length)
          break
        case 'capsid_stack':
          remember('capsid:' + Object.values(event.position).join(','), event, packet.length)
          break
        case 'entity_position':
          remember('position:' + event.entityId, event, packet.length)
          break
        case 'pupfish_chunk':
          remember('pupfish', event, packet.length)
          break
        case 'transmutation_options':
          remember('transmutation:' + event.playerId, event, packet.length)
          break
      }
      // Avoid logging arbitrary item NBT. The private typed state retains it.
      const { stack, stacks, ...summary } = event
      if (stack !== undefined) summary.item = stack && { wireItemId: stack.wireItemId, count: stack.count }
      if (stacks) summary.items = stacks.map(v => v && { wireItemId: v.wireItemId, count: v.count })
      report('alexsmobs_observed', summary)
    }
  })
  return Object.freeze({
    handler,
    resetLevel,
    state: () => Object.freeze({ last, observed: Object.freeze([...observed.values()].map(({ event }) => event)),
      retainedWireBytes: bytes, evictions })
  })
}

module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, CHANNEL, VERSION, decodeAlexsMobsClientbound, createAlexsMobsAdapter }
