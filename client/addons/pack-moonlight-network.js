'use strict'

const TOML = require('@iarna/toml')
const { Reader, RESOURCE } = require('../codecs')

const MOD_ID = 'moonlight'
const MOD_VERSION = '2.16.34'
const CHANNEL = 'moonlight:channel'
// Forge captures version predicates while the builder still holds 0.
const VERSION = '0'
const DIRS = Object.freeze(['down', 'up', 'north', 'south', 'west', 'east'])
const BOMB_VARIANTS = Object.freeze(['normal', 'blue', 'spiky'])
const SYNCED_CONFIGS = new Map([
  ['moonlight', 'moonlight-common.toml'],
  ['supplementaries', 'supplementaries-common.toml'],
  ['immersive_weathering', 'immersive_weathering-common.toml']
])
const UTF = new TextDecoder('utf-8', { fatal: true })
const MAX_CONFIG = 256 * 1024

function finite (n) {
  if (!Number.isFinite(n)) throw new Error('Non-finite Moonlight packet coordinate')
  return n
}
const f32 = r => finite(r.take(4).readFloatBE())
const f64 = r => finite(r.take(8).readDoubleBE())
const i32 = r => r.take(4).readInt32BE()
const i16 = r => r.take(2).readInt16BE()
const i8 = r => r.take(1).readInt8()
function blockPos (r) {
  const encoded = r.take(8).readBigUInt64BE()
  return Object.freeze({ x: Number(BigInt.asIntN(26, encoded >> 38n)),
    y: Number(BigInt.asIntN(12, encoded)), z: Number(BigInt.asIntN(26, encoded >> 12n)) })
}

function parseCommonConfig (data) {
  const root = TOML.parse(UTF.decode(data))
  let nodes = 0
  function safe (value, depth) {
    if (++nodes > 16000 || depth > 20) throw new Error('Moonlight config exceeds structure limits')
    if (typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value)) return value
    if (Array.isArray(value)) return Object.freeze(value.map(v => safe(v, depth + 1)))
    if (value && [Object.prototype, null].includes(Object.getPrototypeOf(value))) {
      return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, val]) => {
        if (key.length > 256 || ['__proto__', 'constructor', 'prototype'].includes(key)) {
          throw new Error('Unsupported Moonlight config key')
        }
        return [key, safe(val, depth + 1)]
      })))
    }
    throw new Error('Unsupported Moonlight common config value')
  }
  return safe(root, 0)
}

function decodeMoonlightNetwork (data, { entityName, blockState, pw2 = false } = {}) {
  const r = new Reader(data)
  const id = r.byte()
  let output
  switch (id) {
    case 0: {
      const typeId = r.count(0x7fffffff)
      const entityType = entityName?.(typeId)
      if (typeof entityType !== 'string' || !RESOURCE.test(entityType)) throw new Error('Unmapped Moonlight spawn entity type')
      const entityId = i32(r)
      const uuidHex = r.take(16).toString('hex')
      const uuid = uuidHex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
      const position = Object.freeze({ x: f64(r), y: f64(r), z: f64(r) })
      const degrees = () => i8(r) * (360 / 256)
      const rotation = Object.freeze({ pitch: degrees(), yaw: degrees(), headYaw: degrees() })
      const velocity = Object.freeze({ x: i16(r) / 8000, y: i16(r) / 8000, z: i16(r) / 8000 })
      let additional = null
      if (entityType === 'supplementaries:bomb') {
        additional = Object.freeze({ variant: BOMB_VARIANTS[r.count(BOMB_VARIANTS.length - 1)] })
      } else if (entityType === 'supplementaries:slingshot_projectile') {
        const ownerId = i32(r)
        if (ownerId < -1) throw new Error('Invalid Moonlight projectile owner')
        additional = Object.freeze({ ownerId: ownerId === -1 ? null : ownerId,
          pitchIncrement: f32(r), yawIncrement: f32(r), pitch: f32(r), yaw: f32(r) })
      }
      output = { kind: 'spawn', typeId, entityType, entityId, uuid, position, rotation, velocity, additional }
      break
    }
    case 1:
      output = { kind: 'finalize_fluids' }
      break
    case 2: {
      const modId = r.string(96)
      const fileName = r.string(160)
      const amendments = pw2 === true && modId === 'amendments' && fileName === 'amendments-common.toml'
      if (!amendments && SYNCED_CONFIGS.get(modId) !== fileName) throw new Error('Unknown Moonlight synced common configuration')
      output = { kind: 'sync_config', modId, fileName, config: parseCommonConfig(r.bytes(MAX_CONFIG)) }
      break
    }
    case 3:
      output = { kind: 'open_screen', pos: blockPos(r), direction: DIRS[r.count(5)] }
      break
    case 4:
      output = { kind: 'login_notice' }
      break
    case 5: {
      const pos = blockPos(r)
      const direction = DIRS[r.count(5)]
      const stateId = r.count(0x7fffffff)
      const resolved = blockState?.(stateId)
      if (typeof resolved?.name !== 'string' || !RESOURCE.test(resolved.name)) throw new Error('Unmapped Moonlight piston state')
      output = { kind: 'moved_block', pos, direction, stateId, block: resolved.name, extending: r.bool() }
      break
    }
    default:
      throw new Error('Unsupported clientbound Moonlight message: ' + id)
  }
  r.finish()
  return Object.freeze(output)
}

function createMoonlightNetworkObserver ({ entityName, blockState, softFluids } = {}) {
  if (![entityName, blockState, softFluids].every(fn => typeof fn === 'function')) {
    throw new Error('Moonlight observer requires exact entity, block state and fluid lookups')
  }
  const configs = new Map()
  const observations = new Map()
  let fluidGeneration = 0
  let fluidCache = new Map()
  let updates = 0
  function lookupFluid (id) {
    if (!Number.isSafeInteger(id) || id < 0) throw new Error('Invalid Moonlight soft fluid ID')
    if (!fluidCache.has(id)) {
      const entry = softFluids()?.byId?.get(id)
      if (!entry) throw new Error('Unmapped Moonlight soft fluid ID')
      if (fluidCache.size >= 4096) throw new Error('Too many Moonlight soft fluid observations')
      fluidCache.set(id, entry)
    }
    return fluidCache.get(id)
  }
  return {
    handler: Object.freeze({
      version: VERSION,
      play (data, _client, report = () => {}) {
        const event = decodeMoonlightNetwork(data, { entityName, blockState })
        if (event.kind === 'finalize_fluids') {
          const table = softFluids()?.byId
          if (!(table instanceof Map) || table.size === 0 || table.size > 4096) throw new Error('Missing Moonlight soft fluid definitions')
          fluidCache = new Map()
          fluidGeneration++
        }
        if (event.kind === 'sync_config') {
          configs.set(event.modId, event.config)
          observations.set(event.kind, Object.freeze({ kind: event.kind, modId: event.modId, fileName: event.fileName }))
        } else {
          observations.set(event.kind, event)
        }
        updates++
        report('moonlight_network_observed', { kind: event.kind, updates, fluidGeneration })
      }
    }),
    lookupFluid,
    state: () => ({ updates, fluidGeneration, configs: new Map(configs), observations: new Map(observations) })
  }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, decodeMoonlightNetwork, createMoonlightNetworkObserver }
