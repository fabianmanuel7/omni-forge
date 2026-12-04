'use strict'

const { installCommandRegistryEntries } = require('minecraft-protocol-forge/src/client/commandRegistry')
const minecraftData = require('minecraft-data')
const { installBaseRegistry } = require('../forge-stock')

const COMMAND_REGISTRY = 'minecraft:command_argument_type'
const RECIPES_REGISTRY = 'minecraft:recipe_serializer'
const REQUIRED_PARSERS = new Map([
  ['bookshelf:stages', ['array', { countType: 'i32', type: 'string' }]],
  ['bookshelf:font', 'void'],
  ['bookshelf:item_output', 'void']
])
const ingredientRows = ['array', { count: 'width', type: ['array', { count: 'height', type: 'ingredient' }] }]
const ingredientList = ['array', { countType: 'varint', type: 'ingredient' }]
const RECIPE_SCHEMAS = {
  // Exact Bookshelf serializers: shaped begins with i32 dimensions and
  // uses i32 damage, whereas shapeless puts category ahead of the result
  // and its damage value is a VarInt. Neither is the vanilla schema.
  'bookshelf:shaped_durability': ['container', [
    { name: 'width', type: 'i32' }, { name: 'height', type: 'i32' }, { name: 'group', type: 'string' },
    { name: 'ingredients', type: ingredientRows }, { name: 'result', type: 'slot' },
    { name: 'damage', type: 'i32' }, { name: 'category', type: 'varint' }
  ]],
  'bookshelf:shapeless_durability': ['container', [
    { name: 'group', type: 'string' }, { name: 'ingredients', type: ingredientList },
    { name: 'category', type: 'varint' }, { name: 'result', type: 'slot' }, { name: 'damage', type: 'varint' }
  ]]
}

function bookshelfCommandArgumentTypes () {
  return new Map([...REQUIRED_PARSERS].map(([key, schema]) => [key, structuredClone(schema)]))
}

function checkSnapshot (name, snapshot) {
  if (!snapshot || snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
    throw new Error('Unsupported ' + name + ' registry snapshot')
  }
}

function installGameStagesCommands (snapshot, client) {
  checkSnapshot(COMMAND_REGISTRY, snapshot)
  const base = []
  const additions = []
  for (const [key, value] of snapshot.entries) {
    (REQUIRED_PARSERS.has(key) ? additions : base).push({ key, value })
  }
  if (additions.length !== REQUIRED_PARSERS.size) throw new Error('Unexpected Bookshelf/GameStages parser set')
  installCommandRegistryEntries(client, base)
  const { types } = client.customPackets['1.20']
  const fields = types.forge_command_node[1].find(field => field.name === 'extraNodeData').type[1].fields[2][1]
  const mappings = fields.find(field => field.name === 'parser').type[1].mappings
  const properties = fields.find(field => field.name === 'properties').type[1].fields
  for (const { key, value } of additions) {
    if (Object.hasOwn(mappings, value) || Object.hasOwn(properties, key)) throw new Error('Duplicate Bookshelf command argument')
    mappings[value] = key
    properties[key] = structuredClone(REQUIRED_PARSERS.get(key))
  }
}

function installBookshelfRecipes (snapshot, client) {
  checkSnapshot(RECIPES_REGISTRY, snapshot)
  const entries = new Map(snapshot.entries)
  const addons = new Map()
  for (const name of Object.keys(RECIPE_SCHEMAS)) {
    if (!entries.has(name)) throw new Error('Missing Bookshelf recipe serializer ' + name)
    addons.set(name, entries.get(name))
    entries.delete(name)
  }
  const maps = installBaseRegistry(RECIPES_REGISTRY, { ...snapshot, entries })
  for (const [name, id] of addons) {
    maps.ids.set(id, name)
    maps.identifiers.set(name, id)
  }

  const holder = client.customPackets?.['1.20'] ?? {}
  if (holder.play?.toClient?.types?.packet_declare_recipes) throw new Error('Existing custom recipe mapping')
  const schema = structuredClone(minecraftData(client.version).protocol.play.toClient.types.packet_declare_recipes)
  const recipe = schema[1].find(field => field.name === 'recipes').type[1].type
  const variants = recipe[1].find(field => field.name === 'data').type[1].fields
  for (const [name, format] of Object.entries(RECIPE_SCHEMAS)) variants[name] = structuredClone(format)
  client.customPackets = {
    ...client.customPackets,
    '1.20': { ...holder,
      play: { ...holder.play, toClient: { ...holder.play?.toClient,
        types: { ...holder.play?.toClient?.types, packet_declare_recipes: schema }
      } }
    }
  }
  return maps
}

module.exports = { COMMAND_REGISTRY, RECIPES_REGISTRY, bookshelfCommandArgumentTypes, installGameStagesCommands, installBookshelfRecipes }
