'use strict'

const net = require('node:net')
const path = require('node:path')
const fs = require('node:fs')
const { decodePackedStatus } = require('../tools/status-inventory')
const { buildPolicy, checkStatus, ClientFailure, fail } = require('./policy')

// The locked protocol package's top-level entry also loads its server and
// authentication code. Use the same individual exports, but only when the
// session actually reaches the corresponding phase. No wire logic changes.
const bundledProtocol = {
  ping (options) { return require('minecraft-protocol/src/ping')(options) },
  createClient (options) { return require('minecraft-protocol/src/createClient')(options) }
}

const MC_VERSION = '1.20.1'
const LOCAL = new Set(['127.0.0.1', '::1'])
const NAME = /^[a-zA-Z0-9_]{3,16}$/
const HOST = /^(?=.{1,253}$)[a-zA-Z0-9.-]+$/

function normalize (input = {}) {
  const options = {
    host: '127.0.0.1', port: 25565, duration: 35, timeout: 35, ...input
  }
  if (typeof options.host !== 'string' || (!net.isIP(options.host) && !HOST.test(options.host))) {
    fail('config', 'INVALID_HOST', 'Expected a DNS hostname or IP address.')
  }
  if (options.localTest && !LOCAL.has(options.host)) {
    fail('config', 'LOCAL_ONLY_AUTH', 'Local test mode only accepts a literal loopback address.')
  }
  // Patched for the OmniFabianForge guest test: the target server explicitly
  // authorizes this one name without Mojang session auth, so offline auth is
  // required and the pack handlers must stay attached.
  if (options.guestAuth && (!NAME.test(options.username || '') || !options.host)) {
    fail('config', 'INVALID_GUEST_AUTH', 'Guest auth needs a valid player name and host.')
  }
  if (options.diagnosticJoin && (options.localTest !== true || !LOCAL.has(options.host))) {
    fail('config', 'LOCAL_ONLY_DIAGNOSTIC', 'A diagnostic login is limited to isolated loopback tests.')
  }
  if (options.pw2LiveDatapacks !== undefined && (options.pw2LiveDatapacks !== true ||
      options.localTest !== true || options.diagnosticJoin !== true || options.host !== '127.0.0.1' ||
      options.guestAuth || options.vanilla || options.profile?.identity !== 'pw2-9.3.0-login-candidate')) {
    fail('config', 'INVALID_PW2_DATAPACK_MODE', 'PW2 datapack sync requires the isolated stock loopback candidate.')
  }
  if (options.pw2LiveCommands !== undefined && (options.pw2LiveCommands !== true || options.pw2LiveDatapacks !== true)) {
    fail('config', 'INVALID_PW2_COMMAND_MODE', 'PW2 command sync requires the isolated live datapack diagnostic.')
  }
  if (options.pw2LiveMoa !== undefined && (options.pw2LiveMoa !== true || options.pw2LiveCommands !== true)) {
    fail('config', 'INVALID_PW2_MOA_MODE', 'PW2 moa sync requires the isolated live commands diagnostic.')
  }
  if (options.pw2LiveVillagerProfessions !== undefined &&
      (options.pw2LiveVillagerProfessions !== true || options.pw2LiveMoa !== true)) {
    fail('config', 'INVALID_PW2_VILLAGER_MODE', 'PW2 villager profession sync requires the isolated live moa diagnostic.')
  }
  if (options.pw2LiveItems !== undefined &&
      (options.pw2LiveItems !== true || options.pw2LiveVillagerProfessions !== true)) {
    fail('config', 'INVALID_PW2_ITEM_MODE', 'PW2 item sync requires the isolated live profession diagnostic.')
  }
  if (options.pw2LivePotions !== undefined && (options.pw2LivePotions !== true || options.pw2LiveItems !== true)) {
    fail('config', 'INVALID_PW2_POTION_MODE', 'PW2 potion sync requires the isolated live item diagnostic.')
  }
  if (options.pw2LiveLrtMelee !== undefined && (options.pw2LiveLrtMelee !== true || options.pw2LivePotions !== true)) {
    fail('config', 'INVALID_PW2_LRT_MELEE_MODE', 'PW2 LR Tactical type sync requires the isolated live potion diagnostic.')
  }
  if (options.pw2LiveBlockEntities !== undefined &&
      (options.pw2LiveBlockEntities !== true || options.pw2LiveLrtMelee !== true)) {
    fail('config', 'INVALID_PW2_BLOCK_ENTITY_MODE', 'PW2 block entity sync requires the isolated live LR Tactical diagnostic.')
  }
  if (options.pw2LiveSmallRegistries !== undefined &&
      (options.pw2LiveSmallRegistries !== true || options.pw2LiveBlockEntities !== true)) {
    fail('config', 'INVALID_PW2_SMALL_REGISTRY_MODE', 'PW2 small registry sync requires the isolated live block entity diagnostic.')
  }
  if (options.pw2LiveMenus !== undefined && (options.pw2LiveMenus !== true || options.pw2LiveSmallRegistries !== true)) {
    fail('config', 'INVALID_PW2_MENU_MODE', 'PW2 menu identities require the isolated live small registry diagnostic.')
  }
  if (options.pw2LiveFluidCatalogs !== undefined &&
      (options.pw2LiveFluidCatalogs !== true || options.pw2LiveMenus !== true)) {
    fail('config', 'INVALID_PW2_FLUID_CATALOG_MODE', 'PW2 catalog identities require the isolated live menu diagnostic.')
  }
  if (options.pw2LiveTailCatalogs !== undefined &&
      (options.pw2LiveTailCatalogs !== true || options.pw2LiveFluidCatalogs !== true)) {
    fail('config', 'INVALID_PW2_TAIL_CATALOG_MODE', 'PW2 tail identities require the isolated live fluid catalog diagnostic.')
  }
  if (options.pw2LiveSmallServerConfigs !== undefined &&
      (options.pw2LiveSmallServerConfigs !== true || options.pw2LiveTailCatalogs !== true)) {
    fail('config', 'INVALID_PW2_SERVER_CONFIG_MODE', 'PW2 typed server config requires the isolated live tail diagnostic.')
  }
  if (options.pw2LiveTierOrder !== undefined &&
      (options.pw2LiveTierOrder !== true || options.pw2LiveDatapacks !== true)) {
    fail('config', 'INVALID_PW2_TIER_MODE', 'PW2 tier sync requires the isolated live datapack diagnostic.')
  }
  if (!options.localTest && options.vanilla) {
    fail('config', 'LOCAL_ONLY_VANILLA', 'Vanilla mode is only for loopback controls.')
  }
  if (![options.port, options.duration, options.timeout].every(Number.isSafeInteger) ||
      options.port < 1 || options.port > 65535 || options.duration < 1 || options.duration > 900 ||
      options.timeout < 2 || options.timeout > 180) {
    fail('config', 'INVALID_LIMITS', 'Expected port 1–65535, duration 1–900 s, join timeout 2–180 s.')
  }
  if (typeof options.username !== 'string' || !options.username || options.username.length > 254 ||
      /[\u0000-\u001f\u007f]/.test(options.username) || (options.localTest && !NAME.test(options.username))) {
    fail('config', 'INVALID_USERNAME', 'Supply a valid username or Microsoft account identifier.')
  }
  if (options.expectPlayer !== undefined && !NAME.test(options.expectPlayer)) {
    fail('config', 'INVALID_PLAYER_NAME', 'Expected a valid Minecraft player name.')
  }
  return options
}

function ensurePrivateCache (folder) {
  const target = path.resolve(folder)
  fs.mkdirSync(target, { recursive: true, mode: 0o700 })
  const stat = fs.lstatSync(target)
  if (!stat.isDirectory() || (process.platform !== 'win32' && stat.mode & 0o077)) {
    fail('config', 'UNSAFE_AUTH_CACHE', 'Use a private directory (mode 0700) for the Microsoft auth cache.')
  }
  return target
}

function kickText (packet) {
  function collect (node) {
    if (typeof node === 'string') return node
    if (Array.isArray(node)) return node.map(collect).join(' ')
    if (node && typeof node === 'object') return [node.text, node.translate, node.extra].map(collect).join(' ')
    return ''
  }
  const reason = packet?.reason
  if (typeof reason !== 'string') return 'Server ended session.'
  try { return collect(JSON.parse(reason)).replace(/\s+/g, ' ').trim().slice(0, 500) } catch {
    return reason.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 500)
  }
}

function readPw2PhysicalPlayLogin (packet, { meta, raw, full } = {}) {
  try {
    // FullPacketParser can emit a prefix when there are trailing bytes.
    // The 1.20.1 PLAY packet ID 0x28 occupies one byte and is not part of
    // the Java ClientboundLoginPacket body consumed by the bounded reader.
    if (meta?.name !== 'login' || meta?.state !== 'play' || !Buffer.isBuffer(raw) || !Buffer.isBuffer(full) ||
        raw.length !== meta.size || raw.length !== full.length || raw[0] !== 0x28 ||
        raw.buffer !== full.buffer || raw.byteOffset !== full.byteOffset) throw new Error('Expected one complete 1.20.1 PLAY login frame')
    const { inspectPw2LoginFrame } = require('./addons/pw2-login-frame')
    const { metadata, dimensionCodec } = inspectPw2LoginFrame(raw.subarray(1))
    if (metadata.entityId !== packet?.entityId || metadata.gameMode !== packet?.gameMode ||
        metadata.worldName !== packet?.worldName || metadata.dimensionType !== packet?.worldType) {
      throw new Error('Parsed login does not match its original packet')
    }
    return { dimensionCodec }
  } catch (error) { fail('forge_play', 'INVALID_DATAPACK_REGISTRY', error.message) }
}

// Hook only the freshly created per-client PLAY deserializer. Using the
// raw.* event is too late: vanilla parsing must otherwise understand modded
// Brigadier layouts before that event can ever fire.
function attachPw2PlayCommandParser (client, consume) {
  const commandPacketId = 0x10 // 1.20.1 ClientboundCommandsPacket
  const wrapped = new WeakSet()
  client.on('state', state => {
    if (state !== 'play') return
    const d = client.deserializer
    if (!d || typeof d.parsePacketBuffer !== 'function') return
    if (wrapped.has(d)) return
    wrapped.add(d)
    const original = d.parsePacketBuffer
    d.parsePacketBuffer = function (bytes) {
      if (!Buffer.isBuffer(bytes) || (bytes[0] & 0x7f) !== commandPacketId) return original.call(this, bytes)
      if (bytes[0] !== commandPacketId) fail('forge_play', 'INVALID_PW2_COMMAND_TREE', 'Noncanonical 1.20.1 command packet ID')
      const params = consume(bytes.subarray(1))
      // Do not expose a partial vanilla command tree to signed chat's
      // recursive reader. No commands are sent in this headless diagnostic.
      return {
        data: { name: 'omni_pw2_command_tree', params },
        metadata: { size: bytes.length }, buffer: bytes, fullBuffer: bytes
      }
    }
  })
}

async function runSession (input, dependencies = {}) {
  const options = normalize(input)
  const policy = buildPolicy(options.profile, dependencies.handlers)
  const pw2Candidate = options.profile?.identity === 'pw2-9.3.0-login-candidate'
  if ((pw2Candidate && policy.configurationFiles.size !== 0) !== (options.pw2LiveSmallServerConfigs === true)) {
    fail('config', 'INVALID_PW2_SERVER_CONFIG_MODE', 'Expected the exact opt-in PW2 typed server config profile.')
  }
  const serene = pw2Candidate ? policy.channels.get('sereneseasons:main') : undefined
  const glitchCore = pw2Candidate ? policy.channels.get('glitchcore:config_sync') : undefined
  const wither = pw2Candidate ? policy.channels.get('wither_spawn_animation:wither_spawn_animation') : undefined
  const configLib = pw2Candidate ? policy.channels.get('supermartijn642configlib:sync_configs') : undefined
  const mezz = pw2Candidate ? policy.channels.get('mezz_config:server_config') : undefined
  const yungs = pw2Candidate ? policy.channels.get('yungscavebiomes:messages') : undefined
  const soulFire = pw2Candidate ? policy.channels.get('soul_fire_d:ddfires') : undefined
  const particular = pw2Candidate ? policy.channels.get('particular:main') : undefined
  const patchouli = pw2Candidate ? policy.channels.get('patchouli:main') : undefined
  const kambrikTest = pw2Candidate ? policy.channels.get('kambrik:test_msg') : undefined
  const endermanFlash = pw2Candidate ? policy.channels.get('endermanoverhaul:main') : undefined
  const bountifulClipboard = pw2Candidate ? policy.channels.get('bountiful:clipboard_copy') : undefined
  const easyMagic = pw2Candidate ? policy.channels.get('easymagic:1') : undefined
  if (easyMagic && (options.pw2LiveMenus !== true || options.pw2LiveTailCatalogs !== true)) {
    fail('config', 'INVALID_PW2_EASY_MAGIC_MODE', 'Easy Magic requires exact stock loopback menu and enchantment identities.')
  }
  const jeArchaeology = pw2Candidate ? policy.channels.get('jearchaeology:jea') : undefined
  if (jeArchaeology && options.pw2LiveItems !== true) {
    fail('config', 'INVALID_PW2_JEARCHAEOLOGY_MODE', 'JEArchaeology requires the isolated stock diagnostic and current item identities.')
  }
  const aquamiraeScroll = pw2Candidate ? policy.channels.get('aquamirae:main') : undefined
  const simpleBedrock = pw2Candidate ? policy.channels.get('simplebedrockmodel:network') : undefined
  const createAddition = pw2Candidate ? policy.channels.get('createaddition:main') : undefined
  const bountifulBoardSelect = pw2Candidate ? policy.channels.get('bountiful:select_bounty') : undefined
  const inventorySorter = pw2Candidate ? policy.channels.get('inventorysorter:net') : undefined
  if (inventorySorter && (options.pw2LiveSmallServerConfigs !== true ||
      options.onPw2CraftingActions !== undefined || options.onPw2FarmersActions !== undefined)) {
    fail('config', 'INVALID_PW2_SORTER_MODE', 'Inventory Sorter requires a no-input stock loopback diagnostic with typed server config.')
  }
  const bountifulAlert = pw2Candidate ? policy.channels.get('bountiful:play_sound_on_client') : undefined
  if ((mezz || yungs || soulFire || particular || patchouli || kambrikTest || endermanFlash || bountifulClipboard || aquamiraeScroll || bountifulAlert || simpleBedrock || createAddition || bountifulBoardSelect) && options.pw2LiveDatapacks !== true) {
    fail('config', 'INVALID_PW2_RECEIVER_MODE', 'PW2 startup receivers require the isolated stock diagnostic.')
  }
  const farmerChannel = 'farmersdelight:main'
  const farmer = pw2Candidate ? policy.channels.get(farmerChannel) : undefined
  if ((farmer && options.pw2LiveDatapacks !== true) ||
      (options.onPw2FarmersActions !== undefined && (!farmer || options.pw2LiveItems !== true ||
       typeof options.onPw2FarmersActions !== 'function'))) {
    fail('config', 'INVALID_PW2_FARMERS_MODE', 'Farmer’s Delight controls require the exact stock loopback candidate and live item identities.')
  }
  const skillet = farmer && options.onPw2FarmersActions ? require('./addons/pw2-farmers-delight').createSkilletWitness() : null
  const craftChannel = 'crafting_on_a_stick:main'
  const craft = pw2Candidate ? policy.channels.get(craftChannel) : undefined
  if ((craft && options.pw2LiveDatapacks !== true) ||
      (options.onPw2CraftingActions !== undefined && (!craft || typeof options.onPw2CraftingActions !== 'function'))) {
    fail('config', 'INVALID_PW2_CRAFT_MODE', 'Crafting on a Stick controls require the exact stock loopback candidate.')
  }
  if (serene && options.pw2LiveDatapacks !== true) {
    fail('config', 'INVALID_PW2_SERENE_MODE', 'PW2 Serene Seasons receiver requires the isolated stock diagnostic.')
  }
  if (glitchCore && options.pw2LiveDatapacks !== true) {
    fail('config', 'INVALID_PW2_GLITCHCORE_MODE', 'PW2 GlitchCore receiver requires the isolated stock diagnostic.')
  }
  if (wither && options.pw2LiveDatapacks !== true) {
    fail('config', 'INVALID_PW2_WITHER_MODE', 'PW2 Wither receiver requires the isolated stock diagnostic.')
  }
  if (configLib && options.pw2LiveDatapacks !== true) {
    fail('config', 'INVALID_PW2_CONFIGLIB_MODE', 'PW2 ConfigLib receiver requires the isolated stock diagnostic.')
  }
  const protocol = dependencies.protocol || bundledProtocol
  const report = options.report || (() => {})
  const decode = dependencies.decodePackedStatus || decodePackedStatus
  let status
  let endpoint = { host: options.host, port: options.port }
  if (options.signal?.aborted) fail('preflight', 'ABORTED', 'Interrupted.')
  try {
    if (input?.port === undefined && !options.localTest && !options.guestAuth && !net.isIP(options.host)) {
      endpoint = await require('./endpoint').resolveEndpoint(options.host, options.port, {
        srv: true, resolveSrv: dependencies.resolveSrv, signal: options.signal
      })
    }
  } catch (err) {
    if (options.signal?.aborted) fail('preflight', 'ABORTED', 'Interrupted.')
    throw new ClientFailure('preflight', 'ENDPOINT_UNAVAILABLE', err.message)
  }
  // Keep the requested hostname on the wire; only the TCP destination is
  // redirected. The same resolved endpoint is used for both status and login.
  const openSocket = dependencies.openSocket ?? (target => net.createConnection(target))
  try {
    status = await protocol.ping({
      host: options.host, port: options.port, version: MC_VERSION,
      closeTimeout: Math.min(10000, options.timeout * 1000), noPongTimeout: 1500,
      connect (statusClient) { statusClient.setSocket(openSocket(endpoint)) }
    })
  } catch (err) {
    throw new ClientFailure('preflight', 'STATUS_UNAVAILABLE', err.message)
  }
  if (options.signal?.aborted) fail('preflight', 'ABORTED', 'Interrupted.')
  const inventory = checkStatus(status, policy, options, decode)
  if (options.pw2LiveDatapacks) {
    try {
      const { verifyPw2CandidateInventory } = require('./pw2-candidate-profile')
      const { parseStatus } = require('../tools/prehistoric-status')
      verifyPw2CandidateInventory({ ...parseStatus(status), protocol: status.version.protocol, fml: status.forgeData.fmlNetworkVersion })
    } catch (error) { fail('preflight', 'PW2_STOCK_INVENTORY_MISMATCH', error.message) }
  }
  report('preflight_ok', { protocol: 763, forge: Boolean(inventory), channels: inventory?.channels.size ?? 0 })
  if (inventory?.unsupportedChannels.length) {
    report('local_preflight_incompatible', { missing: inventory.unsupportedChannels })
  }

  const authOptions = options.localTest || options.guestAuth ? {} : {
    profilesFolder: ensurePrivateCache(options.profilesFolder || '.omni-auth'),
    onMsaCode (code) { options.onDeviceCode?.(code) }
  }

  return await new Promise((resolve, reject) => {
    let client
    let socket
    let fml
    let settled = false
    let joined = false
    let spawned = false
    let craftPositionConfirmed = false
    let craftWindow = null
    let timer
    let started
    let yungsTimer
    let yungsDimension
    let keepalives = 0
    let teleports = 0
    let stage = 'login'
    const onSignal = () => settle(new ClientFailure(stage, 'ABORTED', 'Interrupted.'))

    function settle (error) {
      if (settled) return
      settled = true
      serene?.disconnect()
      glitchCore?.reset()
      wither?.disconnect()
      configLib?.disconnect()
      craft?.disconnect()
      farmer?.disconnect()
      skillet?.start(undefined)
      clearInterval(yungsTimer)
      mezz?.disconnect()
      yungs?.disconnect()
      soulFire?.disconnect()
      particular?.disconnect()
      patchouli?.disconnect()
      kambrikTest?.disconnect()
      endermanFlash?.disconnect()
      bountifulClipboard?.disconnect()
      bountifulBoardSelect?.disconnect()
      inventorySorter?.disconnect()
      aquamiraeScroll?.disconnect()
      bountifulAlert?.disconnect()
      jeArchaeology?.disconnect()
      easyMagic?.disconnect()
      simpleBedrock?.disconnect()
      createAddition?.disconnect()
      fml?.closeLiveTierOrder()
      fml?.clearLiveServerConfigurations()
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onSignal)
      const result = {
        player: client?.username, teleports, keepalives,
        elapsedMs: spawned ? Date.now() - started : 0,
        maxRssKiB: process.resourceUsage().maxRSS, heapBytes: process.memoryUsage().heapUsed,
        forge: Boolean(fml), forcedTcpClose: false
      }
      const complete = () => {
        if (error) reject(error)
        else {
          report('session_verified', result)
          resolve(result)
        }
      }
      if (!socket || socket.destroyed) { complete(); return }
      if (error) {
        socket.destroy()
        complete()
        return
      }
      // Allow any last packet already buffered to flush and close with TCP
      // FIN. Bound cleanup in case the peer does not close its end.
      const forcedClose = setTimeout(() => {
        result.forcedTcpClose = true
        socket.destroy()
      }, 2000)
      socket.once('close', () => {
        clearTimeout(forcedClose)
        complete()
      })
      client.end('omni-session-ended')
      clearTimeout(client.closeTimer)
    }

    function timerFor (seconds, callback) {
      clearTimeout(timer)
      timer = setTimeout(callback, seconds * 1000)
    }

    if (options.signal?.aborted) { onSignal(); return }
    options.signal?.addEventListener('abort', onSignal, { once: true })
    timerFor(options.timeout, () => settle(new ClientFailure(stage, 'JOIN_TIMEOUT', 'No confirmed spawn before deadline.')))

    try {
      const attachFml3 = inventory ? require('./fml3').attachFml3 : null
      client = protocol.createClient({
        host: options.host, port: options.port, version: MC_VERSION,
        username: options.username, auth: options.localTest || options.guestAuth ? 'offline' : 'microsoft',
        keepAlive: true, checkTimeoutInterval: 35000, hideErrors: true, ...authOptions,
        // Prevent late authentication from starting a socket after timeout.
        connect (activeClient) {
          if (settled) return
          // The Microsoft client provides the licensed Java name before its
          // connect callback. Do not open a login socket with a different
          // account selected from the operator's private cache.
          if (!options.localTest && !options.guestAuth && options.expectPlayer &&
              activeClient.username !== options.expectPlayer) {
            settle(new ClientFailure('authentication', 'WRONG_PLAYER_IDENTITY',
              'Authenticated Minecraft profile does not match expected name.'))
            return
          }
          socket = openSocket(endpoint)
          activeClient.setSocket(socket)
        }
      })
      if (inventory) {
        client.omniLoopbackDiagnostic = options.diagnosticJoin === true
        const isLocal = (options.localTest && LOCAL.has(options.host)) || options.guestAuth === true
        const localPlayObservers = isLocal ? dependencies.localPlayObservers : undefined
        const localLoginExtensions = isLocal ? dependencies.localLoginExtensions : undefined
        const localTierOrderDecoder = isLocal ? dependencies.localTierOrderDecoder : undefined
        fml = attachFml3(client, { inventory, policy, onFailure: settle, report, localPlayObservers, localLoginExtensions,
          localTierOrderDecoder,
          livePw2TierOrderDecoder: options.pw2LiveTierOrder ? require('./addons/pw2-tier-sorting').decodePw2LiveTierOrder : undefined,
          localDatapackBatch: options.pw2LiveDatapacks
            ? require('./addons/pw2-datapack-batch').PW2_DATAPACK_BATCH : undefined,
          liveSessionCommands: options.pw2LiveCommands
            ? require('./addons/pw2-session-commands').PW2_SESSION_COMMANDS : undefined,
          liveMoaInstaller: options.pw2LiveMoa ? require('./addons/pw2-moa-types').installPw2LiveMoaTypes : undefined,
          liveVillagerProfessionInstaller: options.pw2LiveVillagerProfessions
            ? require('./addons/pw2-villager-data').installPw2LiveVillagerProfessions : undefined,
          liveItemInstaller: options.pw2LiveItems ? require('./addons/pw2-item-inventory').installPw2LiveItems : undefined,
          livePotionInstaller: options.pw2LivePotions ? require('./addons/pw2-potion-data').installPw2LivePotions : undefined,
          liveMeleeTypeInstaller: options.pw2LiveLrtMelee ? require('./addons/pw2-lrt-melee').installPw2LiveMeleeType : undefined,
          liveBlockEntityInstaller: options.pw2LiveBlockEntities
            ? require('./pw2-live-block-entities').installPw2LiveBlockEntities : undefined,
          liveSmallRegistries: options.pw2LiveSmallRegistries, liveMenus: options.pw2LiveMenus,
          liveFluidCatalogs: options.pw2LiveFluidCatalogs, liveTailCatalogs: options.pw2LiveTailCatalogs,
          liveSmallServerConfigs: options.pw2LiveSmallServerConfigs })
        if (easyMagic) {
          const { readPw2PhysicalOpenScreen } = require('./pw2-physical-open-screen')
          easyMagic.bind({
            getMenuRegistry: () => fml.getLiveMenuRegistry(),
            getEnchantmentRegistry: () => fml.getLiveCatalogRegistry('minecraft:enchantment')
          })
          const invalidates = new Set(['close_window', 'open_horse_window', 'open_book', 'open_sign_entity',
            'respawn', 'death_combat_event', 'custom_payload'])
          client.on('packet', (packet, meta, raw, full) => {
            if (settled || !joined || meta?.state !== 'play') return
            try {
              if (meta.name === 'open_window') {
                easyMagic.observeMenuPacket(meta.name, readPw2PhysicalOpenScreen(packet, meta, raw, full))
              } else if (invalidates.has(meta.name)) {
                easyMagic.observeMenuPacket(meta.name, packet)
              }
            } catch (err) {
              settle(new ClientFailure('forge_play', 'INVALID_PW2_EASY_MAGIC_MENU', err.message))
            }
          })
        }
        if (skillet) {
          const id = () => fml.getLiveInventoryRegistry('minecraft:item')?.getByName('farmersdelight:skillet')?.id
          client.on('held_item_slot', p => skillet.select(p?.slot))
          client.on('set_slot', p => skillet.slot(p, id()))
          client.on('window_items', p => skillet.content(p, id()))
          client.on('entity_metadata', p => skillet.metadata(p))
          const actions = farmer.bind(data => {
            if (settled || !joined || !spawned || !craftPositionConfirmed || craftWindow !== null ||
                !fml.canSendPw2FarmersDelight() || !skillet.consume()) {
              fail('forge_play', 'PW2_SKILLET_NOT_READY', 'No spawned PW2 player with a verified skillet actively in use.')
            }
            client.write('custom_payload', { channel: farmerChannel, data })
          })
          options.onPw2FarmersActions(actions)
        }
        if (craft && options.onPw2CraftingActions) {
          const actions = craft.bind(data => {
            if (settled || !joined || !spawned || !craftPositionConfirmed || craftWindow !== null ||
                !fml.canSendPw2CraftingOnAStick()) {
              fail('forge_play', 'PW2_CRAFT_NOT_READY', 'Crafting on a Stick requires negotiated, spawned PLAY with no observed open screen.')
            }
            client.write('custom_payload', { channel: craftChannel, data })
          })
          options.onPw2CraftingActions(actions)
        }
        if (options.pw2LiveCommands) attachPw2PlayCommandParser(client, bytes => {
          if (settled || !joined) fail('forge_play', 'INVALID_PW2_COMMAND_TREE', 'No accepted PW2 PLAY login')
          return fml.consumeLiveCommandTree(bytes)
        })
      }
    } catch (err) {
      settle(err instanceof ClientFailure ? err : new ClientFailure(stage, 'CLIENT_INIT_FAILED', err.message))
      return
    }

    client.on('error', err => {
      if (err instanceof ClientFailure) {
        settle(err)
      } else if (!options.localTest && !socket) {
        settle(new ClientFailure('authentication', 'MICROSOFT_AUTH_FAILED', 'Microsoft sign-in did not return a usable Minecraft Java session.'))
      } else {
        settle(new ClientFailure(stage, 'CLIENT_ERROR', err.message))
      }
    })
    client.on('end', () => settle(new ClientFailure(stage, 'CONNECTION_ENDED', 'Server connection closed before the session test completed.')))
    for (const name of ['disconnect', 'kick_disconnect']) {
      client.on(name, packet => settle(new ClientFailure(stage, 'SERVER_DISCONNECTED', kickText(packet))))
    }

    function onPlayLogin (packet, physical) {
      if (settled) return
      try {
        // The protocol's named 'login' event exposes an already-parsed NBT
        // graph. Only the original field can detect normalized duplicate keys.
        const playPacket = options.pw2LiveDatapacks ? readPw2PhysicalPlayLogin(packet, physical) : packet
        fml?.validatePlayStart(playPacket)
        const expected = options.expectPlayer || ((options.localTest || options.guestAuth) ? options.username : null)
        if (expected && client.username !== expected) {
          fail('login', 'WRONG_PLAYER_IDENTITY', 'Authenticated Minecraft profile does not match expected name.')
        }
        serene?.setCurrentDimension(packet.worldName)
        skillet?.start(packet.entityId)
        easyMagic?.start()
        joined = true
        stage = 'play'
        if (yungs) {
          yungsDimension = packet.worldName
          yungsTimer = setInterval(() => {
            if (!settled) {
              try { yungs.tick() } catch (err) {
                settle(new ClientFailure('play', 'INVALID_PW2_YUNGS_TICK', err.message))
              }
            }
          }, 50)
          yungsTimer.unref()
        }
        client.write('settings', {
          locale: 'en_us', viewDistance: 2, chatFlags: 0, chatColors: true,
          skinParts: 0, mainHand: 1, enableTextFiltering: false, enableServerListing: false
        })
        report('join_game', { player: client.username, entityId: packet.entityId, gameMode: packet.gameMode })
      } catch (err) {
        settle(err instanceof ClientFailure ? err : new ClientFailure(stage, 'JOIN_RECEIPT_FAILED', err.message))
      }
    }
    if (options.pw2LiveDatapacks) {
      // Pinned minecraft-protocol emits these four values together, before
      // its named packet event. Do not cache a frame or mix it with another.
      client.on('packet', (packet, meta, raw, full) => {
        if (meta?.state === 'play' && meta.name === 'login') onPlayLogin(packet, { meta, raw, full })
      })
    } else client.on('login', onPlayLogin)

    if ((craft && options.onPw2CraftingActions) || skillet) {
      client.on('respawn', () => { craftPositionConfirmed = false; craftWindow = null; skillet?.clear() })
      for (const name of ['open_window', 'open_horse_window']) {
        client.on(name, packet => {
          skillet?.clear()
          craftWindow = Number.isInteger(packet?.windowId) && packet.windowId > 0 ? packet.windowId : -1
        })
      }
      client.on('close_window', packet => {
        if (craftWindow > 0 && packet?.windowId === craftWindow) craftWindow = null
      })
      // No observable close packet for these local UIs. Stay conservative
      // until a new world/session or a subsequent tracked container replaces it.
      for (const name of ['open_book', 'open_sign_entity']) client.on(name, () => { craftWindow = -1; skillet?.clear() })
    }
    if (yungs) client.on('respawn', packet => {
      if (settled || !joined || packet?.worldName === yungsDimension) return
      try {
        yungs.resetLevel()
        yungsDimension = packet.worldName
      } catch (err) {
        settle(new ClientFailure('play', 'INVALID_PW2_YUNGS_LEVEL', err.message))
      }
    })
    if (serene) client.on('respawn', packet => {
      if (settled || !joined) return
      try { serene.setCurrentDimension(packet.worldName) } catch (err) {
        settle(new ClientFailure('play', 'INVALID_PW2_SERENE_DIMENSION', err.message))
      }
    })

    if (options.pw2LiveCommands) client.on('omni_pw2_command_tree', summary => {
      if (!settled) report('forge_command_tree', summary)
    })

    client.on('position', packet => {
      if (settled) return
      if (!joined || !Number.isInteger(packet.teleportId) || packet.teleportId < 0 ||
          ![packet.x, packet.y, packet.z, packet.yaw, packet.pitch].every(Number.isFinite)) {
        settle(new ClientFailure(stage, 'INVALID_SPAWN_POSITION', 'Unexpected or malformed position sync.'))
        return
      }
      client.write('teleport_confirm', { teleportId: packet.teleportId })
      teleports++
      if (craft || skillet) craftPositionConfirmed = true
      if (!spawned) {
        spawned = true
        started = Date.now()
        report('spawned', { player: client.username, teleportId: packet.teleportId })
        timerFor(options.duration, () => {
          if (options.requireKeepalive && !keepalives) {
            settle(new ClientFailure(stage, 'NO_KEEPALIVE_OBSERVED', 'No server keepalive arrived during test interval.'))
          } else {
            try {
              fml?.validateSessionComplete()
              settle()
            } catch (err) { settle(err) }
          }
        })
      }
    })
    client.on('keep_alive', () => {
      if (!spawned || settled) return
      keepalives++
      if (keepalives <= 2) report('keepalive_received', { count: keepalives })
    })
    client.on('resource_pack_send', packet => {
      if (settled) return
      if (packet.forced) {
        settle(new ClientFailure(stage, 'REQUIRED_RESOURCE_PACK', 'This headless client does not install resource packs.'))
        return
      }
      client.write('resource_pack_receive', { result: 1 }) // Declined.
    })
  })
}

module.exports = { runSession, normalize, kickText, readPw2PhysicalPlayLogin, attachPw2PlayCommandParser }
