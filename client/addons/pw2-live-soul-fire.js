'use strict'

const { CHANNEL, VERSION, decodeSoulFirePacket } = require('./soulfire-channel')

// Exact PW2 9.3.0 local startup definitions. Vanilla's regular fire is a
// fallback, not part of the mutable map. Objects returned to callers are inert.
const initial = [
  Object.freeze({ fireType: 'minecraft:soul', damage: 2, invertHealAndHarm: false, sourceBlock: 'minecraft:soul_fire', campfireBlock: 'minecraft:soul_campfire' }),
  Object.freeze({ fireType: 'supplementaries:lumisene', damage: 1, invertHealAndHarm: false, sourceBlock: null, campfireBlock: null })
]
// 3 resource IDs, each up to the common Reader's 512-byte maximum, plus
// discriminator, length prefixes, float and flags.
const MAX_FRAME = 1550
const MAX_DEFINITIONS = 4096

function createPw2LiveSoulFireHandler () {
  const fires = new Map(initial.map(fire => [fire.fireType, fire]))
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (data, _client, report = () => {}) {
      if (closed) throw new Error('PW2 Soul Fire session is closed')
      if (!Buffer.isBuffer(data) || data.length > MAX_FRAME) throw new Error('Invalid PW2 Soul Fire frame')
      const { kind, ...fire } = decodeSoulFirePacket(data)
      let changed = false
      if (kind === 'unregister') {
        changed = fires.delete(fire.fireType)
      } else if (!fires.has(fire.fireType)) {
        if (fires.size >= MAX_DEFINITIONS) throw new Error('Too many PW2 Soul Fire definitions')
        fires.set(fire.fireType, Object.freeze(fire))
        changed = true
      }
      report('pw2_soul_fire_update', { kind, changed, count: fires.size })
    },
    getSize: () => fires.size,
    getDefinition: name => fires.get(name) ?? null,
    disconnect () {
      closed = true
      fires.clear()
    }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveSoulFireHandler }
