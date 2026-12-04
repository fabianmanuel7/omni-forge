'use strict'

// Complete receive decoder for the two audited S2C messages of this exact
// Comforts SimpleChannel. Explicit import only; no capabilities self-register.
const { Reader } = require('../codecs')

const MOD_ID = 'comforts'
const MOD_VERSION = '6.4.0+1.20.1'
const CHANNEL = 'comforts:main'
const CHANNEL_VERSION = '1'
const SHA256 = '56398103e0e3821c98f21a5b556d57deb0686b9f50868b4278ecb73cc9d2f42c'
const HANDS = Object.freeze(['main_hand', 'off_hand'])
const DIRECTIONS = Object.freeze(['down', 'up', 'north', 'south', 'west', 'east'])
const MAX_ENTITIES = 256

function readBlockPos (r) {
  const packed = r.take(8).readBigUInt64BE()
  return Object.freeze({
    x: Number(BigInt.asIntN(26, packed >> 38n)),
    y: Number(BigInt.asIntN(12, packed)),
    z: Number(BigInt.asIntN(26, packed >> 12n))
  })
}

function decodeComfortsClientbound (payload) {
  const r = new Reader(payload)
  const id = r.byte() // Forge 47.4.10 IndexedMessageCodec discriminator.
  if (id !== 0 && id !== 1) throw new Error('Unknown Comforts packet ID ' + id)
  const entityId = r.take(4).readInt32BE(0)
  if (entityId < 0) throw new Error('Invalid Comforts entity ID')
  if (id === 0) {
    const position = readBlockPos(r)
    r.finish()
    return Object.freeze({ kind: 'auto_sleep', entityId, position })
  }
  const hand = HANDS[r.count(HANDS.length - 1)]
  const x = r.take(4).readFloatBE(0)
  const y = r.take(4).readFloatBE(0)
  const z = r.take(4).readFloatBE(0)
  if (![x, y, z].every(Number.isFinite)) throw new Error('Invalid Comforts hit location')
  const direction = DIRECTIONS[r.count(DIRECTIONS.length - 1)]
  const position = readBlockPos(r)
  const inside = r.bool()
  r.finish()
  const hit = Object.freeze({ x, y, z })
  return Object.freeze({ kind: 'place_bag', entityId, hand, hit, direction, position, inside })
}

function remember (map, id, value) {
  map.delete(id)
  map.set(id, value)
  if (map.size > MAX_ENTITIES) map.delete(map.keys().next().value)
}

function createComfortsReceiveAdapter () {
  const autoSleepPositions = new Map()
  const latestBagPlacement = new Map()
  let received = 0
  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (packet, _client, report = () => {}) {
      const update = decodeComfortsClientbound(packet)
      if (update.kind === 'auto_sleep') {
        remember(autoSleepPositions, update.entityId, update.position)
        report('comforts_auto_sleep_observed', { entityId: update.entityId })
      } else {
        remember(latestBagPlacement, update.entityId, update)
        report('comforts_place_bag_observed', { entityId: update.entityId, hand: update.hand })
      }
      received++
      // This is a headless replica. Never send an action or place/remove a
      // block in response, and do not invent authoritative item/terrain state.
    }
  })
  return Object.freeze({
    handler,
    state: () => Object.freeze({
      received,
      autoSleepPositions: new Map(autoSleepPositions),
      latestBagPlacement: new Map(latestBagPlacement)
    })
  })
}
module.exports = {
  MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, SHA256, decodeComfortsClientbound, createComfortsReceiveAdapter
}
