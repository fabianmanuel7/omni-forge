'use strict'

const { Reader } = require('../codecs')

const TIER_CHANNEL = 'forge:tier_sorting'
const TIER_VERSION = '1.0'
const PACK_TIER_ORDER = Object.freeze([
  'minecraft:wood',
  'minecraft:gold',
  'minecraft:stone',
  'minecraft:iron',
  'minecraft:diamond',
  'minecraft:netherite',
  'tetra:maxed_forge_hammer'
])

function decodePackTierOrder (payload) {
  // Pinned exact-pack observer, not an arbitrary server tier authority.
  const r = new Reader(payload)
  if (r.byte() !== 0) throw new Error('Unknown Forge pack tier sorting discriminator')
  const order = r.list(x => x.resource(), PACK_TIER_ORDER.length)
  r.finish()
  if (order.length !== PACK_TIER_ORDER.length ||
    order.some((name, i) => name !== PACK_TIER_ORDER[i])) {
    throw new Error('Forge pack tier order differs from exact registered tiers and dependencies')
  }
  return Object.freeze(order)
}

module.exports = { TIER_CHANNEL, TIER_VERSION, PACK_TIER_ORDER, decodePackTierOrder }
