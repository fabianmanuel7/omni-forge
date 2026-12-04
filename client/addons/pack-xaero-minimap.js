'use strict'

const { Reader, RESOURCE } = require('../codecs')

const MOD_ID = 'xaerominimap'
const MOD_VERSION = '26.4.2'
const CHANNEL = 'xaerominimap:main'
const VERSION = '1.0'
const NATIVE_VERSION = 3
const IMPLEMENTED = Object.freeze([0, 1, 2, 3, 4])
const MAX_TRACKED = 4096
const MAX_PACKET_BYTES = 2048
const UTF = new TextDecoder('utf-8', { fatal: true })

function readFlatCompound (r, schema) {
  if (r.byte() !== 10 || r.take(2).readUInt16BE() !== 0) throw new Error('Invalid Xaero Minimap named compound')
  const record = Object.create(null)
  function ascii (limit) {
    const size = r.take(2).readUInt16BE()
    if (size === 0 || size > limit) throw new Error('Invalid Xaero Minimap tag name')
    const value = UTF.decode(r.take(size))
    if (!/^[\x21-\x7e]+$/.test(value)) throw new Error('Invalid Xaero Minimap tag string')
    return value
  }
  let kind
  while ((kind = r.byte()) !== 0) {
    const key = ascii(8)
    if (!Object.hasOwn(schema, key) || schema[key] !== kind || Object.hasOwn(record, key)) {
      throw new Error('Invalid Xaero Minimap NBT key: ' + key)
    }
    if (kind === 1) record[key] = r.bool()
    else if (kind === 6) {
      const value = r.take(8).readDoubleBE()
      if (!Number.isFinite(value)) throw new Error('Invalid Xaero Minimap coordinate')
      record[key] = value
    } else if (kind === 8) {
      const value = ascii(512)
      if (!RESOURCE.test(value)) throw new Error('Invalid Xaero Minimap dimension')
      record[key] = value
    } else if (kind === 11) {
      if (r.take(4).readInt32BE() !== 4) throw new Error('Invalid Xaero Minimap UUID array')
      const hex = r.take(16).toString('hex')
      record[key] = hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
    } else throw new Error('Unsupported Xaero Minimap NBT field')
  }
  return record
}

function hasExactly (value, fields) {
  if (Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key))) {
    throw new Error('Missing or unexpected Xaero Minimap NBT fields')
  }
}

function decodeXaeroMinimap (packet) {
  if (!Buffer.isBuffer(packet) || packet.length > MAX_PACKET_BYTES) throw new Error('Oversized Xaero Minimap packet')
  const r = new Reader(packet)
  const id = r.byte()
  let value
  switch (id) {
    case 0:
      // The map ID originates in java.util.Random.nextInt(), not a registry.
      value = { kind: 'map_properties', mapId: r.take(4).readInt32BE() }
      break
    case 1: {
      const protocol = r.take(4).readInt32BE()
      if (protocol !== NATIVE_VERSION) throw new Error('Unsupported Xaero Minimap native protocol')
      value = { kind: 'handshake', protocol }
      break
    }
    case 2: {
      const p = readFlatCompound(r, { r: 1, i: 11, x: 6, y: 6, z: 6, d: 8 })
      hasExactly(p, p.r ? ['r', 'i'] : ['r', 'i', 'x', 'y', 'z', 'd'])
      value = p.r ? { kind: 'tracked_remove', player: p.i }
        : { kind: 'tracked_update', player: p.i, x: p.x, y: p.y, z: p.z, dimension: p.d }
      break
    }
    case 3:
      value = { kind: 'tracked_reset' }
      break
    case 4: {
      const p = readFlatCompound(r, { cm: 1, ncm: 1, r: 1 })
      hasExactly(p, ['cm', 'ncm', 'r'])
      value = { kind: 'rules', allowCaveMode: p.cm, allowNetherCaveMode: p.ncm, allowRadar: p.r }
      break
    }
    default:
      throw new Error('Unsupported Xaero Minimap discriminator: ' + id)
  }
  r.finish()
  return Object.freeze(value)
}

function createXaeroMinimapAdapter () {
  const tracked = new Map()
  let mapId
  let protocol
  let rules
  let updates = 0
  const handler = Object.freeze({
    version: VERSION,
    play (packet, _client, report = () => {}) {
      const event = decodeXaeroMinimap(packet)
      let reply
      switch (event.kind) {
        case 'handshake':
          protocol = event.protocol
          // Exact Java default HandshakePacket: Minimap's own version 3.
          // Return only in response to validated server handshake, never on
          // World Map or arbitrary data.
          reply = Buffer.alloc(5)
          reply[0] = 1
          reply.writeInt32BE(NATIVE_VERSION, 1)
          break
        case 'map_properties': mapId = event.mapId; break
        case 'rules': rules = event; break
        case 'tracked_reset': tracked.clear(); break
        case 'tracked_remove': tracked.delete(event.player); break
        case 'tracked_update':
          if (!tracked.has(event.player) && tracked.size >= MAX_TRACKED) throw new Error('Too many Xaero Minimap tracked player records')
          tracked.set(event.player, event)
          break
      }
      updates++
      report('xaero_minimap_observed', { kind: event.kind, updates, tracked: tracked.size })
      return reply
    }
  })
  return { handler, state: () => ({ mapId, protocol, rules, updates, tracked: new Map(tracked) }) }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, NATIVE_VERSION, IMPLEMENTED, decodeXaeroMinimap, createXaeroMinimapAdapter }
