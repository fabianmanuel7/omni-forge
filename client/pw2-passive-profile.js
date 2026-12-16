'use strict'

const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
const { Reader } = require('./codecs')
const { decodeFields, readTradeDelta, readKnight } = require('./addons/pw2-passive-wire')
const layouts = {
  ...require('./addons/pw2-passive-layouts.json'),
  'puzzlesapi:iteminteractions': ['1', {}],
  'ender_pack:ender_pack': ['1.0', {}],
  'overclocked_watches:messages': ['1.0', {}],
  'bettercombat:network': ['1.0', {}],
  'jade:networking': ['2', {}],
  'kleeslabs:network': ['1.0', {}],
  'balm:network': ['1.0', {}],
  'underlay:main': ['1', {}],
  'pandalib:config_sync': ['1', {}],
  'architectury:network': ['1', {}],
  'appleskin:sync': ['1', {}],
  'puzzleslib:1': ['1', {}],
  'spectrelib:main': ['1', {}]
}
const { CHANNELS: markers } = require('./addons/pw2-marker-channels')
const { createPw2FrameworkConfigSession } = require('./addons/pw2-framework')
const { createPw2BackpackedCatalogSession } = require('./addons/pw2-backpacked')
const { createPw2BackpackedPlayProjection } = require('./addons/pw2-backpacked-play')

const OPT_INS = Object.freeze({
  liveSereneSeasons: true,
  liveGlitchCore: true,
  liveWitherSpawnAnimation: true,
  liveConfigLib: true,
  liveCraftingOnAStick: true,
  liveFarmersDelight: true,
  liveMezzConfig: true,
  liveYungsCave: true,
  liveSoulFire: true,
  liveSmallServerConfigs: true,
  liveParticular: true,
  livePatchouli: true,
  liveKambrikTest: true,
  liveEndermanFlash: true,
  liveBountifulClipboard: true,
  liveAquamiraeScroll: true,
  liveBountifulAlert: true,
  liveJeArchaeology: true,
  liveEasyMagic: true,
  liveSimpleBedrock: true,
  liveCreateAddition: true,
  liveBountifulBoardSelect: true,
  liveInventorySorterPassive: true
})

const PW2_LIVE = Object.freeze({
  pw2LiveDatapacks: true, pw2LiveCommands: true, pw2LiveMoa: true,
  pw2LiveVillagerProfessions: true, pw2LiveItems: true, pw2LivePotions: true,
  pw2LiveLrtMelee: true, pw2LiveBlockEntities: true, pw2LiveSmallRegistries: true,
  pw2LiveMenus: true, pw2LiveFluidCatalogs: true, pw2LiveTailCatalogs: true,
  pw2LiveSmallServerConfigs: true, pw2LiveTierOrder: true
})

const groups = new WeakMap()
const groupFor = policy => groups.get(policy.channels.get('lrtactical:network'))
function isPassiveSuite (policy) {
  const group = groupFor(policy)
  return Boolean(group && group.matches(policy))
}

function bindPassiveSuite (policy, client, context) {
  if (!isPassiveSuite(policy)) throw new Error('Missing canonical PW2 passive codec set')
  groupFor(policy).bind(client, context)
}

function readUser (frame) {
  const r = new Reader(frame)
  if (r.byte() !== 0) throw new Error('Not a Nitrogen client update')
  let tier = null; let gift = null; let group = null
  if (r.bool()) {
    tier = r.string(32); gift = r.string(32)
    r.string(32767) // optional cosmetics label, never persisted
    group = r.string(32)
    const tiers = ['null', 'HUMAN', 'ASCENTAN', 'VALKYRIE', 'ARKENZUS']
    if (!tiers.includes(tier) || !tiers.includes(gift) || !['null', 'AETHER_TEAM', 'MODDING_LEGACY',
      'CONTRIBUTOR', 'LEGACY_CONTRIBUTOR', 'STAFF', 'CELEBRITY', 'TRANSLATOR'].includes(group)) {
      throw new Error('Unknown Nitrogen user enum')
    }
  }
  r.finish()
  return { tier, gift, group }
}

function createPassiveProfile () {
  const base = createPw2CandidateProfile(OPT_INS)
  const config = new Map()
  const fw = createPw2FrameworkConfigSession((key, value) => {
    if (config.has(key)) return false
    config.set(key, value)
    return true
  })
  const bag = createPw2BackpackedCatalogSession()
  let bagPlay
  const post = {
    'framework:handshake': fw.handler,
    'backpacked:play': Object.freeze({ ...bag.handler, login (data) {
      if (!fw.complete()) throw new Error('Backpacked catalog before Framework configs')
      const response = bag.handler.login(data)
      bagPlay = createPw2BackpackedPlayProjection(bag.getCatalog())
      return response
    } })
  }
  const { createExactCreatePassive, STARTUP } = require('./addons/create-pack-passive')
  const create = createExactCreatePassive()
  const { createPw2FrameworkPlayDecoder } = require('./addons/pw2-framework-play')
  const framework = createPw2FrameworkPlayDecoder(require('node:fs').readFileSync(
    require.resolve('../evidence/fixtures/pw2-framework-keys.txt'), 'ascii'), { tracker: true })
  const { createTaczProjection } = require('./addons/pw2-passive-tacz')
  const tacz = createTaczProjection()
  const { createAetherProjection } = require('./addons/pw2-passive-aether')
  const aether = createAetherProjection()
  const { createPw2SupplementariesStartupObserver } = require('./addons/pw2-supplementaries-startup')
  const supplementaries = createPw2SupplementariesStartupObserver()
  const { GLOBE_ID } = require('./addons/pw2-supplementaries-datapack')
  const hud = require('./addons/pack-optional-hud-network').createOptionalHudNetworkAdapter()
  const combat = require('./addons/pack-bettercombat-network').createBetterCombatNetworkReceiver()
  const counters = new Map()
  const state = new Map()
  let client; let context; let forge; let closed = false
  const architectury = require('./addons/pw2-passive-architectury').createPw2Architectury({
    itemName: id => context?.getItems()?.getById(id)?.name
  })
  const { createPackFabricNetworkingSession, EARLY_REGISTRATION } = require('./addons/pack-fabric-networking')
  const fabric = createPackFabricNetworkingSession()
  const localLoginExtensions = new Map([[EARLY_REGISTRATION, (body, report) => {
    if (closed || !client || !bagPlay) throw new Error('Unexpected Fabric registration before PW2 post-list synchronization')
    const response = fabric.login(body)
    const { remoteChannels, receiveChannels } = fabric.state()
    report('fabric_early_registration', { offered: remoteChannels.length, local: receiveChannels.length })
    return response
  }]])
  const localPlayObservers = new Map([['fml:play', (frame, peer, report) => {
    if (closed || peer !== client || !context?.ready()) throw new Error('Unbound PW2 Forge event')
    forge ??= require('./addons/pw2-passive-forge').createForgeProjection()
    const { kind } = forge.read(frame, peer, context)
    const key = 'fml:play/' + kind
    const n = (counters.get(key) ?? 0) + 1
    counters.set(key, n)
    if (n === 1) report('pw2_forge_event', { kind })
  }]])
  // Optional and raw channels that the game sends even when the receiver
  // does not publish the corresponding UI, renderer, or mod capabilities.
  function observe (key, read) {
    localPlayObservers.set(key, (frame, peer, report) => {
      if (closed || peer !== client || !context?.ready()) throw new Error('Unbound PW2 PLAY observation: ' + key)
      let event
      try { event = read(frame, client) } catch (e) {
        throw new Error(key + ' (' + frame.length + ' bytes): ' + e.message)
      }
      const count = (counters.get(key) ?? 0) + 1
      counters.set(key, count)
      state.set(key, event)
      if (count === 1) report('pw2_raw_event', { name: key, bytes: frame.length })
    })
  }
  const { channels, readSkillEvent } = require('./addons/pw2-passive-skills')
  for (const key of channels) observe(key, frame => readSkillEvent(key, frame))
  const { RAIL_CHANNEL, decodeRailwaysStartup } = require('./addons/create-startup-extra')
  observe(RAIL_CHANNEL, decodeRailwaysStartup)
  observe('smallships:channel', frame => require('./addons/pw2-passive-login-extra').readLoginExtra('smallships:channel', frame).event)
  observe('placebo:placebo', frame => require('./addons/pw2-passive-login-mods').readLoginMod('placebo:placebo', frame).event)
  observe('collective:entity_data_sync', frame => decodeFields(frame, 0, 'vn'))
  observe('weaponmaster_ydm:yearscnetworking', (frame, peer) => {
    if (frame[0] === 11) {
      const [stack, slot, uuid] = decodeFields(frame, 11, 'Iiu')
      if (stack && !context.getItems().getById(stack.item)) throw new Error('Unknown appearance item')
      return { self: uuid === peer.uuid.replaceAll('-', '').toLowerCase(), slot, item: stack?.item }
    }
    const [uuid] = decodeFields(frame, 0, 'u')
    // No local renderer or custom appearance: never write settings to the
    // server. Keep only whether the announcement belongs to this session.
    return { self: uuid === peer.uuid.replaceAll('-', '').toLowerCase() }
  })
  observe('journeymap:version', frame => {
    const r = new Reader(frame)
    if (r.byte() !== 0) throw new Error('Unknown JourneyMap version event')
    const data = JSON.parse(r.string(4096))
    r.finish()
    const version = data?.journeymap_version
    if (version?.full !== '6.0.8' || version.major !== 6 || version.minor !== 0 || version.micro !== 8 ||
        data.minecraft_version !== '1.20.1' || data.loader !== 'forge') throw new Error('Unexpected JourneyMap handshake')
    return { version: version.full }
  })
  const sendOnly = 'create_enchantment_industry:main'
  const handlers = {}
  const versions = {}
  function close () {
    if (closed) return
    closed = true
    config.clear(); state.clear(); forge?.close(); architectury.close()
    tacz.close(); aether.close(); supplementaries.disconnect(); hud.resetSession()
    client = context = bagPlay = undefined
  }
  function receive (name, bytes, report) {
    const id = bytes[0]
    const [version, forms] = layouts[name]
    if (markers.includes(name) || name === sendOnly || name === 'framework:handshake') {
      throw new Error('No clientbound PLAY messages on this channel')
    }
    if (!fw.complete() || !bagPlay) throw new Error('Incomplete stock post-list synchronization')
    switch (name) {
      case 'puzzleslib:1':
        if (id <= 2) return require('./addons/pw2-passive-login-mods').readLoginMod(name, bytes, context.getEntities()).event
        return hud.handlers[name].play(bytes, client, report)
      case 'appleskin:sync':
      case 'spectrelib:main':
        return hud.handlers[name].play(bytes, client, report)
      case 'bettercombat:network': return combat.handler.play(bytes, client, report)
      case 'watut:main':
      case 'pandalib:config_sync':
      case 'jade:networking': return require('./addons/pw2-passive-login-extra').readLoginExtra(name, bytes).event
      case 'kleeslabs:network':
      case 'balm:network':
      case 'underlay:main':
      case 'ender_pack:ender_pack':
      case 'overclocked_watches:messages':
        return require('./addons/pw2-passive-login-mods').readLoginMod(name, bytes).event
      case 'puzzlesapi:iteminteractions':
        if ([1, 2, 5].includes(id)) return require('./addons/pw2-passive-login-mods').readLoginMod(name, bytes).event
        break
      case 'block_factorys_bosses:main':
      case 'gundb:main':
      case 'ic_air:main':
        if ((name === 'block_factorys_bosses:main' && (id === 6 || id === 7)) ||
            (name === 'gundb:main' && id === 0) || (name === 'ic_air:main' && (id === 6 || id === 7))) {
          return require('./addons/pw2-passive-login-mods').readLoginMod(name, bytes).event
        }
        break
      case 'taczaddon:sync_data':
        if (id === 3) return require('./addons/pw2-passive-extension').readExtension(name, bytes)
        break
      case 'tacztweaks:channel':
        if (id === 4) return require('./addons/pw2-passive-extension').readExtension(name, bytes)
        break
      case 'aether:main': return aether.read(bytes, client)
      case 'bountiful:update_bounty_criteria': return require('./addons/pw2-bountiful-board').readPw2BountifulCriteria(bytes)
      case 'deep_aether:main': return require('./addons/pw2-deep-aether-sync').readDeepAetherSync(bytes)
      case 'lost_aether_content:main': return require('./addons/pw2-lost-aether').readPw2LostAether(bytes)
      case 'platform:networking': return require('./addons/pw2-platform-variants').decodePw2PlatformVariants(bytes)
      case 'nitrogen_internals:main': return readUser(bytes)
      case 'knightlib:main': case 'companions:main': return readKnight(name, bytes)
      case 'tradingpost:1': return readTradeDelta(bytes)
      case 'sophisticatedcore:channel':
        if ([3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 16].includes(id)) return require('./addons/pack-sophisticatedcore-network').decodePackSophisticatedCorePlay(bytes)
        break
      case 'creativecore:main':
        return require('./addons/pack-creativecore').decodeCreativeCorePacket(bytes, {
          itemName: id => context.getItems()?.getById(id)?.name
        })
      case 'backpacked:play':
        if ([5, 6, 9].includes(id)) return bagPlay.ingest(bytes)
        break
      case 'framework:play': return framework(bytes)
      case 'bagus_lib:channel': return require('./addons/pw2-bagus-play').decodePw2BagusPlay(bytes)
      case 'blueprint:net':
        if (id < 3) return require('./addons/pw2-blueprint-play').decodePw2BlueprintPlay(bytes)
        break
      case 'signpost:main': return require('./addons/pw2-signpost').decodePw2SignpostJoinNotice(name, version, bytes)
      case 'comforts:main': return require('./addons/comforts').decodeComfortsClientbound(bytes)
      case 'curios:main': return require('./addons/pack-curios').decodeCuriosClientbound(bytes)
      case 'geckolib:main': return require('./addons/pw2-geckolib-play').decodePw2GeckoLibPlay(bytes)
      case 'waystones:network': return require('./addons/waystones').decodeWaystonesClientbound(bytes)
      case 'ponder:main': return require('./addons/ponder').decodePonderClientbound(bytes)
      case 'polymorph:main': return require('./addons/pack-polymorph').decodePolymorphClientbound(bytes)
      case 'disenchanting_table:disenchanting_table':
        if (id === 1) return require('./addons/pw2-disenchanting').decodePw2DisenchantingConfig(bytes)
        return require('./addons/pw2-disenchanting-items').decodePw2DisenchantingItems(bytes, context.getItems())
      case 'unearthed_journey:unearthed_journey':
        if (id === 4 || id === 5) return require('./addons/pw2-unearthed').decodeUnearthedSync(bytes)
        break
      case 'create:main':
        if (id === 111) {
          // Chain conveyor passengers: ClientboundChainConveyorRidingPacket.
          const r = new Reader(bytes)
          r.byte()
          const riders = r.count(4096)
          r.take(riders * 16)
          r.finish()
          return { kind: 'chain-passengers', riders }
        }
        if (STARTUP.includes(id)) {
          create.handler.play(bytes, client, report)
          return { type: 'create-startup', id }
        }
        break
      case 'moonlight:channel':
        if (id === 4) return require('./addons/pw2-moonlight-supplementaries').decodePw2MoonlightSupplementaries(name, version, bytes)
        return require('./addons/pack-moonlight-network').decodeMoonlightNetwork(bytes, { pw2: true })
      case 'supplementaries:channel':
        if (id === 2 || id === GLOBE_ID) return supplementaries.observe(bytes)
        return require('./addons/pack-supplementaries-network').decodeSupplementariesClientbound(bytes)
      case 'lrtactical:network':
        if (id === 1) return require('./addons/pw2-lrt-melee').decodePw2LiveMeleeSync(bytes, context.getMelee())
        if ([4, 5, 12].includes(id)) throw new Error('Serverbound-only message')
        break
      case 'twilightforest:channel':
        if ([2, 8].includes(id)) return require('./addons/pw2-exposure-twilight-play').decodePw2ExposureTwilightPlay(name, bytes)
        break
      case 'exposure:packets':
        if ([12, 15, 16].includes(id)) return require('./addons/pw2-exposure-twilight-play').decodePw2ExposureTwilightPlay(name, bytes)
        break
    }
    return { id, fields: decodeFields(bytes, id, forms[id]) }
  }
  const names = Object.keys(layouts)
  for (const name of names) {
    const [version] = layouts[name]
    versions[name] = version
    handlers[name] = Object.freeze({ version, play (frame, peer, report) {
      if (closed || peer !== client || !context?.ready()) throw new Error('No active isolated PW2 PLAY context')
      if (!Buffer.isBuffer(frame) || !frame.length || frame.length > 1048576) throw new Error('Invalid PW2 message length: ' + name)
      const id = frame[0]
      let event; let reply
      try {
        if (name === 'architectury:network') {
          reply = architectury.play(frame, client, report)
        } else if (name === 'tacz:network' && [22, 23, 31, 38].includes(id)) {
          const result = tacz.read(frame, context.getMapping()); event = result.event
          reply = result.reply
          if (reply !== undefined && (id !== 31 || !Buffer.isBuffer(reply) || reply.length !== 1 || reply[0] !== 32)) {
            throw new Error('Unexpected clock reply')
          }
        } else if ((name === 'ribbits:messages' && id === 7) || (name === 'twilightforest:channel' && id === 10) ||
            (name === 'the_bumblezone:networking' && [9, 10].includes(id))) {
          const result = require('./addons/pw2-passive-login-worlds').readLoginWorlds(name, frame, client.uuid)
          event = result.event
          reply = result.reply
          if (reply !== undefined && (name !== 'ribbits:messages' || !Buffer.isBuffer(reply) || reply.length !== 18 ||
              reply[0] !== 5 || reply[17] !== 0 || reply.subarray(1, 17).toString('hex') !== client.uuid.replaceAll('-', '').toLowerCase())) {
            throw new Error('Unexpected PW2 cosmetic reply')
          }
        } else if ((name === 'supplementaries:channel' && id === 33) || (name === 'twilightforest:channel' && id === 0) ||
            (name === 'mowziesmobs:net' && id === 16)) {
          event = require('./addons/pw2-passive-login-extra').readLoginExtra(name, frame, context.getItems()).event
        } else event = receive(name, frame, report)
      } catch (e) {
        throw new Error(name + '#' + id + ' (' + frame.length + ' bytes): ' + e.message)
      }
      // Last-value projection: bounded keys, no sender or client gameplay
      // action. Visualization effects only live for the duration of dispatch.
      const key = name + '#' + id
      const count = (counters.get(key) ?? 0) + 1
      counters.set(key, count)
      if (frame.length <= 4096 && state.size < 256) state.set(key, event)
      if (count === 1) report('pw2_passive_receive', { name, id, bytes: frame.length })
      return reply
    } })
  }
  const suite = Object.freeze({
    matches (policy) {
      return names.every(k => policy.channels.get(k) === handlers[k]) &&
        Object.entries(post).every(([k, h]) => policy.postLogin?.get(k)?.login === h.login)
    },
    bind (peer, ctx) {
      if (closed || client || names.some(k => ctx.shadows(k))) throw new Error('Overlapping or reused PW2 passive group')
      client = peer; context = ctx
      client.once('end', close)
    }
  })
  groups.set(handlers['lrtactical:network'], suite)
  const postLogin = Object.fromEntries(Object.entries(post).map(([k, v]) => [k, v.version]))
  return Object.freeze({
    profile: { ...base.profile, channels: { ...base.profile.channels, ...versions }, postLogin },
    handlers: { ...base.handlers, channels: { ...base.handlers.channels, ...handlers }, postLogin: post },
    snapshot: () => Object.fromEntries(counters), close, localPlayObservers, localLoginExtensions
  })
}

module.exports = { PW2_LIVE, createPassiveProfile, bindPassiveSuite, isPassiveSuite }
