'use strict'

// Stock PW2 9.3.0 PLAY login/reload snapshots. Decode only: no serverbound
// messages, registry changes, world actions, client effects or live objects.
const { Reader, RESOURCE } = require('../codecs')
const { readField } = require('./pw2-passive-wire')
const { readForgeIngredient } = require('./create-recipes')

const int = r => r.take(4).readInt32BE()
const number = r => readField(r, 'f')
function invalid (what) { throw new Error('Invalid PW2 sync ' + what) }

function rows (r, limit, read) {
  const count = int(r)
  if (count < 0 || count > limit || count > r.remainingRows) invalid('count')
  r.remainingRows -= count
  for (let i = 0; i < count; i++) read()
  return count
}

function ingredient (r) {
  const { size } = readForgeIngredient(r.buffer, r.pos)
  r.take(size)
}

// BlockFactorysBossesModVariables, PlayerVariablesCap. The NBT writers
// always supply the exact keys, but CompoundTag does not guarantee order.
function boss (r, id) {
  const kind = id === 6 ? 'player' : ['map', 'world'][int(r)]
  if (!kind || r.byte() !== 10 || r.take(2).readUInt16BE()) invalid('boss NBT')
  const fields = kind === 'player' ? { random: 6, boss_no_hit: 1 } : kind === 'map' ? { debugX: 6, debugY: 6, debugZ: 6 } : {}
  const values = {}
  for (let i = 0; i < Object.keys(fields).length; i++) {
    const tag = r.byte()
    const name = r.take(r.take(2).readUInt16BE()).toString('latin1')
    if (!Object.hasOwn(fields, name) || fields[name] !== tag || Object.hasOwn(values, name)) invalid('boss tag')
    values[name] = tag === 1 ? r.bool() : readField(r, 'd')
  }
  if (r.byte() !== 0) invalid('boss terminator')
  return { id, type: 'boss-' + kind, ...values }
}

// SyncGunModifiersPacket: count and validate the passive data tables only.
// The two boolean selectors form a tagged union; stock never sets both.
function database (r) {
  const count = rows(r, 4096, () => {
    r.bool()
    rows(r, 512, () => {
      rows(r, 256, () => { if (!r.string(512)) invalid('empty property') })
      number(r); number(r)
    })
    ingredient(r)
    const left = r.bool()
    const right = r.bool()
    if (left && right) invalid('table selector')
    if (left || right) {
      if (!/^[a-zA-Z0-9_]+$/.test(r.string(128))) invalid('table name')
    } else r.resource()
    int(r); int(r); number(r); r.bool(); r.bool(); number(r); number(r)
  })
  return { type: 'gundb-table', id: 0, count }
}

function properties (r) {
  const seen = new Set()
  return rows(r, 256, () => {
    const key = r.string(128)
    if (!key || seen.has(key)) invalid('vehicle property')
    seen.add(key)
    number(r)
  })
}

const slots = new Set(['inventory', 'boiler', 'upgrade', 'weapon', 'booster', 'banner', 'dye', 'ingredient'])
const sized = new Set(['weapon', 'booster', 'banner', 'dye', 'ingredient'])
function inventory (r) {
  const count = rows(r, 1024, () => {
    const kind = r.string(32)
    if (!slots.has(kind)) invalid('vehicle inventory slot')
    int(r); int(r); int(r) // index, x, y
    if (kind === 'ingredient') ingredient(r)
    if (sized.has(kind)) int(r)
  })
  rows(r, 1024, () => { int(r); int(r); int(r); int(r) }) // screen rectangles
  return count
}

function floats (r, count) {
  for (let i = 0; i < count; i++) number(r)
}

// VehicleData(FriendlyByteBuf), not JSON. Preserve only census information
// for the headless client, never the models, matrices or source buffers.
function aircraft (r, id) {
  const names = new Set()
  let stats = 0
  let slots = 0
  const count = rows(r, 1024, () => {
    const key = r.resource()
    if (names.has(key)) invalid('duplicate vehicle row')
    names.add(key)
    stats += properties(r)
    if (id === 6) return
    slots += inventory(r)
    rows(r, 1024, () => {
      int(r)
      const kinds = new Set()
      rows(r, 3, () => {
        const ordinal = int(r)
        if (ordinal < 0 || ordinal > 2 || kinds.has(ordinal)) invalid('model group')
        kinds.add(ordinal)
        rows(r, 1024, () => { floats(r, 16); r.bool() })
      })
    })
    rows(r, 1024, () => rows(r, 1024, () => floats(r, 6))) // seats and positions
    rows(r, 1024, () => floats(r, 5)) // bounding boxes
    rows(r, 1024, () => { floats(r, 6); int(r) }) // trails
  })
  return { type: id === 6 ? 'vehicle-upgrades' : 'vehicle-data', id, count, stats, slots }
}

// Puzzles API 8.1.7: S2CSyncItemContainerProvider sends an immutable
// ResourceLocation -> Gson element map. Only stock passive provider shapes
// are consumed. Never interpret the NBT key as a filesystem path or execute it.
const providerKinds = new Set(['block_entity', 'block_entity_view', 'item', 'inmis', 'bundle', 'map', 'ender_chest']
  .map(name => 'easyshulkerboxes:' + name))
const location = value => typeof value === 'string' && value.length <= 512 && RESOURCE.test(value)

function provider (r) {
  const text = r.string(3 * 262144)
  if (text.length > 262144) invalid('provider length')
  let entry
  try { entry = JSON.parse(text) } catch { invalid('provider JSON') }
  if (entry === null || !providerKinds.has(entry.type)) invalid('provider type')
  for (const [key, value] of Object.entries(entry)) {
    switch (key) {
      case 'type': break
      case 'block_entity_type':
        if (!location(value)) invalid('provider resource')
        break
      case 'inventory_width': case 'inventory_height': case 'capacity':
        if (!Number.isInteger(value) || value < 1 || value > 0x7fffffff) invalid('provider size')
        break
      case 'any_game_mode': case 'filter_container_items':
        if (typeof value !== 'boolean') invalid('provider flag')
        break
      case 'nbt_key': case 'background_color':
        if (typeof value !== 'string' || !value.length || value.length > 512) invalid('provider label')
        break
      case 'disallowed_items':
        if (!Array.isArray(value) || value.length > 1024 || !value.every(location)) invalid('provider list')
        Object.freeze(value)
        break
      default: invalid('provider field')
    }
  }
  return Object.freeze(entry)
}

function itemStack (r) {
  const stack = readField(r, 'I')
  if (!stack) return null
  if (stack.data) Object.freeze(stack.data)
  return Object.freeze(stack)
}

function puzzles (r, id) {
  if (id === 5) {
    const count = r.count(2048)
    const providers = Object.create(null)
    for (let i = 0; i < count; i++) {
      const key = r.resource()
      if (Object.hasOwn(providers, key)) invalid('duplicate provider')
      providers[key] = provider(r)
    }
    return { type: 'item-container-providers', id, count, providers: Object.freeze(providers) }
  }
  const stateId = readField(r, 'v')
  if (id === 1) {
    const items = Object.freeze(r.list(itemStack, 1024))
    return { type: 'ender-chest-content', id, stateId, items, carriedItem: itemStack(r) }
  }
  return { type: 'ender-chest-slot', id, stateId, slot: readField(r, 'h'), item: itemStack(r) }
}

// Forge ConfigSyncPayload.read: two flags, one long and four fixed arrays
// of WatchTier.values().length (3) longs. Decimal text avoids losing signed
// 64-bit precision while keeping the last-value projection JSON-safe.
function watches (r) {
  const long = () => readField(r, 'q').toString()
  const tiers = () => Object.freeze([long(), long(), long()])
  return { type: 'watch-config', id: 1, dayNightCycleAllowed: r.bool(), useLongTimeDelta: r.bool(),
    longTimeDelta: long(), durability: tiers(), charges: tiers(), cooldownMinutes: tiers(), timeAdvancementTicks: tiers() }
}

// KleeSlabs 15.0.12 LoginSyncHandler sends up to 20 entries per
// registry part. Resolve converter names as inert identifiers, never classes.
const converters = new Set(['EnchantedVertical', 'Horizontal', 'NemosVertical', 'QuarkVertical', 'Smart', 'Vertical']
  .map(name => 'net.blay09.mods.kleeslabs.converter.' + name + 'SlabConverter'))
function slabs (r) {
  const first = r.bool()
  const count = readField(r, 'h')
  if (count < 1 || count > 20) invalid('slab batch')
  const entries = []
  for (let i = 0; i < count; i++) {
    const converter = r.string(128)
    if (!converters.has(converter)) invalid('slab converter')
    entries.push(Object.freeze({ converter, single: r.resource(), double: r.resource() }))
  }
  return { type: 'slab-registry-part', id: 0, first, count, entries: Object.freeze(entries) }
}

// Underlay 1.0.5: snapshots are a fixed i32 count + (BlockPos, NBT)
// pairs. Validate every row but retain only census data, never the world.
function overlayTag (r) {
  const tag = readField(r, 'n')
  if (!tag) invalid('overlay compound')
  return tag.bytes
}
function underlay (r, id) {
  if (id) {
    const pos = Object.freeze(readField(r, 'p'))
    if (id === 2) return { type: 'overlay-remove', id, pos }
    return { type: 'overlay-add', id, pos, tagBytes: overlayTag(r) }
  }
  const seen = new Set()
  let tagBytes = 0
  const count = rows(r, 32768, () => {
    const pos = readField(r, 'q')
    if (seen.has(pos)) invalid('duplicate overlay')
    seen.add(pos)
    tagBytes += overlayTag(r)
  })
  return { type: 'overlay-sync', id, count, tagBytes }
}

// PuzzlesLib v8.1.36 RecordSerializer: int fields are VarInts;
// ClientboundAddEntityPacket is vanilla protocol 763, not fml:play.
// Only interpret the additional data selected by this boot's entity table.
function puzzlesLib (r, id, entities) {
  if (id < 2) {
    const key = r.resource()
    const holder = readField(r, 'v')
    const tag = readField(r, 'n')
    if (!tag) invalid('capability tag')
    return { type: id ? 'player-capability' : 'entity-capability', id, key, holder, tagBytes: tag.bytes }
  }
  if (!require('../pw2-live-fluid-catalogs').isPw2CompactEntityCatalog(entities)) invalid('entity registry')
  readField(r, 'v') // ephemeral entity id
  r.take(16) // no UUID retention
  const typeId = readField(r, 'e')
  const key = entities.getById(typeId)?.name
  if (!key || entities.getByName(key)?.id !== typeId) invalid('unknown entity')
  for (let i = 0; i < 3; i++) readField(r, 'd')
  r.take(3) // rotations
  readField(r, 'v') // entity data
  for (let i = 0; i < 3; i++) {
    if (Math.abs(readField(r, 'h')) > 31200) invalid('entity speed')
  }
  const extra = new Reader(r.bytes(1024))
  // Mutant Monsters 8.0.8 is the pack's only AdditionalAddEntityData user.
  if (key === 'mutantmonsters:throwable_block') {
    readField(extra, 'e')
    const owner = extra.string(512)
    if (owner && !entities.getByName(owner)) invalid('unknown owner type')
  } else if (key === 'mutantmonsters:mutant_zombie' || key === 'mutantmonsters:mutant_enderman') {
    int(extra); int(extra) // AnimatedEntity uses fixed ints before the subclass payload
    const zombie = key === 'mutantmonsters:mutant_zombie'
    for (let i = 0; i < (zombie ? 4 : 2); i++) readField(extra, 'v')
    if (!zombie) {
      for (let i = 0; i < 2; i++) {
        if (extra.count(4) !== 4) invalid('entity extra array')
        for (let j = 0; j < 4; j++) readField(extra, 'v')
      }
    }
  } else invalid('unsupported PuzzlesLib entity')
  extra.finish()
  return { type: 'additional-entity-data', id, key, typeId, extraBytes: extra.pos }
}

// Placebo 8.6.3 cosmetic broadcasts include a UUID, unlike the C2S request.
// Registry payloads are observed structurally, not installed as codecs.
function placebo (r, id) {
  if (id === 1) {
    const cosmetic = ['trails', 'wings'][r.byte()]
    if (!cosmetic || !r.bool()) invalid('cosmetic notification')
    r.take(16)
    return { type: 'placebo-cosmetic', id, cosmetic }
  }
  const path = r.string(150)
  if (!path || path.length > 50 || /[\0-\x1f]/.test(path)) invalid('reload path')
  if (id !== 3) return { type: id === 2 ? 'placebo-start' : 'placebo-end', id, path }
  const key = r.resource()
  const tag = readField(r, 'n')
  if (!tag) invalid('reload tag')
  return { type: 'placebo-content', id, path, key, tagBytes: tag.bytes }
}

function readLoginMod (channel, frame, entities) {
  if (channel === 'balm:network') {
    const config = require('./waystones-balm').decodeWaystonesBalmConfig(frame)
    return { event: Object.freeze({ type: 'waystones-balm-config', id: 0, config }) }
  }
  const r = new Reader(frame)
  r.remainingRows = 32768
  const id = r.byte()
  let event
  if (channel === 'block_factorys_bosses:main' && (id === 6 || id === 7)) event = boss(r, id)
  else if (channel === 'gundb:main' && id === 0) event = database(r)
  else if (channel === 'ic_air:main' && (id === 6 || id === 7)) event = aircraft(r, id)
  else if (channel === 'puzzlesapi:iteminteractions' && [1, 2, 5].includes(id)) event = puzzles(r, id)
  else if (channel === 'ender_pack:ender_pack' && id === 1) event = { type: 'ender-pack-config', id, extraSlotOnly: r.bool() }
  else if (channel === 'overclocked_watches:messages' && id === 1) event = watches(r)
  else if (channel === 'kleeslabs:network' && id === 0) event = slabs(r)
  else if (channel === 'underlay:main' && id <= 2) event = underlay(r, id)
  else if (channel === 'puzzleslib:1' && id <= 2) event = puzzlesLib(r, id, entities)
  else if (channel === 'placebo:placebo' && id >= 1 && id <= 4) event = placebo(r, id)
  else invalid('channel or discriminator')
  r.finish()
  return { event: Object.freeze(event) }
}

module.exports = { readLoginMod }
