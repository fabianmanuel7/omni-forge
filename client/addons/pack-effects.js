'use strict'

const { RESOURCE } = require('../codecs')

const EFFECTS_REGISTRY = 'minecraft:mob_effect'
const POTIONS_REGISTRY = 'minecraft:potion'
const ENCHANTMENTS_REGISTRY = 'minecraft:enchantment'
const MAX_REGISTRY_ENTRIES = 8192
const MAX_ID = 0x7fffffff
const MAX_TRACKED = 8192

function integer (value, min, max) {
  return Number.isSafeInteger(value) && value >= min && value <= max
}

function installNamedRegistry (name, snapshot) {
  if (!snapshot || !(snapshot.entries instanceof Map) || snapshot.entries.size > MAX_REGISTRY_ENTRIES ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unsupported Forge mapping: ' + name)
  }

  const ids = new Map()
  const identifiers = new Map()
  for (const [key, id] of snapshot.entries) {
    if (typeof key !== 'string' || key.length > 512 || !RESOURCE.test(key) ||
        !integer(id, 0, MAX_ID) || ids.has(id)) throw new Error('Invalid/duplicate registry entry: ' + name)
    ids.set(id, key)
    identifiers.set(key, id)
  }
  return { ids, identifiers }
}

const FACTORS = Object.freeze({
  padding_duration: { type: 'int' },
  factor_start: { type: 'float', fallback: 0 },
  factor_target: { type: 'float', fallback: 1 },
  factor_current: { type: 'float', fallback: 0 },
  ticks_active: { type: 'int', fallback: 0 },
  factor_previous_frame: { type: 'float', fallback: 0 },
  had_effect_last_tick: { type: 'byte', fallback: 0 }
})

function decodeFactor (value) {
  if (value == null) return null
  if (value.type !== 'compound' || !value.value || typeof value.value !== 'object' ||
      Array.isArray(value.value) || Object.keys(value.value).some(key => !Object.hasOwn(FACTORS, key))) {
    throw new Error('Invalid effect factor codec')
  }
  const normalized = {}
  for (const [name, { type, fallback }] of Object.entries(FACTORS)) {
    const tag = value.value[name]
    if (!tag && fallback !== undefined) {
      normalized[name] = type === 'byte' ? Boolean(fallback) : fallback
      continue
    }
    if (tag?.type !== type || (type === 'float' && !Number.isFinite(tag.value)) ||
        (type === 'int' && !integer(tag.value, 0, MAX_ID)) ||
        (type === 'byte' && tag.value !== 0 && tag.value !== 1)) throw new Error('Invalid effect factor field: ' + name)
    normalized[name] = type === 'byte' ? Boolean(tag.value) : tag.value
  }
  return Object.freeze(normalized)
}

function createPackEffects ({ maxTracked = MAX_TRACKED } = {}) {
  if (!integer(maxTracked, 1, MAX_TRACKED)) throw new Error('Invalid effect observer bound')
  const registries = new Map()
  const tracked = new Map()
  let evictions = 0

  function install (name, snapshot, client) {
    if (registries.has(name)) throw new Error('Registry already installed: ' + name)
    const map = installNamedRegistry(name, snapshot)
    registries.set(name, map)
    if (name === EFFECTS_REGISTRY) attach(client, map.ids)
    return map
  }

  function attach (client, effects) {
    function lookup (id) {
      if (!integer(id, 0, MAX_ID) || !effects.has(id)) throw new Error('No mapped Forge effect ID: ' + id)
      return effects.get(id)
    }

    const guard = fn => packet => { try { fn(packet) } catch (error) { client.emit('error', error) } }

    client.on('entity_effect', guard(packet => {
      const { entityId, effectId, amplifier, duration, hideParticles: flags, factorCodec } = packet
      if (!integer(entityId, 0, MAX_ID) || !integer(amplifier, -128, 127) ||
          !integer(duration, -1, MAX_ID) || !integer(flags, 0, 7)) throw new Error('Malformed entity effect')
      const name = lookup(effectId)
      const factor = decodeFactor(factorCodec)
      const key = entityId + ':' + effectId
      tracked.delete(key)
      tracked.set(key, Object.freeze({ entityId, effectId, name, amplifier, duration, infinite: duration === -1,
        ambient: Boolean(flags & 1), particles: Boolean(flags & 2), icon: Boolean(flags & 4), factor }))
      if (tracked.size > maxTracked) {
        tracked.delete(tracked.keys().next().value)
        evictions++
      }
    }))

    client.on('remove_entity_effect', guard(({ entityId, effectId }) => {
      if (!integer(entityId, 0, MAX_ID)) throw new Error('Malformed effect removal')
      lookup(effectId)
      tracked.delete(entityId + ':' + effectId)
    }))

    client.on('entity_destroy', guard(({ entityIds }) => {
      if (!Array.isArray(entityIds) || entityIds.length > 16384 ||
          entityIds.some(id => !integer(id, 0, MAX_ID))) throw new Error('Malformed entity removals')
      const removed = new Set(entityIds)
      for (const [key, value] of tracked) {
        if (removed.has(value.entityId)) tracked.delete(key)
      }
    }))

    // The observer only reports current level-local observations; clearing at
    // respawn is intentional, not an assertion that game effects were removed.
    client.on('respawn', () => tracked.clear())
    client.on('end', () => tracked.clear())
  }

  const installers = Object.freeze(Object.fromEntries(
    [EFFECTS_REGISTRY, POTIONS_REGISTRY, ENCHANTMENTS_REGISTRY].map(name => [
      name, (snapshot, client) => install(name, snapshot, client)
    ])))

  return Object.freeze({
    installers,
    nameFor: (registry, id) => registries.get(registry)?.ids.get(id),
    idFor: (registry, name) => registries.get(registry)?.identifiers.get(name),
    mapState: () => Object.freeze(Object.fromEntries([...registries].map(([name, map]) => [name, map.ids.size]))),
    effectState: () => Object.freeze({ effects: Object.freeze([...tracked.values()]), evictions })
  })
}

module.exports = { EFFECTS_REGISTRY, POTIONS_REGISTRY, ENCHANTMENTS_REGISTRY,
  createPackEffects, installNamedRegistry, decodeFactor }
