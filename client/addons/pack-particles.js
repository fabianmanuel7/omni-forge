'use strict'

const { Reader, MAX_PACKET } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const REGISTRY = 'minecraft:particle_type'
// Confirmed Java SimpleParticleType instances in the exact server pack.
// Map by resource key, not by assumed numeric position or mod namespace.
const SIMPLE = Object.freeze({
  minecraft:
    'ambient_entity_effect angry_villager bubble cloud crit ' +
    'damage_indicator dragon_breath dripping_lava falling_lava landing_lava ' +
    'dripping_water falling_water effect elder_guardian enchanted_hit ' +
    'enchant end_rod entity_effect explosion_emitter explosion ' +
    'sonic_boom firework fishing flame cherry_leaves ' +
    'sculk_soul sculk_charge_pop soul_fire_flame soul flash ' +
    'happy_villager composter heart instant_effect item_slime ' +
    'item_snowball large_smoke lava mycelium note ' +
    'poof portal rain smoke sneeze ' +
    'spit squid_ink sweep_attack totem_of_undying underwater ' +
    'splash witch bubble_pop current_down bubble_column_up ' +
    'nautilus dolphin campfire_cosy_smoke campfire_signal_smoke dripping_honey ' +
    'falling_honey landing_honey falling_nectar falling_spore_blossom ash ' +
    'crimson_spore warped_spore spore_blossom_air dripping_obsidian_tear falling_obsidian_tear ' +
    'landing_obsidian_tear reverse_portal white_ash small_flame snowflake ' +
    'dripping_dripstone_lava falling_dripstone_lava dripping_dripstone_water falling_dripstone_water glow_squid_ink ' +
    'glow wax_on wax_off electric_spark scrape ' +
    'egg_crack',
  tetra:
    'sparkle arcane_fire splintered_power sputtering_power falling_blood ' +
    'landing_blood falling_slime landing_slime',
  alexsmobs:
    'guster_sand_spin guster_sand_shot guster_sand_spin_red guster_sand_shot_red guster_sand_spin_soul ' +
    'guster_sand_shot_soul hemolymph platypus_sense whale_splash dna ' +
    'shocked worm_portal invert_dig teeth_glint smelly ' +
    'bunfungus_transformation fungus_bubble bear_freddy sunbird_feather static_spark ' +
    'skulk_boom bird_song',
  yungscavebiomes:
    'lost_caves_ambient sandstorm ice_shatter',
  farmersdelight:
    'star steam sparkle',
  immersive_weathering:
    'gravity_azalea_flower scrape_rust emberspark moss azalea_flower ' +
    'flower_ace flower_aro flower_bi flower_enby flower_gay ' +
    'flower_lesbian flower_rainbow flower_trans flower_fluid flower_genderqueer ' +
    'flower_intersex flower_pan flower_flax flower_nekomaster flower_akashii ' +
    'flower_bee flower_jar flower_bob',
  bf_blockpack:
    'lantern_glow candle_ember workbench_dust',
  biomeswevegone:
    'witch_hazel_leaves white_sakura_leaves yellow_sakura_leaves red_maple_leaves silver_maple_leaves ' +
    'ironwood_leaves borealis_glint firefly',
  quark:
    'attractor repulsor',
  supplementaries:
    'speaker_sound green_flame dripping_liquid falling_liquid splashing_liquid ' +
    'bomb_explosion bomb_explosion_emitter bomb_smoke bottling_xp feather ' +
    'air_burst stasis confetti streamer wind_stream ' +
    'rotation_trail rotation_trail_emitter sparkle suds ash ' +
    'bubble_block sugar cannon_fire',
})

const packedPosition = r => {
  const n = r.take(8).readBigUInt64BE()
  return { x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)), z: Number(BigInt.asIntN(26, n >> 12n)) }
}

function finite (v) {
  if (!Number.isFinite(v)) throw new Error('Non-finite particle scalar')
  return v
}

const primitive = {
  f32: r => finite(r.take(4).readFloatBE()),
  f64: r => finite(r.take(8).readDoubleBE()),
  i32: r => r.take(4).readInt32BE(),
  char: r => String.fromCharCode(r.take(2).readUInt16BE()),
  id: r => r.count(0x7fffffff),
  bool: r => r.bool()
}
const fields = spec => r => Object.fromEntries(spec.split(' ').map(entry => {
  const [name, type = 'f32'] = entry.split(':')
  return [name, primitive[type](r)]
}))
const empty = () => null
const worldHeader = fields('longDistance:bool x:f64 y:f64 z:f64 offsetX offsetY offsetZ maxSpeed count:i32')
const block = fields('blockState:id')
const colors = 'red green blue'
const railSmoke = fields('stationary:bool ' + colors)
const railPush = fields('leadOnly:bool ' + colors)

function readNetworkNBT (r) {
  const start = r.pos
  const tag = r.byte()
  if (!tag) return null
  if (tag !== 10) throw new Error('Expected compound NBT on particle fluid')
  let entries = 0
  const string = () => r.take(r.take(2).readUInt16BE())
  const length = () => {
    const count = primitive.i32(r)
    if (count < 0 || count > MAX_PACKET) throw new Error('Invalid particle NBT length')
    return count
  }
  const walk = (kind, depth) => {
    if (depth > 32 || ++entries > 16384) throw new Error('Particle NBT tree exceeds limits')
    if (kind >= 1 && kind <= 6) return r.take([0, 1, 2, 4, 8, 4, 8][kind])
    switch (kind) {
      case 7: return r.take(length())
      case 8: return string()
      case 9: {
        const kind = r.byte()
        const size = length()
        if (kind > 12 || (kind === 0 && size !== 0) || size > 16384) throw new Error('Invalid particle NBT list')
        for (let i = 0; i < size; i++) walk(kind, depth + 1)
        return
      }
      case 10:
        for (let child; (child = r.byte());) {
          string()
          walk(child, depth + 1)
        }
        return
      case 11: return r.take(length() * 4)
      case 12: return r.take(length() * 8)
      default: throw new Error('Unknown particle NBT tag')
    }
  }
  string()
  walk(tag, 0)
  return Buffer.from(r.buffer.subarray(start, r.pos))
}

function fluidOptions (r) {
  if (!r.bool()) return { fluid: null }
  const registry = r.resource()
  if (registry !== 'minecraft:fluid') throw new Error('Unexpected particle fluid registry ' + registry)
  const fluidId = primitive.id(r)
  const amount = primitive.id(r)
  if (!amount) throw new Error('Invalid present particle fluid amount')
  return { fluid: { registry, fluidId, amount, nbt: readNetworkNBT(r) } }
}

function vibration (r) {
  const positionType = r.resource()
  let source
  if (positionType === 'minecraft:block') source = { position: packedPosition(r) }
  else if (positionType === 'minecraft:entity') source = { entityId: primitive.id(r), eyeHeight: primitive.f32(r) }
  else throw new Error('Unknown vibration position source ' + positionType)
  return { positionType, ...source, ticks: primitive.id(r) }
}

const SPECIAL = new Map([
  ['minecraft:block', block], ['minecraft:block_marker', block], ['minecraft:falling_dust', block],
  ['minecraft:dust', fields(colors + ' scale')],
  ['minecraft:dust_color_transition', fields('fromRed fromGreen fromBlue scale toRed toGreen toBlue')],
  ['minecraft:sculk_charge', fields('rotation')], ['minecraft:shriek', fields('delay:id')],
  ['minecraft:item', r => {
    const { value, size } = readForgeSlot(r.buffer, r.pos)
    r.take(size)
    return { item: value }
  }],
  ['minecraft:vibration', vibration],
  ['tetra:sweeping_strike', fields('duration:id reverse:bool pitch yaw')],
  ['tetra:plain', fields(colors + ' gravity friction')],
  ['sophisticatedcore:jukebox_note', empty],
  ['yungscavebiomes:ancient_dust', block],
  ...['bubble', 'tar_bubble', 'volcano_vent_ash', 'volcano_vent_ash_emitter', 'laser_particle'].map(name => ['fossil:' + name, empty]),
  ...['smoke', 'smoke_puff_small', 'smoke_puff_medium'].map(name => ['railways:' + name, railSmoke]),
  ...['chimneypush_small', 'chimneypush_medium'].map(name => ['railways:' + name, railPush]),
  ['create:rotation_indicator', fields('color:i32 speed radius1 radius2 lifeSpan:i32 axis:char')],
  ['create:air_flow', fields('x:i32 y:i32 z:i32')], ['create:air', fields('drag speed')],
  ['create:steam_jet', fields('speed')], ['create:cube', fields(colors + ' scale averageAge:i32 hot:bool')],
  ...['fluid_particle', 'basin_fluid', 'fluid_drip'].map(name => ['create:' + name, fluidOptions]),
  ...['wifi', 'soul', 'soul_base', 'soul_perimeter', 'soul_expanding_perimeter'].map(name => ['create:' + name, empty])
])

const byName = new Map(SPECIAL)
for (const [namespace, names] of Object.entries(SIMPLE)) {
  for (const name of names.split(' ')) {
    const key = namespace + ':' + name
    if (!name || byName.has(key)) throw new Error('Duplicate audited particle ' + key)
    byName.set(key, empty)
  }
}
const IDENTIFIERS = Object.freeze([...byName.keys()])

function makeReader (buffer, offset = 0) {
  const r = new Reader(buffer)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > buffer.length) throw new Error('Invalid particle offset')
  r.pos = offset
  return r
}

function createPackParticles (snapshot, { requireExact = true } = {}) {
  if (!(snapshot?.entries instanceof Map) || !(snapshot.aliases instanceof Map) ||
      !(snapshot.overrides instanceof Map) || !Array.isArray(snapshot.blocked) ||
      snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length ||
      !snapshot.entries.size || snapshot.entries.size > byName.size) {
    throw new Error('Unsupported Forge particle registry snapshot')
  }
  const ids = new Map()
  for (const [name, id] of snapshot.entries) {
    if (!byName.has(name)) throw new Error('Unaudited particle type ' + name)
    if (!Number.isSafeInteger(id) || id < 0 || id > 0x7fffffff || ids.has(id)) {
      throw new Error('Duplicate or invalid particle wire ID ' + id)
    }
    ids.set(id, name)
  }
  if (requireExact && ids.size !== byName.size) throw new Error('Incomplete audited Forge particle registry')

  function lookup (id) {
    const name = ids.get(id)
    if (name === undefined) throw new Error('Unmapped particle wire ID ' + id)
    return name
  }

  function options (id, r) {
    const name = lookup(id)
    return { id, name, data: byName.get(name)(r) }
  }

  return Object.freeze({
    mapped: ids.size,
    lookup,
    readData (id, buffer, offset = 0) {
      const r = makeReader(buffer, offset)
      return { value: options(id, r), size: r.pos - offset }
    },
    readParticle (buffer, offset = 0) {
      const r = makeReader(buffer, offset)
      const id = primitive.id(r)
      return { value: options(id, r), size: r.pos - offset }
    },
    decodeWorldParticle (buffer) {
      const r = makeReader(buffer)
      const id = primitive.id(r)
      const header = worldHeader(r)
      const value = { ...header, ...options(id, r) }
      r.finish()
      return value
    }
  })
}

module.exports = { REGISTRY, IDENTIFIERS, createPackParticles }
