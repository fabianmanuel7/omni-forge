'use strict'

const { Reader } = require('../codecs')
const { installBaseRegistry } = require('../forge-stock')
const { createLootrAdapter } = require('./lootr')

const CART_TYPE = 'lootr:lootr_minecart'
const ENTITY_REGISTRY = 'minecraft:entity_type'
const mappings = new WeakMap()

function installLootrEntityRegistry (snapshot, expectedAtlas) {
  if (!snapshot || !snapshot.entries.has(CART_TYPE)) throw new Error('Missing Lootr cart entity registry entry')
  const entries = new Map(snapshot.entries)
  const cartId = entries.get(CART_TYPE)
  if (!Number.isSafeInteger(cartId) || cartId < 0 || cartId > 0x7fffffff) throw new Error('Invalid Lootr entity type ID')
  entries.delete(CART_TYPE)
  let base
  if (expectedAtlas) {
    if (snapshot.entries.size !== expectedAtlas.entityCount ||
        snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length ||
        expectedAtlas.entityName(cartId) !== CART_TYPE) throw new Error('Unexpected pack entity snapshot for Lootr')
    base = { ids: new Map(), identifiers: entries }
    for (const [name, id] of entries) {
      if (expectedAtlas.entityName(id) !== name || base.ids.has(id)) {
        throw new Error('Pack entity snapshot differs from Lootr reference: ' + name)
      }
      base.ids.set(id, name)
    }
  } else {
    base = installBaseRegistry(ENTITY_REGISTRY, { ...snapshot, entries })
  }
  if (base.ids.has(cartId)) throw new Error('Lootr cart type ID is duplicated in the registry')
  base.ids.set(cartId, CART_TYPE)
  base.identifiers.set(CART_TYPE, cartId)
  const installed = Object.freeze({
    lookupType: id => base.ids.get(id),
    typeIdFor: resource => base.identifiers.get(resource)
  })
  mappings.set(installed, base.ids)
  return installed
}

function decodeLootrForgeSpawn (payload, entityRegistry) {
  const types = mappings.get(entityRegistry)
  if (!types) throw new Error('A validated Lootr entity registry snapshot is required before decoding Forge spawns')
  const r = new Reader(payload)
  if (r.count(255) !== 0) throw new Error('This decoder only handles Forge fml:play SpawnEntity, not other fml:play packets')
  const typeId = r.count(0x7fffffff)
  if (types.get(typeId) !== CART_TYPE) throw new Error('This decoder only handles the registered Lootr cart type')
  const entityId = r.take(4).readInt32BE()
  const hex = r.take(16).toString('hex')
  const uuid = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
  const pos = Object.freeze({ x: r.take(8).readDoubleBE(), y: r.take(8).readDoubleBE(), z: r.take(8).readDoubleBE() })
  if (!Object.values(pos).every(Number.isFinite)) throw new Error('Non-finite Lootr cart position')
  const angles = Object.freeze({ pitch: r.take(1).readInt8(), yaw: r.take(1).readInt8(), headYaw: r.take(1).readInt8() })
  const velocity = Object.freeze({ x: r.take(2).readInt16BE(), y: r.take(2).readInt16BE(), z: r.take(2).readInt16BE() })
  if (Object.values(velocity).some(value => Math.abs(value) > 31200)) throw new Error('Out-of-range Forge cart velocity')
  // The audited Lootr class has no IEntityAdditionalSpawnData, so the
  // length after the fixed Forge fields must be exactly zero.
  if (r.count(1048576) !== 0) throw new Error('Unexpected Lootr cart additional spawn data')
  r.finish()
  return Object.freeze({ kind: 'lootr_cart_spawn', typeId, type: CART_TYPE, entityId, uuid, pos, angles, velocity })
}

function createLootrCartProjection (entityRegistry, { maxEntries = 4096 } = {}) {
  if (!mappings.has(entityRegistry)) throw new Error('A validated Lootr entity registry snapshot is required')
  const known = new Map()
  const addon = createLootrAdapter({ maxEntries, isKnownLootrCart: id => known.has(id) })
  function removeCart (id) {
    known.delete(id)
    addon.forgetCart(id)
  }
  return Object.freeze({
    lootrHandler: addon.handler,
    receiveForgeCartSpawn (payload) {
      const spawned = decodeLootrForgeSpawn(payload, entityRegistry)
      if (known.has(spawned.entityId)) removeCart(spawned.entityId)
      else if (known.size >= maxEntries) removeCart(known.keys().next().value)
      known.set(spawned.entityId, spawned)
      return spawned
    },
    removeCart,
    resetWorld () {
      known.clear()
      addon.clearWorldState()
    },
    state: () => ({ known: new Map(known), ...addon.state() })
  })
}

module.exports = { CART_TYPE, ENTITY_REGISTRY, installLootrEntityRegistry,
  decodeLootrForgeSpawn, createLootrCartProjection }
