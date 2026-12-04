'use strict'

const { Reader, RESOURCE } = require('../codecs')
const MOD_ID = 'waystones'
const MOD_VERSION = '14.1.20'
const CHANNEL = 'waystones:network'
const CHANNEL_VERSION = '1.0'
const MAX_STONES = 4096
const MAX_BUCKETS = 128
const MAX_NAME_UNITS = 2 * 1024 * 1024
const ORIGINS = ['unknown', 'wilderness', 'dungeon', 'village', 'player']

// The declared Balm sync packet has no body in the exact shipped pair.
// The Forge-loaded reflection walk yielded zero synced fields and its encoder
// emitted only the 0x0a discriminator. Do not accept other-version payloads.
const EMPTY_CONFIG = Object.freeze({})

function frozenLocation (reader) {
  const pos = reader.take(8).readBigUInt64BE(0)
  return Object.freeze({
    x: Number(BigInt.asIntN(26, pos >> 38n)),
    y: Number(BigInt.asIntN(12, pos)),
    z: Number(BigInt.asIntN(26, pos >> 12n))
  })
}

function boundedText (reader, maxChars) {
  const name = reader.string(maxChars * 3)
  if (name.length > maxChars) throw new Error('Waystones string exceeds Java character limit')
  return name
}

function readStone (r) {
  const hex = r.take(16).toString('hex')
  const uid = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
  const stoneType = r.resource()
  const name = boundedText(r, 32767)
  const global = r.bool()
  const dimension = boundedText(r, 250)
  if (!RESOURCE.test(dimension)) throw new Error('Invalid Waystones dimension')
  const pos = frozenLocation(r)
  const origin = ORIGINS[r.count(ORIGINS.length - 1)]
  return Object.freeze({ uid, stoneType, name, global, dimension, pos, origin })
}

function decodeWaystonesClientbound (packet) {
  const r = new Reader(packet)
  const id = r.count(255)
  let result
  if (id === 6) result = { kind: 'update', stone: readStone(r) }
  else if (id === 7) {
    const type = r.resource()
    const count = r.take(2).readInt16BE(0)
    if (count < 0 || count > MAX_STONES) throw new Error('Invalid Waystones list count')
    const stones = []
    const seen = new Set()
    for (let i = 0; i < count; i++) {
      const stone = readStone(r)
      if (seen.has(stone.uid)) throw new Error('Duplicate UUID in Waystones list')
      seen.add(stone.uid)
      stones.push(stone)
    }
    result = { kind: 'known', type, stones: Object.freeze(stones) }
  } else if (id === 8) result = { kind: 'teleport_effect', pos: frozenLocation(r) }
  else if (id === 9) result = { kind: 'cooldowns',
    inventoryButtonUntil: r.take(8).readBigInt64BE(0),
    warpStoneUntil: r.take(8).readBigInt64BE(0) }
  else if (id === 10) result = { kind: 'config', sync: EMPTY_CONFIG }
  else if (id < 6) throw new Error('Serverbound-only Waystones message')
  else throw new Error('Unknown Waystones clientbound message')
  r.finish()
  return Object.freeze(result)
}

function createWaystonesAdapter () {
  let stones = new Map()
  let memberships = new Map()
  let lastTeleportEffect = null
  let cooldowns = null
  let config = null
  function boundedRecords (records) {
    if (records.size > MAX_STONES) throw new Error('Waystones session record limit reached')
    let units = 0
    for (const record of records.values()) units += record.name.length
    if (units > MAX_NAME_UNITS) throw new Error('Waystones session text limit reached')
    return records
  }
  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (packet, _client, report = () => {}) {
      const decoded = decodeWaystonesClientbound(packet)
      if (decoded.kind === 'update') {
        stones = boundedRecords(new Map(stones).set(decoded.stone.uid, decoded.stone))
        report('waystones_record_updated', { records: stones.size })
      } else if (decoded.kind === 'known') {
        const nextStones = new Map(stones)
        const next = new Map(memberships)
        next.set(decoded.type, Object.freeze(decoded.stones.map(x => x.uid)))
        let membershipCount = 0
        for (const list of next.values()) membershipCount += list.length
        if (membershipCount > MAX_STONES || next.size > MAX_BUCKETS) throw new Error('Waystones session membership limit reached')
        // Java replaces the player's known list, then only upserts listed
        // stones in the separate client-side manager. Missing membership
        // does not delete an already-observed manager record.
        for (const stone of decoded.stones) nextStones.set(stone.uid, stone)
        stones = boundedRecords(nextStones)
        memberships = next
        report('waystones_known_list', { type: decoded.type, records: decoded.stones.length })
      } else if (decoded.kind === 'teleport_effect') {
        // A visual effect does not mean this client teleported; vanilla handles real position updates.
        lastTeleportEffect = decoded.pos
        report('waystones_teleport_effect_observed', {})
      } else if (decoded.kind === 'cooldowns') {
        cooldowns = decoded
        report('waystones_cooldowns_synced', {})
      } else {
        config = decoded.sync
        report('waystones_config_synced', { fields: Object.keys(config).length })
      }
      // Observe server updates only. Never create, select, move or teleport.
      return undefined
    }
  })
  return { handler, state: () => ({ stones: [...stones.values()],
    memberships: new Map(memberships), lastTeleportEffect, cooldowns, config }) }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, decodeWaystonesClientbound, createWaystonesAdapter }
