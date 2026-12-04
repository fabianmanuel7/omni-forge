'use strict'

const { Reader, RESOURCE } = require('../codecs')

const CHANNEL = 'xaeroworldmap:main'
const VERSION = '1.0'
const JAR_SHA256 = '747e2f3c203f8c294887fe400184ad48c02df008e1d69ad7f7d01809853a7ba2'
const MAX_TRACKED = 256

// Xaero emits named, uncompressed NBT with fixed shallow schemas. Their
// writers only put these fields; never invoke an unrestricted NBT reader.
function ascii (r, max) {
  const n = r.take(2).readUInt16BE()
  if (n > max) throw new Error('Xaero World Map NBT string limit')
  const b = r.take(n)
  if (b.some(c => c < 32 || c > 126)) throw new Error('Invalid Xaero World Map NBT string')
  return b.toString('ascii')
}
const schemas = Object.freeze({
  tracked: Object.freeze({ r: 1, i: 11, x: 6, y: 6, z: 6, d: 8 }),
  rules: Object.freeze({ cm: 1, ncm: 1 })
})
function nbt (r, form) {
  if (r.byte() !== 10 || ascii(r, 0) !== '') throw new Error('Expected Xaero World Map compound')
  const values = Object.create(null)
  const schema = schemas[form]
  for (let type = r.byte(); type !== 0; type = r.byte()) {
    const key = ascii(r, 3)
    if (!Object.hasOwn(schema, key) || schema[key] !== type || Object.hasOwn(values, key)) throw new Error('Invalid Xaero World Map NBT field ' + key)
    if (type === 1) values[key] = r.bool()
    else if (type === 6) {
      values[key] = r.take(8).readDoubleBE()
      if (!Number.isFinite(values[key])) throw new Error('Invalid Xaero World Map coordinate')
    } else if (type === 8) {
      values[key] = ascii(r, 512)
      if (!RESOURCE.test(values[key])) throw new Error('Invalid Xaero World Map dimension')
    } else {
      if (r.take(4).readInt32BE() !== 4) throw new Error('Invalid Xaero World Map UUID')
      const hex = r.take(16).toString('hex')
      values[key] = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
    }
  }
  const expected = form === 'rules' ? ['cm', 'ncm'] : values.r === true ? ['r', 'i'] : ['r', 'i', 'x', 'y', 'z', 'd']
  if (Object.keys(values).length !== expected.length || expected.some(key => !Object.hasOwn(values, key))) throw new Error('Incomplete Xaero World Map NBT')
  return values
}

function decodePackXaeroWorldMap (packet) {
  if (!Buffer.isBuffer(packet) || packet.length > 1024) throw new Error('Invalid Xaero World Map packet length')
  const r = new Reader(packet)
  const id = r.byte()
  let result
  switch (id) {
    case 0: result = { kind: 'level_map_properties', levelMapId: r.take(4).readInt32BE() }; break
    case 1: result = { kind: 'handshake', networkVersion: r.take(4).readInt32BE() }; break
    case 2: {
      const v = nbt(r, 'tracked')
      result = v.r
        ? { kind: 'tracked_player_remove', uuid: v.i }
        : { kind: 'tracked_player', uuid: v.i, x: v.x, y: v.y, z: v.z, dimension: v.d }
      break
    }
    case 3: result = { kind: 'tracked_player_reset' }; break
    case 4: {
      const v = nbt(r, 'rules')
      result = { kind: 'rules', allowCaveModeOnServer: v.cm, allowNetherCaveModeOnServer: v.ncm }
      break
    }
    default: throw new Error('Unsupported Xaero World Map clientbound discriminator ' + id)
  }
  r.finish()
  return Object.freeze(result)
}

function createPackXaeroWorldMapObserver () {
  let levelMapId = null
  let networkVersion = null
  let rules = null
  let observed = 0
  const tracked = new Map()
  function observe (payload) {
    const packet = decodePackXaeroWorldMap(payload)
    switch (packet.kind) {
      case 'level_map_properties': levelMapId = packet.levelMapId; break
      case 'handshake': networkVersion = packet.networkVersion; break
      case 'rules': rules = packet; break
      case 'tracked_player_reset': tracked.clear(); break
      case 'tracked_player_remove': tracked.delete(packet.uuid); break
      case 'tracked_player':
        tracked.delete(packet.uuid)
        if (tracked.size >= MAX_TRACKED) tracked.delete(tracked.keys().next().value)
        tracked.set(packet.uuid, packet)
    }
    observed++
    return packet
  }
  const handler = Object.freeze({
    version: VERSION,
    play (payload, client, report = () => {}) {
      const packet = observe(payload)
      report('xaero_world_map_observed', { kind: packet.kind, packets: observed })
    }
  })
  return Object.freeze({
    handler, observe,
    snapshot () { return { observed, levelMapId, networkVersion, rules, tracked: Array.from(tracked.values()) } }
  })
}

module.exports = { CHANNEL, VERSION, JAR_SHA256, decodePackXaeroWorldMap, createPackXaeroWorldMapObserver }
