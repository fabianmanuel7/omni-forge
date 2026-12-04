'use strict'

const { RESOURCE } = require('./codecs')
const { TIER_CHANNEL, TIER_VERSION } = require('./forge-stock')

class ClientFailure extends Error {
  constructor (stage, code, message) {
    super(message)
    this.stage = stage
    this.code = code
  }
}

function fail (stage, code, reason) { throw new ClientFailure(stage, code, reason) }

const CORE = Object.freeze({
  'fml:handshake': 'FML3',
  'minecraft:register': 'FML3',
  'minecraft:unregister': 'FML3',
  [TIER_CHANNEL]: TIER_VERSION
})
const MOD = /^[a-z][a-z0-9_]{0,63}$/

function buildPolicy (profile = {}, handlers = {}) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) fail('config', 'PROFILE_INVALID', 'Expected an object.')
  const { identity = 'forge-core', mods = [], channels = {}, registries = {}, datapackRegistries = {}, configurationFiles = {} } = profile
  if (!profile || typeof profile !== 'object' || typeof identity !== 'string' || !identity || identity.length > 80 ||
      !Array.isArray(mods) || mods.length > 1024 || mods.some(mod => typeof mod !== 'string' || !MOD.test(mod))) {
    fail('config', 'PROFILE_INVALID', 'Expected a named profile and valid explicit mod IDs.')
  }
  for (const [key, value] of Object.entries(profile)) {
    if (!['identity', 'mods', 'channels', 'registries', 'datapackRegistries', 'configurationFiles'].includes(key) || value === null) {
      fail('config', 'PROFILE_INVALID', 'Unrecognized profile field: ' + key)
    }
  }
  if (new Set(mods).size !== mods.length) fail('config', 'PROFILE_INVALID', 'Duplicate mod IDs.')
  for (const mod of mods) {
    if (!Object.hasOwn(handlers, 'mods') || !Object.hasOwn(handlers.mods, mod) || handlers.mods[mod] !== true) {
      fail('config', 'MOD_HANDLER_MISSING', 'No local implementation for mod ' + mod)
    }
  }
  const verifyMaps = (expected, actual, verify, description, validKey = RESOURCE) => {
    if (!expected || typeof expected !== 'object' || Array.isArray(expected)) {
      fail('config', 'PROFILE_INVALID', 'Expected a map of ' + description)
    }
    return new Map(Object.entries(expected).map(([key, version]) => {
      if (!validKey.test(key) || typeof version !== 'string' || !version || version.length > 256) {
        fail('config', 'PROFILE_INVALID', 'Invalid ' + description + ' entry: ' + key)
      }
      const handler = Object.hasOwn(actual, key) && actual[key]
      if (!handler || handler.version !== version || !verify(handler)) {
        fail('config', 'HANDLER_MISSING', 'No local implementation for ' + description + ' ' + key + ' at ' + version)
      }
      return [key, handler]
    }))
  }
  for (const channel of Object.keys(channels)) {
    if (Object.hasOwn(CORE, channel)) fail('config', 'PROFILE_INVALID', 'Core channels cannot be redefined.')
  }
  return {
    identity,
    mods: [...mods],
    channels: verifyMaps(channels, handlers.channels ?? {}, h => typeof h.play === 'function', 'channel'),
    registries: verifyMaps(registries, handlers.registries ?? {}, h => typeof h.install === 'function', 'registry'),
    datapackRegistries: verifyMaps(datapackRegistries, handlers.datapackRegistries ?? {}, h => typeof h.decode === 'function', 'datapack registry'),
    configurationFiles: verifyMaps(configurationFiles, handlers.configurationFiles ?? {}, h => typeof h.load === 'function',
      'configuration file', /^[a-zA-Z0-9_.-]{1,100}\.toml$/)
  }
}

function expandedStatus (forgeData) {
  if (!Array.isArray(forgeData.channels) || !Array.isArray(forgeData.mods)) {
    fail('preflight', 'INVALID_FML_STATUS', 'Forge status has no inventory.')
  }
  return {
    truncated: forgeData.truncated ?? false,
    channels: forgeData.channels.map(entry => ({ name: entry.res ?? entry.name, version: entry.version, required: entry.required })),
    mods: forgeData.mods.map(entry => ({ id: entry.modId ?? entry.id, version: entry.modmarker ?? entry.version }))
  }
}

function checkStatus (status, policy, options, decodePacked) {
  if (status?.version?.protocol !== 763) fail('preflight', 'UNSUPPORTED_PROTOCOL', 'Expected Minecraft 1.20.1 protocol 763.')
  if (options.vanilla) {
    if (status.forgeData || status.modinfo) fail('preflight', 'VANILLA_FORGE_MISMATCH', 'Vanilla control cannot join a modded endpoint.')
    return null
  }
  const fml = status.forgeData
  if (fml?.fmlNetworkVersion !== 3) fail('preflight', 'UNSUPPORTED_FML', 'Expected Forge FML3 status.')
  let inventory
  const packed = typeof fml.d === 'string'
  try {
    inventory = packed ? decodePacked(fml.d) : expandedStatus(fml)
  } catch (err) {
    if (err instanceof ClientFailure) throw err
    fail('preflight', 'INVALID_FML_STATUS', err.message)
  }
  if (inventory.truncated !== false) fail('preflight', 'INCOMPLETE_FML_STATUS', 'Forge status inventory is truncated.')
  const channels = new Map()
  const unsupported = []
  for (const entry of inventory.channels) {
    if (!RESOURCE.test(entry.name ?? '') || typeof entry.version !== 'string' ||
        typeof entry.required !== 'boolean' || channels.has(entry.name)) {
      fail('preflight', 'INVALID_FML_STATUS', 'Invalid or repeated channel in Forge status.')
    }
    channels.set(entry.name, entry)
    const version = CORE[entry.name] ?? policy.channels.get(entry.name)?.version
    // Both representations use ChannelData.required in Forge 47.4.10.
    // Its producer actually sets it to tryClientVersionOnServer(ABSENT).
    if (!entry.required && version !== entry.version) unsupported.push(entry.name + '@' + entry.version)
  }
  // A local diagnostic may collect the real server response after a known
  // preflight mismatch. Its FML reply still lists only implemented channels.
  if (unsupported.length && !(options.localTest === true && options.diagnosticJoin === true &&
      (options.host === '127.0.0.1' || options.host === '::1'))) {
    fail('preflight', 'REQUIRED_CHANNEL_UNSUPPORTED', 'No installed handler for ' +
      unsupported.length + ' required channels: ' + unsupported.slice(0, 12).sort().join(', '))
  }
  return { channels, modCount: inventory.mods.length, packed, unsupportedChannels: unsupported.sort() }
}

module.exports = { buildPolicy, checkStatus, CORE, MOD, ClientFailure, fail }
