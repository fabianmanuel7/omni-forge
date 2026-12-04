'use strict'

// Offline mixed serializer decoder. It is NOT installed in the general
// network client. When a serializer is not implemented, the entry boundary
// is unknown and the entire packet must be rejected, not skipped.
const { Reader, MAX_PACKET } = require('../codecs')
const { TYPES: CT, readCraftTweakerRecipe } = require('./crafttweaker-recipes')
const { TYPES: CREATE, SPECIAL_TYPES, readForgeIngredient, readForgeSlot, readCreateProcessingRecipe,
  readCreateSpecialRecipe } = require('./create-recipes')
const { TYPES: QUARK, readQuarkRecipe } = require('./quark-recipes')
const { TYPES: FOSSIL, readFossilRecipe } = require('./fossil-recipes')
const { farmersRecipeReaders } = require('./farmers-recipes')
const { createSupplementariesRecipeReaders } = require('./supplementaries-recipes')
const { sophisticatedRecipeReaders } = require('./sophisticated-recipes')
const FIXTURE_READERS = new Map([
  ...farmersRecipeReaders(), ...createSupplementariesRecipeReaders(), ...sophisticatedRecipeReaders()
])
const MAX_RECIPE_LIST = 20000
const MAX_LIST_BYTES = 16 * 1024 * 1024
const SPECIAL = new Set([
  'alexsmobs:bison_upgrade', 'alexsmobs:mimicream_repair', 'minecraft:crafting_decorated_pot',
  'quark:dye_item', 'zeta:dye_item', 'quark:elytra_duplication', 'quark:slab_to_block'
])
const SHAPED = new Set(['minecraft:crafting_shaped', 'bf_blockpack:crafting_shaped', 'patchouli:shaped_book_recipe'])
const SHAPELESS = new Set(['minecraft:crafting_shapeless', 'bf_blockpack:crafting_shapeless', 'patchouli:shapeless_book_recipe'])
const COOKING = new Set(['minecraft:smelting', 'minecraft:blasting', 'minecraft:smoking', 'minecraft:campfire_cooking'])
const STOCK_SPECIAL = new Set([
  'armordye', 'bookcloning', 'mapcloning', 'mapextending', 'firework_rocket', 'firework_star',
  'firework_star_fade', 'tippedarrow', 'bannerduplicate', 'shielddecoration', 'shulkerboxcoloring',
  'suspiciousstew', 'repairitem', 'decoratedpot'
].map(name => 'minecraft:crafting_special_' + name))

function bounded (buffer, offset) {
  return new Reader(buffer.subarray(offset, Math.min(buffer.length, offset + MAX_PACKET)))
}
function readClassicRecipe (type, buffer, offset) {
  const r = bounded(buffer, offset)
  const consume = callback => {
    const observed = callback(r.buffer, r.pos)
    r.take(observed.size)
    return observed.value
  }
  const ingredient = () => consume(readForgeIngredient)
  const slot = () => consume(readForgeSlot)
  const group = () => r.string(32767)
  const category = () => r.count(4)
  let value
  if (SPECIAL.has(type) || STOCK_SPECIAL.has(type)) value = { category: category() }
  else if (SHAPED.has(type)) {
    const width = r.count(64); const height = r.count(64)
    if (!width || !height || width * height > 256) throw new Error('Invalid Forge shaped recipe dimensions')
    value = { width, height, group: group(), category: category(),
      ingredients: Array.from({ length: width * height }, ingredient), result: slot(), showNotification: r.bool() }
  } else if (SHAPELESS.has(type)) {
    value = { group: group(), category: category(), ingredients: r.list(ingredient, 256), result: slot() }
  } else if (COOKING.has(type)) {
    value = { group: group(), category: category(), ingredient: ingredient(), result: slot(),
      experience: r.take(4).readFloatBE(0), cookTicks: r.count(0x7fffffff) }
    if (!Number.isFinite(value.experience)) throw new Error('Invalid recipe experience')
  } else if (type === 'minecraft:stonecutting') {
    value = { group: group(), ingredient: ingredient(), result: slot() }
  } else if (type === 'waystones:warp_plate') {
    const result = slot()
    const primary = ingredient()
    const secondary = r.list(ingredient, 4)
    if (secondary.length < 1) throw new Error('Missing Waystones secondary ingredient')
    value = { result, primary, secondary }
  } else if (type === 'minecraft:smithing_transform' || type === 'minecraft:smithing_trim') {
    value = { template: ingredient(), base: ingredient(), addition: ingredient() }
    if (type === 'minecraft:smithing_transform') value.result = slot()
  } else throw new Error('Unimplemented Forge recipe serializer ' + type)
  return { value, size: r.pos }
}
function readMixedRecipes (packet, extensions = new Map()) {
  if (!Buffer.isBuffer(packet) || packet.length > MAX_LIST_BYTES) throw new Error('Recipe packet exceeds total limit')
  const lead = bounded(packet, 0)
  const count = lead.count(MAX_RECIPE_LIST)
  let pos = lead.pos
  const recipes = new Map()
  for (let i = 0; i < count; i++) {
    const head = bounded(packet, pos)
    const type = head.resource(); const id = head.resource()
    pos += head.pos
    if (recipes.has(id)) throw new Error('Duplicate recipe id ' + id)
    let result
    try {
      if (extensions.has(type)) result = extensions.get(type)(packet, pos)
      else if (CT.includes(type)) result = readCraftTweakerRecipe(type, packet, pos)
      else if (CREATE.includes(type)) result = readCreateProcessingRecipe(type, packet, pos)
      else if (SPECIAL_TYPES.includes(type)) result = readCreateSpecialRecipe(type, packet, pos)
      else if (QUARK.includes(type)) result = readQuarkRecipe(type, packet, pos, readClassicRecipe)
      else if (FOSSIL.includes(type)) result = readFossilRecipe(type, packet, pos)
      else if (FIXTURE_READERS.has(type)) result = FIXTURE_READERS.get(type)(packet, pos)
      else result = readClassicRecipe(type, packet, pos)
    } catch (cause) {
      throw new Error('Recipe ' + id + ' [' + type + '] at byte ' + pos + ': ' + cause.message, { cause })
    }
    if (!Number.isInteger(result?.size) || result.size < 0 || result.size > MAX_PACKET ||
        result.size > packet.length - pos) throw new Error('Invalid recipe body size: ' + type)
    pos += result.size
    recipes.set(id, { type, data: result.value })
  }
  if (pos !== packet.length) throw new Error('Unexpected trailing recipe payload')
  return { recipes }
}
module.exports = { readMixedRecipes }
