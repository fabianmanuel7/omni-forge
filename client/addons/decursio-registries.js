'use strict'

const { installCommandRegistryEntries } = require('minecraft-protocol-forge/src/client/commandRegistry')
const { installBaseRegistry } = require('../forge-stock')

const COMMAND_REGISTRY = 'minecraft:command_argument_type'
const MENU_REGISTRY = 'minecraft:menu'
const MENU = 'decursio_stages:restrict_menu'
const TYPES = new Set(['stage_argument', 'restriction_argument', 'tooltip_argument'].map(key => 'decursio_stages:' + key))

function checkNoRemaps (name, snapshot) {
  if (!snapshot || snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
    throw new Error('Unsupported ' + name + ' registry snapshot')
  }
}

function installDecursioCommands (snapshot, client) {
  checkNoRemaps(COMMAND_REGISTRY, snapshot)
  const stockEntries = []
  const addonEntries = []
  for (const [key, value] of snapshot.entries) {
    (TYPES.has(key) ? addonEntries : stockEntries).push({ key, value })
  }
  if (addonEntries.length !== TYPES.size) throw new Error('Unexpected Decursio command types')
  installCommandRegistryEntries(client, stockEntries)
  const { types } = client.customPackets['1.20']
  const node = types.forge_command_node
  const fields = node[1].find(field => field.name === 'extraNodeData').type[1].fields[2][1]
  const mappings = fields.find(field => field.name === 'parser').type[1].mappings
  const properties = fields.find(field => field.name === 'properties').type[1].fields
  for (const { key, value } of addonEntries) {
    if (Object.hasOwn(mappings, value) || Object.hasOwn(properties, key)) {
      throw new Error('Duplicate Decursio singleton parser')
    }
    // All three register SingletonArgumentInfo in the audited Java build.
    // The wire template consumes no bytes; no command is ever executed.
    mappings[value] = key
    properties[key] = 'void'
  }
}

function installDecursioMenu (snapshot) {
  checkNoRemaps(MENU_REGISTRY, snapshot)
  if (!snapshot.entries.has(MENU)) throw new Error('Missing audited Decursio menu type')
  const entries = new Map(snapshot.entries)
  const wireId = entries.get(MENU)
  entries.delete(MENU)
  const result = installBaseRegistry(MENU_REGISTRY, { ...snapshot, entries })
  result.ids.set(wireId, MENU)
  result.identifiers.set(MENU, wireId)
  return result
}

module.exports = { COMMAND_REGISTRY, MENU_REGISTRY, installDecursioCommands, installDecursioMenu }
