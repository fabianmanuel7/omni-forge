'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'art_of_forging:aof_packets'
const VERSION = '1.0'
const EFFECTS = Object.freeze(['life_steal', 'soul_charged'])
const UI_ONLY_CHANNELS = Object.freeze(['explorerscompass:explorerscompass', 'naturescompass:naturescompass'])

function decodeArtOfForgingParticle (data) {
  const reader = new Reader(data)
  const discriminator = reader.byte()
  const effect = EFFECTS[discriminator]
  if (!effect) throw new Error('Unknown Art of Forging particle discriminator ' + discriminator)
  const x = reader.take(8).readDoubleBE(0)
  const y = reader.take(8).readDoubleBE(0)
  const z = reader.take(8).readDoubleBE(0)
  if (![x, y, z].every(Number.isFinite)) throw new Error('Non-finite Art of Forging particle position')
  reader.finish()
  return Object.freeze({ discriminator, effect, x, y, z })
}

// These packets describe presentation effects. They never authorize or
// perform a gameplay action or an outbound packet.
function createArtOfForgingObserver () {
  let last = null
  let observed = 0
  return {
    handler: Object.freeze({
      version: VERSION,
      play (data, _client, report = () => {}) {
        last = decodeArtOfForgingParticle(data)
        observed++
        report('art_of_forging_particle', { ...last, observed })
      }
    }),
    state: () => ({ last, observed })
  }
}

module.exports = { CHANNEL, VERSION, UI_ONLY_CHANNELS, decodeArtOfForgingParticle, createArtOfForgingObserver }
