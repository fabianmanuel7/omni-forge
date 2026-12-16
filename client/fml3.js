'use strict'

const { Reader, integer, str, list, mapPairs, wrap, RESOURCE } = require('./codecs')
const { installCommandRegistryEntries } = require('minecraft-protocol-forge/src/client/commandRegistry')
const { MOD, ClientFailure, fail, isLoginOnlyChannel, capabilityVersion, hasEarlyLogin,
  earlyLoginEntries, getEarlyLoginMeta, decodeEarlyLogin, earlyLoginCompleted } = require('./policy')
const { parseForgeServerConfig } = require('./forge-config')
const { TIER_CHANNEL, TIER_VERSION, decodeTierOrder, BASE_REGISTRIES, validateBaseRegistry } = require('./forge-stock')

const WRAPPER = 'fml:loginwrapper'
const HANDSHAKE = 'fml:handshake'
const PLATFORM_CHANNELS = new Set(['fml:play', HANDSHAKE, WRAPPER])
const COMMANDS = 'minecraft:command_argument_type'
const MOA = 'aether:moa_type'
const PROFESSION = 'minecraft:villager_profession'
const ITEMS = 'minecraft:item'
const POTIONS = 'minecraft:potion'
const BLOCK_ENTITIES = 'minecraft:block_entity_type'
const MELEE_TYPES = 'lrtactical:melee_type'
const MELEE_SYNC_CHANNEL = 'lrtactical:network'
const AUGMENT_TYPES = 'backpacked:augment_types'
const BACKPACKED_PLAY = 'backpacked:play'
const TF_ENFORCEMENT = 'twilightforest:enforcement'
const MENU_TYPES = 'minecraft:menu'
const AE_KEY_TYPES = 'ae2:keytypes'
const FLUIDS = 'minecraft:fluid'
const FLUID_TYPES = 'forge:fluid_type'
const AETHER_ADVANCEMENT_SOUNDS = 'aether:advancement_sound_override'
const RECIPE_SERIALIZERS = 'minecraft:recipe_serializer'
const SOUND_EVENTS = 'minecraft:sound_event'
const PARTICLE_TYPES = 'minecraft:particle_type'
const TINY_BIRD_VARIANTS = 'twilightforest:tiny_bird_variant'
const PAINTING_VARIANTS = 'minecraft:painting_variant'
const BLOCK_CATALOG = 'minecraft:block'
const ENTITY_DATA_SERIALIZERS = 'forge:entity_data_serializers'
const MOB_EFFECTS = 'minecraft:mob_effect'
const THROWABLE_TYPES = 'lrtactical:throwable_type'
const DWARF_RABBIT_VARIANTS = 'twilightforest:dwarf_rabbit_variant'
const ENCHANTMENTS = 'minecraft:enchantment'
const ENTITY_TYPES = 'minecraft:entity_type'
const PW2_NATIVE_CATALOG_PREFIX = Object.freeze([
  COMMANDS, MOA, PROFESSION, ITEMS, POTIONS, MELEE_TYPES, BLOCK_ENTITIES, 'forge:display_contexts',
  AUGMENT_TYPES, 'minecraft:stat_type', TF_ENFORCEMENT, MENU_TYPES, AE_KEY_TYPES, FLUIDS,
  AETHER_ADVANCEMENT_SOUNDS, RECIPE_SERIALIZERS, SOUND_EVENTS, PARTICLE_TYPES, TINY_BIRD_VARIANTS, PAINTING_VARIANTS,
  FLUID_TYPES, BLOCK_CATALOG, ENTITY_DATA_SERIALIZERS, MOB_EFFECTS, THROWABLE_TYPES,
  DWARF_RABBIT_VARIANTS, ENCHANTMENTS, ENTITY_TYPES
])
const PW2_DETACHED_CATALOGS = new Set(PW2_NATIVE_CATALOG_PREFIX.slice(14))

const BLOCK_ENTITY_SPECIMENS = Object.freeze([
  'block-entity-chest-data',
  'block-entity-chest-chunk',
  'block-entity-vault-data',
  'block-entity-vault-chunk'
])

const POTION_SPECIMENS = Object.freeze({
  vanilla: 'minecraft:swiftness',
  modded: 'deep_aether:remedy_potion',
  empty: 'minecraft:empty'
})

function isSocketFreePw2ReplayClient (client) {
  return client.version === '1.20.1' && !client.socket && typeof client.setSocket !== 'function'
}

function cloneNativeEvidenceBuffer (body, max, what) {
  if (!Buffer.isBuffer(body) || body.length < 1 || body.length > max) {
    throw new Error('Missing or oversized original PW2 ' + what)
  }
  return Buffer.from(body)
}

// This is a socket-free replay observation, not a general item-stack
// implementation, capability advertisement, or PLAY handler. An item
// snapshot must match the full independent writer ID table, remappings,
// and all audited inventory specimens before it can resolve a potion.
function prepareLocalInventoryReplay (options, policy, client) {
  if (!options?.item || !isSocketFreePw2ReplayClient(client) ||
      Object.getPrototypeOf(options) !== Object.prototype ||
      Object.keys(options).some(key => key !== 'item' && key !== 'potion') ||
      policy.registries.has(ITEMS) || (options.potion !== undefined && policy.registries.has(POTIONS))) {
    throw new Error('Expected exclusive PW2 inventory evidence on an in-memory client')
  }
  const { item, potion } = options
  const itemAuthority = cloneNativeEvidenceBuffer(item.authority, 1024 * 1024, 'item authority')
  const inventoryManifest = cloneNativeEvidenceBuffer(item.manifest, 64 * 1024, 'inventory manifest')
  if (!item.packets || Object.getPrototypeOf(item.packets) !== Object.prototype ||
      Object.keys(item.packets).length !== 10) throw new Error('Expected ten original PW2 inventory packets')
  const itemPackets = Object.fromEntries(Object.entries(item.packets).map(([name, body]) =>
    [name, cloneNativeEvidenceBuffer(body, 64 * 1024, 'inventory packet')]))
  const i = require('./addons/pw2-item-inventory')
  const itemProject = i.makePw2ItemInventoryInstaller(itemAuthority)
  const installers = new Map()
  installers.set(ITEMS, snapshot => {
    if (!snapshot) throw new Error('Missing full item snapshot')
    const view = itemProject(snapshot)
    if (view.registry !== ITEMS || view.count !== 17064) throw new Error('Incomplete PW2 item view')
    const proof = i.verifyPw2NativeInventory(view, inventoryManifest, itemPackets)
    if (proof?.packets !== 10 || proof.slots !== 56) throw new Error('Incomplete PW2 native inventory probe')
    return view
  })
  if (potion !== undefined) {
    const potionAuthority = cloneNativeEvidenceBuffer(potion?.authority, 64 * 1024, 'potion authority')
    if (!potion.samples || Object.getPrototypeOf(potion.samples) !== Object.prototype ||
        Object.keys(potion.samples).length !== Object.keys(POTION_SPECIMENS).length) {
      throw new Error('Expected three original PW2 potion specimens')
    }
    const specimens = Object.entries(POTION_SPECIMENS).map(([label, key]) => {
      const body = cloneNativeEvidenceBuffer(potion.samples[label], 1024, 'potion specimen ' + label)
      // Require the same packet body in both independently checked lanes.
      const original = itemPackets['stock-inventory-potion-' + label + '.bin']
      if (!original || !body.equals(original)) throw new Error('PW2 potion specimen does not match native inventory proof')
      return { key, body }
    })
    const p = require('./addons/pw2-potion-data')
    const potionProject = p.makePw2PotionInstaller(potionAuthority)
    installers.set(POTIONS, (snapshot, itemView) => {
      if (!snapshot || !itemView) throw new Error('Potion requires full snapshot and prior verified item state')
      const view = potionProject(snapshot)
      if (view.registry !== POTIONS || view.count !== 104) throw new Error('Incomplete PW2 potion view')
      for (const { key, body } of specimens) {
        const decoded = p.decodePw2PotionSetSlot(body, itemView, view)
        if (decoded.potion.name !== key || !p.encodePw2PotionSetSlot(decoded, itemView, view).equals(body)) {
          throw new Error('PW2 native potion consumer mismatch: ' + key)
        }
      }
      return view
    })
  }
  return installers
}

// Treat the native specimens as a witness for this typed registry projection,
// not as block entity behavior or complete chunk support. Only an isolated
// in-memory replay can opt in; there is no channel or public profile install.
function prepareLocalBlockEntityReplay (options, policy, client) {
  if (!options || !isSocketFreePw2ReplayClient(client) ||
      Object.getPrototypeOf(options) !== Object.prototype ||
      Object.keys(options).length !== 3 ||
      Object.keys(options).some(key => !['authority', 'manifest', 'samples'].includes(key)) ||
      policy.registries.has(BLOCK_ENTITIES)) {
    throw new Error('Expected exclusive PW2 block entity evidence on an in-memory client')
  }
  const authority = cloneNativeEvidenceBuffer(options.authority, 128 * 1024, 'block entity authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, 8 * 1024, 'block entity manifest')
  const specimens = options.samples
  if (!specimens || Object.getPrototypeOf(specimens) !== Object.prototype ||
      Object.keys(specimens).length !== BLOCK_ENTITY_SPECIMENS.length ||
      BLOCK_ENTITY_SPECIMENS.some(name => !Object.hasOwn(specimens, name))) {
    throw new Error('Expected four original PW2 block entity specimens')
  }
  const samples = Object.fromEntries(BLOCK_ENTITY_SPECIMENS.map(name =>
    [name, cloneNativeEvidenceBuffer(specimens[name], 256, 'block entity specimen ' + name)]))
  const { makePw2BlockEntityInstaller, verifyPw2NativeBlockEntities } = require('./pw2-block-entity-data')
  const project = makePw2BlockEntityInstaller(authority)
  return snapshot => {
    if (!snapshot) throw new Error('Missing full block entity snapshot')
    const view = project(snapshot)
    if (view.registry !== BLOCK_ENTITIES || view.count !== 667) throw new Error('Incomplete PW2 block entity view')
    if (verifyPw2NativeBlockEntities(manifest, samples, view).length !== BLOCK_ENTITY_SPECIMENS.length) {
      throw new Error('Incomplete PW2 native block entity proof')
    }
    return view
  }
}

// The detached audit resolves a videogame asset resource to the sole stock
// type. This opt-in does not implement gameplay or enable lrtactical:network.
function prepareLocalMeleeTypeReplay (options, policy, client) {
  if (!options || !isSocketFreePw2ReplayClient(client) ||
      Object.getPrototypeOf(options) !== Object.prototype ||
      Object.keys(options).length !== 2 ||
      Object.keys(options).some(key => !['authority', 'packSync'].includes(key)) ||
      policy.registries.has(MELEE_TYPES) || policy.channels.has(MELEE_SYNC_CHANNEL)) {
    throw new Error('Expected exclusive PW2 melee type evidence on an in-memory client')
  }
  const authority = cloneNativeEvidenceBuffer(options.authority, 128, 'melee type authority')
  const packSync = cloneNativeEvidenceBuffer(options.packSync, 1024 * 1024, 'melee asset packet')
  const { installPw2MeleeType, decodePw2MeleeSync } = require('./addons/pw2-lrt-melee')
  return snapshot => {
    if (!snapshot) throw new Error('Missing full melee type snapshot')
    const view = installPw2MeleeType(snapshot, authority)
    const only = view.getByName('lrtactical:normal')
    if (view.registry !== MELEE_TYPES || view.count !== 1 || !only || view.getById(only.id) !== only) {
      throw new Error('Incomplete PW2 melee type view')
    }
    const proof = decodePw2MeleeSync(packSync, view)
    if (proof.groups !== 3 || !proof.melee.length ||
        proof.melee.some(row => row.type !== only.name)) throw new Error('Incomplete PW2 native melee asset proof')
    return view
  }
}

// Only an in-memory transcript witness, never an additional advertised
// channel. buildPolicy normalizes handler objects, so pin the validated
// normalized objects as well as verifying the original login function brands.
function prepareStockQueueReplay (evidence, policy, client, augment, observers, extensions) {
  const { isPw2StockForgeConfigQueue } = require('./pw2-stock-forge-config-queue')
  const { createHash } = require('node:crypto')
  const fw = require('./addons/pw2-framework')
  const bag = require('./addons/pw2-backpacked')
  if (!evidence || Object.getPrototypeOf(evidence) !== Object.prototype || Reflect.ownKeys(evidence).length !== 2 ||
      !['config', 'postFrames'].every(key => Object.hasOwn(Object.getOwnPropertyDescriptor(evidence, key) ?? {}, 'value'))) {
    throw new Error('Expected exact PW2 config and post-login transcript evidence')
  }
  const { config: witness, postFrames } = evidence
  const framework = policy.postLogin?.get(fw.CHANNEL)
  const backpacked = policy.postLogin?.get(bag.CHANNEL)
  const valid = (handler, brand, version, count, max) => Object.isFrozen(handler) && brand(handler?.login) &&
    handler.version === version && handler.messages === count && handler.maxBytes === max && handler.maxReplyBytes === 1
  const exclusive = () => !policy.channels.size && !policy.earlyLogin?.size && !policy.mods.length &&
    !policy.registries.size && !policy.datapackRegistries.size && !observers?.size && !extensions?.size &&
    policy.postLogin?.size === 2 && policy.postLogin.get(fw.CHANNEL) === framework && policy.postLogin.get(bag.CHANNEL) === backpacked &&
    capabilityVersion(policy, 'tacz:handshake') === '1.0.14' && capabilityVersion(policy, 'tacztweaks:handshake') === '2.15'
  if (!isSocketFreePw2ReplayClient(client) || !augment || !isPw2StockForgeConfigQueue(witness) || !exclusive() ||
      !valid(framework, fw.isPw2FrameworkReplayLogin, fw.VERSION, 4, fw.MAX_FRAME_BYTES) ||
      !valid(backpacked, bag.isPw2BackpackedCatalogLogin, bag.VERSION, 1, bag.CATALOG_BYTES)) {
    throw new Error('Expected exclusive original PW2 Forge queue evidence and post-login handlers on an in-memory client')
  }
  if (!Array.isArray(postFrames) || postFrames.length !== 5 || Object.getPrototypeOf(postFrames) !== Array.prototype ||
      Reflect.ownKeys(postFrames).length !== 6) throw new Error('Expected five original PW2 post-login frames')
  const postHashes = []
  const frameworkKeys = new Set()
  for (let i = 0; i < 5; i++) {
    const frame = Object.getOwnPropertyDescriptor(postFrames, String(i))?.value
    if (!Buffer.isBuffer(frame)) throw new Error('Expected an exact PW2 post-login frame')
    if (i < 4) frameworkKeys.add(fw.decodeFrameworkConfig(frame).key)
    else bag.decodePw2BackpackedCatalog(frame)
    postHashes.push(createHash('sha256').update(frame).digest('hex'))
  }
  if (frameworkKeys.size !== 4) throw new Error('Expected distinct original PW2 Framework configs')
  return {
    checkPhase (slot, id, channel, body) {
      const expected = slot === 0 ? ['tacz:handshake', 2] : slot === 1 ? ['tacztweaks:handshake', 0] :
        slot === 2 ? [HANDSHAKE, 5] : slot === 3 ? [HANDSHAKE, 1] : slot < 32 ? [HANDSHAKE, 3] :
          slot < 68 ? [HANDSHAKE, 4] : slot < 72 ? [fw.CHANNEL, 3] : [bag.CHANNEL, 28]
      if (!exclusive() || slot > 72 || id !== slot || expected[0] !== channel || body[0] !== expected[1] ||
          (slot >= 68 && createHash('sha256').update(body).digest('hex') !== postHashes[slot - 68])) {
        fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected PW2 Forge replay slot, phase or handler')
      }
    },
    checkConfig (id, name, body) {
      const row = witness.receipts[id - 32]
      if (!row || row.queueIndex !== id || row.name !== name || row.bodyBytes !== body.length ||
          createHash('sha256').update(body).digest('hex') !== row.bodySha256) {
        fail('forge_login', 'UNSUPPORTED_FORGE_CONFIGURATION', 'PW2 Forge config differs from witnessed queue slot')
      }
    }
  }
}

// The typed augment witness covers only detached stock MessageSyncAugmentChange
// bodies. It does not configure a PLAY handler or mutate any backpack.
function prepareLocalAugmentReplay (options, policy, client, localPlayObservers, localLoginExtensions, stockQueue) {
  if (!options || !isSocketFreePw2ReplayClient(client) ||
      Object.getPrototypeOf(options) !== Object.prototype ||
      Object.keys(options).length !== 3 ||
      Object.keys(options).some(key => !['authority', 'manifest', 'samples'].includes(key)) ||
      policy.registries.has(AUGMENT_TYPES) || policy.channels.has(BACKPACKED_PLAY) ||
      policy.earlyLogin?.has(BACKPACKED_PLAY) || (!stockQueue && policy.postLogin?.has(BACKPACKED_PLAY)) ||
      localPlayObservers?.has(BACKPACKED_PLAY) || localLoginExtensions?.has(BACKPACKED_PLAY)) {
    throw new Error('Expected exclusive PW2 augment type evidence on an in-memory client')
  }
  const authority = cloneNativeEvidenceBuffer(options.authority, 2048, 'augment authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, 4096, 'augment manifest')
  const { makePw2AugmentInstaller, verifyPw2NativeAugments, PW2_AUGMENT_SPECIMENS, PW2_AUGMENT_MAX_BODY } = require('./pw2-backpacked-augment')
  const specimens = options.samples
  if (!specimens || Object.getPrototypeOf(specimens) !== Object.prototype ||
      Object.keys(specimens).length !== 13 ||
      PW2_AUGMENT_SPECIMENS.some(name => !Object.hasOwn(specimens, name))) {
    throw new Error('Expected all thirteen original PW2 augment specimens')
  }
  const samples = Object.fromEntries(PW2_AUGMENT_SPECIMENS.map(name =>
    [name, cloneNativeEvidenceBuffer(specimens[name], PW2_AUGMENT_MAX_BODY, 'augment specimen ' + name)]))
  const project = makePw2AugmentInstaller(authority)
  return snapshot => {
    if (!snapshot) throw new Error('Missing full augment type snapshot')
    const view = project(snapshot)
    if (view.registry !== AUGMENT_TYPES || view.count !== 13 || verifyPw2NativeAugments(manifest, samples, view).length !== 13) {
      throw new Error('Incomplete PW2 native augment type proof')
    }
    return view
  }
}

// Both catalogs are proofs over detached stock data. Neither activates a
// channel, opens a menu, enforces progression, or installs a runtime callback.
function validateLocalCatalogEvidence (options, policy, client, registry, keys, label) {
  if (!options || !isSocketFreePw2ReplayClient(client) ||
      Object.getPrototypeOf(options) !== Object.prototype ||
      Reflect.ownKeys(options).length !== keys.length ||
      keys.some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(options, key) ?? {}, 'value')) ||
      policy.registries.has(registry)) {
    throw new Error('Expected exclusive PW2 ' + label + ' evidence on an in-memory client')
  }
}

function prepareLocalEnforcementReplay (options, policy, client) {
  validateLocalCatalogEvidence(options, policy, client, TF_ENFORCEMENT, ['authority', 'restrictions', 'nbt'], 'enforcement')
  const { makePw2TfEnforcementInstaller, PW2_TF_ENFORCEMENT_MAX_AUTHORITY,
    PW2_TF_ENFORCEMENT_MAX_REFERENCES, PW2_TF_ENFORCEMENT_MAX_NBT } = require('./pw2-tf-enforcement')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_TF_ENFORCEMENT_MAX_AUTHORITY, 'Twilight enforcement authority')
  const restrictions = cloneNativeEvidenceBuffer(options.restrictions, PW2_TF_ENFORCEMENT_MAX_REFERENCES, 'Twilight restriction authority')
  const nbt = cloneNativeEvidenceBuffer(options.nbt, PW2_TF_ENFORCEMENT_MAX_NBT, 'Twilight restriction NBT')
  const project = makePw2TfEnforcementInstaller(authority, restrictions, nbt)
  return snapshot => {
    if (!snapshot) throw new Error('Missing full Twilight enforcement snapshot')
    const view = project(snapshot)
    if (view.registry !== TF_ENFORCEMENT || view.count !== 5 || view.restrictionCount !== 9) {
      throw new Error('Incomplete PW2 native Twilight enforcement proof')
    }
    return view
  }
}

function prepareLocalMenuTypeReplay (options, policy, client) {
  validateLocalCatalogEvidence(options, policy, client, MENU_TYPES, ['authority', 'manifest', 'bodies'], 'menu type')
  const { makePw2MenuTypeInstaller, verifyPw2NativeMenuTypes, PW2_MENU_AUTHORITY_MAX,
    PW2_MENU_SAMPLES_MAX } = require('./pw2-menu-types')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_MENU_AUTHORITY_MAX, 'menu type authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, PW2_MENU_SAMPLES_MAX, 'menu writer manifest')
  const bodies = cloneNativeEvidenceBuffer(options.bodies, PW2_MENU_SAMPLES_MAX, 'menu writer bodies')
  const project = makePw2MenuTypeInstaller(authority)
  return snapshot => {
    if (!snapshot) throw new Error('Missing full menu snapshot')
    const view = project(snapshot)
    if (view.registry !== MENU_TYPES || view.count !== 257 || verifyPw2NativeMenuTypes(manifest, bodies, view).length !== 257) {
      throw new Error('Incomplete PW2 native menu proof')
    }
    return view
  }
}

// The independently captured fluid witnesses can resolve a detached AE key
// before Forge sends the fluid snapshot. That lookup does not install either
// fluid registry into the replay; the actual fluid frame must match in full.
function prepareLocalFluidReplay (options, policy, client) {
  validateLocalCatalogEvidence(options, policy, client, FLUIDS,
    ['fluidFrame', 'fluidTypeFrame', 'relations', 'authority'], 'fluid registry')
  const { makePw2FluidSessionWitness, PW2_FLUID_AUTHORITY_MAX_BYTES } = require('./pw2-fluid-session-witness')
  const { MAX_FRAME_BYTES, MAX_RELATIONS_BYTES } = require('./addons/pw2-fluid-registries')
  return makePw2FluidSessionWitness(
    cloneNativeEvidenceBuffer(options.fluidFrame, MAX_FRAME_BYTES, 'fluid registry frame'),
    cloneNativeEvidenceBuffer(options.fluidTypeFrame, MAX_FRAME_BYTES, 'fluid type registry frame'),
    cloneNativeEvidenceBuffer(options.relations, MAX_RELATIONS_BYTES, 'native fluid relations'),
    cloneNativeEvidenceBuffer(options.authority, PW2_FLUID_AUTHORITY_MAX_BYTES, 'native fluid authority'))
}

function prepareLocalAeKeyReplay (options, policy, client) {
  validateLocalCatalogEvidence(options, policy, client, AE_KEY_TYPES, ['authority', 'manifest', 'samples'], 'AE key type')
  const { makePw2AeKeyTypeInstaller, verifyPw2NativeAeKeys, PW2_AE_KEY_SPECIMENS,
    PW2_AE_KEY_MAX_AUTHORITY, PW2_AE_KEY_MAX_MANIFEST, PW2_AE_KEY_MAX_BODY } = require('./pw2-ae-key-types')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_AE_KEY_MAX_AUTHORITY, 'AE key authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, PW2_AE_KEY_MAX_MANIFEST, 'AE key writer manifest')
  const specimens = options.samples
  if (!specimens || Object.getPrototypeOf(specimens) !== Object.prototype ||
      Reflect.ownKeys(specimens).length !== PW2_AE_KEY_SPECIMENS.length ||
      PW2_AE_KEY_SPECIMENS.some(name => !Object.hasOwn(Object.getOwnPropertyDescriptor(specimens, name) ?? {}, 'value'))) {
    throw new Error('Expected all original PW2 AE key specimens')
  }
  const samples = Object.fromEntries(PW2_AE_KEY_SPECIMENS.map(name =>
    [name, cloneNativeEvidenceBuffer(specimens[name], PW2_AE_KEY_MAX_BODY, 'AE key specimen ' + name)]))
  const project = makePw2AeKeyTypeInstaller(authority)
  return (snapshot, item, fluid) => {
    if (!snapshot) throw new Error('Missing full AE key type snapshot')
    if (!item || !fluid) throw new Error('AE key witness requires an installed item registry and detached fluid authority')
    const view = project(snapshot)
    if (view.registry !== AE_KEY_TYPES || view.count !== 2 || verifyPw2NativeAeKeys(manifest, samples, view, { item, fluid }).length !== 5) {
      throw new Error('Incomplete PW2 native AE key proof')
    }
    return view
  }
}

function cloneLocalCatalogSamples (options, keys, max, label) {
  if (!options || Object.getPrototypeOf(options) !== Object.prototype ||
      Reflect.ownKeys(options).length !== keys.length ||
      keys.some(key => !Object.hasOwn(Object.getOwnPropertyDescriptor(options, key) ?? {}, 'value'))) {
    throw new Error('Expected all original PW2 ' + label + ' specimens')
  }
  return Object.fromEntries(keys.map(key => [key, cloneNativeEvidenceBuffer(options[key], max, label + ' specimen ' + key)]))
}

function prepareLocalAetherAdvancementSoundReplay (options, policy, client) {
  const label = 'Aether advancement sound'
  validateLocalCatalogEvidence(options, policy, client, AETHER_ADVANCEMENT_SOUNDS, ['authority', 'cases'], label)
  const { makePw2AetherAdvancementSoundInstaller, PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY,
    PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES } = require('./pw2-aether-advancement-sound')
  const project = makePw2AetherAdvancementSoundInstaller(
    cloneNativeEvidenceBuffer(options.authority, PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY, label + ' authority'),
    cloneNativeEvidenceBuffer(options.cases, PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES, label + ' selector cases'))
  return snapshot => {
    if (!snapshot) throw new Error('Missing full Aether advancement sound snapshot')
    const view = project(snapshot)
    if (view.registry !== AETHER_ADVANCEMENT_SOUNDS || view.count !== 5 || view.caseCount !== 8) {
      throw new Error('Incomplete PW2 native Aether advancement sound proof')
    }
    return view
  }
}

function prepareLocalRecipeSerializerReplay (options, policy, client) {
  const label = 'recipe serializer'
  validateLocalCatalogEvidence(options, policy, client, RECIPE_SERIALIZERS, ['authority', 'manifest', 'bodies'], label)
  const { makePw2RecipeSerializerWitness, PW2_RECIPE_AUTHORITY_MAX,
    PW2_RECIPE_SAMPLES_MAX, PW2_RECIPE_BODY_MAX, PW2_RECIPE_SAMPLE_FILES } = require('./pw2-recipe-serializer')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_RECIPE_AUTHORITY_MAX, label + ' authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, PW2_RECIPE_SAMPLES_MAX, label + ' writer manifest')
  const bodies = cloneLocalCatalogSamples(options.bodies, PW2_RECIPE_SAMPLE_FILES, PW2_RECIPE_BODY_MAX, label)
  return (snapshot, itemView) => {
    if (!snapshot || !itemView) throw new Error('Recipe serializer requires a full snapshot and prior verified item state')
    const view = makePw2RecipeSerializerWitness(snapshot, authority, manifest, bodies, itemView)
    if (view.registry !== RECIPE_SERIALIZERS || view.count !== 177 ||
        view.observations?.length !== PW2_RECIPE_SAMPLE_FILES.length) {
      throw new Error('Incomplete PW2 native recipe serializer proof')
    }
    return view
  }
}

function prepareLocalSoundEventReplay (options, policy, client) {
  const label = 'sound event'
  validateLocalCatalogEvidence(options, policy, client, SOUND_EVENTS, ['authority', 'manifest', 'samples'], label)
  const { makePw2SoundEventInstaller, PW2_SOUND_AUTHORITY_MAX, PW2_SOUND_MANIFEST_MAX,
    PW2_SOUND_BODY_MAX, PW2_SOUND_SPECIMENS } = require('./addons/pw2-stock-sound-authority')
  const project = makePw2SoundEventInstaller(
    cloneNativeEvidenceBuffer(options.authority, PW2_SOUND_AUTHORITY_MAX, label + ' authority'),
    cloneNativeEvidenceBuffer(options.manifest, PW2_SOUND_MANIFEST_MAX, label + ' writer manifest'),
    cloneLocalCatalogSamples(options.samples, PW2_SOUND_SPECIMENS, PW2_SOUND_BODY_MAX, label))
  return snapshot => {
    if (!snapshot) throw new Error('Missing full sound event snapshot')
    const view = project(snapshot)
    if (view.registry !== SOUND_EVENTS || view.count !== 5004) throw new Error('Incomplete PW2 native sound event proof')
    return view
  }
}

function prepareLocalParticleTypeReplay (options, policy, client) {
  const label = 'particle type'
  validateLocalCatalogEvidence(options, policy, client, PARTICLE_TYPES, ['authority', 'manifest', 'bodies'], label)
  const { makePw2ParticleTypeWitness, PW2_PARTICLE_TYPE_AUTHORITY_MAX, PW2_PARTICLE_TYPE_SAMPLES_MAX,
    PW2_PARTICLE_TYPE_BODY_MAX, PW2_PARTICLE_TYPE_SAMPLE_FILES } = require('./pw2-particle-type')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_PARTICLE_TYPE_AUTHORITY_MAX, label + ' authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, PW2_PARTICLE_TYPE_SAMPLES_MAX, label + ' writer manifest')
  const bodies = cloneLocalCatalogSamples(options.bodies, PW2_PARTICLE_TYPE_SAMPLE_FILES, PW2_PARTICLE_TYPE_BODY_MAX, label)
  return snapshot => {
    if (!snapshot) throw new Error('Missing full particle type snapshot')
    const view = makePw2ParticleTypeWitness(snapshot, authority, manifest, bodies)
    if (view.registry !== PARTICLE_TYPES || view.count !== 731 || view.behaviorApplied !== false ||
        view.observations?.length !== PW2_PARTICLE_TYPE_SAMPLE_FILES.length) {
      throw new Error('Incomplete PW2 native particle type proof')
    }
    return view
  }
}

function prepareLocalTinyBirdVariantReplay (options, policy, client) {
  const label = 'Twilight tiny bird variant'
  validateLocalCatalogEvidence(options, policy, client, TINY_BIRD_VARIANTS, ['manifest', 'samples'], label)
  const { makePw2TfTinyBirdVariantInstaller, PW2_TF_TINY_BIRD_VARIANT_MAX_MANIFEST,
    PW2_TF_TINY_BIRD_VARIANT_MAX_BODY, PW2_TF_TINY_BIRD_VARIANT_FILES } = require('./pw2-tf-tiny-bird-variant')
  const project = makePw2TfTinyBirdVariantInstaller(
    cloneNativeEvidenceBuffer(options.manifest, PW2_TF_TINY_BIRD_VARIANT_MAX_MANIFEST, label + ' writer manifest'),
    cloneLocalCatalogSamples(options.samples, PW2_TF_TINY_BIRD_VARIANT_FILES, PW2_TF_TINY_BIRD_VARIANT_MAX_BODY, label))
  return snapshot => {
    if (!snapshot) throw new Error('Missing full Twilight tiny bird variant snapshot')
    const view = project(snapshot)
    if (view.registry !== TINY_BIRD_VARIANTS || view.count !== 4 || view.observations?.length !== 4) {
      throw new Error('Incomplete PW2 native Twilight tiny bird variant proof')
    }
    return view
  }
}

function prepareLocalPaintingVariantReplay (options, policy, client) {
  const label = 'painting variant'
  validateLocalCatalogEvidence(options, policy, client, PAINTING_VARIANTS, ['manifest', 'bodies'], label)
  const { makePw2PaintingVariantInstaller, PW2_PAINTING_VARIANT_MAX_MANIFEST,
    PW2_PAINTING_VARIANT_MAX_BODIES } = require('./pw2-painting-variant')
  const project = makePw2PaintingVariantInstaller(
    cloneNativeEvidenceBuffer(options.manifest, PW2_PAINTING_VARIANT_MAX_MANIFEST, label + ' writer manifest'),
    cloneNativeEvidenceBuffer(options.bodies, PW2_PAINTING_VARIANT_MAX_BODIES, label + ' writer bodies'))
  return snapshot => {
    if (!snapshot) throw new Error('Missing full painting variant snapshot')
    const view = project(snapshot)
    if (view.registry !== PAINTING_VARIANTS || view.count !== 160 || view.behaviorApplied !== false) {
      throw new Error('Incomplete PW2 native painting variant proof')
    }
    return view
  }
}

function prepareLocalBlockCatalogReplay (options, policy, client) {
  const label = 'block catalog'
  validateLocalCatalogEvidence(options, policy, client, BLOCK_CATALOG, ['authority', 'stateMap', 'manifest', 'bodies'], label)
  const { makePw2BlockCatalogWitness, PW2_BLOCK_CATALOG_AUTHORITY_MAX, PW2_BLOCK_CATALOG_STATE_MAP_MAX,
    PW2_BLOCK_CATALOG_SAMPLES_MAX, PW2_BLOCK_CATALOG_BODY_MAX, PW2_BLOCK_CATALOG_SAMPLE_FILES } =
    require('./pw2-block-catalog')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_BLOCK_CATALOG_AUTHORITY_MAX, label + ' authority')
  const stateMap = cloneNativeEvidenceBuffer(options.stateMap, PW2_BLOCK_CATALOG_STATE_MAP_MAX, label + ' state map')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, PW2_BLOCK_CATALOG_SAMPLES_MAX, label + ' writer manifest')
  const bodies = cloneLocalCatalogSamples(options.bodies, PW2_BLOCK_CATALOG_SAMPLE_FILES, PW2_BLOCK_CATALOG_BODY_MAX, label)
  return snapshot => {
    if (!snapshot) throw new Error('Missing full block catalog snapshot')
    const view = makePw2BlockCatalogWitness(snapshot, authority, stateMap, manifest, bodies)
    if (view.registry !== BLOCK_CATALOG || view.count !== 14696 || view.stateCount !== 1073665 ||
        view.behaviorApplied !== false || view.observations?.length !== PW2_BLOCK_CATALOG_SAMPLE_FILES.length) {
      throw new Error('Incomplete PW2 native block catalog proof')
    }
    return view
  }
}

function prepareLocalEntityDataSerializerReplay (options, policy, client) {
  const label = 'entity data serializer'
  validateLocalCatalogEvidence(options, policy, client, ENTITY_DATA_SERIALIZERS, ['authority', 'manifest', 'bodies'], label)
  const { makePw2EntityDataSerializerInstaller, PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY,
    PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST, PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES } =
    require('./pw2-entity-data-serializer')
  const project = makePw2EntityDataSerializerInstaller(
    cloneNativeEvidenceBuffer(options.authority, PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY, label + ' authority'),
    cloneNativeEvidenceBuffer(options.manifest, PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST, label + ' writer manifest'),
    cloneNativeEvidenceBuffer(options.bodies, PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES, label + ' writer bodies'))
  return (snapshot, paintingView) => {
    if (!snapshot || !paintingView) throw new Error('Entity data serializer requires its full snapshot and the installed painting view')
    const view = project(snapshot, paintingView)
    if (view.registry !== ENTITY_DATA_SERIALIZERS || view.count !== 22 ||
        view.behaviorApplied !== false || view.observations?.length !== 10) {
      throw new Error('Incomplete PW2 native entity data serializer proof')
    }
    return view
  }
}

function prepareLocalMobEffectReplay (options, policy, client) {
  const label = 'mob effect'
  validateLocalCatalogEvidence(options, policy, client, MOB_EFFECTS, ['authority', 'manifest', 'bodies'], label)
  const { makePw2MobEffectInstaller, PW2_MOB_EFFECT_MAX_AUTHORITY, PW2_MOB_EFFECT_MAX_MANIFEST,
    PW2_MOB_EFFECT_MAX_BODIES } = require('./pw2-mob-effect')
  const project = makePw2MobEffectInstaller(
    cloneNativeEvidenceBuffer(options.authority, PW2_MOB_EFFECT_MAX_AUTHORITY, label + ' authority'),
    cloneNativeEvidenceBuffer(options.manifest, PW2_MOB_EFFECT_MAX_MANIFEST, label + ' writer manifest'),
    cloneNativeEvidenceBuffer(options.bodies, PW2_MOB_EFFECT_MAX_BODIES, label + ' writer bodies'))
  return snapshot => {
    if (!snapshot) throw new Error('Missing full mob effect snapshot')
    const view = project(snapshot)
    if (view.registry !== MOB_EFFECTS || view.count !== 149 || view.observations?.length !== 3) {
      throw new Error('Incomplete PW2 native mob effect proof')
    }
    return view
  }
}

function prepareLocalThrowableTypeReplay (options, policy, client) {
  const label = 'throwable type'
  validateLocalCatalogEvidence(options, policy, client, THROWABLE_TYPES, ['authority', 'manifest', 'packSync'], label)
  if (policy.channels.has(MELEE_SYNC_CHANNEL)) {
    throw new Error('Expected exclusive PW2 throwable type evidence on an in-memory client without a PackSync channel')
  }
  const { makePw2ThrowableTypeWitness, PW2_THROWABLE_TYPE_AUTHORITY_MAX,
    PW2_THROWABLE_TYPE_SAMPLES_MAX, PW2_THROWABLE_TYPE_PACK_BYTES } = require('./pw2-throwable-type')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_THROWABLE_TYPE_AUTHORITY_MAX, label + ' authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, PW2_THROWABLE_TYPE_SAMPLES_MAX, label + ' writer manifest')
  const packSync = cloneNativeEvidenceBuffer(options.packSync, PW2_THROWABLE_TYPE_PACK_BYTES, label + ' detached pack body')
  return snapshot => {
    if (!snapshot) throw new Error('Missing full throwable type snapshot')
    const view = makePw2ThrowableTypeWitness(snapshot, authority, manifest, packSync)
    if (view.registry !== THROWABLE_TYPES || view.count !== 5 || view.behaviorApplied !== false ||
        view.assets?.length !== 6 || view.sync?.groupCount !== 3) {
      throw new Error('Incomplete PW2 native throwable type proof')
    }
    return view
  }
}

function prepareLocalDwarfRabbitVariantReplay (options, policy, client) {
  const label = 'Twilight dwarf rabbit variant'
  validateLocalCatalogEvidence(options, policy, client, DWARF_RABBIT_VARIANTS, ['manifest', 'samples'], label)
  const { makePw2TfDwarfRabbitVariantInstaller, PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST,
    PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY, PW2_TF_DWARF_RABBIT_VARIANT_FILES } = require('./pw2-tf-dwarf-rabbit-variant')
  const project = makePw2TfDwarfRabbitVariantInstaller(
    cloneNativeEvidenceBuffer(options.manifest, PW2_TF_DWARF_RABBIT_VARIANT_MAX_MANIFEST, label + ' writer manifest'),
    cloneLocalCatalogSamples(options.samples, PW2_TF_DWARF_RABBIT_VARIANT_FILES, PW2_TF_DWARF_RABBIT_VARIANT_MAX_BODY, label))
  return snapshot => {
    if (!snapshot) throw new Error('Missing full Twilight dwarf rabbit variant snapshot')
    const view = project(snapshot)
    if (view.registry !== DWARF_RABBIT_VARIANTS || view.count !== 3 ||
        view.observations?.length !== 3 || view.metadata?.serializerId !== 4) {
      throw new Error('Incomplete PW2 native Twilight dwarf rabbit variant proof')
    }
    return view
  }
}

function prepareLocalEnchantmentReplay (options, policy, client) {
  const label = 'enchantment'
  validateLocalCatalogEvidence(options, policy, client, ENCHANTMENTS, ['authority', 'manifest', 'bodies'], label)
  const { makePw2EnchantmentWitness, PW2_ENCHANTMENT_AUTHORITY_MAX, PW2_ENCHANTMENT_SAMPLES_MAX,
    PW2_ENCHANTMENT_BODY_MAX, PW2_ENCHANTMENT_SAMPLE_FILES } = require('./pw2-enchantment')
  const authority = cloneNativeEvidenceBuffer(options.authority, PW2_ENCHANTMENT_AUTHORITY_MAX, label + ' authority')
  const manifest = cloneNativeEvidenceBuffer(options.manifest, PW2_ENCHANTMENT_SAMPLES_MAX, label + ' writer manifest')
  const bodies = cloneLocalCatalogSamples(options.bodies, PW2_ENCHANTMENT_SAMPLE_FILES, PW2_ENCHANTMENT_BODY_MAX, label)
  return snapshot => {
    if (!snapshot) throw new Error('Missing full enchantment snapshot')
    const view = makePw2EnchantmentWitness(snapshot, authority, manifest, bodies)
    if (view.registry !== ENCHANTMENTS || view.count !== 140 || view.behaviorApplied !== false ||
        view.observations?.length !== PW2_ENCHANTMENT_SAMPLE_FILES.length) {
      throw new Error('Incomplete PW2 native enchantment proof')
    }
    return view
  }
}

function prepareLocalEntityTypeReplay (options, policy, client) {
  const label = 'entity type'
  validateLocalCatalogEvidence(options, policy, client, ENTITY_TYPES, ['authority', 'manifest', 'bodies'], label)
  const { makePw2EntityTypeInstaller, PW2_ENTITY_TYPE_MAX_AUTHORITY, PW2_ENTITY_TYPE_MAX_MANIFEST,
    PW2_ENTITY_TYPE_MAX_BODIES } = require('./pw2-entity-type')
  const project = makePw2EntityTypeInstaller(
    cloneNativeEvidenceBuffer(options.authority, PW2_ENTITY_TYPE_MAX_AUTHORITY, label + ' authority'),
    cloneNativeEvidenceBuffer(options.manifest, PW2_ENTITY_TYPE_MAX_MANIFEST, label + ' writer manifest'),
    cloneNativeEvidenceBuffer(options.bodies, PW2_ENTITY_TYPE_MAX_BODIES, label + ' writer bodies'))
  return snapshot => {
    if (!snapshot) throw new Error('Missing full entity type snapshot')
    const view = project(snapshot)
    if (view.registry !== ENTITY_TYPES || view.count !== 1216 || view.observations?.length !== 2) {
      throw new Error('Incomplete PW2 native entity type proof')
    }
    return view
  }
}

// Private, opt-in replay only. Take ownership of the bounded writer specimens
// and use only the canonical codecs. Never register a network capability or
// retain raw registry frames. The lab supplies both sources from one boot.
function prepareLocalMobReplay (options, policy, client) {
  if (!options || client.version !== '1.20.1' || client.socket || typeof client.setSocket === 'function' ||
      Object.getPrototypeOf(options) !== Object.prototype || !Object.keys(options).length ||
      Object.keys(options).some(key => ![MOA, PROFESSION].includes(key) || policy.registries.has(key))) {
    throw new Error('Expected exclusive PW2 mob evidence on an in-memory client')
  }
  const installers = new Map()
  for (const [registry, evidence] of Object.entries(options)) {
    const isMoa = registry === MOA
    const count = isMoa ? 5 : 18
    if (!evidence || !Array.isArray(evidence.samples) || evidence.samples.length !== count) {
      throw new Error('Missing original PW2 mob specimens')
    }
    const samples = new Map()
    for (const row of evidence.samples) {
      if (!row || typeof row.name !== 'string' || row.name.length > 256 ||
          !RESOURCE.test(row.name) || /\s/.test(row.name) || samples.has(row.name) ||
          !Buffer.isBuffer(row.body) || !row.body.length || row.body.length > (isMoa ? 520 : 15) ||
          (!isMoa && (typeof row.type !== 'string' || row.type.length > 256 || !RESOURCE.test(row.type) ||
            /\s/.test(row.type) || !Number.isSafeInteger(row.level) || row.level < 1 || row.level > 0x7fffffff))) {
        throw new Error('Invalid original PW2 mob specimen')
      }
      samples.set(row.name, { body: Buffer.from(row.body), type: row.type, level: row.level })
    }
    let project, verify
    if (isMoa) {
      project = require('./addons/pw2-moa-types').makePw2MoaTypeInstaller(evidence.types)
      verify = (view, name, id, sample) => {
        const row = view.resolveEntityType(sample.body)
        return row.id === id && row.name === name && row === view.getById(id) &&
          view.encodeEntityType(row).equals(sample.body)
      }
    } else {
      const v = require('./addons/pw2-villager-data')
      const tables = v.createPw2VillagerRegistryEvidence(evidence.types, evidence.professions)
      project = snapshot => v.projectPw2VillagerData(snapshot, tables)
      verify = (view, name, id, sample) => {
        const row = v.decodePw2VillagerData(sample.body, view)
        return row.profession.id === id && row.profession.name === name &&
          row.type.name === sample.type && row.level === sample.level &&
          v.encodePw2VillagerData(row, view).equals(sample.body)
      }
    }
    installers.set(registry, snapshot => {
      if (!snapshot) throw new Error('Missing full snapshot')
      const view = project(snapshot)
      if (view.count !== count || snapshot.entries.size !== count) throw new Error('Incomplete PW2 mob projection')
      for (const [name, id] of snapshot.entries) {
        const sample = samples.get(name)
        if (!sample || !verify(view, name, id, sample)) throw new Error('PW2 native consumer mismatch: ' + name)
      }
      return view
    })
  }
  return installers
}

// A leading UTF-8 BOM is not part of any real Forge registry key. Do not
// normalize one into the name of an audited parser in the private replay.
class SessionRegistryReader extends Reader {
  resource () {
    const n = this.bytes(512).toString('latin1')
    if (!RESOURCE.test(n) || /\s/.test(n)) throw new Error('Invalid PW2 registry resource')
    return n
  }
}

function mapUnique (values) {
  const result = new Map(values)
  if (result.size !== values.length) throw new Error('Duplicate map key')
  return result
}

function parseModList (r) {
  const mods = r.list(p => p.string(256))
  if (new Set(mods).size !== mods.length || mods.some(x => !MOD.test(x))) throw new Error('Invalid mod list')
  const channels = mapUnique(r.list(p => [p.resource(), p.string(256)]))
  const registries = r.names()
  const dataRegistries = r.names()
  r.finish()
  if (new Set(registries).size !== registries.length || new Set(dataRegistries).size !== dataRegistries.length) {
    throw new Error('Repeated registry')
  }
  return { mods, channels, registries, dataRegistries }
}

// Wire IDs are usually dense, but Forge also supports sparse signed-int-range
// IDs. Use a count-bounded bitset for ordinary IDs and a lazy Set for outliers.
const MAX_SNAPSHOT_ROWS = 50000
const MAX_REGISTRY_ID = 0x7fffffff

function readSnapshotMap (r, readValue) {
  const size = r.count(MAX_SNAPSHOT_ROWS)
  const values = new Map()
  for (let i = 0; i < size; i++) {
    const name = r.resource()
    const value = readValue(r)
    if (values.has(name)) throw new Error('Duplicate map key')
    values.set(name, value)
  }
  return values
}

function readSnapshot (r) {
  const size = r.count(MAX_SNAPSHOT_ROWS)
  const entries = new Map()
  const denseIds = new Uint8Array(Math.ceil(size * 2 / 8)) // Two ID slots per row.
  let sparseIds
  for (let i = 0; i < size; i++) {
    const name = r.resource()
    const id = r.count(MAX_REGISTRY_ID)
    if (entries.has(name)) throw new Error('Duplicate map key')
    const slot = id >>> 3
    if (slot < denseIds.length) {
      const mask = 1 << (id & 7)
      if (denseIds[slot] & mask) throw new Error('Repeated registry numeric ID')
      denseIds[slot] |= mask
    } else {
      sparseIds ??= new Set()
      if (sparseIds.has(id)) throw new Error('Repeated registry numeric ID')
      sparseIds.add(id)
    }
    entries.set(name, id)
  }
  const aliases = readSnapshotMap(r, p => p.resource())
  const overrides = readSnapshotMap(r, p => p.string(256))
  const blocked = r.list(p => p.count(MAX_REGISTRY_ID), MAX_SNAPSHOT_ROWS)
  r.finish()
  return { entries, aliases, overrides, blocked }
}

function attachFml3 (client, { inventory, policy, onFailure, report, localPlayObservers, localLoginExtensions,
  localStockForgeQueueReplay, localTierOrderDecoder, livePw2TierOrderDecoder, localDatapackBatch, localSessionCommands, liveSessionCommands,
  localMobRegistryEvidence, liveMoaInstaller, liveVillagerProfessionInstaller, localInventoryRegistryEvidence,
  liveItemInstaller, livePotionInstaller, liveMeleeTypeInstaller, liveBlockEntityInstaller, liveSmallRegistries, liveMenus, liveFluidCatalogs, liveTailCatalogs, liveSmallServerConfigs,
  localBlockEntityRegistryEvidence, localMeleeTypeRegistryEvidence, localAugmentRegistryEvidence,
  localEnforcementRegistryEvidence, localMenuRegistryEvidence, localAeKeyRegistryEvidence, localFluidRegistryEvidence,
  localAetherAdvancementSoundRegistryEvidence, localRecipeSerializerRegistryEvidence, localSoundEventRegistryEvidence,
  localParticleTypeRegistryEvidence, localTinyBirdVariantRegistryEvidence, localPaintingVariantRegistryEvidence,
  localFluidTypeRegistryReplay, localBlockCatalogRegistryEvidence, localEntityDataSerializerRegistryEvidence,
  localMobEffectRegistryEvidence, localThrowableTypeRegistryEvidence, localDwarfRabbitVariantRegistryEvidence,
  localEnchantmentRegistryEvidence, localEntityTypeRegistryEvidence }) {
  // Exact raw-field decoder for replay and the opt-in stock loopback
  // diagnostic. Ordinary profiles neither load it nor advertise it.
  if (localDatapackBatch !== undefined &&
    (localDatapackBatch !== require('./addons/pw2-datapack-batch').PW2_DATAPACK_BATCH ||
     policy.datapackRegistries?.size)) {
    throw new Error('Expected an exclusive original PW2 batch decoder')
  }
  const farmerChannel = 'farmersdelight:main'
  const farmer = policy.identity === 'pw2-9.3.0-login-candidate' ? policy.channels.get(farmerChannel) : undefined
  if (farmer && (!localDatapackBatch || localStockForgeQueueReplay !== undefined ||
      client.version !== '1.20.1' || client.omniLoopbackDiagnostic !== true || typeof client.setSocket !== 'function' ||
      localPlayObservers?.has(farmerChannel) || localLoginExtensions?.has(farmerChannel))) {
    throw new Error('Expected exclusive stock loopback PW2 Farmer’s Delight sender')
  }
  const craftChannel = 'crafting_on_a_stick:main'
  const craft = policy.identity === 'pw2-9.3.0-login-candidate' ? policy.channels.get(craftChannel) : undefined
  if (craft && (!localDatapackBatch || localStockForgeQueueReplay !== undefined ||
      client.version !== '1.20.1' || client.omniLoopbackDiagnostic !== true || typeof client.setSocket !== 'function' ||
      localPlayObservers?.has(craftChannel) || localLoginExtensions?.has(craftChannel))) {
    throw new Error('Expected exclusive stock loopback PW2 Crafting on a Stick sender')
  }
  // The headless board has no input events; it rejects all inbound
  // frames and cannot write. Reuse the same no-write stock PLAY gates.
  const startupReceivers = policy.identity === 'pw2-9.3.0-login-candidate'
    ? ['mezz_config:server_config', 'yungscavebiomes:messages', 'soul_fire_d:ddfires', 'particular:main', 'patchouli:main', 'kambrik:test_msg', 'endermanoverhaul:main', 'bountiful:clipboard_copy', 'aquamirae:main', 'bountiful:play_sound_on_client', 'jearchaeology:jea', 'easymagic:1', 'simplebedrockmodel:network', 'createaddition:main', 'bountiful:select_bounty', 'inventorysorter:net'].filter(name => policy.channels.has(name)) : []
  if (startupReceivers.length && (!localDatapackBatch || localStockForgeQueueReplay !== undefined ||
      client.version !== '1.20.1' || client.omniLoopbackDiagnostic !== true || typeof client.setSocket !== 'function' ||
      startupReceivers.some(name => localPlayObservers?.has(name) || localLoginExtensions?.has(name)))) {
    throw new Error('Expected exclusive stock loopback PW2 startup receivers')
  }
  if (startupReceivers.includes('inventorysorter:net') && liveSmallServerConfigs !== true) {
    throw new Error('Inventory Sorter requires typed stock server configuration')
  }
  if (startupReceivers.includes('easymagic:1') && (!liveMenus || !liveTailCatalogs)) {
    throw new Error('Easy Magic requires exact current menu and enchantment identities')
  }
  if (livePw2TierOrderDecoder !== undefined &&
      (livePw2TierOrderDecoder !== require('./addons/pw2-tier-sorting').decodePw2LiveTierOrder ||
       !localDatapackBatch || localTierOrderDecoder !== undefined || localStockForgeQueueReplay !== undefined ||
       client.version !== '1.20.1' || client.omniLoopbackDiagnostic !== true || typeof client.setSocket !== 'function' ||
       localPlayObservers?.has(TIER_CHANNEL))) {
    throw new Error('Expected exclusive stock loopback PW2 tier receiver')
  }
  // The ordinary Minecraft connection uses the upstream deserializer. This
  // resolver is exclusively for an in-memory replay, not a live capability.
  // Refuse protocol Client instances even before their socket is connected.
  if (localSessionCommands !== undefined &&
    (localSessionCommands !== require('./addons/pw2-session-commands').PW2_SESSION_COMMANDS ||
     policy.registries.has(COMMANDS) || client.version !== '1.20.1' ||
     client.socket || typeof client.setSocket === 'function')) {
    throw new Error('Expected an exclusive original PW2 command decoder on an in-memory client')
  }
  // This separate lane is wired only after runSession checks the local
  // endpoint and exact packed STATUS. It never activates any replay witness.
  if (liveSessionCommands !== undefined &&
    (liveSessionCommands !== require('./addons/pw2-session-commands').PW2_SESSION_COMMANDS ||
     localSessionCommands !== undefined || localDatapackBatch === undefined || localStockForgeQueueReplay !== undefined ||
     policy.registries.has(COMMANDS) || client.version !== '1.20.1' ||
     client.omniLoopbackDiagnostic !== true || typeof client.setSocket !== 'function')) {
    throw new Error('Expected an exclusive stock PW2 loopback command decoder')
  }
  const commandCodec = liveSessionCommands ?? localSessionCommands
  if (liveMoaInstaller !== undefined &&
    (liveMoaInstaller !== require('./addons/pw2-moa-types').installPw2LiveMoaTypes ||
     !liveSessionCommands || localMobRegistryEvidence !== undefined || policy.registries.has(MOA))) {
    throw new Error('Expected the exclusive stock loopback PW2 moa installer')
  }
  if (liveVillagerProfessionInstaller !== undefined &&
    (liveVillagerProfessionInstaller !== require('./addons/pw2-villager-data').installPw2LiveVillagerProfessions ||
     !liveMoaInstaller || localMobRegistryEvidence !== undefined || policy.registries.has(PROFESSION))) {
    throw new Error('Expected the exclusive stock loopback PW2 villager profession installer')
  }
  if (liveItemInstaller !== undefined &&
    (liveItemInstaller !== require('./addons/pw2-item-inventory').installPw2LiveItems ||
     !liveVillagerProfessionInstaller || localInventoryRegistryEvidence !== undefined || policy.registries.has(ITEMS))) {
    throw new Error('Expected the exclusive stock loopback PW2 item installer')
  }
  if (livePotionInstaller !== undefined &&
    (livePotionInstaller !== require('./addons/pw2-potion-data').installPw2LivePotions ||
     !liveItemInstaller || localInventoryRegistryEvidence !== undefined || policy.registries.has(POTIONS))) {
    throw new Error('Expected the exclusive stock loopback PW2 potion installer')
  }
  if (liveMeleeTypeInstaller !== undefined &&
    (liveMeleeTypeInstaller !== require('./addons/pw2-lrt-melee').installPw2LiveMeleeType ||
     !livePotionInstaller || localMeleeTypeRegistryEvidence !== undefined || policy.registries.has(MELEE_TYPES) ||
     (policy.channels.has(MELEE_SYNC_CHANNEL) && !require('./pw2-passive-profile').isPassiveSuite(policy)) ||
     localPlayObservers?.has(MELEE_SYNC_CHANNEL))) {
    throw new Error('Expected the exclusive stock loopback PW2 LR Tactical type installer')
  }
  if (liveBlockEntityInstaller !== undefined &&
    (liveBlockEntityInstaller !== require('./pw2-live-block-entities').installPw2LiveBlockEntities ||
     !liveMeleeTypeInstaller || localBlockEntityRegistryEvidence !== undefined || policy.registries.has(BLOCK_ENTITIES))) {
    throw new Error('Expected the exclusive stock loopback PW2 block entity type installer')
  }
  let liveSmallInstallers
  let liveSmallViews
  if (liveSmallRegistries !== undefined) {
    if (liveSmallRegistries !== true || !liveBlockEntityInstaller ||
        localAugmentRegistryEvidence !== undefined || localEnforcementRegistryEvidence !== undefined ||
        localAeKeyRegistryEvidence !== undefined || [AUGMENT_TYPES, TF_ENFORCEMENT, AE_KEY_TYPES].some(name => policy.registries.has(name))) {
      throw new Error('Expected exclusive stock loopback PW2 small registry installers')
    }
    const small = require('./pw2-live-small-registries')
    liveSmallInstallers = new Map([[AUGMENT_TYPES, small.installPw2LiveAugmentTypes],
      [TF_ENFORCEMENT, small.installPw2LiveEnforcementTypes], [AE_KEY_TYPES, small.installPw2LiveAeKeyTypes]])
    liveSmallViews = new Map()
  }
  if (liveMenus !== undefined) {
    if (liveMenus !== true || !liveSmallInstallers || localMenuRegistryEvidence !== undefined || policy.registries.has(MENU_TYPES)) {
      throw new Error('Expected the exclusive stock loopback PW2 menu identity installer')
    }
    // Appendix to the ordered login identity lane only; not a screen/container receiver.
    liveSmallInstallers.set(MENU_TYPES, require('./pw2-live-small-registries').installPw2LiveMenuTypes)
  }
  const fluidCatalogNames = PW2_NATIVE_CATALOG_PREFIX.slice(13, 21)
  if (liveFluidCatalogs !== undefined) {
    const overlaps = [localFluidRegistryEvidence, localAetherAdvancementSoundRegistryEvidence,
      localRecipeSerializerRegistryEvidence, localSoundEventRegistryEvidence, localParticleTypeRegistryEvidence,
      localTinyBirdVariantRegistryEvidence, localPaintingVariantRegistryEvidence, localFluidTypeRegistryReplay]
    if (liveFluidCatalogs !== true || !liveMenus || overlaps.some(value => value !== undefined) ||
        fluidCatalogNames.some(name => policy.registries.has(name))) {
      throw new Error('Expected exclusive stock loopback PW2 fluid and catalog identity installers')
    }
    const { installPw2LiveFluidCatalog } = require('./pw2-live-fluid-catalogs')
    for (const name of fluidCatalogNames) liveSmallInstallers.set(name, snapshot => installPw2LiveFluidCatalog(name, snapshot))
  }
  const tailCatalogNames = PW2_NATIVE_CATALOG_PREFIX.slice(21)
  if (liveTailCatalogs !== undefined) {
    const overlaps = [localBlockCatalogRegistryEvidence, localEntityDataSerializerRegistryEvidence, localMobEffectRegistryEvidence,
      localThrowableTypeRegistryEvidence, localDwarfRabbitVariantRegistryEvidence, localEnchantmentRegistryEvidence, localEntityTypeRegistryEvidence]
    if (liveTailCatalogs !== true || !liveFluidCatalogs || overlaps.some(value => value !== undefined) ||
        tailCatalogNames.some(name => policy.registries.has(name))) {
      throw new Error('Expected exclusive stock loopback PW2 tail catalog identity installers')
    }
    const { installPw2LiveTailCatalog } = require('./pw2-live-fluid-catalogs')
    for (const name of tailCatalogNames) liveSmallInstallers.set(name, snapshot => installPw2LiveTailCatalog(name, snapshot))
  }
  let liveServerConfigurationViews
  if (liveSmallServerConfigs !== undefined) {
    const canonical = require('./addons/pw2-small-server-configs').createPw2SmallServerConfigs().handlers.configurationFiles
    const names = Object.keys(canonical)
    if (liveSmallServerConfigs !== true || !liveTailCatalogs || policy.identity !== 'pw2-9.3.0-login-candidate' ||
        policy.configurationFiles.size !== names.length || names.some(name => policy.configurationFiles.get(name) !== canonical[name])) {
      throw new Error('Expected exclusive stock loopback PW2 typed server config parsers')
    }
    liveServerConfigurationViews = new Map()
    client.once('end', () => liveServerConfigurationViews.clear())
  } else if (policy.identity === 'pw2-9.3.0-login-candidate' && policy.configurationFiles.size) {
    throw new Error('Missing PW2 typed server config opt-in')
  }
  let liveBlockEntityView
  const liveInventory = liveItemInstaller ? new Map() : null
  const jeArchaeology = startupReceivers.includes('jearchaeology:jea') ? policy.channels.get('jearchaeology:jea') : undefined
  if (jeArchaeology) {
    if (!liveInventory) throw new Error('JEArchaeology requires exact current item identities')
    jeArchaeology.bind({ getItemRegistry: () => liveInventory.get(ITEMS) })
  }
  let liveMeleeTypeView
  const livePassive = Boolean(liveMeleeTypeInstaller && policy.channels.has(MELEE_SYNC_CHANNEL))
  if (livePassive) {
    // A single, authenticated-by-construction group of stock loopback readers.
    // No second raw/LOGIN route may shadow these codecs.
    const { bindPassiveSuite } = require('./pw2-passive-profile')
    if (!liveTailCatalogs || !liveSmallServerConfigs || !localDatapackBatch ||
        client.omniLoopbackDiagnostic !== true || client.version !== '1.20.1' ||
        policy.identity !== 'pw2-9.3.0-login-candidate' || localStockForgeQueueReplay !== undefined) {
      throw new Error('Expected complete, isolated PW2 passive session')
    }
    bindPassiveSuite(policy, client, {
      getMelee: () => liveMeleeTypeView,
      getItems: () => liveInventory.get(ITEMS),
      getEntities: () => liveSmallViews.get(ENTITY_TYPES),
      getMenus: () => liveSmallViews.get(MENU_TYPES),
      getMapping: () => policy.loginOnly.get('tacz:handshake').getState(),
      ready: () => !failed && batchInstalled && client.state === 'play',
      shadows: name => localPlayObservers?.has(name) || localLoginExtensions?.has(name)
    })
  }
  const mobReplay = localMobRegistryEvidence === undefined ? null : prepareLocalMobReplay(localMobRegistryEvidence, policy, client)
  const installedMobViews = mobReplay || liveMoaInstaller ? new Map() : null
  const inventoryReplay = localInventoryRegistryEvidence === undefined ? null
    : prepareLocalInventoryReplay(localInventoryRegistryEvidence, policy, client)
  const installedInventoryViews = inventoryReplay ? new Map() : null
  const blockEntityReplay = localBlockEntityRegistryEvidence === undefined ? null
    : prepareLocalBlockEntityReplay(localBlockEntityRegistryEvidence, policy, client)
  const meleeTypeReplay = localMeleeTypeRegistryEvidence === undefined ? null
    : prepareLocalMeleeTypeReplay(localMeleeTypeRegistryEvidence, policy, client)
  const stockQueue = localStockForgeQueueReplay === undefined ? null : prepareStockQueueReplay(localStockForgeQueueReplay,
    policy, client, localAugmentRegistryEvidence, localPlayObservers, localLoginExtensions)
  const augmentReplay = localAugmentRegistryEvidence === undefined ? null
    : prepareLocalAugmentReplay(localAugmentRegistryEvidence, policy, client, localPlayObservers, localLoginExtensions, stockQueue)
  const enforcementReplay = localEnforcementRegistryEvidence === undefined ? null
    : prepareLocalEnforcementReplay(localEnforcementRegistryEvidence, policy, client)
  const menuTypeReplay = localMenuRegistryEvidence === undefined ? null
    : prepareLocalMenuTypeReplay(localMenuRegistryEvidence, policy, client)
  const fluidReplay = localFluidRegistryEvidence === undefined ? null
    : prepareLocalFluidReplay(localFluidRegistryEvidence, policy, client)
  const aeKeyReplay = localAeKeyRegistryEvidence === undefined ? null
    : prepareLocalAeKeyReplay(localAeKeyRegistryEvidence, policy, client)
  const fluidTypeReplay = localFluidTypeRegistryReplay === true
  if (localFluidTypeRegistryReplay !== undefined && (!fluidTypeReplay || !fluidReplay ||
    !isSocketFreePw2ReplayClient(client) || policy.registries.has(FLUID_TYPES))) {
    throw new Error('Expected exclusive PW2 fluid type evidence on an in-memory client with the original fluid witness')
  }
  const hasNativeCatalogs = localAetherAdvancementSoundRegistryEvidence !== undefined ||
    localRecipeSerializerRegistryEvidence !== undefined || localSoundEventRegistryEvidence !== undefined ||
    localParticleTypeRegistryEvidence !== undefined || localTinyBirdVariantRegistryEvidence !== undefined ||
    localPaintingVariantRegistryEvidence !== undefined || fluidTypeReplay ||
    localBlockCatalogRegistryEvidence !== undefined || localEntityDataSerializerRegistryEvidence !== undefined ||
    localMobEffectRegistryEvidence !== undefined || localThrowableTypeRegistryEvidence !== undefined ||
    localDwarfRabbitVariantRegistryEvidence !== undefined || localEnchantmentRegistryEvidence !== undefined ||
    localEntityTypeRegistryEvidence !== undefined
  const nativeCatalogs = hasNativeCatalogs ? new Map() : null
  if (localAetherAdvancementSoundRegistryEvidence !== undefined) {
    nativeCatalogs.set(AETHER_ADVANCEMENT_SOUNDS,
      prepareLocalAetherAdvancementSoundReplay(localAetherAdvancementSoundRegistryEvidence, policy, client))
  }
  if (localRecipeSerializerRegistryEvidence !== undefined) {
    nativeCatalogs.set(RECIPE_SERIALIZERS, prepareLocalRecipeSerializerReplay(localRecipeSerializerRegistryEvidence, policy, client))
  }
  if (localSoundEventRegistryEvidence !== undefined) {
    nativeCatalogs.set(SOUND_EVENTS, prepareLocalSoundEventReplay(localSoundEventRegistryEvidence, policy, client))
  }
  if (localParticleTypeRegistryEvidence !== undefined) {
    nativeCatalogs.set(PARTICLE_TYPES, prepareLocalParticleTypeReplay(localParticleTypeRegistryEvidence, policy, client))
  }
  if (localTinyBirdVariantRegistryEvidence !== undefined) {
    nativeCatalogs.set(TINY_BIRD_VARIANTS, prepareLocalTinyBirdVariantReplay(localTinyBirdVariantRegistryEvidence, policy, client))
  }
  if (localPaintingVariantRegistryEvidence !== undefined) {
    nativeCatalogs.set(PAINTING_VARIANTS, prepareLocalPaintingVariantReplay(localPaintingVariantRegistryEvidence, policy, client))
  }
  const installedNativeCatalogs = hasNativeCatalogs ? new Map() : null
  if (localBlockCatalogRegistryEvidence !== undefined) {
    nativeCatalogs.set(BLOCK_CATALOG, prepareLocalBlockCatalogReplay(localBlockCatalogRegistryEvidence, policy, client))
  }
  if (localEntityDataSerializerRegistryEvidence !== undefined) {
    const install = prepareLocalEntityDataSerializerReplay(localEntityDataSerializerRegistryEvidence, policy, client)
    nativeCatalogs.set(ENTITY_DATA_SERIALIZERS, snapshot => install(snapshot, installedNativeCatalogs.get(PAINTING_VARIANTS)))
  }
  if (localMobEffectRegistryEvidence !== undefined) {
    nativeCatalogs.set(MOB_EFFECTS, prepareLocalMobEffectReplay(localMobEffectRegistryEvidence, policy, client))
  }
  if (localThrowableTypeRegistryEvidence !== undefined) {
    nativeCatalogs.set(THROWABLE_TYPES, prepareLocalThrowableTypeReplay(localThrowableTypeRegistryEvidence, policy, client))
  }
  if (localDwarfRabbitVariantRegistryEvidence !== undefined) {
    nativeCatalogs.set(DWARF_RABBIT_VARIANTS, prepareLocalDwarfRabbitVariantReplay(localDwarfRabbitVariantRegistryEvidence, policy, client))
  }
  if (localEnchantmentRegistryEvidence !== undefined) {
    nativeCatalogs.set(ENCHANTMENTS, prepareLocalEnchantmentReplay(localEnchantmentRegistryEvidence, policy, client))
  }
  if (localEntityTypeRegistryEvidence !== undefined) {
    nativeCatalogs.set(ENTITY_TYPES, prepareLocalEntityTypeReplay(localEntityTypeRegistryEvidence, policy, client))
  }
  let installedAeKeyView
  let installedFluidView
  let installedEnforcementView
  let installedMenuTypeView
  let installedAugmentTypeView
  let installedBlockEntityView
  let installedMeleeTypeView
  let installedCommandSchema
  let liveCommandTreeVerified = false
  if (fluidTypeReplay) {
    const { installPw2FluidTypeView } = require('./pw2-fluid-session-witness')
    nativeCatalogs.set(FLUID_TYPES, snapshot => {
      if (!snapshot || !installedFluidView) throw new Error('Fluid type requires the actual full snapshot and the installed original fluid view')
      const view = installPw2FluidTypeView(snapshot, fluidReplay, installedFluidView)
      if (view.registry !== FLUID_TYPES || view.count !== 25 || view.relationCount !== 52) {
        throw new Error('Incomplete PW2 native fluid type proof')
      }
      return view
    })
  }
  let batchInstalled = false
  let listed = false
  let failed = false
  let tierOrder
  let liveTiersClosed = false
  // Install the compact registry as before. Create an entity-world owner only
  // when an exact PLAY consumer explicitly takes it, never just on STATUS.
  const canHandOffEntityTypes = liveTailCatalogs === true && policy.identity === 'pw2-9.3.0-login-candidate' &&
    client.omniLoopbackDiagnostic === true && client.version === '1.20.1' && typeof client.setSocket === 'function'
  let entityLoginSocket
  let entityPlayReady = false
  let entityOwnerTaken = false
  let entityOwnerClosed = false
  if (canHandOffEntityTypes) client.once('end', () => { entityOwnerClosed = true; entityPlayReady = false; entityLoginSocket = undefined })
  const closeLiveTierOrder = () => {
    if (livePw2TierOrderDecoder) {
      liveTiersClosed = true
      tierOrder = undefined
    }
  }
  if (livePw2TierOrderDecoder) client.once('end', closeLiveTierOrder)
  let negotiated = new Map()
  // Allocated only for an explicitly opted-in policy. At most one request
  // per configured channel, no payload or decoded state kept here.
  const earlySeen = hasEarlyLogin(policy) ? new Map() : null
  const seenEarlyId = id => {
    for (const used of earlySeen?.values() ?? []) if (used === id) return true
    return false
  }
  const postSeen = policy.postLogin?.size ? new Map() : null
  // The PW2 post-list lane uses Forge's single wrapped queue. Bound all
  // transaction IDs when enabled, including core frames; exclude raw queries.
  const registryTypeReplay = blockEntityReplay || meleeTypeReplay || augmentReplay || enforcementReplay || menuTypeReplay ||
    aeKeyReplay || fluidReplay || hasNativeCatalogs
  const wrappedIds = postSeen || commandCodec || mobReplay || inventoryReplay || registryTypeReplay ? new Set() : null
  const receivedRegistries = new Set()
  let expectedRegistries = new Set()
  let expectedDatapackRegistries = []
  let installedDatapackRegistries = new Map()
  const remoteRegisteredChannels = new Set()
  const syncedConfig = new Set()
  const requireSocketFreeTypeReplay = () => {
    if (registryTypeReplay && !isSocketFreePw2ReplayClient(client)) {
      installedBlockEntityView = undefined
      installedMeleeTypeView = undefined
      installedAugmentTypeView = undefined
      installedEnforcementView = undefined
      installedMenuTypeView = undefined
      installedAeKeyView = undefined
      installedFluidView = undefined
      installedNativeCatalogs?.clear()
      fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 registry type proofs are only available in an in-memory replay')
    }
  }
  const reply = (id, payload, channel = HANDSHAKE) => {
    requireSocketFreeTypeReplay()
    client.write('login_plugin_response', { messageId: id, data: wrap(channel, payload) })
  }
  const ack = id => reply(id, integer(99))

  client.tagHost = '\0FML3\0'
  for (const fn of client.listeners('login_plugin_request')) {
    if (fn.name === 'onLoginPluginRequest') client.removeListener('login_plugin_request', fn)
  }

  function guarded (stage, handler) {
    return (...args) => {
      if (failed) return
      try { handler(...args) } catch (err) {
        failed = true
        onFailure(err instanceof ClientFailure ? err : new ClientFailure(stage, 'FML_MESSAGE_REJECTED', err.message))
      }
    }
  }

  client.on('login_plugin_request', guarded('forge_login', ({ messageId, channel, data }) => {
    requireSocketFreeTypeReplay()
    if (entityLoginSocket && client.socket !== entityLoginSocket) entityOwnerClosed = true
    if (inventoryReplay && !isSocketFreePw2ReplayClient(client)) {
      fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 inventory is only available in an in-memory replay')
    }
    if (channel !== WRAPPER) {
      if (stockQueue) fail('forge_login', 'UNKNOWN_LOGIN_CHANNEL', 'PW2 Forge queue requires wrapped requests')
      if (isLoginOnlyChannel(channel)) {
        fail('forge_login', 'UNKNOWN_LOGIN_CHANNEL', 'Expected Forge login wrapper for ' + channel)
      }
      // Forgified Fabric emits a native ClientboundCustomQueryPacket, not
      // a wrapped Forge SimpleChannel query. Never reflect unknown names.
      const extension = listed && receivedRegistries.size === expectedRegistries.size
        ? localLoginExtensions?.get(channel) : undefined
      if (!extension) fail('forge_login', 'UNKNOWN_LOGIN_CHANNEL', 'Unsupported login channel ' + channel)
      const response = extension(data, report)
      if (!Buffer.isBuffer(response)) throw new Error('Local raw login handler must return a Buffer')
      requireSocketFreeTypeReplay()
      client.write('login_plugin_response', { messageId, data: response })
      return
    }
    const outer = new Reader(data)
    // ResourceLocation is ASCII. Do not normalize a leading UTF-8 BOM
    // into the name of an installed login handler.
    const inner = outer.bytes(512).toString('latin1')
    if (!RESOURCE.test(inner)) throw new Error('Invalid wrapped login channel')
    const payload = outer.bytes()
    outer.finish()
    if (stockQueue) stockQueue.checkPhase(wrappedIds.size, messageId, inner, payload)
    if (earlySeen && seenEarlyId(messageId)) {
      fail('forge_login', 'INVALID_EARLY_LOGIN_SEQUENCE', 'Repeated wrapped query index after early login.')
    }
    if (wrappedIds) {
      if (!Number.isInteger(messageId) || messageId < 0 || messageId > 0x7fffffff ||
          wrappedIds.size >= 512 || wrappedIds.has(messageId)) {
        fail('forge_login', 'INVALID_POST_LOGIN_SEQUENCE', 'Invalid, repeated or excessive wrapped query index.')
      }
      wrappedIds.add(messageId)
    }
    if (inner !== HANDSHAKE) {
      const early = getEarlyLoginMeta(policy, inner)
      if (!listed && early) {
        if (inventory.channels.get(inner)?.version !== early.version ||
            !Number.isInteger(messageId) || messageId < 0 || messageId > 0x7fffffff ||
            earlySeen.has(inner)) {
          fail('forge_login', 'INVALID_EARLY_LOGIN_SEQUENCE', 'Invalid or repeated early login query: ' + inner)
        }
        if (!payload.length || payload.length > early.maxBytes) {
          fail('forge_login', 'EARLY_LOGIN_LENGTH', 'Early login query is outside its bound: ' + inner)
        }
        const response = decodeEarlyLogin(policy, inner, payload)
        if (!earlyLoginCompleted(policy, inner)) {
          fail('forge_login', 'INVALID_EARLY_LOGIN_SEQUENCE', 'Early login state was not installed: ' + inner)
        }
        if (early.reply === 'none') {
          if (response !== undefined) throw new Error('Early login observer unexpectedly returned a response')
        } else {
          if (!Buffer.isBuffer(response) || !response.length || response.length > early.maxReplyBytes) {
            throw new Error('Early login codec produced an invalid reply')
          }
          reply(messageId, response, inner)
        }
        earlySeen.set(inner, messageId)
        report('forge_early_login', { channel: inner, bytes: payload.length, replied: early.reply === 'wrapped' })
        return
      }
      if (early) fail('forge_login', 'INVALID_EARLY_LOGIN_SEQUENCE', 'Early login query arrived after ModList: ' + inner)
      const post = policy.postLogin?.get(inner)
      if (post) {
        const count = postSeen.get(inner) ?? 0
        if (!listed || receivedRegistries.size !== expectedRegistries.size || count >= post.messages ||
            (livePassive && (syncedConfig.size !== 36 || liveServerConfigurationViews.size !== 35)) ||
            (stockQueue && (receivedRegistries.size !== 28 || !installedNativeCatalogs?.has(ENTITY_TYPES) ||
            syncedConfig.size !== 36 || (inner === BACKPACKED_PLAY && postSeen.get('framework:handshake') !== 4)))) {
          fail('forge_login', 'INVALID_POST_LOGIN_SEQUENCE', 'Unexpected post-list login query: ' + inner)
        }
        if (!payload.length || payload.length > post.maxBytes) {
          fail('forge_login', 'POST_LOGIN_LENGTH', 'Post-list login query is outside its bound: ' + inner)
        }
        const login = post.login
        const response = login(payload)
        if (!Buffer.isBuffer(response) || !response.length || response.length > post.maxReplyBytes) {
          throw new Error('Post-list login codec produced an invalid reply')
        }
        postSeen.set(inner, count + 1)
        reply(messageId, response, inner)
        report('forge_post_login', { channel: inner, bytes: payload.length })
        return
      }
      const addon = policy.channels.get(inner)
      if (!addon || typeof addon.login !== 'function' || negotiated.get(inner) !== addon.version) {
        fail('forge_login', 'UNKNOWN_LOGIN_CHANNEL', 'Unsupported mod login channel ' + inner)
      }
      const response = addon.login(payload)
      if (!Buffer.isBuffer(response)) throw new Error('Addon login handler must return a Buffer')
      reply(messageId, response, inner)
      return
    }
    const r = commandCodec || mobReplay || inventoryReplay || registryTypeReplay
      ? new SessionRegistryReader(payload) : new Reader(payload)
    const id = r.count(255)
    if (id === 5) {
      // Forge sets noResponse() for display-only metadata.
      mapUnique(r.list(p => [p.string(256), [p.string(256), p.string(256)]]))
      r.finish()
      return
    }
    if (id === 1) {
      if (listed) fail('forge_login', 'INVALID_FML_SEQUENCE', 'Repeated ModList')
      const remote = parseModList(r)
      for (const [name, version] of remote.channels) {
        const status = inventory.channels.get(name)
        if ((!status && !PLATFORM_CHANNELS.has(name)) || (status && status.version !== version)) {
          fail('forge_login', 'NEGOTIATION_INVENTORY_CHANGED', 'Status and negotiated channel differ: ' + name)
        }
      }
      for (const [name, early] of earlyLoginEntries(policy)) {
        if (remote.channels.get(name) !== early.version) {
          fail('forge_login', 'NEGOTIATION_INVENTORY_CHANGED', 'Early login channel missing from ModList: ' + name)
        }
        if (!earlySeen.has(name) || !earlyLoginCompleted(policy, name)) {
          fail('forge_login', 'INVALID_EARLY_LOGIN_SEQUENCE', 'ModList arrived before an expected early query: ' + name)
        }
      }
      for (const [name, post] of policy.postLogin ?? []) {
        if (remote.channels.get(name) !== post.version) {
          fail('forge_login', 'NEGOTIATION_INVENTORY_CHANGED', 'Post-list login channel missing from ModList: ' + name)
        }
      }
      if (farmer && remote.channels.get(farmerChannel) !== farmer.version) {
        fail('forge_login', 'NEGOTIATION_INVENTORY_CHANGED', 'PW2 ModList missing the audited Farmer’s Delight version')
      }
      if (craft && remote.channels.get(craftChannel) !== craft.version) {
        fail('forge_login', 'NEGOTIATION_INVENTORY_CHANGED', 'PW2 ModList missing the audited Crafting on a Stick version')
      }
      for (const name of startupReceivers) {
        if (remote.channels.get(name) !== policy.channels.get(name).version) {
          fail('forge_login', 'NEGOTIATION_INVENTORY_CHANGED', 'PW2 ModList missing the audited receiver version: ' + name)
        }
      }
      if (livePw2TierOrderDecoder && remote.channels.get(TIER_CHANNEL) !== TIER_VERSION) {
        fail('forge_login', 'NEGOTIATION_INVENTORY_CHANGED', 'PW2 ModList missing the audited Forge tier version')
      }
      expectedDatapackRegistries = remote.dataRegistries
      if (expectedDatapackRegistries.length) report('forge_datapack_requirements', { registryNames: [...expectedDatapackRegistries] })
      if (localDatapackBatch) {
        try { localDatapackBatch.assertNames(expectedDatapackRegistries) } catch (err) {
          fail('forge_login', 'UNSUPPORTED_DATAPACK_REGISTRY', err.message)
        }
        report('forge_datapack_declarations_validated', { count: expectedDatapackRegistries.length })
      } else {
        const unsupportedRegistries = expectedDatapackRegistries.filter(name => !policy.datapackRegistries?.has(name))
        if (unsupportedRegistries.length) fail('forge_login', 'UNSUPPORTED_DATAPACK_REGISTRY',
          'No local data-pack registry decoder for ' + unsupportedRegistries.join(', '))
      }
      for (const [name, version] of remote.channels) {
        const local = capabilityVersion(policy, name)
        if (local === version) negotiated.set(name, local)
      }
      expectedRegistries = new Set(remote.registries)
      if (commandCodec && !expectedRegistries.has(COMMANDS)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise its command argument registry')
      }
      if (liveMoaInstaller && !expectedRegistries.has(MOA)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise its moa registry')
      }
      if (liveVillagerProfessionInstaller && !expectedRegistries.has(PROFESSION)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise its villager profession registry')
      }
      if ((liveItemInstaller && !expectedRegistries.has(ITEMS)) || (livePotionInstaller && !expectedRegistries.has(POTIONS))) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise requested item or potion registry')
      }
      for (const name of mobReplay?.keys() ?? []) {
        if (!expectedRegistries.has(name)) fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + name)
      }
      for (const name of inventoryReplay?.keys() ?? []) {
        if (!expectedRegistries.has(name)) fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + name)
      }
      for (const name of liveSmallInstallers?.keys() ?? []) {
        if (!expectedRegistries.has(name)) fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + name)
      }
      if (liveTailCatalogs && (remote.registries.length !== PW2_NATIVE_CATALOG_PREFIX.length ||
          PW2_NATIVE_CATALOG_PREFIX.some(key => !expectedRegistries.has(key)))) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not have the exact original 28 registries')
      }
      if ((blockEntityReplay || liveBlockEntityInstaller) && !expectedRegistries.has(BLOCK_ENTITIES)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + BLOCK_ENTITIES)
      }
      if ((meleeTypeReplay || liveMeleeTypeInstaller) && !expectedRegistries.has(MELEE_TYPES)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + MELEE_TYPES)
      }
      if (augmentReplay && !expectedRegistries.has(AUGMENT_TYPES)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + AUGMENT_TYPES)
      }
      if (enforcementReplay && !expectedRegistries.has(TF_ENFORCEMENT)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + TF_ENFORCEMENT)
      }
      if (menuTypeReplay && !expectedRegistries.has(MENU_TYPES)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + MENU_TYPES)
      }
      if (aeKeyReplay && !expectedRegistries.has(AE_KEY_TYPES)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + AE_KEY_TYPES)
      }
      if (fluidReplay && !expectedRegistries.has(FLUIDS)) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + FLUIDS)
      }
      for (const name of nativeCatalogs?.keys() ?? []) {
        if (!expectedRegistries.has(name)) fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 ModList does not advertise ' + name)
      }
      listed = true
      if (canHandOffEntityTypes && client.socket && typeof client.socket === 'object' && !client.socket.destroyed) {
        entityLoginSocket = client.socket
      }
      report('forge_mod_list', { mods: remote.mods.length, channels: remote.channels.size,
        implementedChannels: negotiated.size, registries: remote.registries.length })
      // Do not claim unimplemented channels: a normal Forge server enforces its
      // own predicates for absent channels. No hashes are fabricated; the stock
      // Forge client also sends an empty registry-hash map.
      reply(messageId, Buffer.concat([integer(2), list(policy.mods, str), mapPairs([...negotiated]), integer(0)]))
      return
    }
    if (id === 6) {
      const rejected = r.list(p => [p.resource(), p.string(256)])
      r.finish()
      fail('forge_login', 'FORGE_REJECTED_CHANNELS', 'Forge rejected channels: ' + rejected.map(([name]) => name).join(', '))
    }
    if (!listed) fail('forge_login', 'INVALID_FML_SEQUENCE', 'Expected Forge ModList before handshake message.')
    if (id === 3) {
      const name = r.resource()
      if (stockQueue && PW2_NATIVE_CATALOG_PREFIX[messageId - 4] !== name) {
        fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected PW2 registry queue position')
      }
      const snapshot = r.bool() ? readSnapshot(r) : (r.finish(), null)
      if (!expectedRegistries.has(name) || receivedRegistries.has(name)) {
        fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected registry: ' + name)
      }
      // In the shorter lane do not accept absent/vanilla-only tail snapshots
      // through the generic registry validator.
      if (liveFluidCatalogs && !liveTailCatalogs && PW2_NATIVE_CATALOG_PREFIX.indexOf(name) >= 21) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'No live PW2 registry installer for ' + name)
      }
      if (liveTailCatalogs && PW2_NATIVE_CATALOG_PREFIX[receivedRegistries.size] !== name) {
        fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected registry order in the stock PW2 catalog sequence')
      }
      if (name === BLOCK_ENTITIES && !liveBlockEntityInstaller && liveMeleeTypeView && snapshot?.entries.size === 667 &&
          !snapshot.aliases.size && !snapshot.overrides.size && !snapshot.blocked.length) {
        // Evidence only: compare to a previously audited native rows digest.
        // This does not install the registry or acknowledge the frame.
        const { createHash } = require('node:crypto')
        const rows = [...snapshot.entries].map(([key, value]) => name + '\t' + value + '\t' + key)
        const names = [...snapshot.entries.keys()]
        if (names.every(key => !/\s/.test(key))) {
          const digest = values => createHash('sha256').update(values.sort().join('\n') + '\n', 'ascii').digest('hex')
          report('forge_block_entity_catalog_observed', {
            entries: names.length, frameSha256: createHash('sha256').update(payload).digest('hex'),
            rowsSha256: digest(rows), namesSha256: digest(names)
          })
        }
      }
      if (name === COMMANDS && snapshot && client.omniLoopbackDiagnostic) {
        report('forge_command_registry_inventory', {
          addonNames: [...snapshot.entries.keys()].filter(id => !id.startsWith('minecraft:') && !id.startsWith('brigadier:')).sort()
        })
      }
      if (name === 'minecraft:recipe_serializer' && snapshot && client.omniLoopbackDiagnostic) {
        report('forge_recipe_serializer_inventory', {
          addonNames: [...snapshot.entries.keys()].filter(id => !id.startsWith('minecraft:')).sort()
        })
      }
      if (name === COMMANDS && commandCodec) {
        if (!snapshot) fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 command registry requires a full snapshot')
        try {
          // Publish only after the original frame is completely parsed and
          // its full typed schema installed. Never ACK an unknown template.
          installedCommandSchema = commandCodec.install(snapshot)
          if (liveSessionCommands) report('forge_command_schema', { name, entries: installedCommandSchema.count })
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', 'PW2 command registry: ' + err.message)
        }
      } else if (liveMoaInstaller && name === MOA) {
        try { installedMobViews.set(name, liveMoaInstaller(snapshot)) } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (liveVillagerProfessionInstaller && name === PROFESSION) {
        try { installedMobViews.set(name, liveVillagerProfessionInstaller(snapshot)) } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (mobReplay && (name === MOA || name === PROFESSION)) {
        try {
          const install = mobReplay.get(name)
          if (!install) throw new Error('No independent native mob authority')
          installedMobViews.set(name, install(snapshot))
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if ((liveItemInstaller && name === ITEMS) || (livePotionInstaller && name === POTIONS)) {
        const prefix = name === ITEMS ? [COMMANDS, MOA, PROFESSION] : [COMMANDS, MOA, PROFESSION, ITEMS]
        if ([...receivedRegistries].join('\n') !== prefix.join('\n') || !installedCommandSchema ||
            !installedMobViews.has(MOA) || !installedMobViews.has(PROFESSION) || (name === POTIONS && !liveInventory.has(ITEMS))) {
          fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected order before the stock PW2 ' + name + ' registry')
        }
        try {
          const install = name === ITEMS ? liveItemInstaller : livePotionInstaller
          liveInventory.set(name, install(snapshot))
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (inventoryReplay && (name === ITEMS || name === POTIONS)) {
        try {
          const install = inventoryReplay.get(name)
          if (!install) throw new Error('No independent native inventory authority')
          installedInventoryViews.set(name, install(snapshot, installedInventoryViews.get(ITEMS)))
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (liveBlockEntityInstaller && name === BLOCK_ENTITIES) {
        const prefix = PW2_NATIVE_CATALOG_PREFIX.slice(0, 6)
        if (!liveMeleeTypeView || [...receivedRegistries].join('\n') !== prefix.join('\n')) {
          fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected order before the stock PW2 ' + name + ' registry')
        }
        try { liveBlockEntityView = liveBlockEntityInstaller(snapshot) } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (blockEntityReplay && name === BLOCK_ENTITIES) {
        try {
          installedBlockEntityView = blockEntityReplay(snapshot)
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (liveMeleeTypeInstaller && name === MELEE_TYPES) {
        const prefix = PW2_NATIVE_CATALOG_PREFIX.slice(0, 5)
        if ([...receivedRegistries].join('\n') !== prefix.join('\n') || !liveInventory.has(POTIONS)) {
          fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected order before the stock PW2 ' + name + ' registry')
        }
        try { liveMeleeTypeView = liveMeleeTypeInstaller(snapshot) } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (meleeTypeReplay && name === MELEE_TYPES) {
        try {
          installedMeleeTypeView = meleeTypeReplay(snapshot)
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (liveSmallInstallers?.has(name)) {
        const prefix = PW2_NATIVE_CATALOG_PREFIX.slice(0, PW2_NATIVE_CATALOG_PREFIX.indexOf(name))
        if (!liveBlockEntityView || [...receivedRegistries].join('\n') !== prefix.join('\n') ||
            [...liveSmallInstallers.keys()].some(key => prefix.includes(key) && !liveSmallViews.has(key))) {
          fail('forge_login', 'INVALID_FML_SEQUENCE', 'Unexpected order before the stock PW2 ' + name + ' registry')
        }
        try { liveSmallViews.set(name, liveSmallInstallers.get(name)(snapshot)) } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (augmentReplay && name === AUGMENT_TYPES) {
        try {
          installedAugmentTypeView = augmentReplay(snapshot)
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (enforcementReplay && name === TF_ENFORCEMENT) {
        try {
          installedEnforcementView = enforcementReplay(snapshot)
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (menuTypeReplay && name === MENU_TYPES) {
        try {
          installedMenuTypeView = menuTypeReplay(snapshot)
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (aeKeyReplay && name === AE_KEY_TYPES) {
        try {
          installedAeKeyView = aeKeyReplay(snapshot, installedInventoryViews?.get(ITEMS), fluidReplay)
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (fluidReplay && name === FLUIDS) {
        try {
          if (aeKeyReplay && !installedAeKeyView) throw new Error('Expected the verified AE key registry before fluids')
          installedFluidView = fluidReplay.install(snapshot)
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (nativeCatalogs?.has(name)) {
        try {
          const prefix = [...receivedRegistries]
          if (!installedAeKeyView || !installedFluidView ||
              prefix.length !== PW2_NATIVE_CATALOG_PREFIX.indexOf(name) ||
              prefix.some((entry, i) => entry !== PW2_NATIVE_CATALOG_PREFIX[i]) ||
              prefix.some(entry => PW2_DETACHED_CATALOGS.has(entry) && !installedNativeCatalogs.has(entry))) {
            throw new Error('Expected original verified PW2 registry order before ' + name)
          }
          installedNativeCatalogs.set(name, nativeCatalogs.get(name)(snapshot, installedInventoryViews?.get(ITEMS)))
        } catch (err) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', name + ': ' + err.message)
        }
      } else if (registryTypeReplay && (name === BLOCK_ENTITIES || name === MELEE_TYPES || name === AUGMENT_TYPES ||
          name === TF_ENFORCEMENT || name === MENU_TYPES || name === AE_KEY_TYPES || name === FLUIDS ||
          PW2_DETACHED_CATALOGS.has(name) || (hasNativeCatalogs && !PW2_NATIVE_CATALOG_PREFIX.includes(name)))) {
        // One typed proof cannot cover another registry even when a
        // snapshot is missing, empty, or lists a plausible vanilla subset.
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'No local registry decoder for ' + name)
      } else if (name === COMMANDS && snapshot && !policy.registries.has(name)) {
        if (snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
          fail('forge_login', 'UNSUPPORTED_REGISTRY', 'Command registry includes unsupported remappings.')
        }
        installCommandRegistryEntries(client, [...snapshot.entries].map(([key, value]) => ({ key, value })))
      } else if (policy.registries.has(name)) {
        policy.registries.get(name).install(snapshot, client)
      } else if (BASE_REGISTRIES.has(name)) {
        validateBaseRegistry(name, snapshot)
      } else if (snapshot) {
        fail('forge_login', 'UNSUPPORTED_REGISTRY', 'No local registry decoder for ' + name)
      }
      receivedRegistries.add(name)
      report('forge_registry', { name, entries: snapshot?.entries.size ?? 0 })
      ack(messageId)
      return
    }
    if (id === 4) {
      if (liveTailCatalogs && !liveSmallViews.has(ENTITY_TYPES)) {
        fail('forge_login', 'INVALID_FML_SEQUENCE', 'PW2 config arrived before the original 28 registry frames')
      }
      const name = r.string(1024)
      const document = r.bytes()
      r.finish()
      if (stockQueue) {
        if (receivedRegistries.size !== 28 || !installedNativeCatalogs?.has(ENTITY_TYPES)) {
          fail('forge_login', 'INVALID_FML_SEQUENCE', 'PW2 config arrived before the original registry witnesses')
        }
        stockQueue.checkConfig(messageId, name, payload)
      }
      if (syncedConfig.has(name)) fail('forge_login', 'INVALID_FML_SEQUENCE', 'Repeated config: ' + name)
      if (name === 'forge-server.toml') {
        parseForgeServerConfig(document)
      } else if (!stockQueue) {
        const handler = policy.configurationFiles.get(name)
        if (!handler && !livePassive) fail('forge_login', 'UNSUPPORTED_FORGE_CONFIGURATION', 'No local parser for ' + name)
        const view = handler ? handler.load(document) : require('./addons/pw2-passive-config').readStockDocument(name, document)
        if (liveServerConfigurationViews) {
          if (!view || !Object.isFrozen(view)) throw new Error('Expected a typed immutable PW2 config view')
          liveServerConfigurationViews.set(name, view)
        }
      }
      syncedConfig.add(name) // Only duplicate detection uses this state.
      report('forge_configuration', { name })
      ack(messageId)
      return
    }
    fail('forge_login', 'UNKNOWN_FML_MESSAGE', 'Unexpected FML3 discriminator ' + id)
  }))

  // minecraft-protocol decodes registration payloads to name arrays first. We
  // track them as remote notices; a remote registration never enables a handler.
  for (const operation of ['register', 'unregister']) {
    client.on('minecraft:' + operation, guarded('forge_play', names => {
      if (!Array.isArray(names) || names.some(name => !RESOURCE.test(name))) throw new Error('Invalid channel registration')
      for (const name of names) {
        if (operation === 'register') remoteRegisteredChannels.add(name)
        else remoteRegisteredChannels.delete(name)
      }
    }))
  }
  client.on('custom_payload', guarded('forge_play', packet => {
    if (stockQueue || enforcementReplay || menuTypeReplay || aeKeyReplay || fluidReplay || hasNativeCatalogs) {
      requireSocketFreeTypeReplay()
      fail('forge_play', 'UNSUPPORTED_PLAY_CHANNEL', 'PW2 catalog proofs do not permit PLAY handlers')
    }
    if (farmer && packet.channel === farmerChannel) {
      fail('forge_play', 'INVALID_PW2_FARMERS_DIRECTION', 'Farmer’s Delight has no clientbound PLAY messages')
    }
    if (craft && packet.channel === craftChannel) {
      fail('forge_play', 'INVALID_PW2_CRAFT_DIRECTION', 'Crafting on a Stick has no clientbound PLAY messages')
    }
    if (packet.channel === 'minecraft:register' || packet.channel === 'minecraft:unregister') return
    if (isLoginOnlyChannel(packet.channel)) {
      fail('forge_play', 'UNSUPPORTED_PLAY_CHANNEL', 'Login-only channel in PLAY: ' + packet.channel)
    }
    if (packet.channel === 'minecraft:brand') {
      const reader = new Reader(packet.data)
      reader.string(1024)
      reader.finish()
      return
    }
    if (packet.channel === TIER_CHANNEL && negotiated.has(TIER_CHANNEL)) {
      if (livePw2TierOrderDecoder && (!batchInstalled || liveTiersClosed || client.state !== 'play')) {
        fail('forge_play', 'INVALID_TIER_PHASE', 'No accepted PW2 PLAY login for the live tier update')
      }
      tierOrder = (livePw2TierOrderDecoder ?? localTierOrderDecoder ?? decodeTierOrder)(packet.data)
      report('forge_tiers_synced', { tiers: tierOrder.length })
      return
    }
    // Named raw channels in the exact loopback client do not become
    // negotiated SimpleChannels. Each observer must decode its actual frames.
    const raw = localPlayObservers?.get(packet.channel)
    if (raw) {
      raw(packet.data, client, report)
      return
    }
    const handler = policy.channels.get(packet.channel)
    if (!handler || negotiated.get(packet.channel) !== handler.version) {
      fail('forge_play', 'UNSUPPORTED_PLAY_CHANNEL', 'No negotiated handler for ' + packet.channel)
    }
    const receiveOnly = startupReceivers.includes(packet.channel)
    if (receiveOnly && (!batchInstalled || client.state !== 'play')) {
      fail('forge_play', 'INVALID_PW2_RECEIVER_PHASE', 'No validated PW2 PLAY level for ' + packet.channel)
    }
    const response = handler.play(packet.data, client, report)
    if (response !== undefined) {
      if (receiveOnly) throw new Error('PW2 receive-only channel must not write: ' + packet.channel)
      if (!Buffer.isBuffer(response)) throw new Error('Addon play handler must return a Buffer or undefined')
      client.write('custom_payload', { channel: packet.channel, data: response })
    }
  }))

  return {
    canSendPw2FarmersDelight () {
      return Boolean(farmer && !failed && batchInstalled && client.state === 'play' && negotiated.get(farmerChannel) === farmer.version)
    },
    canSendPw2CraftingOnAStick () {
      return Boolean(craft && !failed && batchInstalled && client.state === 'play' && negotiated.get(craftChannel) === craft.version)
    },
    getLiveServerConfiguration (name) { return liveServerConfigurationViews?.get(name) },
    clearLiveServerConfigurations () { liveServerConfigurationViews?.clear() },
    getLiveTierOrder () { return livePw2TierOrderDecoder ? tierOrder : undefined },
    closeLiveTierOrder,
    consumeLiveCommandTree (bytes) {
      if (!liveSessionCommands || !batchInstalled || failed || !installedCommandSchema) {
        fail('forge_play', 'INVALID_PW2_COMMAND_TREE', 'No verified PW2 PLAY state and command schema')
      }
      let graph
      try {
        graph = installedCommandSchema.decodeTree(bytes)
        if (!installedCommandSchema.encodeTree(graph).equals(bytes)) throw new Error('Noncanonical PW2 command tree')
      } catch (err) { fail('forge_play', 'INVALID_PW2_COMMAND_TREE', err.message) }
      liveCommandTreeVerified = true
      // The headless client does not issue commands. Keep only the summary,
      // not the graph or raw bytes, after validating the original packet.
      return { nodes: graph.nodes.length }
    },
    validateSessionComplete () {
      if (liveSessionCommands && !liveCommandTreeVerified) {
        fail('forge_play', 'MISSING_PW2_COMMAND_TREE', 'The verified stock PW2 command tree did not arrive.')
      }
      if (negotiated.has(TIER_CHANNEL) && !tierOrder) {
        fail('forge_play', 'MISSING_TIER_SYNC', 'The negotiated stock Forge tier order did not arrive.')
      }
    },
    validatePlayStart (packet) {
      if (!listed) fail('forge_login', 'INVALID_FML_SEQUENCE', 'No Forge ModList before play.')
      const missing = [...expectedRegistries].filter(name => !receivedRegistries.has(name))
      if (missing.length) fail('forge_login', 'INVALID_FML_SEQUENCE', 'Missing registry snapshots: ' + missing.join(', '))
      if (liveServerConfigurationViews && liveServerConfigurationViews.size !== (livePassive ? 35 : policy.configurationFiles.size)) {
        fail('forge_login', 'INVALID_FML_SEQUENCE', 'Missing typed PW2 server config snapshots')
      }
      if (stockQueue || enforcementReplay || menuTypeReplay || aeKeyReplay || fluidReplay || hasNativeCatalogs) {
        requireSocketFreeTypeReplay()
        fail('forge_play', 'UNSUPPORTED_PLAY_CHANNEL', 'PW2 catalog proofs do not permit PLAY entry')
      }
      for (const [name, post] of policy.postLogin ?? []) {
        if (postSeen.get(name) !== post.messages) {
          fail('forge_login', 'INVALID_POST_LOGIN_SEQUENCE', 'Missing post-list login messages: ' + name)
        }
      }
      if (localDatapackBatch) {
        if (failed || batchInstalled) fail('forge_play', 'INVALID_DATAPACK_REGISTRY', 'Closed or repeated PW2 batch')
        try {
          // The caller supplies the exact native NBT field, NOT a re-encoding
          // of the JavaScript packet. Never accept a parsed-only shortcut.
          installedDatapackRegistries = localDatapackBatch.decode(packet?.dimensionCodec, expectedDatapackRegistries)
        } catch (err) {
          failed = true
          fail('forge_play', 'INVALID_DATAPACK_REGISTRY', err.message)
        }
        batchInstalled = true
        if (entityLoginSocket && client.socket === entityLoginSocket && !entityOwnerClosed && client.state === 'play') entityPlayReady = true
        for (const [name, records] of installedDatapackRegistries) report('forge_datapack_registry', { name, entries: records.byId.size })
        return
      }
      const datapack = new Map()
      for (const name of expectedDatapackRegistries) {
        try {
          const decoded = policy.datapackRegistries.get(name).decode(packet?.dimensionCodec)
          if (!(decoded?.byId instanceof Map) || !(decoded?.byName instanceof Map) || decoded.byId.size !== decoded.byName.size) {
            throw new Error('decoder did not return consistent registry indices')
          }
          datapack.set(name, decoded)
        } catch (err) {
          fail('forge_play', 'INVALID_DATAPACK_REGISTRY', name + ': ' + err.message)
        }
      }
      installedDatapackRegistries = datapack
      for (const [name, records] of installedDatapackRegistries) report('forge_datapack_registry', { name, entries: records.byId.size })
    },
    getDatapackRegistry (name) {
      return installedDatapackRegistries.get(name)
    },
    getLocalInventoryRegistry (name) {
      return installedInventoryViews?.get(name)
    },
    getLiveInventoryRegistry (name) {
      return liveInventory?.get(name)
    },
    getLiveSmallRegistry (name) {
      return name === MENU_TYPES || fluidCatalogNames.includes(name) || tailCatalogNames.includes(name) ? undefined : liveSmallViews?.get(name)
    },
    getLiveCatalogRegistry (name) {
      return fluidCatalogNames.includes(name) || tailCatalogNames.includes(name) ? liveSmallViews?.get(name) : undefined
    },
    takePw2PlayEntityOwner (expectedSocket) {
      if (!entityPlayReady || entityOwnerClosed || failed || client.state !== 'play' || entityOwnerTaken ||
          expectedSocket !== entityLoginSocket || client.socket !== entityLoginSocket || entityLoginSocket.destroyed) {
        fail('forge_play', 'INVALID_PW2_ENTITY_OWNER', 'No unused compact entity authority for this validated PLAY connection')
      }
      const session = Object.freeze({})
      const { bindPw2CompactWorldEntityTypes } = require('./pw2-live-world-entities-authority')
      const entityTypes = bindPw2CompactWorldEntityTypes(session, liveSmallViews.get(ENTITY_TYPES))
      entityOwnerTaken = true
      return Object.freeze({ session, entityTypes })
    },
    getLiveMenuRegistry () {
      return liveSmallViews?.get(MENU_TYPES)
    },
    getLiveBlockEntityRegistry () {
      return liveBlockEntityView
    },
    getLocalBlockEntityRegistry () {
      return installedBlockEntityView
    },
    getLocalEnforcementRegistry () {
      return installedEnforcementView
    },
    getLocalMenuRegistry () {
      return installedMenuTypeView
    },
    getLocalAeKeyRegistry () {
      return installedAeKeyView
    },
    getLocalFluidRegistry () {
      return installedFluidView
    },
    getLocalAetherAdvancementSoundRegistry () {
      return installedNativeCatalogs?.get(AETHER_ADVANCEMENT_SOUNDS)
    },
    getLocalRecipeSerializerRegistry () {
      return installedNativeCatalogs?.get(RECIPE_SERIALIZERS)
    },
    getLocalSoundEventRegistry () {
      return installedNativeCatalogs?.get(SOUND_EVENTS)
    },
    getLocalParticleTypeRegistry () {
      return installedNativeCatalogs?.get(PARTICLE_TYPES)
    },
    getLocalTinyBirdVariantRegistry () {
      return installedNativeCatalogs?.get(TINY_BIRD_VARIANTS)
    },
    getLocalPaintingVariantRegistry () {
      return installedNativeCatalogs?.get(PAINTING_VARIANTS)
    },
    getLocalFluidTypeRegistry () {
      return installedNativeCatalogs?.get(FLUID_TYPES)
    },
    getLocalBlockCatalogRegistry () {
      return installedNativeCatalogs?.get(BLOCK_CATALOG)
    },
    getLocalEntityDataSerializerRegistry () {
      return installedNativeCatalogs?.get(ENTITY_DATA_SERIALIZERS)
    },
    getLocalMobEffectRegistry () {
      return installedNativeCatalogs?.get(MOB_EFFECTS)
    },
    getLocalThrowableTypeRegistry () {
      return installedNativeCatalogs?.get(THROWABLE_TYPES)
    },
    getLocalDwarfRabbitVariantRegistry () {
      return installedNativeCatalogs?.get(DWARF_RABBIT_VARIANTS)
    },
    getLocalEnchantmentRegistry () {
      return installedNativeCatalogs?.get(ENCHANTMENTS)
    },
    getLocalEntityTypeRegistry () {
      return installedNativeCatalogs?.get(ENTITY_TYPES)
    },
    getLocalAugmentRegistry () {
      return installedAugmentTypeView
    },
    getLocalMeleeTypeRegistry () {
      return installedMeleeTypeView
    },
    getLiveMeleeTypeRegistry () {
      return liveMeleeTypeView
    },
    getLocalMobRegistry (name) {
      return installedMobViews?.get(name)
    },
    getLocalCommandSchema () {
      return installedCommandSchema
    }
  }
}

module.exports = { attachFml3, parseModList, readSnapshot }
