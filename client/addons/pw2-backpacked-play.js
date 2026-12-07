'use strict'

const { Reader } = require('../codecs')
const { CHANNEL, VERSION, MOD_SHA256 } = require('./pw2-backpacked')

const STOCK_ROWS = 15
const MAX_FRAME_BYTES = 333 // discriminator, signed row count, and all 15 stock keys
const MAX_KEY_BYTES = 32
const TRACKER = 5
const UNLOCK = 6
const TRADER = 9

// A deliberately narrow projection, not a registered play handler. The
// caller supplies the validated catalog of this login session. The original
// game mutates the local UnlockTracker; the headless path keeps its reported
// stock unlock keys only and emits no network packets.
function createPw2BackpackedPlayProjection (catalog) {
  if (!catalog || !Array.isArray(catalog.ids) || catalog.ids.length !== STOCK_ROWS ||
      !Object.isFrozen(catalog.ids) || typeof catalog.lookup !== 'function') {
    throw new TypeError('Backpacked PLAY requires an installed stock catalog')
  }
  const ids = catalog.ids
  let unlocked = 0
  let sawTracker = false

  function readIndex (r) {
    // Latin-1 preserves bytes one-to-one and never strips a BOM or rewrites
    // an alias. Only literal matches to the ASCII stock IDs are accepted.
    const raw = r.bytes(MAX_KEY_BYTES).toString('latin1')
    const index = ids.indexOf(raw)
    if (index === -1) throw new Error('Unknown PW2 Backpacked PLAY cosmetic ID')
    return index
  }

  function unlockedIds () {
    return Object.freeze(ids.filter((_, index) => (unlocked & (1 << index)) !== 0))
  }

  function ingest (payload) {
    if (!Buffer.isBuffer(payload) || payload.length < 2 || payload.length > MAX_FRAME_BYTES) {
      throw new Error('Unexpected PW2 Backpacked PLAY length')
    }
    const r = new Reader(payload)
    const discriminator = r.byte()
    if (discriminator === TRACKER) {
      const count = r.take(4).readInt32BE()
      if (count < 0 || count > STOCK_ROWS) throw new Error('Invalid PW2 Backpacked unlock count')
      let mask = 0
      for (let i = 0; i < count; i++) {
        const bit = 1 << readIndex(r)
        if (mask & bit) throw new Error('Duplicate PW2 Backpacked PLAY cosmetic ID')
        mask |= bit
      }
      r.finish()
      // Original ClientPlayHandler iterates the set and calls
      // UnlockTracker.unlockBackpack for each ID; it never clears it first.
      unlocked |= mask
      sawTracker = true
      return Object.freeze({ kind: 'tracker', count })
    }
    if (discriminator === UNLOCK) {
      const index = readIndex(r)
      r.finish()
      const bit = 1 << index
      const added = (unlocked & bit) === 0
      unlocked |= bit
      return Object.freeze({ kind: 'unlock', id: ids[index], added })
    }
    if (discriminator === TRADER) {
      const entityId = r.take(4).readInt32BE()
      r.finish()
      if (entityId < 0) throw new Error('Invalid PW2 Backpacked trader entity ID')
      // Report the event to an upstream entity projection; retain no trader
      // IDs in this object and never synthesize a trader, UI or entity state.
      return Object.freeze({ kind: 'trader-backpack', entityId })
    }
    throw new Error('Unsupported PW2 Backpacked PLAY discriminator')
  }

  return Object.freeze({ ingest, unlockedIds, hasTracker: () => sawTracker })
}

module.exports = { CHANNEL, VERSION, MOD_SHA256, MAX_FRAME_BYTES, createPw2BackpackedPlayProjection }
