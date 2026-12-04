'use strict'

const { Reader } = require('../codecs')

const MOD_ID = 'gamestages'
const MOD_VERSION = '15.0.2'
const CHANNEL = 'gamestages:main'
const CHANNEL_VERSION = '9'
const MOD_SHA256 = 'a52c0afa9cefba434c43f884abba717f4fac73cc0c9472514cd8ada3f32f5e6f'
const LIBRARY_SHA256 = '7980d4a0beed1dcd2c283cf65f3c93f6b0085833f3ac490014979c95f1dfaf67'
const MAX_STAGES = 4096
const MAX_STRING = 32767

// The exact 15.0.2 packet uses Bookshelf 20.2.15's STRING serializer:
// discriminator VarInt, signed big-endian i32 count and writeUtf strings.
function decodeGameStagesSnapshot (packet) {
  const r = new Reader(packet)
  if (r.count(255) !== 0) throw new Error('Unknown GameStages clientbound packet')
  const count = r.take(4).readInt32BE()
  if (count < 0 || count > MAX_STAGES) throw new Error('Invalid GameStages stage count')
  const next = new Set()
  for (let i = 0; i < count; i++) {
    const stage = r.string(MAX_STRING * 3)
    if (stage.length > MAX_STRING) throw new Error('GameStages name exceeds Java UTF-16 limit')
    next.add(stage.toLowerCase())
  }
  r.finish()
  return Object.freeze([...next])
}

function createGameStagesAdapter () {
  let stages = []
  let snapshots = 0
  return Object.freeze({
    handler: Object.freeze({
      version: CHANNEL_VERSION,
      play (packet, _client, report = () => {}) {
        stages = decodeGameStagesSnapshot(packet)
        snapshots++
        report('gamestages_synced', { snapshots, count: stages.length, stages: [...stages] })
      }
    }),
    state: () => Object.freeze({ stages: [...stages], snapshots })
  })
}

module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, LIBRARY_SHA256, CHANNEL, CHANNEL_VERSION,
  decodeGameStagesSnapshot, createGameStagesAdapter }
