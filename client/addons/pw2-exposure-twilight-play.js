'use strict'

const { Reader } = require('../codecs')

// Two distinct stock channels. This is a passive sample reader, not a session
// handler, and does not advertise either channel or send any response.
function decodePw2ExposureTwilightPlay (channel, bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > 13) throw new Error('Invalid PW2 PLAY sample size')
  const reader = new Reader(bytes)
  const id = reader.count(127)
  let event
  if (channel === 'exposure:packets') {
    if (id === 12) {
      event = { type: 'camera-remove', operatorEntityId: reader.take(4).readInt32BE() }
    } else if (id === 15) {
      const entityId = reader.take(4).readInt32BE()
      const yRot = reader.take(4).readFloatBE()
      const xRot = reader.take(4).readFloatBE()
      if (!Number.isFinite(yRot) || !Number.isFinite(xRot)) throw new Error('Nonfinite camera rotation')
      event = { type: 'stand-rotations', entityId, yRot, xRot }
    } else if (id === 16) {
      event = { type: 'stand-stop', standId: reader.take(4).readInt32BE() }
    }
  } else if (channel === 'twilightforest:channel') {
    if (id === 2) event = { type: 'progression-status', enforce: reader.bool() }
    if (id === 8) event = { type: 'structure-protection-clear' }
  }
  if (!event) throw new Error('PW2 PLAY sample not implemented')
  reader.finish()
  return Object.freeze(event)
}

module.exports = { decodePw2ExposureTwilightPlay }
