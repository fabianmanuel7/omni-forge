'use strict'
const { installCommandRegistryEntries } = require('minecraft-protocol-forge/src/client/commandRegistry')

const COMMAND_REGISTRY = 'minecraft:command_argument_type'
const PONDER_CONFIG_PATH = 'ponder:config_path'

// Exact Ponder 1.0.91 uses a context-free SingletonArgumentInfo, so command
// tree nodes carry no argument-specific properties. This does not invoke a
// command or implement parsing of a user's typed config path.
function ponderCommandArgumentTypes () {
  return new Map([[PONDER_CONFIG_PATH, 'void']])
}

function installPonderCommands (snapshot, client) {
  if (!snapshot || snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
    throw new Error('Unsupported Ponder command registry snapshot')
  }
  const parserId = snapshot.entries.get(PONDER_CONFIG_PATH)
  if (!Number.isInteger(parserId) || parserId < 0) throw new Error('Missing exact Ponder command parser')
  const base = [...snapshot.entries].filter(([key]) => key !== PONDER_CONFIG_PATH)
    .map(([key, value]) => ({ key, value }))
  installCommandRegistryEntries(client, base)
  const fields = client.customPackets['1.20'].types.forge_command_node[1]
    .find(field => field.name === 'extraNodeData').type[1].fields[2][1]
  const table = fields.find(field => field.name === 'parser').type[1].mappings
  const properties = fields.find(field => field.name === 'properties').type[1].fields
  if (Object.hasOwn(table, parserId) || Object.hasOwn(properties, PONDER_CONFIG_PATH)) {
    throw new Error('Duplicate Ponder command parser')
  }
  table[parserId] = PONDER_CONFIG_PATH
  properties[PONDER_CONFIG_PATH] = 'void'
}
module.exports = { COMMAND_REGISTRY, PONDER_CONFIG_PATH, ponderCommandArgumentTypes, installPonderCommands }
