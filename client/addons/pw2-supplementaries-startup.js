'use strict'

const { CHANNEL, VERSION, DIRECTION, GLOBE_ID, inspectPw2SupplementariesGlobe } = require('./pw2-supplementaries-datapack')
const { decodePw2MoonlightSupplementaries } = require('./pw2-moonlight-supplementaries')

// Detached receive model, not a profile capability. Track only which
// supported notices arrived; no seed, pixels, name, or UUID is retained.
function createPw2SupplementariesStartupObserver () {
  let globeObserved = false
  let usernameCount = null
  let closed = false
  return Object.freeze({
    observe (payload) {
      if (closed) throw new Error('Supplementaries startup observer closed')
      if (!Buffer.isBuffer(payload) || payload.length === 0) throw new Error('Invalid Supplementaries startup frame')
      if (payload[0] === GLOBE_ID) {
        inspectPw2SupplementariesGlobe(CHANNEL, VERSION, DIRECTION, payload)
        globeObserved = true
      } else {
        usernameCount = decodePw2MoonlightSupplementaries(CHANNEL, VERSION, payload).entries
      }
    },
    snapshot () { return Object.freeze({ globeObserved, usernameCount }) },
    disconnect () {
      closed = true
      globeObserved = false
      usernameCount = null
    }
  })
}

module.exports = { createPw2SupplementariesStartupObserver }
