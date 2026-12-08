'use strict'

const CHANNEL = 'simplebedrockmodel:network'
const VERSION = '0.1.0'
const SWAP_HINT = Object.freeze({ packetId: 100, pending: true })

// One receiver per validated PW2 PLAY session. The mod's notification comes
// AFTER the server has processed an offhand swap. It isn't an inventory op.
function createPw2LiveSimpleBedrockHandler () {
  let pending = false
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report = () => {}) {
      if (closed) throw new Error('PW2 SimpleBedrockModel session closed')
      if (!Buffer.isBuffer(frame) || frame.length !== 1 || frame[0] !== 100) {
        throw new Error('Invalid PW2 SimpleBedrockModel swap notification')
      }
      pending = true
      report('pw2_simplebedrock_hand_swap_visual_requested', SWAP_HINT)
    },
    pending () { return pending },
    // Optional projection only: caller must supply an actual START tick,
    // animation-clock eligibility and presence of the local player. No timer.
    // True means the visual force flag was consumed, NOT that a hand moved.
    tick (context) {
      if (closed || !pending || context?.phase !== 'START' ||
          context.animationEligible !== true || context.hasPlayer !== true) return false
      pending = false
      return true
    },
    disconnect () { pending = false; closed = true }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveSimpleBedrockHandler }
