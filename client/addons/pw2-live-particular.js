'use strict'

const CHANNEL = 'particular:main'
const VERSION = '1'
// PW2 9.3.0: registration 0 is DummyPacket. The original handler marks
// handled after enqueueing an empty Runnable: no state, ACK or client action.
function createPw2LiveParticularHandler () {
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (frame) {
      if (closed) throw new Error('PW2 Particular session closed')
      if (!Buffer.isBuffer(frame) || frame.length !== 1 || frame[0] !== 0) {
        throw new Error('Invalid PW2 Particular PLAY frame')
      }
    },
    disconnect () { closed = true }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveParticularHandler }
