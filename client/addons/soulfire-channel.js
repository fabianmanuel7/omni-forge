'use strict'

const { Reader, RESOURCE } = require('../codecs')

const MOD_ID = 'soul_fire_d'
const MOD_VERSION = '4.0.11'
const CHANNEL = 'soul_fire_d:ddfires'
const VERSION = '1.20.1-4'
const MAX_DEFINITIONS = 4096

// CommonModLoader registers this type before Forge client setup. The regular
// vanilla fire is a fallback, not an entry in the mod's mutable fire map.
const SOUL_FIRE = Object.freeze({
  fireType: 'minecraft:soul',
  damage: 2,
  invertHealAndHarm: false,
  sourceBlock: 'minecraft:soul_fire',
  campfireBlock: 'minecraft:soul_campfire'
})

// ResourceLocation's wire spelling is ASCII. latin1 preserves every octet;
// unlike a UTF-8 TextDecoder it cannot strip a leading BOM and alias a key.
function readResource (r) {
  const name = r.bytes(512).toString('latin1')
  if (!RESOURCE.test(name)) throw new Error('Invalid resource location')
  return name
}

function decodeSoulFirePacket (data) {
  const r = new Reader(data)
  const id = r.byte()
  if (id !== 0 && id !== 1) throw new Error('Unsupported Soul Fire message')
  const fireType = readResource(r)
  if (id === 1) {
    r.finish()
    return { kind: 'unregister', fireType }
  }
  // The Java builder's sanitize(String,String) requires the fire path
  // to also pass namespace validation; reject default-fallback aliases.
  if (fireType.includes('/')) throw new Error('Noncanonical Soul Fire type')
  const damage = r.take(4).readFloatBE()
  if (!Number.isFinite(damage)) throw new Error('Invalid Soul Fire damage')
  const invertHealAndHarm = r.bool()
  const sourceBlock = r.bool() ? readResource(r) : null
  const campfireBlock = r.bool() ? readResource(r) : null
  r.finish()
  return { kind: 'register', fireType, damage, invertHealAndHarm, sourceBlock, campfireBlock }
}

function createSoulFireAdapter () {
  const fires = new Map([[SOUL_FIRE.fireType, SOUL_FIRE]])
  let updates = 0
  const handler = Object.freeze({
    version: VERSION,
    play (data, _client, report = () => {}) {
      const { kind, fireType, ...fields } = decodeSoulFirePacket(data)
      let changed = false
      if (kind === 'unregister') {
        changed = fires.delete(fireType)
      } else if (!fires.has(fireType)) {
        // Both Java registries retain the first definition until explicitly
        // removed. A duplicate packet must not silently overwrite a type.
        if (fires.size >= MAX_DEFINITIONS) throw new Error('Too many Soul Fire definitions')
        fires.set(fireType, Object.freeze({ fireType, ...fields }))
        changed = true
      }
      updates++
      report('soulfire_definition_sync', { kind, fireType, changed, count: fires.size, updates })
    }
  })
  return {
    handler,
    state: () => ({ updates, fires: new Map(fires) })
  }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, decodeSoulFirePacket, createSoulFireAdapter }
