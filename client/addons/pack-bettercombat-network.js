'use strict'

const { gunzipSync } = require('node:zlib')
const { Reader, RESOURCE } = require('../codecs')

const CHANNEL = 'bettercombat:network'
const VERSION = '1.0'
const MAX_REGISTRY_JSON = 8 * 1024 * 1024
const UTF = new TextDecoder('utf-8', { fatal: true })
const hand = ['MAIN_HAND', 'OFF_HAND', 'TWO_HANDED']
const relation = ['FRIENDLY', 'NEUTRAL', 'HOSTILE']
const hitbox = ['FORWARD_BOX', 'VERTICAL_PLANE', 'HORIZONTAL_PLANE']
const condition = [
  'NOT_DUAL_WIELDING', 'DUAL_WIELDING_ANY', 'DUAL_WIELDING_SAME', 'DUAL_WIELDING_SAME_CATEGORY',
  'NO_OFFHAND_ITEM', 'OFF_HAND_SHIELD', 'MAIN_HAND_ONLY', 'OFF_HAND_ONLY', 'MOUNTED', 'NOT_MOUNTED'
]
const fail = what => { throw new Error('Invalid Better Combat ' + what) }
const bool = v => typeof v === 'boolean'
const str = v => typeof v === 'string' && v.length <= 1024
const id = v => str(v) && RESOURCE.test(v)
const float = v => Number.isFinite(v) && Number.isFinite(Math.fround(v))
const int = v => Number.isInteger(v) && v >= -0x80000000 && v <= 0x7fffffff
const enumOf = values => v => values.includes(v)
const arrayOf = (check, limit) => v => Array.isArray(v) && v.length <= limit && v.every(check)
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v)
const keyed = (check, limit) => v => {
  if (!object(v)) return false
  const entries = Object.entries(v)
  return entries.length <= limit && entries.every(([k, item]) => id(k) && check(item))
}
const shape = (required, optional = Object.create(null)) => v =>
  object(v) && Object.entries(required).every(([key, check]) => Object.hasOwn(v, key) && check(v[key])) &&
  Object.entries(v).every(([key, item]) => Object.hasOwn(required, key) ||
    (Object.hasOwn(optional, key) && optional[key](item)))

const configShape = shape({
  upswing_multiplier: float, allow_fast_attacks: bool, allow_attacking_mount: bool, attack_interval_cap: int,
  allow_vanilla_sweeping: bool, allow_reworked_sweeping: bool, reworked_sweeping_extra_target_count: int,
  reworked_sweeping_maximum_damage_penalty: float, reworked_sweeping_enchant_restores: float,
  reworked_sweeping_plays_sound: bool, reworked_sweeping_emits_particles: bool,
  reworked_sweeping_sound_and_particles_only_for_swords: bool, allow_attacking_thru_walls: bool,
  movement_speed_while_attacking: float, movement_speed_applied_smoothly: bool, movement_speed_effected_while_mounting: bool,
  knockback_reduced_for_fast_attacks: bool, combo_reset_rate: float, target_search_range_multiplier: float,
  dual_wielding_attack_speed_multiplier: float, dual_wielding_main_hand_damage_multiplier: float,
  dual_wielding_off_hand_damage_multiplier: float, fallback_compatibility_enabled: bool,
  weapon_registry_logging: bool, weapon_registry_compression: bool
}, {
  hostile_player_vehicles: arrayOf(id, 512), player_relations: keyed(enumOf(relation), 4096),
  player_relation_to_passives: enumOf(relation), player_relation_to_hostiles: enumOf(relation),
  player_relation_to_other: enumOf(relation)
})
const soundShape = shape({ volume: float, pitch: float, randomness: float }, { id: str })
const attackShape = shape({ damage_multiplier: Number.isFinite, angle: Number.isFinite, upswing: Number.isFinite }, {
  conditions: arrayOf(enumOf(condition), 16), hitbox: enumOf(hitbox), animation: str,
  swing_sound: soundShape, impact_sound: soundShape
})
const registryShape = keyed(shape({ attack_range: Number.isFinite }, {
  pose: str, off_hand_pose: str, two_handed: bool, category: str, attacks: arrayOf(attackShape, 32)
}), 16384)

function parse (data, check, label) {
  let result
  try { result = JSON.parse(data) } catch { fail(label + ' JSON') }
  if (!check(result)) fail(label + ' schema')
  return result
}

function readUtf (r, maxChars = 32767) {
  const value = r.string(maxChars * 3)
  if (value.length > maxChars) fail('string length')
  return value
}

function readRegistry (r) {
  const compressed = r.bool()
  const n = r.take(4).readInt32BE()
  if (n < 1 || n > 128) fail('registry chunk count')
  const chunks = Array.from({ length: n }, (_unused, i) => {
    const chunk = readUtf(r, 10000)
    if (!chunk.length || (i !== n - 1 && chunk.length !== 10000)) fail('registry chunk length')
    return chunk
  })
  r.finish()
  let serialized = chunks.join('')
  if (compressed) {
    if (serialized.length % 4 !== 0 || /[^A-Za-z0-9+/=]/.test(serialized)) fail('registry base64')
    const zip = Buffer.from(serialized, 'base64')
    if (zip.toString('base64') !== serialized || zip[0] !== 0x1f || zip[1] !== 0x8b) fail('registry gzip header')
    try { serialized = UTF.decode(gunzipSync(zip, { maxOutputLength: MAX_REGISTRY_JSON })) } catch { fail('registry gzip payload') }
  }
  return { compressed, entries: parse(serialized, registryShape, 'registry') }
}

function readFinite (r, kind) {
  const value = kind === 'float' ? r.take(4).readFloatBE() : r.take(8).readDoubleBE()
  if (!Number.isFinite(value)) fail(kind)
  return value
}

function decodeBetterCombatNetwork (packet) {
  const r = new Reader(packet)
  if (r.count(0) !== 0 || !r.bool()) fail('clientbound envelope')
  const type = r.resource()
  let event
  switch (type) {
    case 'bettercombat:weapon_registry':
      event = { kind: 'weapon_registry', ...readRegistry(r) }
      break
    case 'bettercombat:config_sync':
      event = { kind: 'config_sync', config: parse(readUtf(r), configShape, 'config') }
      break
    case 'bettercombat:attack_animation': {
      const playerId = r.take(4).readInt32BE()
      const animatedHand = hand[r.take(4).readInt32BE()]
      if (animatedHand === undefined) fail('animation hand')
      event = { kind: 'attack_animation', playerId, animatedHand, animation: readUtf(r, 1024), length: readFinite(r, 'float'), upswing: readFinite(r, 'float') }
      break
    }
    case 'bettercombat:attack_sound': {
      const position = [readFinite(r, 'double'), readFinite(r, 'double'), readFinite(r, 'double')]
      const sound = readUtf(r, 1024)
      if (!str(sound) || !RESOURCE.test(sound.includes(':') ? sound : 'minecraft:' + sound)) fail('sound id')
      event = { kind: 'attack_sound', position, sound, volume: readFinite(r, 'float'), pitch: readFinite(r, 'float'), seed: r.take(8).readBigInt64BE() }
      break
    }
    default: throw new Error('Unsupported Better Combat clientbound subtype: ' + type)
  }
  r.finish()
  return event
}

function createBetterCombatNetworkReceiver () {
  let registry
  let config
  let updates = 0
  const handler = Object.freeze({
    version: VERSION,
    play (packet, _client, report = () => {}) {
      const event = decodeBetterCombatNetwork(packet)
      if (event.kind === 'weapon_registry') registry = event.entries
      if (event.kind === 'config_sync') config = event.config
      updates++
      report('better_combat_observed', { kind: event.kind, updates, entries: registry ? Object.keys(registry).length : 0 })
    }
  })
  return { handler, state: () => ({ updates, registry: structuredClone(registry), config: structuredClone(config) }) }
}

module.exports = { CHANNEL, VERSION, decodeBetterCombatNetwork, createBetterCombatNetworkReceiver }
