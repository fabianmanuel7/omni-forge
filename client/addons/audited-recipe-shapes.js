'use strict'
const data = require('minecraft-data')
const { installBaseRegistry } = require('../forge-stock')
const REGISTRY = 'minecraft:recipe_serializer'
const vanillaDelegates = Object.freeze({
  'alexsmobs:bison_upgrade': 'minecraft:crafting_special_armordye',
  'alexsmobs:mimicream_repair': 'minecraft:crafting_special_armordye',
  'bf_blockpack:crafting_shaped': 'minecraft:crafting_shaped',
  'bf_blockpack:crafting_shapeless': 'minecraft:crafting_shapeless'
})
function variants (schema) {
  return schema[1].find(field => field.name === 'recipes').type[1].type[1]
    .find(field => field.name === 'data').type[1].fields
}
function recipeShapes (version = '1.20.1') {
  if (version !== '1.20.1') throw new Error('Recipe audit is scoped to Minecraft 1.20.1')
  const known = variants(data(version).protocol.play.toClient.types.packet_declare_recipes)
  return new Map(Object.entries(vanillaDelegates).map(([id, template]) => [id, structuredClone(known[template])]))
}
function installAuditedRecipeShapes (snapshot, client, baseline, shapes = recipeShapes(client.version)) {
  if (!snapshot || snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
    throw new Error('Unsupported recipe serializer mapping')
  }
  const entries = new Map(snapshot.entries); const addon = new Map()
  for (const [type] of shapes) {
    if (!entries.has(type)) throw new Error('Missing audited recipe type ' + type)
    addon.set(type, entries.get(type))
    entries.delete(type)
  }
  const reg = baseline ? baseline({ ...snapshot, entries }, client) : installBaseRegistry(REGISTRY, { ...snapshot, entries })
  for (const [type, id] of addon) {
    if (reg.ids.has(id) || reg.identifiers.has(type)) throw new Error('Recipe registry collision: ' + type)
    reg.ids.set(id, type); reg.identifiers.set(type, id)
  }
  const existing = client.customPackets?.['1.20'] ?? {}
  const current = existing.play?.toClient?.types?.packet_declare_recipes ??
    data(client.version).protocol.play.toClient.types.packet_declare_recipes
  const schema = structuredClone(current)
  const next = variants(schema)
  for (const [type, shape] of shapes) {
    if (Object.hasOwn(next, type)) throw new Error('Conflicting recipe wire shape: ' + type)
    next[type] = structuredClone(shape)
  }
  client.customPackets = {
    ...client.customPackets,
    '1.20': { ...existing, play: { ...existing.play, toClient: { ...existing.play?.toClient,
      types: { ...existing.play?.toClient?.types, packet_declare_recipes: schema } } } }
  }
  return reg
}
module.exports = { REGISTRY, recipeShapes, installAuditedRecipeShapes }
