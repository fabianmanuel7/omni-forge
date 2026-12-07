'use strict'

const { Reader } = require('./codecs')

const tiers = new Set(['wood', 'gold', 'stone', 'iron', 'diamond', 'netherite'].map(name => 'minecraft:' + name))
const TIER_CHANNEL = 'forge:tier_sorting'
const TIER_VERSION = '1.0'

function decodeTierOrder (data) {
  const reader = new Reader(data)
  if (reader.count(255) !== 0) throw new Error('Unknown tier sorting packet')
  const order = reader.list(r => r.resource(), 256)
  reader.finish()
  if (order.length !== tiers.size || new Set(order).size !== order.length || order.some(tier => !tiers.has(tier))) {
    throw new Error('Tier order contains an unimplemented mod tier or omits a stock tier')
  }
  return Object.freeze(order)
}

const BASE_REGISTRIES = new Set([
  'minecraft:block', 'minecraft:fluid', 'minecraft:item', 'minecraft:mob_effect',
  'minecraft:sound_event', 'minecraft:potion', 'minecraft:enchantment',
  'minecraft:entity_type', 'minecraft:block_entity_type', 'minecraft:particle_type',
  'minecraft:menu', 'minecraft:painting_variant', 'minecraft:recipe_serializer',
  'minecraft:stat_type', 'minecraft:villager_profession',
  'forge:entity_data_serializers', 'forge:fluid_type', 'forge:display_contexts'
])
const STOCK_ENTRIES = new Set([
  'forge:conditional', 'forge:empty', 'forge:separate_transforms',
  'forge:fluid_container', 'forge:bucket', 'forge:is_fluid'
])

function visitStockRegistry (name, snapshot, ids, identifiers) {
  if (!snapshot) return
  // Optional namespace references are limited to audited Forge entries.
  // An addon must supply its own implementation for broader remappings.
  if (snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
    throw new Error('Unsupported stock registry remapping: ' + name)
  }
  for (const [key, id] of snapshot.entries) {
    if (!key.startsWith('minecraft:') && !STOCK_ENTRIES.has(key)) {
      throw new Error('Unsupported entry in ' + name + ': ' + key)
    }
    if (ids) {
      ids.set(id, key)
      identifiers.set(key, id)
    }
  }
}

function validateBaseRegistry (name, snapshot) {
  visitStockRegistry(name, snapshot)
}

function installBaseRegistry (name, snapshot) {
  const ids = new Map()
  const identifiers = new Map()
  visitStockRegistry(name, snapshot, ids, identifiers)
  return { ids, identifiers }
}

module.exports = { TIER_CHANNEL, TIER_VERSION, decodeTierOrder, BASE_REGISTRIES, validateBaseRegistry, installBaseRegistry }
