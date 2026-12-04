'use strict'

const { Reader, MAX_PACKET } = require('../codecs')
const { readForgeIngredient, readForgeSlot } = require('./create-recipes')

const JAR_SHA256 = '6132fc23a2fe1da0ca57439b35526ee9a1a8d898397ff8e61b2d08fb951cdf6a'
const SPECIAL_TYPES = Object.freeze([
  'blackboard_duplicate', 'bamboo_spikes_tipped', 'rope_arrow_create', 'rope_arrow_add',
  'bubble_blower_charge', 'flag_from_banner', 'weathered_map', 'antique_book',
  'soap_clearing', 'present_dye', 'trapped_present', 'item_lore', 'safe'
].map(path => 'supplementaries:' + path))
const SUSPICIOUS = 'supplementaries:sus_crafting'
const TYPES = Object.freeze([...SPECIAL_TYPES, SUSPICIOUS])

// Read-only body readers. The special recipes' Java factories know their
// operation; the wire only carries their crafting-book category. Do not
// synthesize ingredients or a fixed output where no such fields were sent.
function readSupplementariesRecipe (type, packet, offset = 0) {
  if (!TYPES.includes(type)) throw new Error('Unsupported Supplementaries recipe serializer: ' + type)
  if (!Buffer.isBuffer(packet) || !Number.isSafeInteger(offset) || offset < 0 || offset > packet.length) {
    throw new Error('Invalid Supplementaries recipe buffer/offset')
  }
  const r = new Reader(packet.subarray(offset, offset + MAX_PACKET))
  const category = r.count(3)
  if (type !== SUSPICIOUS) return { value: { category }, size: r.pos }

  function readNested (decode) {
    const parsed = decode(r.buffer, r.pos)
    if (!Number.isSafeInteger(parsed?.size) || parsed.size <= 0) throw new Error('Invalid Supplementaries recipe field length')
    r.take(parsed.size)
    return parsed.value
  }
  const ingredient = readNested(readForgeIngredient)
  const result = readNested(readForgeSlot)
  return { value: { category, ingredient, result }, size: r.pos }
}

function createSupplementariesRecipeReaders () {
  return new Map(TYPES.map(type => [type, (packet, offset) => readSupplementariesRecipe(type, packet, offset)]))
}

module.exports = { JAR_SHA256, SPECIAL_TYPES, SUSPICIOUS, TYPES, readSupplementariesRecipe, createSupplementariesRecipeReaders }
