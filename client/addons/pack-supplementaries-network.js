'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const CHANNEL = 'supplementaries:channel'
// Exact observed Forge inventory and Moonlight's eager channel registration.
const VERSION = '0'
const MODS = Object.freeze({
  supplementaries: Object.freeze({ version: '3.1.43', sha256: '6132fc23a2fe1da0ca57439b35526ee9a1a8d898397ff8e61b2d08fb951cdf6a' }),
  moonlight: Object.freeze({ version: '2.16.34', sha256: '007c05ae799417ca7aa26669c5d97be9dface5b6fc27aca4ca8031cafe4ddd6e' })
})
const DIRECTIONS = ['down', 'up', 'north', 'south', 'west', 'east']
const SPEAKER_MODES = ['chat', 'status_message', 'title', 'narrator']
const PARTICLES = ['bubble_blow', 'bubble_clean', 'bubble_clean_entity', 'bubble_eat', 'dispenser_minecart',
  'flint_block_ignite', 'wax_on', 'glow_on', 'confetti', 'confetti_explosion', 'feather', 'wrench_rotation', 'pearl_teleport']
const EXPLOSIONS = ['bomb', 'cannonball', 'gunpowder']
const SESSION_DATA = new Set(['globe', 'login_names', 'songs', 'hourglass_data', 'captured_mobs', 'ambient_light'])
const int = r => r.take(4).readInt32BE()
const finite = (value) => {
  if (!Number.isFinite(value)) throw new Error('Non-finite Supplementaries scalar')
  return value
}
const vector = r => ({ x: finite(r.take(8).readDoubleBE()), y: finite(r.take(8).readDoubleBE()), z: finite(r.take(8).readDoubleBE()) })
const variable = r => r.count(0x7fffffff)

function signed (r) {
  let value = 0
  for (let i = 0; i < 5; i++) {
    const b = r.byte()
    if (i === 4 && b > 15) throw new Error('Invalid Supplementaries signed VarInt')
    value += (b & 127) * 2 ** (7 * i)
    if (!(b & 128)) {
      if (i && b === 0) throw new Error('Noncanonical Supplementaries signed VarInt')
      return value | 0
    }
  }
  throw new Error('Invalid Supplementaries signed VarInt')
}

function resource (r) {
  const raw = r.string(512)
  const name = raw.includes(':') ? raw : 'minecraft:' + raw
  if (!RESOURCE.test(name)) throw new Error('Invalid Supplementaries resource location')
  return name
}

function utf (r, max = 32767) {
  const value = r.string(max * 3)
  if (value.length > max) throw new Error('Supplementaries string exceeds Java UTF-16 limit')
  return value
}

function ordinal (r, values, rawByte = false) {
  const id = rawByte ? r.byte() : r.count(values.length - 1)
  if (id >= values.length) throw new Error('Invalid Supplementaries enum')
  return values[id]
}

function blockPos (r) {
  const n = r.take(8).readBigUInt64BE()
  return { x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)), z: Number(BigInt.asIntN(26, n >> 12n)) }
}

function uuid (r) {
  const hex = r.take(16).toString('hex')
  return hex.slice(0, 8) + '-' + hex.slice(8, 12) + '-' + hex.slice(12, 16) + '-' + hex.slice(16, 20) + '-' + hex.slice(20)
}

function boundedObject (value) {
  const pending = [[value, 0]]
  let count = 0
  while (pending.length) {
    const [node, depth] = pending.pop()
    if (++count > 32768 || depth > 32) throw new Error('Oversized Supplementaries text component')
    if (typeof node === 'number' && !Number.isFinite(node)) throw new Error('Non-finite Supplementaries text component')
    if (node && typeof node === 'object') {
      for (const value of Object.values(node)) pending.push([value, depth + 1])
    }
  }
  return value
}

function component (r) {
  const encoded = utf(r, 262144)
  let value
  try { value = JSON.parse(encoded) } catch { throw new Error('Malformed Supplementaries text component') }
  if (value === null || !['object', 'string'].includes(typeof value)) throw new Error('Invalid Supplementaries text component')
  return boundedObject(value)
}

// Bound and copy named network NBT, preserving the mod's original typed document
// without instantiating models, sounds, or mod-only data codecs in the client.
function nbt (r, budget) {
  const start = r.pos
  if (r.byte() !== 10) throw new Error('Expected Supplementaries compound NBT')
  const text = () => r.take(r.take(2).readUInt16BE())
  const size = (maximum) => {
    const count = int(r)
    if (count < 0 || count > maximum) throw new Error('Invalid Supplementaries NBT length')
    return count
  }
  function visit (tag, depth) {
    if (--budget.nodes < 0 || depth > 32) throw new Error('Oversized Supplementaries NBT tree')
    switch (tag) {
      case 1: r.take(1); break
      case 2: r.take(2); break
      case 3: case 5: r.take(4); break
      case 4: case 6: r.take(8); break
      case 7: r.take(size(1024 * 1024)); break
      case 8: text(); break
      case 9: {
        const type = r.byte()
        const count = size(32768)
        if (type > 12 || (!type && count)) throw new Error('Invalid Supplementaries NBT list')
        for (let i = 0; i < count; i++) visit(type, depth + 1)
        break
      }
      case 10: {
        let child
        while ((child = r.byte()) !== 0) {
          text()
          visit(child, depth + 1)
        }
        break
      }
      case 11: r.take(4 * size(262144)); break
      case 12: r.take(8 * size(131072)); break
      default: throw new Error('Invalid Supplementaries NBT tag')
    }
  }
  text()
  visit(10, 0)
  return Buffer.from(r.buffer.subarray(start, r.pos))
}

function nbtRows (r, budget) {
  const count = int(r)
  if (count < 0 || count > 4096) throw new Error('Invalid Supplementaries NBT row count')
  return Array.from({ length: count }, () => nbt(r, budget))
}

function stack (r) {
  const result = readForgeSlot(r.buffer, r.pos)
  r.take(result.size)
  return result.value
}

function rows (r, key, value, limit) {
  const seen = new Set()
  return r.list(r => {
    const id = key(r)
    if (seen.has(id)) throw new Error('Duplicate Supplementaries map key')
    seen.add(id)
    return [id, value(r)]
  }, limit)
}

function trade (r) {
  return { costA: stack(r), result: stack(r), costB: stack(r), disabled: r.bool(),
    uses: int(r), maxUses: int(r), xp: int(r), specialPrice: int(r), priceMultiplier: finite(r.take(4).readFloatBE()), demand: int(r) }
}

function decodeSupplementariesClientbound (packet) {
  const r = new Reader(packet)
  const discriminator = r.byte()
  const budget = { nodes: 32768 }
  let event
  switch (discriminator) {
    case 0: event = { kind: 'speaker', message: component(r), filtered: component(r), mode: ordinal(r, SPEAKER_MODES, true) }; break
    case 1: event = { kind: 'globe', nbt: nbt(r, budget) }; break
    case 2: event = { kind: 'login_names', usernames: rows(r, uuid, r => utf(r), 8192) }; break
    case 3: case 12: event = { kind: 'trades', containerId: variable(r), offers: r.list(trade, 1024), villagerLevel: variable(r),
      villagerXp: variable(r), showProgress: r.bool(), canRestock: r.bool() }; break
    case 4: event = { kind: 'knockback', entityId: int(r), vector: vector(r) }; break
    case 5: event = { kind: 'antique_ink', position: blockPos(r), enabled: r.bool() }; break
    case 6: event = { kind: 'songs', entries: nbtRows(r, budget) }; break
    case 7: event = { kind: 'sliding_block', position: blockPos(r), stateId: variable(r), movedStateId: variable(r), direction: ordinal(r, DIRECTIONS) }; break
    case 8: event = { kind: 'hourglass_data', entries: nbtRows(r, budget) }; break
    case 9: event = { kind: 'captured_mobs', entries: nbtRows(r, budget), fish: r.bool() ? nbt(r, budget) : null }; break
    case 10: event = { kind: 'selected_song', song: utf(r), id: uuid(r) }; break
    case 11: event = { kind: 'particle', type: ordinal(r, PARTICLES), extraData: r.bool() ? int(r) : null,
      position: r.bool() ? vector(r) : null, direction: r.bool() ? vector(r) : null }; break
    case 13: event = { kind: 'notes', entityId: variable(r), notes: r.list(signed, 16384) }; break
    case 14: event = { kind: 'open_config_ui' }; break
    case 15: event = { kind: 'ambient_light', levels: rows(r, resource, signed, 2048) }; break
    case 16: event = { kind: 'flute_parrots', entityId: variable(r), playing: r.bool() }; break
    case 17: {
      const position = vector(r)
      const power = finite(r.take(4).readFloatBE())
      const offsets = r.list(r => ({ x: r.take(1).readInt8(), y: r.take(1).readInt8(), z: r.take(1).readInt8() }), 32768)
      event = { kind: 'explosion_effect', position, power, offsets, knockback: r.bool() ? vector(r) : null,
        type: ordinal(r, EXPLOSIONS), sourceId: signed(r) }
      break
    }
    case 18: event = { kind: 'slimed', entityId: variable(r), duration: signed(r) }; break
    case 19: event = { kind: 'cannon_ui', position: blockPos(r) }; break
    case 31: event = { kind: 'quiver', entityId: variable(r), stack: stack(r) }; break
    case 32: event = { kind: 'party_creeper', entityId: variable(r), enabled: r.bool() }; break
    case 33: event = { kind: 'pickle_visual', enabled: r.bool(), jar: r.bool(), playerId: r.pos === r.buffer.length ? null : uuid(r) }; break
    default:
      if (discriminator >= 20 && discriminator <= 30) throw new Error('Unexpected serverbound-only Supplementaries packet')
      throw new Error('Unknown Supplementaries discriminator ' + discriminator)
  }
  r.finish()
  return event
}

function copy (value) {
  if (Buffer.isBuffer(value)) return Buffer.from(value)
  if (Array.isArray(value)) return value.map(copy)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copy(child)]))
  return value
}

function createSupplementariesNetworkAdapter () {
  const latest = new Map()
  const attached = new WeakSet()
  let bytes = 0
  const remove = (kind) => {
    const row = latest.get(kind)
    if (row) {
      bytes -= row.size
      latest.delete(kind)
    }
  }
  function resetLevel () {
    for (const kind of latest.keys()) if (!SESSION_DATA.has(kind)) remove(kind)
  }
  function resetSession () { latest.clear(); bytes = 0 }
  function attach (client) {
    if (!client || typeof client.on !== 'function' || attached.has(client)) return
    attached.add(client)
    client.on('respawn', resetLevel)
    client.on('end', resetSession)
  }
  const handler = Object.freeze({
    version: VERSION,
    play (payload, client, report = () => {}) {
      let event = decodeSupplementariesClientbound(payload)
      attach(client)
      // The UUID/usernames map is a cosmetic cache, not auth. Validate framing
      // without retaining or reporting player identities.
      if (event.kind === 'login_names') event = { kind: event.kind, entriesCount: event.usernames.length }
      remove(event.kind)
      latest.set(event.kind, { event, size: payload.length })
      bytes += payload.length
      while (bytes > 4 * 1024 * 1024) remove(latest.keys().next().value)
      report('supplementaries_observed', { kind: event.kind, entriesCount: event.entriesCount ?? event.entries?.length })
    }
  })
  return Object.freeze({
    handler,
    resetLevel,
    resetSession,
    state: () => ({ latest: Object.fromEntries([...latest].map(([kind, { event }]) => [kind, copy(event)])), retainedWireBytes: bytes })
  })
}

module.exports = { CHANNEL, VERSION, MODS, decodeSupplementariesClientbound, createSupplementariesNetworkAdapter }
