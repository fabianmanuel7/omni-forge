'use strict'

const data = require('minecraft-data')
const { installBaseRegistry } = require('../forge-stock')

const ITEM_REGISTRY = 'minecraft:item'
const SOUND_REGISTRY = 'minecraft:sound_event'
const RECIPES_REGISTRY = 'minecraft:recipe_serializer'
const ITEM = 'patchouli:guide_book'
const SOUND_OPEN = 'patchouli:book_open'
const SOUND_FLIP = 'patchouli:book_flip'
const SHAPED = 'patchouli:shaped_book_recipe'
const SHAPELESS = 'patchouli:shapeless_book_recipe'

function extendRegistry (name, snapshot, required) {
  if (!snapshot) throw new Error('Missing Patchouli registry snapshot: ' + name)
  const entries = new Map(snapshot.entries)
  const addon = new Map()
  for (const key of required) {
    if (!entries.has(key)) throw new Error('Missing Patchouli resource ' + key)
    addon.set(key, entries.get(key))
    entries.delete(key)
  }
  const map = installBaseRegistry(name, { ...snapshot, entries })
  for (const [key, id] of addon) {
    if (map.ids.has(id)) throw new Error('Duplicate Patchouli mapping')
    map.ids.set(id, key)
    map.identifiers.set(key, id)
  }
  return map
}

const installPatchouliItems = snapshot => extendRegistry(ITEM_REGISTRY, snapshot, [ITEM])
const installPatchouliSounds = snapshot => extendRegistry(SOUND_REGISTRY, snapshot, [SOUND_OPEN, SOUND_FLIP])

function getVariants (schema) {
  const recipe = schema[1].find(field => field.name === 'recipes').type[1].type
  return recipe[1].find(field => field.name === 'data').type[1].fields
}

function patchouliRecipeTypes (version = '1.20.1') {
  const variants = getVariants(data(version).protocol.play.toClient.types.packet_declare_recipes)
  // Audited BookRecipeSerializer delegates its wire methods to the vanilla
  // serializer. The book resource is used server-side only; no extra bytes.
  return new Map([[SHAPED, structuredClone(variants['minecraft:crafting_shaped'])],
    [SHAPELESS, structuredClone(variants['minecraft:crafting_shapeless'])]])
}

function installPatchouliRecipes (snapshot, client) {
  const recipes = patchouliRecipeTypes(client.version)
  const map = extendRegistry(RECIPES_REGISTRY, snapshot, recipes.keys())
  const existing = client.customPackets?.['1.20'] ?? {}
  const type = existing.play?.toClient?.types?.packet_declare_recipes ??
    data(client.version).protocol.play.toClient.types.packet_declare_recipes
  const schema = structuredClone(type)
  const variants = getVariants(schema)
  for (const [key, value] of recipes) {
    if (Object.hasOwn(variants, key)) throw new Error('Already installed Patchouli recipe ' + key)
    variants[key] = value
  }
  client.customPackets = {
    ...client.customPackets,
    '1.20': {
      ...existing,
      play: { ...existing.play, toClient: { ...existing.play?.toClient,
        types: { ...existing.play?.toClient?.types, packet_declare_recipes: schema }
      } }
    }
  }
  return map
}

module.exports = { ITEM_REGISTRY, SOUND_REGISTRY, RECIPES_REGISTRY, ITEM, SOUND_OPEN, SOUND_FLIP, SHAPED, SHAPELESS,
  installPatchouliItems, installPatchouliSounds, installPatchouliRecipes, patchouliRecipeTypes }
