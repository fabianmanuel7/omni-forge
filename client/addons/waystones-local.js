'use strict'

// This is an isolated local fixture driver, not the main OmniForge launcher.
const assert = require('node:assert/strict')
const protocol = require('minecraft-protocol')
const data = require('minecraft-data')
const { runSession } = require('../session')
const { installBaseRegistry } = require('../forge-stock')
const { decodePackedStatus } = require('../../tools/status-inventory')
const { MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, decodeWaystonesClientbound, createWaystonesAdapter } = require('./waystones')
const { CHANNEL: BALM_CHANNEL, CHANNEL_VERSION: BALM_VERSION, createWaystonesBalmAdapter } = require('./waystones-balm')
const { RECIPE, waystonesRecipeTypes, validateWaystonesRecipe } = require('./waystones-recipe')
const STONE_ID = '12345678-1234-5678-9abc-0123456789ab'
const TYPES = ['black', 'blue', 'brown', 'cyan', 'gray', 'green', 'light_blue', 'light_gray', 'lime', 'magenta',
  'orange', 'pink', 'purple', 'red', 'white', 'yellow'].map(color => color + '_sharestone')
const BLOCKS = [...TYPES, 'blackstone_waystone', 'deepslate_waystone', 'end_stone_waystone',
  'mossy_waystone', 'portstone', 'sandy_waystone', 'sharestone', 'warp_plate', 'waystone']
const RECIPES = 'minecraft:recipe_serializer'
const REGISTRIES = {
  'minecraft:item': [...BLOCKS, 'attuned_shard', 'bound_scroll', 'crumbling_attuned_shard', 'return_scroll',
    'warp_dust', 'warp_scroll', 'warp_stone'],
  'minecraft:block': BLOCKS,
  'minecraft:block_entity_type': ['portstone', 'sharestone', 'warp_plate', 'waystone'],
  'minecraft:menu': ['sharestone_selection', 'warp_plate', 'waystone_selection', 'waystone_settings'],
  [RECIPES]: ['warp_plate']
}

function snapshotMappings (name, snapshot, client) {
  if (!snapshot) throw new Error('Missing local Waystones registry snapshot: ' + name)
  const entries = new Map(snapshot.entries)
  const additions = []
  for (const nameWithoutNamespace of REGISTRIES[name]) {
    const id = 'waystones:' + nameWithoutNamespace
    if (!entries.has(id)) throw new Error('Missing expected Waystones fixture resource ' + id)
    additions.push([id, entries.get(id)])
    entries.delete(id)
  }
  const mappings = installBaseRegistry(name, { ...snapshot, entries })
  for (const [id, code] of additions) {
    if (mappings.ids.has(code)) throw new Error('Duplicated local Waystones resource number')
    mappings.ids.set(code, id)
    mappings.identifiers.set(id, code)
  }
  if (name === RECIPES) {
    const current = client.customPackets?.['1.20'] ?? {}
    const schema = structuredClone(current.play?.toClient?.types?.packet_declare_recipes ??
      data(client.version).protocol.play.toClient.types.packet_declare_recipes)
    const recipeType = schema[1].find(field => field.name === 'recipes').type[1].type
    const variants = recipeType[1].find(field => field.name === 'data').type[1].fields
    for (const [key, type] of waystonesRecipeTypes()) {
      if (Object.hasOwn(variants, key)) throw new Error('Duplicated local Waystones recipe type')
      variants[key] = type
    }
    client.customPackets = { ...client.customPackets, '1.20': { ...current, play: { ...current.play,
      toClient: { ...current.play?.toClient,
        types: { ...current.play?.toClient?.types, packet_declare_recipes: schema } } } } }
  }
  return mappings
}

const write = (event, fields) => console.log(JSON.stringify({ event, ...fields }))
async function main () {
  const [port, duration = '26'] = process.argv.slice(2)
  if (!/^\d+$/.test(port ?? '') || !/^\d+$/.test(duration)) throw new Error('Usage: node waystones-local.js PORT [DURATION_SECONDS]')
  const identity = 'waystones-loopback-14.1.20'
  const adapter = createWaystonesAdapter()
  const balm = createWaystonesBalmAdapter()
  const fixtures = new Set()
  const recipes = new Set()
  await runSession({
    host: '127.0.0.1', port: Number(port), username: 'WaystonesLocal', localTest: true,
    duration: Number(duration), requireKeepalive: true,
    profile: { identity, mods: [MOD_ID, 'balm'], channels: { [CHANNEL]: CHANNEL_VERSION, [BALM_CHANNEL]: BALM_VERSION },
      registries: Object.fromEntries(Object.keys(REGISTRIES).map(key => [key, identity])) }, report: write
  }, {
    decodePackedStatus (packed) {
      const inventory = decodePackedStatus(packed)
      const names = new Map(inventory.mods.map(mod => [mod.id, mod.version]))
      // Balm embeds the pinned Kuma input API; it adds no custom channel
      // declarations to this fixture.
      assert.deepEqual([...names.keys()].sort(), ['balm', 'forge', 'kuma_api', 'minecraft', 'omniwaystonesdiag', 'waystones'])
      if (![MOD_VERSION, null, '', 'ANY'].includes(names.get(MOD_ID))) throw new Error('Wrong Waystones test version')
      return inventory
    },
    protocol: {
      ...protocol,
      async ping (options) {
        const reply = await protocol.ping(options)
        if (typeof reply?.forgeData?.d !== 'string') throw new Error('Expected packed Forge status for checked loopback fixture')
        return reply
      },
      createClient (options) {
        const client = protocol.createClient(options)
        client.on('declare_recipes', packet => {
          for (const recipe of packet.recipes) {
            if (recipe.type !== RECIPE) continue
            const fields = validateWaystonesRecipe(recipe.data)
            if ((recipe.recipeId === 'waystones:attuned_shard' && fields.result.itemCount === 1) ||
                (recipe.recipeId === 'waystones:crumbling_attuned_shard' && fields.result.itemCount === 4)) {
              recipes.add(recipe.recipeId)
            }
          }
        })
        client.on('custom_payload', ({ channel, data }) => {
          if (channel !== CHANNEL) return
          // Actual synthetic values leave no ambiguity with normal login syncs.
          // The adapter independently handles these same packets.
          const decoded = decodeWaystonesClientbound(data)
          if ((decoded.kind === 'update' && decoded.stone.uid === STONE_ID) ||
              (decoded.kind === 'known' && decoded.stones.some(stone => stone.uid === STONE_ID)) ||
              (decoded.kind === 'teleport_effect' && decoded.pos.x === -345) ||
              (decoded.kind === 'cooldowns' && decoded.inventoryButtonUntil === 123456789012345n) ||
              decoded.kind === 'config') fixtures.add(decoded.kind)
        })
        return client
      }
    },
    handlers: {
      mods: { [MOD_ID]: true, balm: true }, channels: { [CHANNEL]: adapter.handler, [BALM_CHANNEL]: balm.handler },
      registries: Object.fromEntries(Object.keys(REGISTRIES).map(name => [name,
        { version: identity, install: (snapshot, client) => snapshotMappings(name, snapshot, client) }]))
    }
  })
  if (fixtures.size !== 5 || recipes.size !== 2 || Object.keys(balm.state() ?? {}).length !== 4 ||
      !adapter.state().stones.some(stone => stone.uid === STONE_ID)) {
    throw new Error('Missing real Waystones fixture packets or recipes: ' + JSON.stringify({ messages: [...fixtures], recipes: [...recipes] }))
  }
  write('waystones_loopback_verified', { messages: fixtures.size, recipes: recipes.size, balmConfigCategories: 4 })
}
if (require.main === module) {
  main().catch(error => {
    write('failure', { stage: error.stage ?? 'waystones_fixture', code: error.code ?? 'FIXTURE_ERROR', message: error.message })
    process.exitCode = 1
  })
}

module.exports = { snapshotMappings }
