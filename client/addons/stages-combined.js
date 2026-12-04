'use strict'
const { installCommandRegistryEntries } = require('minecraft-protocol-forge/src/client/commandRegistry')
const dec = require('./decursio-stages')
const game = require('./gamestages')
const { COMMAND_REGISTRY, MENU_REGISTRY, installDecursioMenu } = require('./decursio-registries')
const { RECIPES_REGISTRY, bookshelfCommandArgumentTypes, installBookshelfRecipes } = require('./gamestages-registries')

const REGISTRY_VERSION = 'stages-wired-1.20.1'
function installCombinedStageCommands (snapshot, client, extensions = new Map()) {
  if (!snapshot || snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
    throw new Error('Unsupported stage command registry snapshot')
  }
  const types = bookshelfCommandArgumentTypes()
  for (const name of ['stage_argument', 'restriction_argument', 'tooltip_argument']) {
    types.set('decursio_stages:' + name, 'void')
  }
  for (const [key, type] of extensions) {
    if (types.has(key)) throw new Error('Conflicting pinned command parser: ' + key)
    types.set(key, structuredClone(type))
  }
  const base = []
  const addons = []
  for (const [key, value] of snapshot.entries) ((types.has(key) ? addons : base)).push({ key, value })
  if (addons.length !== types.size) throw new Error('Missing expected combined stage command types')
  installCommandRegistryEntries(client, base)
  const fields = client.customPackets['1.20'].types.forge_command_node[1]
    .find(field => field.name === 'extraNodeData').type[1].fields[2][1]
  const mappings = fields.find(field => field.name === 'parser').type[1].mappings
  const properties = fields.find(field => field.name === 'properties').type[1].fields
  for (const { key, value } of addons) {
    if (Object.hasOwn(mappings, value) || Object.hasOwn(properties, key)) throw new Error('Duplicate stage argument type: ' + key)
    mappings[value] = key
    properties[key] = types.get(key)
  }
}

function makeStageProfile (identity = 'combined-stages-loopback') {
  const decursio = dec.createDecursioStagesAdapter()
  const gamestages = game.createGameStagesAdapter()
  const regs = {
    [COMMAND_REGISTRY]: installCombinedStageCommands,
    [MENU_REGISTRY]: installDecursioMenu,
    [RECIPES_REGISTRY]: installBookshelfRecipes
  }
  const channels = { [dec.CHANNEL]: decursio.handler, [game.CHANNEL]: gamestages.handler }
  const mods = [dec.MOD_ID, game.MOD_ID, 'bookshelf']
  return {
    profile: {
      identity, mods, channels: Object.fromEntries(Object.entries(channels).map(([k, v]) => [k, v.version])),
      registries: Object.fromEntries(Object.keys(regs).map(k => [k, REGISTRY_VERSION]))
    },
    handlers: {
      mods: Object.fromEntries(mods.map(id => [id, true])), channels,
      registries: Object.fromEntries(Object.entries(regs).map(([k, install]) => [k, { version: REGISTRY_VERSION, install }]))
    }, decursio, gamestages
  }
}
module.exports = { makeStageProfile, installCombinedStageCommands }
