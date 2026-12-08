#!/usr/bin/env node
'use strict'

const { createHash } = require('node:crypto')
const { createRequire } = require('node:module')
const { createConnection } = require('node:net')
const { writeFileSync } = require('node:fs')
const { inspect, parseStatus } = require('./prehistoric-status')
const { createPw2CandidateProfile } = require('../client/pw2-candidate-profile')
const { runSession } = require('../client/session')
const { ClientFailure, buildPolicy, capabilityVersion } = require('../client/policy')
const baseline = require('../evidence/prehistoric-world-2-9.3.0.json')
const { registrySha256: registryDigests } = require('../evidence/pw2-registry-recheck.json')

const host = '127.0.0.1'
const username = 'PW2OfflineLab'
const requireClient = createRequire(require.resolve('../client/package.json'))

function writeLabAllowlist (file) {
  // Vanilla's offline identifier for the synthetic lab username. No lookup
  // of, or claim to, an online player's identity.
  const bytes = createHash('md5').update('OfflinePlayer:' + username).digest()
  bytes[6] = (bytes[6] & 0x0f) | 0x30
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const value = bytes.toString('hex')
  const uuid = value.replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')
  writeFileSync(file, JSON.stringify([{ uuid, name: username }]) + '\n', { flag: 'wx', mode: 0o600 })
}

function readPort (value) {
  if (!/^\d{1,5}$/.test(value ?? '') || Number(value) < 1024 || Number(value) > 65535) {
    throw new Error('Expected a loopback test port between 1024 and 65535')
  }
  return Number(value)
}

async function attempt (port, diagnosticJoin, { datapacks = false, commands = false, moa = false, serene = false, villagers = false, glitchCore = false, items = false, potions = false, lrtMelee = false, blockEntities = false, wither = false, configLib = false, tierOrder = false, smallRegistries = false, menus = false, craftingOnAStick = false, mezz = false, yungs = false, fluidCatalogs = false, tailCatalogs = false, soulFire = false, farmers = false, smallConfig = false, particular = false, patchouli = false, kambrikTest = false, endermanFlash = false, bountifulClipboard = false, aquamiraeScroll = false, bountifulAlert = false, jeArchaeology = false, easyMagic = false, simpleBedrock = false, createAddition = false, bountifulBoardSelect = false, inventorySorterPassive = false } = {}) {
  const { profile, handlers } = createPw2CandidateProfile({ liveSereneSeasons: serene, liveGlitchCore: glitchCore, liveWitherSpawnAnimation: wither, liveConfigLib: configLib, liveCraftingOnAStick: craftingOnAStick,
    liveMezzConfig: mezz, liveYungsCave: yungs, liveSoulFire: soulFire, liveFarmersDelight: farmers, liveSmallServerConfigs: smallConfig, liveParticular: particular, livePatchouli: patchouli, liveKambrikTest: kambrikTest, liveEndermanFlash: endermanFlash, liveBountifulClipboard: bountifulClipboard, liveAquamiraeScroll: aquamiraeScroll, liveBountifulAlert: bountifulAlert, liveJeArchaeology: jeArchaeology, liveEasyMagic: easyMagic, liveSimpleBedrock: simpleBedrock, liveCreateAddition: createAddition, liveBountifulBoardSelect: bountifulBoardSelect, liveInventorySorterPassive: inventorySorterPassive })
  const protocol = requireClient('minecraft-protocol')
  const policy = buildPolicy(profile, handlers)
  let statusSha256
  let clientConstructed = false
  let socketOpens = 0
  let joined = false
  let spawned = false
  let joinEntityId
  let firstTeleportId
  let loginPeerPort
  let missing
  let required
  let keepalives = 0
  let completion
  const playMilestones = []
  let datapackNamesOffered = 0
  let datapackNamesValidated = 0
  let datapackRegistriesDecoded = 0
  let forgeModListProcessed = false
  let commandRegistryEntriesApplied = 0
  let commandTreesDecoded = 0
  let commandTreeNodes = 0
  let villagerProfessionsApplied = 0
  let glitchCoreDocumentsApplied = 0
  let itemEntriesApplied = 0
  let potionEntriesApplied = 0
  let lrtMeleeEntriesApplied = 0
  let blockEntityEntriesApplied = 0
  let configLibEntriesApplied = 0
  let tierOrderEntriesApplied = 0
  let menuEntriesApplied = 0
  let aeKeyEntriesApplied = 0
  let fluidEntriesApplied = 0
  let blockEntriesApplied = 0
  let mezzEntriesApplied = 0
  let yungsPacketsApplied = 0
  let soulFireUpdatesApplied = 0
  const appliedServerConfigurations = []
  let observedBlockEntityCatalog
  const earlyLogin = []
  const appliedRegistries = []
  let lastMilestone = 'before-status'
  const report = (event, fields) => {
    if (event === 'forge_early_login') earlyLogin.push({ channel: fields.channel, replied: fields.replied })
    if (event === 'forge_configuration' && appliedServerConfigurations.length < 36) appliedServerConfigurations.push(fields.name)
    if (event === 'forge_registry' && appliedRegistries.length < 64) appliedRegistries.push(fields.name)
    if (event === 'forge_registry' && fields.name === 'minecraft:villager_profession') villagerProfessionsApplied = fields.entries
    if (event === 'forge_registry' && fields.name === 'minecraft:item') itemEntriesApplied = fields.entries
    if (event === 'forge_registry' && fields.name === 'minecraft:potion') potionEntriesApplied = fields.entries
    if (event === 'forge_registry' && fields.name === 'minecraft:block_entity_type') blockEntityEntriesApplied = fields.entries
    if (event === 'forge_registry' && fields.name === 'lrtactical:melee_type') lrtMeleeEntriesApplied = fields.entries
    if (event === 'forge_block_entity_catalog_observed') {
      observedBlockEntityCatalog = {
        ...fields, nativeRowsMatch: fields.rowsSha256 === registryDigests['minecraft:block_entity_type']
      }
    }
    if (event === 'pw2_configlib_sync_applied') configLibEntriesApplied = fields.entries
    if (event === 'pw2_soul_fire_update') soulFireUpdatesApplied++
    if (event === 'pw2_mezz_config_applied') mezzEntriesApplied = fields.entries
    if (event === 'yungs_cave_sandstorm_sync' || event === 'yungs_cave_icicle_shatter') yungsPacketsApplied++
    if (event === 'forge_registry' && fields.name === 'minecraft:block') blockEntriesApplied = fields.entries
    if (event === 'forge_registry' && fields.name === 'minecraft:fluid') fluidEntriesApplied = fields.entries
    if (event === 'forge_registry' && fields.name === 'minecraft:menu') menuEntriesApplied = fields.entries
    if (event === 'forge_registry' && fields.name === 'ae2:keytypes') aeKeyEntriesApplied = fields.entries
    if (event === 'forge_tiers_synced') tierOrderEntriesApplied = fields.tiers
    if (event === 'pw2_glitchcore_config_applied') glitchCoreDocumentsApplied++
    if (event === 'forge_command_schema') commandRegistryEntriesApplied = fields.entries
    if (event === 'forge_command_tree') {
      commandTreesDecoded++
      commandTreeNodes = fields.nodes
    }
    if (event === 'forge_datapack_requirements') datapackNamesOffered = fields.registryNames.length
    if (event === 'forge_datapack_declarations_validated') datapackNamesValidated = fields.count
    if (event === 'forge_datapack_registry') datapackRegistriesDecoded++
    if (event === 'forge_mod_list') forgeModListProcessed = true
    if (event === 'join_game') { joined = true; joinEntityId = fields.entityId; playMilestones.push(event) }
    if (event === 'spawned') { spawned = true; firstTeleportId = fields.teleportId; playMilestones.push(event) }
    if (event === 'keepalive_received') {
      if (keepalives === 0) playMilestones.push(event)
      keepalives = fields.count
    }
    if (event === 'session_verified') {
      playMilestones.push(event)
      completion = fields
    }
    if (['preflight_ok', 'forge_early_login', 'forge_datapack_requirements', 'forge_datapack_declarations_validated', 'forge_mod_list',
      'forge_registry', 'forge_configuration', 'join_game', 'spawned', 'session_verified'].includes(event)) lastMilestone = event
  }
  let failure
  let sessionVerified = false
  try {
    await runSession({
      host, port, username, expectPlayer: username, localTest: true, diagnosticJoin,
      ...(datapacks ? { pw2LiveDatapacks: true } : {}),
      ...(commands ? { pw2LiveCommands: true } : {}),
      ...(moa ? { pw2LiveMoa: true } : {}),
      ...(villagers ? { pw2LiveVillagerProfessions: true } : {}),
      ...(items ? { pw2LiveItems: true } : {}),
      ...(potions ? { pw2LivePotions: true } : {}),
      ...(lrtMelee ? { pw2LiveLrtMelee: true } : {}),
      ...(blockEntities ? { pw2LiveBlockEntities: true } : {}),
      ...(tierOrder ? { pw2LiveTierOrder: true } : {}),
      ...(smallRegistries ? { pw2LiveSmallRegistries: true } : {}),
      ...(menus ? { pw2LiveMenus: true } : {}),
      ...(fluidCatalogs ? { pw2LiveFluidCatalogs: true } : {}),
      ...(tailCatalogs ? { pw2LiveTailCatalogs: true } : {}),
      ...(smallConfig ? { pw2LiveSmallServerConfigs: true } : {}),
      profile, timeout: 25, duration: 35, requireKeepalive: true, report
    }, {
      handlers,
      openSocket (endpoint) {
        if (endpoint.host !== host || endpoint.port !== port) throw new Error('Unexpected non-lab endpoint')
        socketOpens++
        const socket = createConnection(endpoint)
        if (clientConstructed) socket.once('connect', () => { loginPeerPort = socket.localPort })
        return socket
      },
      protocol: {
        async ping (options) {
          const status = await protocol.ping(options)
          const stock = inspect(status, baseline)
          if (!stock.inventoryMatchesLocalFixture) throw new Error('Expected the original stock PW2 inventory')
          statusSha256 = stock.statusSha256
          required = stock.requiredChannels
          missing = parseStatus(status).channels.filter(c => !c.required && capabilityVersion(policy, c.name) !== c.version).length
          return status
        },
        createClient (options) {
          if (options.host !== host || options.auth !== 'offline') throw new Error('Loopback offline mode required')
          clientConstructed = true
          return protocol.createClient(options)
        }
      }
    })
    sessionVerified = joined && spawned && keepalives > 0
    if (!sessionVerified) throw new Error('No verified join, position and keepalive')
  } catch (error) {
    if (!statusSha256 || !(error instanceof ClientFailure)) throw error
    failure = { stage: error.stage, code: error.code, message: error.message }
  }
  return {
    diagnosticJoin, pw2LiveDatapacks: datapacks, pw2LiveCommands: commands, pw2LiveMoa: moa, liveSereneSeasons: serene,
    pw2LiveVillagerProfessions: villagers, liveGlitchCore: glitchCore, pw2LiveItems: items, pw2LivePotions: potions,
    pw2LiveLrtMelee: lrtMelee, pw2LiveBlockEntities: blockEntities, liveWitherSpawnAnimation: wither,
    liveConfigLib: configLib, pw2LiveTierOrder: tierOrder, pw2LiveSmallRegistries: smallRegistries, pw2LiveMenus: menus, liveCraftingOnAStick: craftingOnAStick,
    liveMezzConfig: mezz, liveYungsCave: yungs, pw2LiveFluidCatalogs: fluidCatalogs, pw2LiveTailCatalogs: tailCatalogs, liveSoulFire: soulFire, liveFarmersDelight: farmers, pw2LiveSmallServerConfigs: smallConfig, liveParticular: particular, livePatchouli: patchouli, liveKambrikTest: kambrikTest, liveEndermanFlash: endermanFlash, liveBountifulClipboard: bountifulClipboard, liveAquamiraeScroll: aquamiraeScroll, liveBountifulAlert: bountifulAlert, liveJeArchaeology: jeArchaeology, liveEasyMagic: easyMagic, liveSimpleBedrock: simpleBedrock, liveCreateAddition: createAddition, liveBountifulBoardSelect: bountifulBoardSelect, liveInventorySorterPassive: inventorySorterPassive,
    statusSha256, required, missing, clientConstructed, socketOpens,
    joined, spawned, keepalives, joinEntityId, firstTeleportId, loginPeerPort, playMilestones, completion, earlyLogin, appliedRegistries,
    datapackNamesOffered, datapackNamesValidated, datapackRegistriesDecoded, forgeModListProcessed, commandRegistryEntriesApplied,
    commandTreesDecoded, commandTreeNodes,
    villagerProfessionsApplied, glitchCoreDocumentsApplied, itemEntriesApplied, potionEntriesApplied, lrtMeleeEntriesApplied,
    blockEntityEntriesApplied, observedBlockEntityCatalog, configLibEntriesApplied, tierOrderEntriesApplied, menuEntriesApplied, aeKeyEntriesApplied, fluidEntriesApplied, blockEntriesApplied, mezzEntriesApplied, yungsPacketsApplied, soulFireUpdatesApplied, appliedServerConfigurations,
    lastMilestone, sessionVerified, failure
  }
}

async function main (args) {
  if (args.length === 2 && args[0] === '--write-lab-allowlist') return writeLabAllowlist(args[1])
  if (args.length !== 1) throw new Error('Usage: node tools/pw2-offline-entry.js LOOPBACK_PORT')
  const port = readPort(args[0])
  const normal = await attempt(port, false)
  if (normal.sessionVerified) {
    const repeat = await attempt(port, false)
    return console.log(JSON.stringify({ mode: 'offline-loopback', joinVerified: repeat.sessionVerified, normal, repeat }))
  }
  if (normal.failure?.code !== 'REQUIRED_CHANNEL_UNSUPPORTED' || normal.clientConstructed) {
    return console.log(JSON.stringify({ mode: 'offline-loopback', joinVerified: false, normal }))
  }
  // Existing local-only client guard permits identifying the server's own
  // next stage. Registered Forge handlers, including the server's channel
  // verification, are not changed. No unsupported channels are declared.
  const datapackConfig = { datapacks: true }
  const commandsConfig = { ...datapackConfig, commands: true }
  const moaConfig = { ...commandsConfig, moa: true, serene: true }
  const villagerConfig = { ...moaConfig, villagers: true, glitchCore: true }
  const itemConfig = { ...villagerConfig, items: true }
  const potionConfig = { ...itemConfig, potions: true }
  const lrtMeleeConfig = { ...potionConfig, lrtMelee: true }
  const blockEntityConfig = { ...lrtMeleeConfig, blockEntities: true }
  const witherConfig = { ...blockEntityConfig, wither: true }
  const configLibProfile = { ...witherConfig, configLib: true, tierOrder: true, smallRegistries: true }
  const craftingConfig = { ...configLibProfile, menus: true, craftingOnAStick: true }
  const mezzConfig = { ...craftingConfig, mezz: true, yungs: true, fluidCatalogs: true }
  const tailConfig = { ...mezzConfig, tailCatalogs: true, farmers: true, soulFire: true }
  const referenceConfig = { ...tailConfig, bountifulBoardSelect: true, smallConfig: true, particular: true, patchouli: true, kambrikTest: true, endermanFlash: true, bountifulClipboard: true, aquamiraeScroll: true, bountifulAlert: true, jeArchaeology: true, easyMagic: true, simpleBedrock: true, createAddition: true }
  const newest = { ...referenceConfig, inventorySorterPassive: true }
  const ladder = {}
  if (process.env.OMNI_PW2_OFFLINE_LATEST_ONLY !== '1') {
    for (const [key, config] of Object.entries({
      legacyDiagnostic: {}, datapackDiagnostic: datapackConfig, commandsDiagnostic: commandsConfig,
      moaDiagnostic: moaConfig, villagerDiagnostic: villagerConfig, itemDiagnostic: itemConfig,
      potionDiagnostic: potionConfig, lrtMeleeDiagnostic: lrtMeleeConfig, blockEntityDiagnostic: blockEntityConfig,
      witherDiagnostic: witherConfig, configLibDiagnostic: configLibProfile, craftingDiagnostic: craftingConfig, mezzDiagnostic: mezzConfig
    })) ladder[key] = await attempt(port, true, config)
  }
  const referenceDiagnostic = await attempt(port, true, referenceConfig)
  const diagnostic = await attempt(port, true, newest)
  const diagnosticRepeat = diagnostic.sessionVerified ? await attempt(port, true, newest) : undefined
  console.log(JSON.stringify({
    mode: 'offline-loopback', joinVerified: false, diagnosticSpawnVerified: diagnostic.spawned,
    diagnosticReconnectVerified: diagnosticRepeat?.sessionVerified === true,
    normal, ...ladder, referenceDiagnostic, diagnostic, diagnosticRepeat
  }))
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1 })
}

module.exports = { readPort, writeLabAllowlist }
