'use strict'

const CHANNEL = 'endermanoverhaul:main'
const VERSION = '1'

// The original client handler sets a boolean, not a duration. Only its GUI
// renderer clears it (and only for a qualifying local-player damage frame).
// This passive client has no renderer: retain the request, never synthesize a
// hit, flash, render-time acknowledgement or timeout; discard it on disconnect.
function createPw2LiveEndermanFlashHandler () {
  let closed = false
  let requested = false
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report = () => {}) {
      if (closed) throw new Error('PW2 Enderman flash session closed')
      if (!Buffer.isBuffer(frame) || frame.length !== 1 || frame[0] !== 1) {
        throw new Error('Invalid PW2 Enderman flash frame')
      }
      if (!requested) {
        requested = true
        report('pw2_enderman_flash_requested', {})
      }
    },
    state: () => Object.freeze({ requested }),
    disconnect () { closed = true; requested = false }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveEndermanFlashHandler }
