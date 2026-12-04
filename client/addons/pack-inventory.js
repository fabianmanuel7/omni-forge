'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const REGISTRY = 'minecraft:item'
const PLAYER_MENU_SLOTS = 46
const MAX_MENU_SLOTS = 512
const MAX_STATE_ID = 0x7fff
const MAX_REGISTRY_ITEMS = 50000
const MAX_ALIAS_HOPS = 64
// Verified owner selections from the exact Forge pack snapshot. A numeric
// item observer retains the owner, not a simulation of its Java behavior.
const PACK_OVERRIDE_OWNERS = new Map([
  ['minecraft:hanging_roots', 'immersive_weathering'],
  ['minecraft:pumpkin_pie', 'create_central_kitchen'],
  ['minecraft:shulker_shell', 'supplementaries']
])

const validName = name => typeof name === 'string' && name.length <= 512 && RESOURCE.test(name)
const validId = id => Number.isSafeInteger(id) && id >= 0 && id <= 0x7fffffff

function createItemIndex (snapshot) {
  if (!(snapshot?.entries instanceof Map) || !(snapshot.aliases instanceof Map) ||
      !(snapshot.overrides instanceof Map) || !Array.isArray(snapshot.blocked) ||
      snapshot.aliases.size > MAX_REGISTRY_ITEMS || snapshot.overrides.size > MAX_REGISTRY_ITEMS ||
      snapshot.blocked.length > MAX_REGISTRY_ITEMS ||
      snapshot.entries.size < 1 || snapshot.entries.size > MAX_REGISTRY_ITEMS) {
    throw new Error('Unsupported Forge item snapshot')
  }

  const ids = new Map()
  const identifiers = new Map()
  for (const [name, id] of snapshot.entries) {
    if (!validName(name) || !validId(id) || ids.has(id)) {
      throw new Error('Invalid Forge item registry entry')
    }
    ids.set(id, name)
    identifiers.set(name, id)
  }
  if (!identifiers.has('minecraft:air')) throw new Error('Missing Forge item registry default')
  const aliases = new Map()
  for (const [source, target] of snapshot.aliases) {
    if (!validName(source) || !validName(target) || source === target) throw new Error('Invalid Forge item alias')
    aliases.set(source, target)
  }
  function resolveIdentifier (name) {
    // ForgeRegistry.getRaw gives canonical names precedence over aliases.
    const seen = new Set()
    while (name !== undefined) {
      if (identifiers.has(name)) return identifiers.get(name)
      if (seen.has(name) || seen.size === MAX_ALIAS_HOPS) throw new Error('Cyclic or oversized Forge item aliases')
      seen.add(name)
      name = aliases.get(name)
    }
    return undefined
  }
  for (const [source, target] of aliases) {
    if (resolveIdentifier(source) === undefined || resolveIdentifier(target) === undefined) {
      throw new Error('Unmapped Forge item alias target')
    }
  }
  const overrides = new Map()
  for (const [item, owner] of snapshot.overrides) {
    if (!identifiers.has(item) || !PACK_OVERRIDE_OWNERS.has(item) || PACK_OVERRIDE_OWNERS.get(item) !== owner) {
      throw new Error('Unsupported Forge item override owner: ' + item)
    }
    overrides.set(item, owner)
  }
  const blocked = new Set()
  for (const id of snapshot.blocked) {
    // Reservations with a simultaneously registered ID can represent a
    // Forge dummy/remapping. This observer does not invent dummy item types.
    if (!validId(id) || ids.has(id) || blocked.has(id)) throw new Error('Invalid blocked Forge item id')
    blocked.add(id)
  }
  return { ids, identifiers, aliases, overrides, blocked, resolveIdentifier }
}

// A ClientboundContainerSetSlotPacket for window -2 addresses Inventory,
// not InventoryMenu. Direct indexes span items, armor (feet first), offhand.
function directPlayerSlot (index) {
  if (index < 0 || index > 40) throw new Error('Invalid direct player inventory slot')
  if (index < 9) return index + 36
  if (index < 36) return index
  if (index < 40) return 44 - index
  return 45
}

function decodeInventoryPacket (name, body, ids, overrides) {
  const r = new Reader(body)
  const isFull = name === 'window_items'
  if (!isFull && name !== 'set_slot') throw new Error('Unsupported inventory packet')
  const wireId = r.byte()
  const windowId = isFull || wireId < 128 ? wireId : wireId - 256
  // ServerPlayer cycles generated container IDs from 1 through 100.
  if (windowId < -2 || windowId > 100) throw new Error('Unsupported inventory window ID')
  const stateId = r.count(MAX_STATE_ID)

  function readStack () {
    const { value, size } = readForgeSlot(r.buffer, r.pos)
    r.take(size)
    if (value === null) return null
    const item = ids.get(value.itemId)
    if (item === undefined) throw new Error('Unknown item in Forge inventory: ' + value.itemId)
    if (item === 'minecraft:air') throw new Error('Present air item in Forge inventory')
    // readForgeSlot verified the bounded NBT framing; only metadata is retained.
    const metadata = { id: value.itemId, item, count: value.count, nbtBytes: value.nbt?.length ?? 0 }
    if (overrides?.has(item)) metadata.overrideOwner = overrides.get(item)
    return Object.freeze(metadata)
  }

  let value
  if (isFull) {
    const count = r.count(MAX_MENU_SLOTS)
    if (windowId === 0 && count !== PLAYER_MENU_SLOTS) throw new Error('Unexpected player inventory size')
    const slots = Array.from({ length: count }, readStack)
    value = { windowId, stateId, slots, carried: readStack() }
  } else {
    const slot = r.take(2).readInt16BE()
    let playerSlot
    if (windowId === -2) playerSlot = directPlayerSlot(slot)
    else if (windowId === -1) {
      if (slot !== -1) throw new Error('Invalid carried inventory slot')
    } else if (windowId === 0) {
      if (slot < 0 || slot >= PLAYER_MENU_SLOTS) throw new Error('Invalid player inventory slot')
      playerSlot = slot
    } else if (slot < 0 || slot >= MAX_MENU_SLOTS) {
      throw new Error('Unsupported container inventory slot')
    }
    value = { windowId, stateId, slot, playerSlot, stack: readStack() }
  }
  r.finish()
  return value
}

function createPackInventoryObserver ({ report = () => {} } = {}) {
  let installed = false
  let mapped = 0
  let aliasesCount = 0
  let overridesCount = 0
  let blockedCount = 0
  let slots = Array(PLAYER_MENU_SLOTS).fill(undefined)
  let playerStateId
  let carried
  let updates = 0
  let fullUpdates = 0
  let playerUpdates = 0
  let otherContainerUpdates = 0
  let selectedHotbar

  function install (snapshot, client) {
    if (installed || client.version !== '1.20.1') throw new Error('Unsupported Forge inventory client')
    const { ids, identifiers, aliases, overrides, blocked, resolveIdentifier } = createItemIndex(snapshot)
    // NMP's generic NBT reader does not impose these slot-specific bounds.
    // Install raw body only for these two packet shapes, before entering play.
    const major = '1.20'
    const existing = client.customPackets?.[major] ?? {}
    const oldTypes = existing.play?.toClient?.types ?? {}
    if (oldTypes.packet_set_slot || oldTypes.packet_window_items) throw new Error('Conflicting Forge inventory reader')
    const raw = ['container', [{ name: 'body', type: 'restBuffer' }]]
    client.customPackets = {
      ...client.customPackets, [major]: {
        ...existing, play: { ...existing.play, toClient: { ...existing.play?.toClient,
          types: { ...oldTypes, packet_set_slot: raw, packet_window_items: raw }
        } }
      }
    }
    installed = true
    mapped = ids.size
    aliasesCount = aliases.size
    overridesCount = overrides.size
    blockedCount = blocked.size
    const guarded = fn => packet => {
      try { fn(packet) } catch (error) { client.emit('error', error) }
    }
    for (const name of ['set_slot', 'window_items']) {
      client.on(name, guarded(({ body }) => {
        const decoded = decodeInventoryPacket(name, body, ids, overrides)
        const { windowId, stateId } = decoded
        updates++
        if (windowId > 0) {
          // Decode framing and resolve every stack, but don't project custom
          // menu indexes into player state or retain arbitrary server menus.
          otherContainerUpdates++
        } else if (windowId === -1) {
          carried = decoded.stack
        } else {
          playerUpdates++
          if (name === 'window_items') {
            slots = decoded.slots
            carried = decoded.carried
            fullUpdates++
            report('forge_player_inventory_validated', {
              slots: slots.length, present: slots.filter(Boolean).length, fullUpdates
            })
          } else {
            slots[decoded.playerSlot] = decoded.stack
          }
          if (windowId === 0) playerStateId = stateId
        }
      }))
    }
    client.on('held_item_slot', guarded(({ slot }) => {
      if (!Number.isInteger(slot) || slot < 0 || slot > 8) throw new Error('Invalid selected hotbar slot')
      selectedHotbar = slot
    }))
    client.on('respawn', () => {
      slots = Array(PLAYER_MENU_SLOTS).fill(undefined)
      carried = playerStateId = selectedHotbar = undefined
    })
    return { ids: new Map(ids), identifiers: new Map(identifiers), aliases: new Map(aliases),
      overrides: new Map(overrides), blocked: new Set(blocked), resolveIdentifier }
  }

  return { install, state: () => ({
    mapped, aliasesCount, overridesCount, blockedCount, updates, fullUpdates, playerUpdates, otherContainerUpdates,
    slots: slots.slice(), playerStateId, carried, selectedHotbar
  }) }
}

module.exports = { REGISTRY, createItemIndex, decodeInventoryPacket, createPackInventoryObserver }
