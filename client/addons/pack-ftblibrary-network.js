'use strict'

const { RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const MOD_ID = 'ftblibrary'
const MOD_VERSION = '2001.2.13'
const SYNC_KNOWN_REGISTRIES = 'ftblibrary:sync_known_server_registries'
const MAX_DIMENSIONS = 2048
const MAX_ADVANCEMENTS = 16384
const MAX_COMPONENT_BYTES = 65536

function readDisplayComponent (r) {
  const parsed = JSON.parse(r.string(MAX_COMPONENT_BYTES))
  let nodes = 0
  function freeze (value, depth) {
    if (++nodes > 4096 || depth > 32) throw new Error('FTB Library advancement component exceeds bounds')
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) return value
    if (Array.isArray(value)) return Object.freeze(value.map(v => freeze(v, depth + 1)))
    if (typeof value !== 'object') throw new Error('Invalid FTB Library advancement component')
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, child]) => {
      if (key.length > 256 || ['__proto__', 'constructor', 'prototype'].includes(key)) {
        throw new Error('Invalid FTB Library component key')
      }
      return [key, freeze(child, depth + 1)]
    })))
  }
  if (parsed === null || (typeof parsed !== 'string' && typeof parsed !== 'object')) {
    throw new Error('Invalid root FTB Library advancement component')
  }
  return freeze(parsed, 0)
}

function readIcon (r, itemName) {
  const { value, size } = readForgeSlot(r.buffer, r.pos)
  r.take(size)
  if (value === null) return null
  const item = itemName(value.itemId)
  if (typeof item !== 'string' || !RESOURCE.test(item) || item === 'minecraft:air') {
    throw new Error('Unmapped FTB Library advancement icon item ID: ' + value.itemId)
  }
  return Object.freeze({ itemId: value.itemId, item, count: value.count, nbtBytes: value.nbt?.length ?? 0 })
}

function decodeKnownServerRegistries (r, itemName) {
  const seenDimensions = new Set()
  const dimensions = r.list(() => {
    const dimension = r.resource()
    if (seenDimensions.has(dimension)) throw new Error('Duplicate FTB Library dimension')
    seenDimensions.add(dimension)
    return dimension
  }, MAX_DIMENSIONS)
  const seenAdvancements = new Set()
  const advancements = r.list(() => {
    const id = r.resource()
    if (seenAdvancements.has(id)) throw new Error('Duplicate FTB Library advancement')
    seenAdvancements.add(id)
    return Object.freeze({ id, name: readDisplayComponent(r), icon: readIcon(r, itemName) })
  }, MAX_ADVANCEMENTS)
  return Object.freeze({ kind: 'known_server_registries', dimensions: Object.freeze(dimensions),
    advancements: Object.freeze(advancements) })
}

function createFtbLibraryNetworkReaders ({ itemName } = {}) {
  if (typeof itemName !== 'function') throw new Error('FTB Library requires the exact item registry lookup')
  return new Map([[SYNC_KNOWN_REGISTRIES, r => decodeKnownServerRegistries(r, itemName)]])
}

module.exports = { MOD_ID, MOD_VERSION, SYNC_KNOWN_REGISTRIES, decodeKnownServerRegistries, createFtbLibraryNetworkReaders }
