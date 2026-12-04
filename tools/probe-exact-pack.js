#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { createRequire } = require('node:module')
const clientRequire = createRequire(require.resolve('../client/package.json'))
const mc = clientRequire('minecraft-protocol')
const { runSession } = require('../client/session')
const { CORE } = require('../client/policy')
const { MOD_ID, MOD_VERSION } = require('../client/addons/decursio-stages')
const { makeStageProfile, installCombinedStageCommands } = require('../client/addons/stages-combined')
const { COMMAND_REGISTRY } = require('../client/addons/decursio-registries')
const quests = require('../client/addons/questplaques')
const patchouli = require('../client/addons/patchouli')
const patchouliRegistries = require('../client/addons/patchouli-registries')
const ponder = require('../client/addons/ponder')
const gifts = require('../client/addons/blockpack-gift')
const anvil = require('../client/addons/anvilcore')
const yung = require('../client/addons/yungs-cave')
const weathering = require('../client/addons/immersive-weathering')
const comforts = require('../client/addons/comforts')
const citadel = require('../client/addons/pack-citadel-observer')
const alex = require('../client/addons/pack-alexsmobs')
const soul = require('../client/addons/soulfire-channel')
const corgi = require('../client/addons/pack-corgilib')
const polymorph = require('../client/addons/pack-polymorph')
const farmers = require('../client/addons/pack-farmers-network')
const kitchen = require('../client/addons/central-kitchen-network')
const craftNet = require('../client/addons/crafttweaker-network')
const fossilLink = require('../client/addons/pack-fossilxcreate')
const moreHitboxes = require('../client/addons/pack-morehitboxes')
const tree = require('../client/addons/treechop')
const gecko = require('../client/addons/pack-geckolib')
const waystones = require('../client/addons/waystones')
const balmWaystones = require('../client/addons/waystones-balm')
const curios = require('../client/addons/pack-curios')
const moonlightNet = require('../client/addons/pack-moonlight-network')
const tetra = require('../client/addons/pack-tetra-network')
const tetraState = require('../client/addons/tetra-mutil')
const tetraWear = require('../client/addons/pack-tetrawear')
const tetracelium = require('../client/addons/pack-tetracelium')
const zeta = require('../client/addons/pack-zeta')
const quark = require('../client/addons/pack-quark-network')
const lootr = require('../client/addons/lootr')
const { CART_TYPE, installLootrEntityRegistry, createLootrCartProjection } = require('../client/addons/lootr-spawn')
const { createPassiveForgeSpawnProjection } = require('../client/addons/pack-forge-spawn-passive')
const { QUARK_FORGE_TYPES, decodeQuarkForgeSpawn } = require('../client/addons/pack-quark-spawn')
const sophisticatedCore = require('../client/addons/pack-sophisticatedcore-network')
const sophisticatedBackpacks = require('../client/addons/pack-sophisticatedbackpacks-network')
const creativeCore = require('../client/addons/pack-creativecore')
const supplementaries = require('../client/addons/pack-supplementaries-network')
const { RAIL_CHANNEL, decodeRailwaysStartup } = require('../client/addons/create-startup-extra')
const { EARLY_REGISTRATION, createPackFabricNetworkingSession } = require('../client/addons/pack-fabric-networking')
const architectury = require('../client/addons/pack-architectury-network')
const fossilSync = require('../client/addons/pack-fossil-sync')
const worldMap = require('../client/addons/pack-xaero-network')
const minimap = require('../client/addons/pack-xaero-minimap')
const xaeroLib = require('../client/addons/pack-xaerolib')
const { packFtbStartupReceivers } = require('../client/addons/pack-ftb-startup')
const ftbLibrary = require('../client/addons/pack-ftblibrary-network')
const { FTB_QUEST_GRAPH_ID, readPackFtbQuestGraph } = require('../client/addons/pack-ftb-quest-graph')
const { createKubeJsNetworkReaders } = require('../client/addons/pack-kubejs-network')
const { decodePackTierOrder } = require('../client/addons/pack-tier-order')
const betterCombat = require('../client/addons/pack-bettercombat-network')
const optionalHud = require('../client/addons/pack-optional-hud-network')
const { installAuditedRecipeShapes } = require('../client/addons/audited-recipe-shapes')
const { createMixedRecipeObserver } = require('../client/addons/mixed-recipe-observer')
const { createObserverSounds } = require('../client/addons/observer-sound-registry')
const { createPackEffects } = require('../client/addons/pack-effects')
const { REGISTRY: INVENTORY, createPackInventoryObserver } = require('../client/addons/pack-inventory')
const { REGISTRY: BLOCK_ENTITIES, packBlockEntityTypes,
  createPackBlockEntityObserver } = require('../client/addons/pack-block-entities')
const { REGISTRY: BLOCKS, loadCompactStateAtlas, createBlockDeltaObserver } = require('../client/addons/pack-block-states')
const { readPackEntityAtlasTsv, readPackForgeSpawnEnvelope } = require('../client/addons/pack-entity')
const { makePackObservers } = require('./probe-observer-installers')
const { passiveRegistryInstallers } = require('./probe-passive-registry-ids')
const { REGISTRY: PROJECTILES, decodeProjectileRegistry } = require('../client/addons/create-projectile-registry')
const { SOFT, MARKERS, decodeMoonlightRegistry } = require('../client/addons/moonlight-datapack-registries')
const { decodePackedStatus } = require('./status-inventory')
const { parsePackServerConfig } = require('../client/addons/pack-server-config')
const FIXTURE_STATUS_SHA256 = '0d917ce70a075cb222fa48a835d67c74f46746ddf15055cd02ad460d396bb8c8'
const FIXTURE_REGISTRY_SHA256 = '4f631757a4364302c76acae83fcc777359d78a306a9be215c65553d680c8c099'
const FIXTURE_BLOCK_RUNS_SHA256 = '541e8522e538a025ea1481a88f0d0ad7555536865cc203829f79e1324904e254'
const compareID = (a, b) => a[0].localeCompare(b[0], 'en')

function combineRegistry (primary, secondary, resourceKeys) {
  return (snapshot, client) => {
    if (!snapshot) throw new Error('Expected the configured Forge registry')
    const entries = new Map(snapshot.entries)
    const exclusive = new Map()
    for (const key of resourceKeys) {
      if (!entries.has(key)) throw new Error('Missing audited registry key ' + key)
      exclusive.set(key, entries.get(key))
      entries.delete(key)
    }
    const result = primary({ ...snapshot, entries }, client)
    const other = secondary({ ...snapshot, entries: exclusive }, client)
    for (const [wireId, key] of other.ids) {
      if (result.ids.has(wireId) || result.identifiers.has(key)) throw new Error('Conflicting numeric registry id: ' + wireId)
      result.ids.set(wireId, key)
      result.identifiers.set(key, wireId)
    }
    return result
  }
}

function makeProfile (mixedRecipes = false) {
  const staged = makeStageProfile('forged-through-time-local-probe')
  let currentSoftFluids
  const quest = quests.createQuestPlaquesAdapter()
  // The exact pack JARs register these arguments with an empty network
  // template. User input parsing is unrelated to the wire node properties.
  const auditedSingletons = [
    'crafttweaker:item', 'crafttweaker:recipe_type', 'creativecore:string_array', 'curios:slot_type',
    'ftbteams:change_progress', 'ftbteams:quest_object', 'ftbteams:team', 'ftbteams:team_property', 'ponder:config_path',
    'sophisticatedbackpacks:backpack_item', 'sophisticatedbackpacks:backpack_upgrade_item',
    'sophisticatedbackpacks:backpack_uuid', 'sophisticatedbackpacks:player_name', 'sophisticatedbackpacks:template_name'
  ]
  const commandExtensions = new Map(auditedSingletons.map(key => [key, 'void']))
  staged.handlers.registries[COMMAND_REGISTRY].install =
    (snapshot, client) => installCombinedStageCommands(snapshot, client, commandExtensions)
  const version = 'plaques-1.0'
  staged.profile.mods.push(quests.MOD_ID)
  staged.handlers.mods[quests.MOD_ID] = true
  staged.profile.channels[quests.CHANNEL] = quests.VERSION
  staged.handlers.channels[quests.CHANNEL] = quest.handler
  staged.profile.registries[quests.SOUND_REGISTRY] = version
  const books = patchouli.createPatchouliAdapter()
  staged.profile.mods.push(patchouli.MOD_ID)
  staged.handlers.mods[patchouli.MOD_ID] = true
  staged.profile.channels[patchouli.CHANNEL] = patchouli.CHANNEL_VERSION
  staged.handlers.channels[patchouli.CHANNEL] = books.handler
  const ponderScenes = ponder.createPonderAdapter({ includeCreateActions: true })
  staged.profile.mods.push(ponder.MOD_ID)
  staged.handlers.mods[ponder.MOD_ID] = true
  staged.profile.channels[ponder.CHANNEL] = ponder.CHANNEL_VERSION
  staged.handlers.channels[ponder.CHANNEL] = ponderScenes.handler
  staged.profile.mods.push(gifts.MOD_ID)
  staged.handlers.mods[gifts.MOD_ID] = true
  staged.profile.channels[gifts.CHANNEL] = gifts.VERSION
  staged.handlers.channels[gifts.CHANNEL] = gifts.createBlockpackGiftAdapter().handler
  staged.profile.mods.push(anvil.MOD_ID)
  staged.handlers.mods[anvil.MOD_ID] = true
  staged.profile.channels[anvil.CHANNEL] = anvil.VERSION
  staged.handlers.channels[anvil.CHANNEL] = anvil.createAnvilCoreAdapter().handler
  staged.handlers.registries[quests.SOUND_REGISTRY] = { version,
    install: combineRegistry(quests.installPlaqueSounds, patchouliRegistries.installPatchouliSounds,
      [patchouliRegistries.SOUND_OPEN, patchouliRegistries.SOUND_FLIP]) }
  staged.profile.registries[patchouliRegistries.ITEM_REGISTRY] = version
  staged.handlers.registries[patchouliRegistries.ITEM_REGISTRY] = { version, install: patchouliRegistries.installPatchouliItems }
  const recipes = staged.handlers.registries[patchouliRegistries.RECIPES_REGISTRY]
  const stageAndPatchouliRecipes = combineRegistry(recipes.install, patchouliRegistries.installPatchouliRecipes,
    [patchouliRegistries.SHAPED, patchouliRegistries.SHAPELESS])
  recipes.install = (snapshot, client) => installAuditedRecipeShapes(snapshot, client, stageAndPatchouliRecipes)
  if (mixedRecipes) {
    const recipeObserver = createMixedRecipeObserver({ report: out })
    recipes.install = recipeObserver.install
    staged.recipeObserver = recipeObserver
    staged.handlers.registries[quests.SOUND_REGISTRY].install = createObserverSounds().install
    const effects = createPackEffects()
    const inventory = createPackInventoryObserver({ report: out })
    const atlasPath = process.env.OMNI_BLOCK_STATE_ATLAS
    let expectedEntities
    let blockInstaller
    let blockAtlas
    let passive
    if (atlasPath) {
      const tsv = join(dirname(atlasPath), 'omni-forge-registry-fixture.tsv')
      const loadPinned = (file, sha256) => {
        if (statSync(file).size > 4 * 1024 * 1024) throw new Error('Oversized Java fixture mapping')
        const body = readFileSync(file)
        assert.equal(createHash('sha256').update(body).digest('hex'), sha256, 'unexpected Java fixture mapping hash')
        return body.toString('utf8')
      }
      const pinnedTsv = loadPinned(tsv, FIXTURE_REGISTRY_SHA256)
      expectedEntities = readPackEntityAtlasTsv(pinnedTsv)
      passive = passiveRegistryInstallers(pinnedTsv)
      const exactAlias = new Map([['farmersdelight:basket', 'farmersdelight:bamboo_basket']])
      blockAtlas = loadCompactStateAtlas(loadPinned(atlasPath, FIXTURE_BLOCK_RUNS_SHA256))
      blockInstaller = createBlockDeltaObserver(blockAtlas, exactAlias).install
      const shapes = JSON.parse(loadPinned(join(__dirname, '../evidence/fixtures/pack-server-config-shapes.json'),
        'f221e434048b0e8ed1c0ccd43b22903309b5a5fa01a44b7eba225c8c5c30c47e'))
      const version = 'pack-0.5.1-server-config'
      staged.profile.configurationFiles = Object.fromEntries(Object.keys(shapes).map(name => [name, version]))
      staged.handlers.configurationFiles = Object.fromEntries(Object.entries(shapes)
        .map(([name, shape]) => [name, { version, load: body => parsePackServerConfig(body, shape) }]))
    }
    function addModChannel (mod, channel, version, handler) {
      staged.profile.mods.push(mod)
      staged.handlers.mods[mod] = true
      staged.profile.channels[channel] = version
      staged.handlers.channels[channel] = handler
    }
    const cave = yung.createYungsCaveAdapter()
    const hookedCaves = new WeakSet()
    addModChannel(yung.MOD_ID, yung.CHANNEL, yung.VERSION, {
      version: yung.VERSION,
      play (buffer, client, report) {
        if (!hookedCaves.has(client)) {
          hookedCaves.add(client)
          let elapsed
          client.on('update_time', packet => {
            let age
            try { age = BigInt(packet.age) } catch { return }
            if (elapsed !== undefined && age > elapsed && age - elapsed <= 1200n) cave.tick(Number(age - elapsed))
            elapsed = age
          })
          client.on('respawn', () => { elapsed = undefined; cave.resetLevel() })
        }
        cave.handler.play(buffer, client, report)
      }
    })
    const wool = comforts.createComfortsReceiveAdapter()
    addModChannel(comforts.MOD_ID, comforts.CHANNEL, comforts.CHANNEL_VERSION, wool.handler)
    addModChannel(citadel.MOD_ID, citadel.CHANNEL, citadel.VERSION, citadel.createCitadelObserver().handler)
    addModChannel(soul.MOD_ID, soul.CHANNEL, soul.VERSION, soul.createSoulFireAdapter().handler)
    addModChannel(corgi.MOD_ID, corgi.CHANNEL, corgi.VERSION, corgi.createCorgilibAdapter().handler)
    addModChannel(farmers.MOD_ID, farmers.CHANNEL, farmers.VERSION, farmers.createFarmersNetworkAdapter().handler)
    addModChannel(kitchen.MOD_ID, kitchen.CHANNEL, kitchen.VERSION, kitchen.createCentralKitchenObserver().handler)
    addModChannel(craftNet.MOD_ID, craftNet.CHANNEL, craftNet.VERSION, craftNet.createCraftTweakerObserver().handler)
    addModChannel('fossilxcreate', fossilLink.CHANNEL, fossilLink.VERSION, fossilLink.createFossilXCreateChannel())
    addModChannel(moreHitboxes.MOD_ID, moreHitboxes.CHANNEL, moreHitboxes.VERSION, moreHitboxes.createMoreHitboxesAdapter().handler)
    let treeObserver = tree.createTreeChopReceiveAdapter()
    const treeHooks = new WeakSet()
    addModChannel(tree.MOD_ID, tree.CHANNEL, tree.CHANNEL_VERSION, {
      version: tree.CHANNEL_VERSION,
      play (body, client, report) {
        if (!treeHooks.has(client)) {
          treeHooks.add(client)
          client.on('respawn', () => { treeObserver = tree.createTreeChopReceiveAdapter() })
        }
        treeObserver.handler.play(body, client, report)
      }
    })
    const animated = gecko.createPackGeckoLibObserver()
    const animationHooks = new WeakSet()
    addModChannel('geckolib', gecko.GECKOLIB_CHANNEL, gecko.GECKOLIB_VERSION, {
      version: gecko.GECKOLIB_VERSION,
      play (body, client, report) {
        if (!animationHooks.has(client)) {
          animationHooks.add(client)
          client.on('respawn', animated.reset)
        }
        const event = animated.observe(body)
        report('geckolib_observer_event', { kind: event.kind })
      }
    })
    addModChannel(waystones.MOD_ID, waystones.CHANNEL, waystones.CHANNEL_VERSION, waystones.createWaystonesAdapter().handler)
    // In this exact pack Balm syncs only Waystones' audited config. Although
    // the status bit permits absence, Java actually sends that schema in PLAY.
    addModChannel('balm', balmWaystones.CHANNEL, balmWaystones.CHANNEL_VERSION, balmWaystones.createWaystonesBalmAdapter().handler)
    addModChannel(curios.MOD_ID, curios.CHANNEL, curios.VERSION, curios.createCuriosAdapter().handler)
    const selection = polymorph.createPolymorphObserver()
    const selectionHooks = new WeakSet()
    addModChannel('polymorph', polymorph.CHANNEL, polymorph.VERSION, {
      version: polymorph.VERSION,
      play (body, client, report) {
        if (!selectionHooks.has(client)) {
          selectionHooks.add(client)
          client.on('respawn', selection.resetBlockSelections)
        }
        selection.observe(body, report)
      }
    })
    const fauna = alex.createAlexsMobsAdapter()
    const hookedFauna = new WeakSet()
    addModChannel(alex.MOD_ID, alex.CHANNEL, alex.VERSION, {
      version: alex.VERSION,
      play (body, client, report) {
        if (!hookedFauna.has(client)) {
          hookedFauna.add(client)
          client.on('respawn', fauna.resetLevel)
        }
        fauna.handler.play(body, client, report)
      }
    })
    if (blockAtlas) {
      const leaves = weathering.createImmersiveWeatheringAdapter()
      addModChannel(weathering.MOD_ID, weathering.CHANNEL, weathering.VERSION, {
        version: weathering.VERSION,
        play (buffer, client, report) {
          const event = weathering.decodeDecayingLeaves(buffer)
          const block = blockAtlas.get(event.blockStateId)
          if (!block) throw new Error('Unmapped Weathering leaf block state')
          leaves.handler.play(buffer, client, (name, data) => report(name, { ...data, block: block.name }))
        }
      })
      const moon = moonlightNet.createMoonlightNetworkObserver({
        entityName: id => expectedEntities.entityName(id),
        blockState: id => blockAtlas.get(id),
        softFluids: () => currentSoftFluids
      })
      addModChannel(moonlightNet.MOD_ID, moonlightNet.CHANNEL, moonlightNet.VERSION, moon.handler)
    }
    const observers = makePackObservers(expectedEntities, passive?.catalog)
    let inventoryIds
    let itemNames
    let fluidNames
    let blockNames
    let creative
    if (expectedEntities) {
      staged.localTierOrderDecoder = decodePackTierOrder
      const fabric = createPackFabricNetworkingSession()
      staged.localLoginExtensions = new Map([[EARLY_REGISTRATION, (body, report) => {
        const response = fabric.login(body)
        const state = fabric.state()
        report('fabric_early_registration', { offered: state.remoteChannels.length, local: state.receiveChannels.length })
        return response
      }]])
      staged.localPlayObservers = new Map([[RAIL_CHANNEL, (body, _client, report) => {
        const event = decodeRailwaysStartup(body)
        report(event.kind, { version: event.version })
      }]])
      const fossil = fossilSync.createFossilSyncAdapter()
      const fossilReceivers = new Map(Object.values(fossilSync.CHANNELS).map(id => [id, reader =>
        fossil.observe(id, reader.take(reader.buffer.length - reader.pos))]))
      let questCounts
      staged.readFtbQuestCounts = () => questCounts
      const network = architectury.createPackArchitecturyAdapter({
        opaque: ['fossil:cap_channel/'],
        inbound: new Map([...fossilReceivers, ...packFtbStartupReceivers(), ...createKubeJsNetworkReaders(),
          ...ftbLibrary.createFtbLibraryNetworkReaders({ itemName: id => inventoryIds?.get(id) }),
          [FTB_QUEST_GRAPH_ID, reader => {
            const graph = readPackFtbQuestGraph(reader)
            questCounts = Object.freeze({ ...graph.count })
            return { kind: graph.kind, count: questCounts }
          }]])
      })
      addModChannel(architectury.MOD_ID, architectury.CHANNEL, architectury.VERSION, network.handler)
      addModChannel('xaeroworldmap', worldMap.CHANNEL, worldMap.VERSION, worldMap.createPackXaeroWorldMapObserver().handler)
      addModChannel(minimap.MOD_ID, minimap.CHANNEL, minimap.VERSION, minimap.createXaeroMinimapAdapter().handler)
      addModChannel('xaerolib', xaeroLib.CHANNEL, xaeroLib.VERSION, xaeroLib.createXaeroLibAdapter().handler)
      addModChannel('bettercombat', betterCombat.CHANNEL, betterCombat.VERSION, betterCombat.createBetterCombatNetworkReceiver().handler)
      const { handlers: hudHandlers } = optionalHud.createOptionalHudNetworkAdapter()
      for (const [mod, id] of [['appleskin', optionalHud.APPLESKIN], ['puzzleslib', optionalHud.PUZZLES],
        ['spectrelib', optionalHud.SPECTRE]]) {
        addModChannel(mod, id, optionalHud.VERSION, hudHandlers[id])
      }
      let cartProjection
      let otherSpawns
      const cartState = client => {
        if (!cartProjection) {
          cartProjection = createLootrCartProjection(installLootrEntityRegistry(observers.getEntitySnapshot(), expectedEntities))
          client.on('entity_destroy', ({ entityIds }) => {
            for (const id of entityIds) cartProjection.removeCart(id)
          })
          client.on('respawn', cartProjection.resetWorld)
        }
        return cartProjection
      }
      addModChannel(lootr.MOD_ID, lootr.CHANNEL, lootr.CHANNEL_VERSION, {
        version: lootr.CHANNEL_VERSION,
        play (body, client, report) {
          cartState(client).lootrHandler.play(body, client, report)
        }
      })
      staged.localPlayObservers.set('fml:play', (body, client, report) => {
        const actualAtlas = observers.getEntityAtlas()
        const envelope = readPackForgeSpawnEnvelope(body, actualAtlas)
        if (envelope.type === CART_TYPE) {
          const cart = cartState(client).receiveForgeCartSpawn(body)
          report('lootr_forge_cart_spawn', { type: cart.type })
          return
        }
        if (QUARK_FORGE_TYPES[envelope.typeId] === envelope.type) {
          const spawn = decodeQuarkForgeSpawn(body, actualAtlas)
          report('pack_forge_spawn_observed', { type: spawn.type })
          return
        }
        if (!otherSpawns) {
          otherSpawns = createPassiveForgeSpawnProjection(actualAtlas)
          client.on('entity_destroy', ({ entityIds }) => {
            for (const id of entityIds) otherSpawns.forgetEntity(id)
          })
          client.on('respawn', otherSpawns.resetWorld)
        }
        const spawn = otherSpawns.observe(body)
        report('pack_forge_spawn_observed', { type: spawn.type })
      })
    }
    addModChannel('quark', quark.CHANNEL, quark.VERSION, quark.createQuarkNetworkObserver().handler)
    const coreObserver = sophisticatedCore.createPackSophisticatedCoreObserver()
    addModChannel('sophisticatedcore', sophisticatedCore.CHANNEL, sophisticatedCore.CHANNEL_VERSION, {
      version: sophisticatedCore.CHANNEL_VERSION,
      play (body, _client, report) {
        const event = coreObserver.observe(body)
        if (event) report('sophisticatedcore_clientbound_observed', { kind: event.kind })
      }
    })
    addModChannel('sophisticatedbackpacks', sophisticatedBackpacks.CHANNEL, sophisticatedBackpacks.CHANNEL_VERSION,
      sophisticatedBackpacks.createPackSophisticatedBackpacksObserver().handler)
    addModChannel('supplementaries', supplementaries.CHANNEL, supplementaries.VERSION,
      supplementaries.createSupplementariesNetworkAdapter().handler)
    if (passive) {
      creative = creativeCore.createCreativeCoreStartupReceiver({
        itemName: id => inventoryIds.get(id),
        menuName: id => passive.catalog.get('minecraft:menu')?.get(id)
      })
      staged.creativeStartup = creative
      addModChannel(creativeCore.MOD_ID, creativeCore.CHANNEL, creativeCore.VERSION, {
        version: creativeCore.VERSION,
        play (body, _client, report) { return creative.receive(body, report) }
      })
      const tracked = require('../client/addons/create-network-tracked')
      const world = require('../client/addons/create-network-world')
      const logistics = require('../client/addons/create-network-logistics')
      const create = require('../client/addons/create-pack-passive')
      const trackedView = tracked.createTrackedCreateObserver({
        itemName: id => inventoryIds?.get(id),
        fluidName: id => passive.catalog.get('minecraft:fluid')?.get(id),
        hasBlock: name => blockNames?.has(name),
        hasItem: name => itemNames?.has(name),
        hasFluid: name => {
          if (!fluidNames) {
            const installed = passive.catalog.get('minecraft:fluid')
            if (!installed) return false
            fluidNames = new Set(installed.values())
          }
          return fluidNames.has(name)
        }
      })
      const worldView = world.createCreateWorldObserver()
      const logisticsView = logistics.createCreateLogisticsAdapter()
      const createView = create.createExactCreatePassive({
        groups: [
          { ids: tracked.IMPLEMENTED, observe: payload => trackedView.observe(payload),
            resetLevel: trackedView.clear, forgetEntity: trackedView.forgetEntity },
          { ids: world.CREATE_WORLD_IDS, observe: worldView.observe, resetLevel: worldView.reset },
          { ids: logistics.IMPLEMENTED, observe: logisticsView.observe }
        ]
      })
      // Every declared PLAY_TO_CLIENT message must have an explicit codec.
      // Unknown messages are not echoed, stubbed, or negotiated.
      const exactIds = createView.supported()
      if (exactIds.length === 47 && exactIds.every((id, index) => id === index + 66)) {
        staged.createStartup = createView
        addModChannel('create', create.CHANNEL, create.VERSION, createView.handler)
      }
    }
    const tetraCache = tetraState.createTetraReceiveAdapter()
    let tetraParticles
    addModChannel('tetra', tetra.CHANNEL, tetra.CHANNEL_VERSION, {
      version: tetra.CHANNEL_VERSION,
      play (bytes, client, report) {
        if (bytes[0] !== tetra.SPAWN_PARTICLES) return tetraCache.handler.play(bytes, client, report)
        if (!tetraParticles) tetraParticles = tetra.createPackTetraNetwork(observers.getParticleSnapshot())
        const event = tetraParticles.observe(bytes)
        report('tetra_particle_observed', { count: event.count })
      }
    })
    addModChannel('tetrawear', tetraWear.CHANNEL, tetraWear.VERSION, tetraWear.createTetraWearAdapter().handler)
    addModChannel('tetracelium', tetracelium.CHANNEL, tetracelium.VERSION, tetracelium.createTetraceliumAdapter().handler)
    // Independently obtained Java flag NAMES; OmniForge has no Quark gameplay
    // modules enabled locally. Never use the server's asserted feature values.
    const flags = new Map()
    const names = readFileSync(join(__dirname, '../client/addons/pack-zeta-golden.txt'), 'utf8')
    for (const row of names.split(/\r?\n/)) {
      const m = /^OMNI_ZETA_FLAG ([a-z0-9_]+) (?:true|false)$/.exec(row)
      if (!m) continue
      if (flags.has(m[1])) throw new Error('Duplicate local Zeta feature name')
      flags.set(m[1], false)
    }
    const localFlags = zeta.compileZetaLocalFlags(flags)
    if (localFlags.expectedLength !== 262 || localFlags.expectedHash !== -2112938341) {
      throw new Error('Local Zeta feature schema does not match the original Java fixture')
    }
    addModChannel('zeta', zeta.CHANNEL, zeta.VERSION, zeta.createZetaChannelFromLocalFlags(flags).handler)
    const versions = 'pack-1.20.1-observers'
    const installBlockEntities = (snapshot, client) => {
      const expected = packBlockEntityTypes()
      if (!snapshot || snapshot.aliases.size || snapshot.overrides.size ||
          snapshot.blocked.length || snapshot.entries.size !== expected.size) throw new Error('Unexpected block entity snapshot')
      for (const [name, id] of snapshot.entries) {
        if (expected.get(id) !== name) throw new Error('Block entity snapshot mismatch: ' + name)
      }
      const observer = createPackBlockEntityObserver({ types: expected })
      for (const event of ['tile_entity_data', 'map_chunk', 'unload_chunk', 'respawn']) {
        client.on(event, packet => {
          try { observer.observe(event, packet) } catch (err) { client.emit('error', err) }
        })
      }
      return { ids: expected, identifiers: new Map(snapshot.entries) }
    }
    const additional = [...Object.entries(effects.installers), ...Object.entries(observers.installs),
      ...Object.entries(passive?.installers ?? {}),
      [INVENTORY, (snapshot, client) => {
        const installed = inventory.install(snapshot, client)
        inventoryIds = installed.ids
        itemNames = installed.identifiers
        if (creative) for (const event of ['open_window', 'close_window', 'login', 'respawn']) {
          client.on(event, packet => {
            try { creative.observeMenuPacket(event, packet) } catch (error) { client.emit('error', error) }
          })
        }
        return installed
      }], [BLOCK_ENTITIES, installBlockEntities]]
    if (blockInstaller) additional.push([BLOCKS, (snapshot, client) => {
      const installed = blockInstaller(snapshot, client)
      blockNames = installed.identifiers
      return installed
    }])
    for (const [key, install] of additional) {
      staged.profile.registries[key] = versions
      staged.handlers.registries[key] = { version: versions, install }
    }
  }
  const decode = {
    [PROJECTILES]: decodeProjectileRegistry,
    [SOFT]: data => (currentSoftFluids = decodeMoonlightRegistry(data, SOFT)),
    [MARKERS]: data => decodeMoonlightRegistry(data, MARKERS)
  }
  staged.profile.datapackRegistries = Object.fromEntries(Object.keys(decode).map(key => [key, 'pack-0.5.1']))
  staged.handlers.datapackRegistries = Object.fromEntries(Object.entries(decode).map(([key, fn]) => [key, { version: 'pack-0.5.1', decode: fn }]))
  return staged
}

function verifyPackInventory (inventory) {
  const normalized = [inventory.truncated,
    inventory.mods.map(x => [x.id, x.version]).sort(compareID),
    inventory.channels.map(x => [x.name, x.version, x.required]).sort(compareID)]
  const digest = createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
  assert.equal(digest, FIXTURE_STATUS_SHA256, 'unexpected local Forged Through Time status inventory')
  const ids = new Map(inventory.mods.map(x => [x.id, x.version]))
  assert.equal(ids.get(MOD_ID), MOD_VERSION, 'wrong Decursio version')
  assert.equal(ids.get(anvil.MOD_ID), anvil.MOD_VERSION, 'wrong AnvilCore version')
  assert.equal(ids.get(gifts.MOD_ID), gifts.MOD_VERSION, 'wrong BlockPack version')
  assert.equal(ids.get(citadel.MOD_ID), citadel.MOD_VERSION, 'wrong Citadel version')
  assert.equal(ids.get(alex.MOD_ID), alex.MOD_VERSION, 'wrong Alex’s Mobs version')
  assert.equal(ids.get(soul.MOD_ID), soul.MOD_VERSION, 'wrong Soul Fire version')
  assert.equal(ids.get(corgi.MOD_ID), corgi.MOD_VERSION, 'wrong CorgiLib version')
  assert.equal(ids.get('polymorph'), polymorph.MOD_VERSION, 'wrong Polymorph version')
  assert.equal(ids.get(farmers.MOD_ID), '1.20.1-' + farmers.MOD_VERSION, 'wrong Farmer’s Delight display version')
  assert.equal(ids.get(kitchen.MOD_ID), kitchen.MOD_VERSION, 'wrong Central Kitchen version')
  assert.equal(ids.get(craftNet.MOD_ID), craftNet.MOD_VERSION, 'wrong CraftTweaker version')
  assert.equal(ids.get('fossilxcreate'), fossilLink.MOD_VERSION, 'wrong Fossil x Create version')
  assert.equal(ids.get(moreHitboxes.MOD_ID), moreHitboxes.MOD_VERSION, 'wrong MoreHitboxes version')
  assert.equal(ids.get(tree.MOD_ID), tree.MOD_VERSION, 'wrong TreeChop version')
  assert.equal(ids.get('geckolib'), '4.8.4', 'wrong GeckoLib version')
  assert.equal(ids.get(waystones.MOD_ID), waystones.MOD_VERSION, 'wrong Waystones version')
  assert.equal(ids.get('balm'), '7.3.42', 'wrong Balm version')
  assert.equal(ids.get(curios.MOD_ID), curios.MOD_VERSION, 'wrong Curios version')
  assert.equal(ids.get(moonlightNet.MOD_ID), '1.20-' + moonlightNet.MOD_VERSION, 'wrong Moonlight version')
  assert.equal(ids.get('tetra'), '6.17.0', 'wrong Tetra version')
  assert.equal(ids.get('tetrawear'), tetraWear.MODS.tetrawear.version, 'wrong TetraWear version')
  assert.equal(ids.get('tetracelium'), tetracelium.MODS.tetracelium.version, 'wrong Tetracelium version')
  assert.equal(ids.get('zeta'), zeta.MOD_VERSION, 'wrong Zeta version')
  assert.equal(ids.get('lootr'), lootr.MOD_VERSION, 'wrong Lootr version')
  assert.equal(ids.get('quark'), quark.MOD_VERSION, 'wrong Quark version')
  assert.equal(ids.get('sophisticatedcore'), sophisticatedCore.CHANNEL_VERSION, 'wrong SophisticatedCore version')
  assert.equal(ids.get('sophisticatedbackpacks'), sophisticatedBackpacks.CHANNEL_VERSION, 'wrong SophisticatedBackpacks version')
  assert.equal(ids.get(creativeCore.MOD_ID), creativeCore.MOD_VERSION, 'wrong CreativeCore version')
  assert.equal(ids.get('supplementaries'), '1.20-' + supplementaries.MODS.supplementaries.version, 'wrong Supplementaries version')
  assert.equal(ids.get('create'), '6.0.8', 'wrong Create version')
  assert.equal(ids.get(architectury.MOD_ID), architectury.MOD_VERSION, 'wrong Architectury version')
  assert.equal(ids.get('fossil'), '9.3.4.0', 'wrong Fossils and Archeology version')
  assert.equal(ids.get('xaeroworldmap'), '1.45.0', 'wrong Xaero World Map version')
  assert.equal(ids.get(minimap.MOD_ID), minimap.MOD_VERSION, 'wrong Xaero Minimap version')
  assert.equal(ids.get('xaerolib'), xaeroLib.MOD_VERSION, 'wrong XaeroLib version')
  assert.equal(ids.get('bettercombat'), '1.9.0+1.20.1', 'wrong Better Combat version')
  assert.equal(ids.get('appleskin'), '2.5.1+mc1.20.1', 'wrong AppleSkin version')
  assert.equal(ids.get('puzzleslib'), '8.1.33', 'wrong PuzzlesLib version')
  assert.equal(ids.get('spectrelib'), '0.13.17+1.20.1', 'wrong SpectreLib version')
  assert.equal(ids.get(ftbLibrary.MOD_ID), ftbLibrary.MOD_VERSION, 'wrong FTB Library version')
  for (const name of ['minecraft', 'forge', 'tetra', 'create', 'gamestages']) {
    assert(ids.has(name), 'incorrect modpack: missing ' + name)
  }
  return inventory
}
const out = (event, fields) => console.log(JSON.stringify({ event, ...fields }))

async function main () {
  const args = process.argv.slice(2)
  const port = Number(args.shift() ?? 25573)
  const modes = new Set(args)
  if (!Number.isInteger(port) || port < 1024 || port > 65535 ||
      [...modes].some(x => x !== '--diagnostic-join' && x !== '--mixed-recipes')) {
    throw new Error('Usage: probe-exact-pack.js [PORT] [--diagnostic-join] [--mixed-recipes]')
  }
  const diagnosticJoin = modes.has('--diagnostic-join')
  const { profile, handlers, decursio, gamestages, recipeObserver, creativeStartup, createStartup,
    localPlayObservers, localLoginExtensions, localTierOrderDecoder, readFtbQuestCounts } = makeProfile(modes.has('--mixed-recipes'))
  const result = await runSession({
    host: '127.0.0.1', port, localTest: true, diagnosticJoin,
    username: 'OmniPackTest', timeout: 35, duration: 35, requireKeepalive: true, profile,
    report: out
  }, {
    handlers, localPlayObservers, localLoginExtensions, localTierOrderDecoder,
    protocol: {
      ...mc,
      async ping (opts) {
        const got = await mc.ping(opts)
        if (typeof got.forgeData?.d !== 'string') throw new Error('Expected a local packed FML3 inventory.')
        return got
      }
    },
    decodePackedStatus (packed) {
      const inventory = verifyPackInventory(decodePackedStatus(packed))
      const provided = { ...CORE, ...profile.channels }
      const required = inventory.channels.filter(x => x.required === false)
      const covered = required.filter(x => provided[x.name] === x.version).map(x => x.name).sort()
      out('exact_pack_inventory', {
        modCount: inventory.mods.length, channels: inventory.channels.length,
        required: required.length, covered, missing: required.filter(x => provided[x.name] !== x.version)
          .map(({ name, version }) => name + '@' + version).sort()
      })
      return inventory
    }
  })
  if (!decursio.state().snapshots || !gamestages.state().snapshots || result.keepalives < 2) {
    throw new Error('An exact-pack success requires both stage syncs and at least two keepalives.')
  }
  if (recipeObserver && !recipeObserver.state().updates) throw new Error('No complete pack recipe sync was validated.')
  if (creativeStartup && creativeStartup.state().startupPhase !== 2) {
    throw new Error('No complete CreativeCore startup config was observed.')
  }
  if (createStartup && !createStartup.initialSignalGroups()) {
    throw new Error('No initial Create railway signal groups were observed.')
  }
  const ftbQuests = readFtbQuestCounts?.()
  if (readFtbQuestCounts && ftbQuests?.quests !== 606) {
    throw new Error('No complete 606-quest FTB graph was observed.')
  }
  out('exact_pack_session_observed', { player: result.player, keepalives: result.keepalives, ftbQuests })
}

if (require.main === module) main().catch(error => {
  out('failure', { stage: error.stage ?? 'local_probe', code: error.code ?? 'EXACT_PACK_PROBE_FAILED',
    message: error.message, maxRssKiB: process.resourceUsage().maxRSS })
  process.exitCode = 1
})
module.exports = { makeProfile, verifyPackInventory }
