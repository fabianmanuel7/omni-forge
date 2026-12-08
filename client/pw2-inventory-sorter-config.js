'use strict'

const TOML = require('@iarna/toml')

const NAME = 'inventorysorter-server.toml'
const MAX_BYTES = 64 * 1024
const MAX_ENTRIES = 4096
const MAX_ENTRY_UNITS = 1024
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const KEYS = ['containerBlacklist', 'slotBlacklist']
const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key)

function table (obj, keys) {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(obj)) ||
      Object.keys(obj).length !== keys.length || keys.some(key => !own(obj, key))) {
    throw new Error('Wrong Inventory Sorter table shape')
  }
  return obj
}

function list (value) {
  if (!Array.isArray(value) || value.length > MAX_ENTRIES ||
      value.some(entry => typeof entry !== 'string' || entry.length > MAX_ENTRY_UNITS || entry.includes('\0') ||
        Buffer.from(entry, 'utf8').toString('utf8') !== entry)) {
    throw new Error('Unsupported Inventory Sorter blacklist entries')
  }
  // Exact strings, original order/duplicates. No normalization or interpretation.
  return Object.freeze(value.slice())
}

function parsePw2InventorySorterConfig (payload) {
  if (!Buffer.isBuffer(payload) || !payload.length || payload.length > MAX_BYTES) {
    throw new Error('Missing or oversized PW2 Inventory Sorter config')
  }
  try {
    const text = UTF8.decode(payload)
    if (text.startsWith('\uFEFF') || text.includes('\0')) throw new Error('Invalid text')
    const { blacklists } = table(TOML.parse(text), ['blacklists'])
    table(blacklists, KEYS)
    return Object.freeze({
      containerBlacklist: list(blacklists.containerBlacklist),
      slotBlacklist: list(blacklists.slotBlacklist)
    })
  } catch {
    // Do not include values (or DOM-style parser errors containing values).
    throw new Error('Invalid or unsupported PW2 Inventory Sorter config')
  }
}

module.exports = { PW2_INVENTORY_SORTER_CONFIG_NAME: NAME, parsePw2InventorySorterConfig }
