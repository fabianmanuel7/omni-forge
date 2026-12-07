'use strict'

const CHANNEL = 'signpost:main'
const VERSION = '1'
const WIRE_ID = 206 // Original Forge registration -50, written as one unsigned byte.
const OBSERVATION = Object.freeze({ type: 'signpost-play-join-notice' })

// Detached read only: the stock client initializes the WaystoneLibrary.
// No GUI, waystone action, reply, session installation, or capability claim.
function decodePw2SignpostJoinNotice (channel, version, bytes) {
  if (channel !== CHANNEL || version !== VERSION) throw new Error('Unexpected PW2 Signpost channel or version')
  if (!Buffer.isBuffer(bytes) || bytes.length !== 1 || bytes[0] !== WIRE_ID) {
    throw new Error('Unexpected PW2 Signpost PLAY notice frame')
  }
  return OBSERVATION
}

module.exports = { CHANNEL, VERSION, WIRE_ID, decodePw2SignpostJoinNotice }
