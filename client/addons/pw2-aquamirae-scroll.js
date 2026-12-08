'use strict'

const CHANNEL = 'aquamirae:main'
const VERSION = '1'
const REQUEST = Object.freeze({ soundId: 'aquamirae:effect.mystery' })

// Only installed in the stock loopback candidate's validated player PLAY
// dispatcher. This is an audio *request*, not playback or a scroll-use action.
function createPw2LiveAquamiraeScrollHandler () {
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report = () => {}) {
      if (closed) throw new Error('PW2 Aquamirae scroll session closed')
      if (!Buffer.isBuffer(frame) || frame.length !== 5 || frame[0] !== 0) {
        throw new Error('Invalid PW2 Aquamirae scroll frame')
      }
      // Stock sender samples round(7.0 * Math.random()), then sends to the
      // target player *before* interpreting the result on the server.
      const type = frame.readInt32BE(1)
      if (type < 0 || type > 7) throw new Error('Unsupported PW2 Aquamirae scroll value')
      // Native enqueued client callback ignores type and requests this one
      // sound for any local player. Never re-enact the server-side switch.
      report('pw2_aquamirae_scroll_sound', REQUEST)
    },
    disconnect () { closed = true }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveAquamiraeScrollHandler }
