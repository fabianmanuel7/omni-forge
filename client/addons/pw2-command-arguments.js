'use strict'

const { RESOURCE } = require('../codecs')

const COMMAND_REGISTRY = 'minecraft:command_argument_type'
const VANILLA_BACKPORT_VERSION = '1.2.2'
const TEAM_COLOR = 'minecraft:team_color'
const HEX_COLOR = 'minecraft:hex_color'

// PW2 9.3.0's VanillaBackport 1.2.2 registers these two names with
// SingletonArgumentInfo. Only the argument template consumes zero bytes;
// the node and numeric parser ID are still decoded by the stock codec.
function pw2ColorCommandArgumentTypes () {
  return new Map([[TEAM_COLOR, 'void'], [HEX_COLOR, 'void']])
}

// Deliberately partial: unknown entries must be rejected by the native
// Forge command installer, not silently removed or treated as void.
function installPw2ColorCommandArguments (snapshot, client) {
  if (client?.version !== '1.20.1' || !(snapshot?.entries instanceof Map) ||
      !(snapshot.aliases instanceof Map) || !(snapshot.overrides instanceof Map) ||
      !Array.isArray(snapshot.blocked) || snapshot.aliases.size || snapshot.overrides.size ||
      snapshot.blocked.length || snapshot.entries.size > 512) {
    throw new Error('Unexpected PW2 command registry snapshot')
  }
  const schemas = pw2ColorCommandArgumentTypes()
  const additions = new Map()
  const base = []
  const seen = new Set()
  for (const [key, value] of snapshot.entries) {
    if (typeof key !== 'string' || key.length > 256 || !RESOURCE.test(key) ||
        !Number.isInteger(value) || value < 0 || value > 0x7fffffff || seen.has(value)) {
      throw new Error('Invalid or duplicate PW2 command argument')
    }
    seen.add(value)
    if (schemas.has(key)) additions.set(key, value)
    else base.push({ key, value })
  }
  if (additions.size !== schemas.size) throw new Error('Missing audited VanillaBackport command argument')

  // Use minecraft-protocol-forge's session-isolated schema. Never mutate
  // the shared minecraft-data schema or require a hard-coded runtime ID.
  const { installCommandRegistryEntries } = require('minecraft-protocol-forge/src/client/commandRegistry')
  installCommandRegistryEntries(client, base)
  const fields = client.customPackets['1.20'].types.forge_command_node[1]
    .find(field => field.name === 'extraNodeData').type[1].fields[2][1]
  const mapping = fields.find(field => field.name === 'parser').type[1].mappings
  const properties = fields.find(field => field.name === 'properties').type[1]
  const template = properties.fields
  // ProtoDef's compiled mapper preserves an unknown wire number, while a
  // properties switch with no default would consume zero bytes for it.
  // Reject the whole command-tree packet instead: the always-present root
  // index cannot follow a fallback that consumes the remaining frame.
  properties.default = 'restBuffer'
  for (const [key, id] of additions) {
    if (Object.hasOwn(mapping, id) || Object.hasOwn(template, key)) throw new Error('Conflicting PW2 command argument')
    mapping[id] = key
    template[key] = schemas.get(key)
  }
}

module.exports = { COMMAND_REGISTRY, VANILLA_BACKPORT_VERSION, pw2ColorCommandArgumentTypes, installPw2ColorCommandArguments }
