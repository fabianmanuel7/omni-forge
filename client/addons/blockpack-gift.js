'use strict'

const { Reader } = require('../codecs')

const MOD_ID = 'bf_blockpack'
const MOD_VERSION = '1.1.2'
const CHANNEL = 'bf_blockpack:gift_state'
const VERSION = '1'

function decodeGiftState (data) {
  const r = new Reader(data)
  if (r.byte() !== 1) throw new Error('Not a clientbound Block Factory gift state packet')
  const enabled = r.bool()
  const locked = r.bool()
  r.finish()
  return { enabled, locked }
}

function createBlockpackGiftAdapter () {
  let enabled = true
  let locked = false
  let updates = 0
  const state = () => ({ enabled, locked, updates })
  return {
    state,
    handler: Object.freeze({
      version: VERSION,
      play (data, _client, report = () => {}) {
        const update = decodeGiftState(data)
        enabled = update.enabled
        locked = update.locked
        updates++
        // Headless equivalent of the guidebook's refresh: publish the exact
        // server-supplied state without opening UI or changing the preference.
        report('blockpack_gift_state_updated', state())
      }
    })
  }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, decodeGiftState, createBlockpackGiftAdapter }
