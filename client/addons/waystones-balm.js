'use strict'

const { Reader } = require('../codecs')
const CHANNEL = 'balm:network'
const CHANNEL_VERSION = '1.0'
const CONFIG_ID = 'waystones:common'
const DIMENSIONAL_WARP = ['ALLOW', 'GLOBAL_ONLY', 'DENY']
// Exactly the synchronized fields exported by the pinned Balm schema. The
// preceding legacy sync on waystones:network is a different, empty codec.
const categories = {
  inventoryButton: { inventoryButton: 'text' },
  cooldowns: {
    globalWaystoneCooldownMultiplier: 'f64', warpStoneCooldown: 'i32', warpStoneUseTime: 'i32',
    warpPlateUseTime: 'i32', scrollUseTime: 'i32', inventoryButtonCooldown: 'i32'
  },
  restrictions: {
    restrictToCreative: 'bool', restrictRenameToOwner: 'bool', generatedWaystonesUnbreakable: 'bool',
    transportLeashed: 'bool', transportLeashedDimensional: 'bool', dimensionalWarp: 'dimensional',
    globalWaystoneSetupRequiresCreativeMode: 'bool'
  },
  xpCost: {
    inverseXpCost: 'bool', blocksPerXpLevel: 'i32', minimumBaseXpCost: 'f64', maximumBaseXpCost: 'f64',
    xpCostPerLeashed: 'i32', dimensionalWarpXpCost: 'i32', globalWaystoneXpCostMultiplier: 'f64',
    warpStoneXpCostMultiplier: 'f64', waystoneXpCostMultiplier: 'f64', sharestoneXpCostMultiplier: 'f64',
    portstoneXpCostMultiplier: 'f64', warpPlateXpCostMultiplier: 'f64', inventoryButtonXpCostMultiplier: 'f64'
  }
}

function valueOf (reader, type) {
  if (type === 'bool') return reader.bool()
  if (type === 'text') return reader.string(384)
  if (type === 'i32') return reader.take(4).readInt32BE(0)
  if (type === 'f64') {
    const n = reader.take(8).readDoubleBE(0)
    if (!Number.isFinite(n)) throw new Error('Balm config must be finite')
    return n
  }
  if (type === 'dimensional') {
    const value = DIMENSIONAL_WARP[reader.take(4).readInt32BE(0)]
    if (!value) throw new Error('Unknown Balm Waystones dimensionalWarp value')
    return value
  }
  throw new Error('Unknown Balm Waystones field encoding')
}

function decodeWaystonesBalmConfig (packet) {
  const r = new Reader(packet)
  if (r.count(255) !== 0) throw new Error('Unsupported Balm clientbound message')
  const id = r.resource()
  if (id !== CONFIG_ID) throw new Error('Unaudited Balm config schema: ' + id)
  if (r.count(0) !== 0) throw new Error('Unexpected Waystones root config fields')
  const count = r.count(Object.keys(categories).length)
  if (count !== Object.keys(categories).length) throw new Error('Incomplete Balm Waystones category list')
  const config = Object.create(null)
  for (let i = 0; i < count; i++) {
    const name = r.string(64)
    if (!Object.hasOwn(categories, name) || Object.hasOwn(config, name)) throw new Error('Unknown or duplicate Balm Waystones category')
    const required = categories[name]
    const fieldCount = r.count(Object.keys(required).length)
    if (fieldCount !== Object.keys(required).length) throw new Error('Incomplete Balm Waystones property list')
    const values = Object.create(null)
    for (let j = 0; j < fieldCount; j++) {
      const property = r.string(128)
      if (!Object.hasOwn(required, property) || Object.hasOwn(values, property)) throw new Error('Unknown or duplicate Balm Waystones property')
      values[property] = valueOf(r, required[property])
    }
    config[name] = Object.freeze(values)
  }
  r.finish()
  return Object.freeze(config)
}

function createWaystonesBalmAdapter () {
  let config = null
  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (packet, _client, report = () => {}) {
      config = decodeWaystonesBalmConfig(packet)
      report('balm_waystones_config_synced', { categories: Object.keys(config).length })
    }
  })
  return { handler, state: () => config }
}

module.exports = { CHANNEL, CHANNEL_VERSION, decodeWaystonesBalmConfig, createWaystonesBalmAdapter }
