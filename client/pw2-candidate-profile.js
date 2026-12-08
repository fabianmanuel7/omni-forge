'use strict'

// Opt-in tooling only. No mock mod IDs or versions borrowed from the status.
// buildPolicy checks these exact factories
// and instantiates state afresh every time, including on reconnect.
const mapping = require('./addons/pw2-tacz-entity-sync')
const tweaks = require('./addons/pw2-tacz-tweaks')
const { canonicalInventory, fingerprint } = require('../tools/prehistoric-status')

const STOCK_SHA256 = 'ee7923291513f86647f92fbb2cfcc8114c2a1a2e5a8f7d03a32caea459c98f10'

function verifyPw2CandidateInventory (inventory) {
  // Accept normalized STATUS capture output, not a caller's precomputed hash.
  // Missing versions may stringify as null, so verify types before hashing.
  if (inventory?.protocol !== 763 || inventory.fml !== 3 || inventory.truncated !== false ||
      !Array.isArray(inventory.mods) || inventory.mods.length !== 370 ||
      !Array.isArray(inventory.channels) || inventory.channels.length !== 172 ||
      !inventory.mods.every(m => typeof m?.id === 'string' &&
        (typeof m.version === 'string' || m.version === null)) ||
      !inventory.channels.every(c => typeof c?.name === 'string' &&
        typeof c.version === 'string' && typeof c.required === 'boolean')) {
    throw new Error('Expected a complete stock PW2 9.3.0 STATUS inventory')
  }
  const sha = fingerprint(canonicalInventory(inventory))
  if (sha !== STOCK_SHA256) throw new Error('Exact stock PW2 9.3.0 STATUS fingerprint mismatch')
  return sha
}

function createPw2CandidateProfile ({ liveSereneSeasons = false } = {}) {
  if (typeof liveSereneSeasons !== 'boolean') throw new TypeError('Expected a boolean Serene Seasons opt-in')
  const season = liveSereneSeasons ? require('./addons/pw2-serene-seasons') : null
  return Object.freeze({
    profile: Object.freeze({
      identity: 'pw2-9.3.0-login-candidate',
      ...(season && { channels: Object.freeze({ [season.CHANNEL]: season.VERSION }) }),
      loginOnly: Object.freeze({ [mapping.CHANNEL]: mapping.VERSION, [tweaks.CHANNEL]: tweaks.VERSION })
    }),
    handlers: Object.freeze({
      ...(season && { channels: Object.freeze({ [season.CHANNEL]: season.createPw2LiveSereneSeasonsHandler }) }),
      loginOnly: Object.freeze({
        [mapping.CHANNEL]: mapping.createPw2TaCzEntityMappingSession,
        [tweaks.CHANNEL]: tweaks.createPw2TaczTweaksEarlyLogin
      })
    })
  })
}

module.exports = { createPw2CandidateProfile, verifyPw2CandidateInventory }
