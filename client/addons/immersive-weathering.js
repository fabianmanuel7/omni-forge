'use strict'

const { Reader } = require('../codecs')
const MOD_ID = 'immersive_weathering'
const CHANNEL = 'immersive_weathering:channel'
const VERSION = '0'
const MOD_VERSION = '2.0.5'

function decodeDecayingLeaves (packet) {
  const reader = new Reader(packet)
  if (reader.count(255) !== 0) throw new Error('Unsupported weathering packet')
  const blockStateId = reader.take(4).readInt32BE(0)
  if (blockStateId < 0) throw new Error('Invalid leaf block-state identifier')
  if (reader.take(1).readInt8(0) !== 0) throw new Error('Unsupported weathering particle event')
  const p = reader.take(8).readBigUInt64BE(0)
  reader.finish()
  return { blockStateId,
    x: Number(BigInt.asIntN(26, p >> 38n)),
    y: Number(BigInt.asIntN(12, p)),
    z: Number(BigInt.asIntN(26, p >> 12n))
  }
}

function createImmersiveWeatheringAdapter ({ particles = true, sound = true } = {}) {
  let last = null
  let observed = 0
  const handler = Object.freeze({
    version: VERSION,
    play (packet, _client, report = () => {}) {
      // The exact client uses this only for local particles and sound. Retain
      // that presentation event for a headless observer; never change a block
      // or send an action to the server.
      last = Object.freeze({ ...decodeDecayingLeaves(packet), particles: particles ? 20 : 0, sound: Boolean(sound) })
      observed++
      report('weathering_leaf_decay', { ...last, observed })
    }
  })
  return { handler, state: () => ({ last, observed }) }
}
module.exports = { MOD_ID, CHANNEL, VERSION, MOD_VERSION, decodeDecayingLeaves, createImmersiveWeatheringAdapter }
