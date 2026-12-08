'use strict'

const CHANNEL = 'bountiful:play_sound_on_client'
const VERSION = '1'
const SOUND = 'minecraft:entity.experience_orb.pickup'
const BODY = Buffer.from('{"soundEvent":"' + SOUND + '","volume":1.0,"pitch":1.0}', 'ascii')
// PW2 has one audited producer. Match its actual output, not arbitrary JSON
// or arbitrary events from the native sound registry. No parse/allocation on PLAY.
const FRAME = Buffer.concat([Buffer.of(1, BODY.length), BODY])
const REQUEST = Object.freeze({ sound: SOUND, volume: 1, pitch: 1, toast: 'PERIODIC_NOTIFICATION' })

// Only mounted behind authenticated/isolated offline, negotiated, validated
// local PLAY. Stock option on; headless client opens no screens. Both effects
// are requests only: no actual sound/GUI, history, command, host access or sends.
function createPw2LiveBountifulAlertHandler () {
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report = () => {}) {
      if (closed) throw new Error('PW2 Bountiful alert session closed')
      if (!Buffer.isBuffer(frame) || !frame.equals(FRAME)) throw new Error('Invalid PW2 Bountiful completion alert')
      report('pw2_bountiful_completion_alert_requested', REQUEST)
    },
    disconnect () { closed = true }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveBountifulAlertHandler }
