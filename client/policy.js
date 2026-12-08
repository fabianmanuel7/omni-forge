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
const RESERVED_LOGIN_CHANNELS = new Set(['fml:play', 'fml:loginwrapper', ...Object.keys(CORE)])
const MAX_PHASE_CHANNELS = 16
const MAX_EARLY_LOGIN_BYTES = 64 * 1024
const boundedBytes = n => Number.isSafeInteger(n) && n > 0 && n <= MAX_EARLY_LOGIN_BYTES

// Audited roles for the exact PW2 build. A login-only SimpleChannel belongs
// in Forge's mod list after its login exchange, not in the PLAY dispatcher.
const LOGIN_ONLY_VERSIONS = Object.freeze({
  'tacz:handshake': '1.0.14',
  'tacztweaks:handshake': '2.15'
})
const isLoginOnlyChannel = name => Object.hasOwn(LOGIN_ONLY_VERSIONS, name)
const auditedByPolicy = new WeakMap()
const hasEarlyLogin = policy => policy.earlyLogin?.size > 0 || auditedByPolicy.has(policy)
const earlyLoginCompleted = (policy, name) => {
  const audited = auditedByPolicy.get(policy)?.get(name)
  return !audited || audited.getState() !== undefined
}
const decodeEarlyLogin = (policy, name, payload) => {
  const local = auditedByPolicy.get(policy)?.get(name) ?? policy.earlyLogin?.get(name)
  const decode = local.decode
  return decode(payload)
}
const capabilityVersion = (policy, name) => isLoginOnlyChannel(name)
  ? auditedByPolicy.get(policy)?.get(name)?.version
  : CORE[name] ?? policy.channels.get(name)?.version

function * earlyLoginEntries (policy) {
  const audited = auditedByPolicy.get(policy)
  for (const [name, handler] of policy.earlyLogin ?? []) {
    if (!audited?.has(name)) yield [name, handler]
  }
  for (const [name, handler] of audited ?? []) yield [name, handler.meta]
}

function getEarlyLoginMeta (policy, name) {
  return auditedByPolicy.get(policy)?.get(name)?.meta ?? policy.earlyLogin?.get(name)
}

function makeLoginOnly (name, version, factories) {
  if (!isLoginOnlyChannel(name) || LOGIN_ONLY_VERSIONS[name] !== version) {
    fail('config', 'PROFILE_INVALID', 'Unsupported login-only channel or version: ' + name)
  }
  // Compare canonical factory identity, not an externally supplied version or
  // decoder shape. Require the audited modules only for explicitly opted-in
  // sessions, and build fresh state in this policy, not in a shared factory.
  let expectedFactory
  let create
  if (name === 'tacz:handshake') {
    expectedFactory = require('./addons/pw2-tacz-entity-sync').createPw2TaCzEntityMappingSession
    create = () => {
      const { handler, getMapping } = expectedFactory()
      return { handler, getState: getMapping }
    }
  } else {
    expectedFactory = require('./addons/pw2-tacz-tweaks').createPw2TaczTweaksEarlyLogin
    create = () => {
      let snapshot
      const handler = expectedFactory(next => {
        if (snapshot) throw new Error('PW2 TaCZ Tweaks config already installed in this session')
        snapshot = next
      })
      return { handler, getState: () => snapshot }
    }
  }
  if (!factories || !Object.hasOwn(factories, name) || factories[name] !== expectedFactory) {
    fail('config', 'HANDLER_MISSING', 'No audited local factory for login-only channel ' + name)
  }
  const { handler, getState } = create()
  const { version: v, maxBytes, reply, maxReplyBytes, decode } = handler
  if (v !== version || typeof decode !== 'function' || typeof getState !== 'function' || !boundedBytes(maxBytes) ||
      (name === 'tacz:handshake' ? reply !== 'wrapped' || maxReplyBytes !== 1
        : reply !== 'none' || maxReplyBytes !== undefined)) {
    fail('config', 'HANDLER_MISSING', 'Invalid audited local handler for login-only channel ' + name)
  }
  const meta = Object.freeze({ version, maxBytes, reply, maxReplyBytes })
  const publicState = Object.freeze({ version, getState })
  return Object.freeze({ version, meta, publicState, decode, getState })
}


function buildPolicy (profile = {}, handlers = {}) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) fail('config', 'PROFILE_INVALID', 'Expected an object.')
  const { identity = 'forge-core', mods = [], channels = {}, earlyLogin = {}, postLogin = {}, loginOnly = {}, registries = {}, datapackRegistries = {}, configurationFiles = {} } = profile
  if (!profile || typeof profile !== 'object' || typeof identity !== 'string' || !identity || identity.length > 80 ||
      !Array.isArray(mods) || mods.length > 1024 || mods.some(mod => typeof mod !== 'string' || !MOD.test(mod))) {
    fail('config', 'PROFILE_INVALID', 'Expected a named profile and valid explicit mod IDs.')
  }
  for (const [key, value] of Object.entries(profile)) {
    if (!['identity', 'mods', 'channels', 'earlyLogin', 'postLogin', 'loginOnly', 'registries', 'datapackRegistries', 'configurationFiles'].includes(key) || value === null) {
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
    if (channel === 'inventorysorter:net' && (identity !== 'pw2-9.3.0-login-candidate' ||
        !Object.hasOwn(configurationFiles, 'inventorysorter-server.toml') || configurationFiles['inventorysorter-server.toml'] !== '23.0.11')) {
      fail('config', 'PROFILE_INVALID', 'Inventory Sorter requires the stock PW2 candidate and typed server configuration.')
    }
    if (Object.hasOwn(CORE, channel)) fail('config', 'PROFILE_INVALID', 'Core channels cannot be redefined.')
    if (isLoginOnlyChannel(channel)) fail('config', 'PROFILE_INVALID', 'Login-only channels cannot have PLAY handlers: ' + channel)
  }
  let playHandlers = handlers.channels ?? {}
  const seasonChannel = 'sereneseasons:main'
  if (identity === 'pw2-9.3.0-login-candidate' && Object.hasOwn(channels, seasonChannel)) {
    const { VERSION, createPw2LiveSereneSeasonsHandler } = require('./addons/pw2-serene-seasons')
    if (channels[seasonChannel] !== VERSION ||
        !Object.hasOwn(playHandlers, seasonChannel) || playHandlers[seasonChannel] !== createPw2LiveSereneSeasonsHandler) {
      fail('config', 'HANDLER_MISSING', 'Expected the audited PW2 Serene Seasons factory.')
    }
    playHandlers = { ...playHandlers, [seasonChannel]: createPw2LiveSereneSeasonsHandler() }
  }
  const glitchChannel = 'glitchcore:config_sync'
  if (identity === 'pw2-9.3.0-login-candidate' && Object.hasOwn(channels, glitchChannel)) {
    const { VERSION, createGlitchCoreConfigHandler } = require('./addons/pw2-glitchcore')
    if (channels[glitchChannel] !== VERSION ||
        !Object.hasOwn(playHandlers, glitchChannel) || playHandlers[glitchChannel] !== createGlitchCoreConfigHandler) {
      fail('config', 'HANDLER_MISSING', 'Expected the audited PW2 GlitchCore config factory.')
    }
    playHandlers = { ...playHandlers, [glitchChannel]: createGlitchCoreConfigHandler() }
  }
  const witherChannel = 'wither_spawn_animation:wither_spawn_animation'
  if (identity === 'pw2-9.3.0-login-candidate' && Object.hasOwn(channels, witherChannel)) {
    const { VERSION, createPw2LiveWitherHandler } = require('./addons/pw2-wither')
    if (channels[witherChannel] !== VERSION ||
        !Object.hasOwn(playHandlers, witherChannel) || playHandlers[witherChannel] !== createPw2LiveWitherHandler) {
      fail('config', 'HANDLER_MISSING', 'Expected the audited PW2 Wither factory.')
    }
    playHandlers = { ...playHandlers, [witherChannel]: createPw2LiveWitherHandler() }
  }
  const configLibChannel = 'supermartijn642configlib:sync_configs'
  if (identity === 'pw2-9.3.0-login-candidate' && Object.hasOwn(channels, configLibChannel)) {
    const { VERSION, createPw2LiveConfigLibHandler } = require('./addons/pw2-supermartijn')
    if (channels[configLibChannel] !== VERSION ||
        !Object.hasOwn(playHandlers, configLibChannel) || playHandlers[configLibChannel] !== createPw2LiveConfigLibHandler) {
      fail('config', 'HANDLER_MISSING', 'Expected the audited PW2 ConfigLib factory.')
    }
    playHandlers = { ...playHandlers, [configLibChannel]: createPw2LiveConfigLibHandler() }
  }
  const farmerChannel = 'farmersdelight:main'
  if (identity === 'pw2-9.3.0-login-candidate' && Object.hasOwn(channels, farmerChannel)) {
    const { VERSION, createPw2FarmersDelightHandler } = require('./addons/pw2-farmers-delight')
    if (channels[farmerChannel] !== VERSION || !Object.hasOwn(playHandlers, farmerChannel) ||
        playHandlers[farmerChannel] !== createPw2FarmersDelightHandler ||
        Object.hasOwn(earlyLogin, farmerChannel) || Object.hasOwn(postLogin, farmerChannel)) {
      fail('config', 'HANDLER_MISSING', 'Expected the audited PW2 send-only Farmer’s Delight factory.')
    }
    playHandlers = { ...playHandlers, [farmerChannel]: createPw2FarmersDelightHandler() }
  }
  const craftChannel = 'crafting_on_a_stick:main'
  if (identity === 'pw2-9.3.0-login-candidate' && Object.hasOwn(channels, craftChannel)) {
    const { VERSION, createPw2CraftingOnAStickHandler } = require('./addons/pw2-crafting-on-a-stick')
    if (channels[craftChannel] !== VERSION || !Object.hasOwn(playHandlers, craftChannel) ||
        playHandlers[craftChannel] !== createPw2CraftingOnAStickHandler ||
        Object.hasOwn(earlyLogin, craftChannel) || Object.hasOwn(postLogin, craftChannel)) {
      fail('config', 'HANDLER_MISSING', 'Expected the audited PW2 send-only Crafting on a Stick factory.')
    }
    playHandlers = { ...playHandlers, [craftChannel]: createPw2CraftingOnAStickHandler() }
  }
  if (identity === 'pw2-9.3.0-login-candidate') {
    const receivers = [
      ['mezz_config:server_config', () => require('./addons/pw2-live-mezz-config'), 'createPw2LiveMezzConfigHandler'],
      ['yungscavebiomes:messages', () => require('./addons/pw2-live-yungs-cave'), 'createPw2LiveYungsCaveHandler'],
      ['soul_fire_d:ddfires', () => require('./addons/pw2-live-soul-fire'), 'createPw2LiveSoulFireHandler'],
      ['particular:main', () => require('./addons/pw2-live-particular'), 'createPw2LiveParticularHandler'],
      ['patchouli:main', () => require('./addons/pw2-patchouli'), 'createPw2LivePatchouliHandler'],
      ['kambrik:test_msg', () => require('./addons/pw2-kambrik-test'), 'createPw2LiveKambrikTestHandler'],
      ['endermanoverhaul:main', () => require('./addons/pw2-enderman-flash'), 'createPw2LiveEndermanFlashHandler'],
      ['bountiful:clipboard_copy', () => require('./addons/pw2-bountiful-clipboard'), 'createPw2LiveBountifulClipboardHandler'],
      ['aquamirae:main', () => require('./addons/pw2-aquamirae-scroll'), 'createPw2LiveAquamiraeScrollHandler'],
      ['bountiful:play_sound_on_client', () => require('./addons/pw2-bountiful-alert'), 'createPw2LiveBountifulAlertHandler'],
      ['jearchaeology:jea', () => require('./addons/pw2-jearchaeology'), 'createPw2LiveJeArchaeologyHandler'],
      ['easymagic:1', () => require('./addons/pw2-easy-magic'), 'createPw2LiveEasyMagicHandler'],
      ['simplebedrockmodel:network', () => require('./addons/pw2-simplebedrock'), 'createPw2LiveSimpleBedrockHandler'],
      ['createaddition:main', () => require('./addons/pw2-createaddition'), 'createPw2LiveCreateAdditionHandler'],
      ['bountiful:select_bounty', () => require('./addons/pw2-bountiful-board'), 'createPw2BountifulBoardSelectHandler'],
      ['inventorysorter:net', () => require('./addons/pw2-inventory-sorter-passive'), 'createPw2InventorySorterPassiveHandler']
    ]
    for (const [name, load, factoryKey] of receivers) {
      if (!Object.hasOwn(channels, name)) continue
      const addon = load()
      const factory = addon[factoryKey]
      if (addon.CHANNEL !== name || channels[name] !== addon.VERSION || !Object.hasOwn(playHandlers, name) ||
          playHandlers[name] !== factory || Object.hasOwn(earlyLogin, name) || Object.hasOwn(postLogin, name)) {
        fail('config', 'HANDLER_MISSING', 'Expected an audited PW2 receive-only factory: ' + name)
      }
      playHandlers = { ...playHandlers, [name]: factory() }
    }
  }
  const installed = verifyMaps(channels, playHandlers, h => typeof h.play === 'function', 'channel')
  const early = verifyMaps(earlyLogin, handlers.earlyLogin ?? {}, h => typeof h.decode === 'function' &&
    boundedBytes(h.maxBytes) && (h.reply === 'none' ? h.maxReplyBytes === undefined :
      h.reply === 'wrapped' && boundedBytes(h.maxReplyBytes)), 'early login channel')
  if (early.size > MAX_PHASE_CHANNELS) fail('config', 'PROFILE_INVALID', 'Too many early login channels.')
  for (const [name, h] of early) {
    if (RESERVED_LOGIN_CHANNELS.has(name) || (installed.has(name) && installed.get(name).version !== h.version)) {
      fail('config', 'PROFILE_INVALID', 'Invalid early login channel: ' + name)
    }
    // Keep the local authorization bound to the validated version and reply mode.
    const { version, maxBytes, reply, maxReplyBytes, decode } = h
    early.set(name, Object.freeze({ version, maxBytes, reply, maxReplyBytes, decode }))
  }
  const post = verifyMaps(postLogin, handlers.postLogin ?? {}, h => typeof h.login === 'function' &&
    boundedBytes(h.maxBytes) && boundedBytes(h.maxReplyBytes) &&
    Number.isSafeInteger(h.messages) && h.messages >= 1 && h.messages <= 8, 'post-list login channel')
  if (post.size > MAX_PHASE_CHANNELS) fail('config', 'PROFILE_INVALID', 'Too many post-list login channels.')
  for (const [name, h] of post) {
    if (RESERVED_LOGIN_CHANNELS.has(name) || isLoginOnlyChannel(name) || early.has(name) ||
        (installed.has(name) && installed.get(name).version !== h.version)) {
      fail('config', 'PROFILE_INVALID', 'Invalid post-list login channel: ' + name)
    }
    const { version, maxBytes, maxReplyBytes, messages, login } = h
    post.set(name, Object.freeze({ version, maxBytes, maxReplyBytes, messages, login }))
  }
  let audited
  if (!loginOnly || typeof loginOnly !== 'object' || Array.isArray(loginOnly)) {
    fail('config', 'PROFILE_INVALID', 'Expected a map of login-only channels.')
  }
  for (const [name, version] of Object.entries(loginOnly)) {
    if (early.has(name) || !isLoginOnlyChannel(name) || LOGIN_ONLY_VERSIONS[name] !== version) {
      fail('config', 'PROFILE_INVALID', 'Invalid or overlapping login-only channel: ' + name)
    }
    if (early.size + (audited?.size ?? 0) >= MAX_PHASE_CHANNELS) fail('config', 'PROFILE_INVALID', 'Too many early login channels.')
    const local = makeLoginOnly(name, version, handlers.loginOnly)
    audited ??= new Map()
    audited.set(name, local)
  }
  const configs = verifyMaps(configurationFiles, handlers.configurationFiles ?? {}, h => typeof h.load === 'function',
    'configuration file', /^[a-zA-Z0-9_.-]{1,100}\.toml$/)
  if (identity === 'pw2-9.3.0-login-candidate' && configs.size) {
    const canonical = require('./addons/pw2-small-server-configs').createPw2SmallServerConfigs().handlers.configurationFiles
    const names = Object.keys(canonical)
    if (configs.size !== names.length || names.some(name => configs.get(name)?.load !== canonical[name].load ||
        configs.get(name)?.version !== canonical[name].version)) {
      fail('config', 'HANDLER_MISSING', 'Expected the canonical PW2 server config parsers.')
    }
    for (const name of names) configs.set(name, canonical[name])
  }
  const policy = {
    identity,
    mods: [...mods],
    channels: installed,
    earlyLogin: early,
    postLogin: post,
    loginOnly: audited && Object.freeze({
      get (name) { return audited.get(name)?.publicState },
      has (name) { return audited.has(name) }
    }),
    registries: verifyMaps(registries, handlers.registries ?? {}, h => typeof h.install === 'function', 'registry'),
    datapackRegistries: verifyMaps(datapackRegistries, handlers.datapackRegistries ?? {}, h => typeof h.decode === 'function', 'datapack registry'),
    configurationFiles: configs
  }
  if (audited) auditedByPolicy.set(policy, audited)
  return policy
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
    const version = capabilityVersion(policy, entry.name)
    // Both representations use ChannelData.required in Forge 47.4.10.
    // Its producer actually sets it to tryClientVersionOnServer(ABSENT).
    if (!entry.required && version !== entry.version) unsupported.push(entry.name + '@' + entry.version)
  }
  for (const [name, handler] of earlyLoginEntries(policy)) {
    if (channels.get(name)?.version !== handler.version) {
      fail('preflight', 'EARLY_LOGIN_STATUS_MISMATCH', 'Early login channel has no matching status entry: ' + name)
    }
  }
  for (const [name, handler] of policy.postLogin ?? []) {
    if (channels.get(name)?.version !== handler.version) {
      fail('preflight', 'POST_LOGIN_STATUS_MISMATCH', 'Post-list login channel has no matching status entry: ' + name)
    }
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

module.exports = {
  buildPolicy, checkStatus, isLoginOnlyChannel, capabilityVersion, hasEarlyLogin,
  earlyLoginEntries, getEarlyLoginMeta, decodeEarlyLogin, earlyLoginCompleted, CORE, MOD, ClientFailure, fail
}
