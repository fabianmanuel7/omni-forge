'use strict'

const { Reader } = require('../codecs')
const MOD_ID = 'yungscavebiomes'
const MOD_VERSION = '1.20.1-Forge-2.0.5'
const MOD_SHA256 = 'b799668cbbc0903e885f5b638119d0221186e5dbfe812eaf391f86ab8a97bd42'
const CHANNEL = 'yungscavebiomes:messages'
const VERSION = '1.0'

function decodeYungsCaveMessage (payload) {
  const reader = new Reader(payload)
  const discriminator = reader.byte() // Forge IndexedMessageCodec indexes an unsigned byte.
  let message
  switch (discriminator) {
    case 0: {
      const x = reader.take(8).readDoubleBE(0)
      const y = reader.take(8).readDoubleBE(0)
      const z = reader.take(8).readDoubleBE(0)
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) throw new Error('Invalid YUNG’s icicle position')
      message = { kind: 'icicle_shatter', x, y, z }
      break
    }
    case 1: {
      const active = reader.bool()
      const remainingTicks = reader.take(4).readInt32BE(0)
      const seed = reader.take(8).readBigInt64BE(0).toString()
      const totalTicks = reader.take(4).readInt32BE(0)
      if (remainingTicks < 0 || totalTicks < 0 || remainingTicks > totalTicks) {
        throw new Error('Invalid YUNG’s sandstorm duration')
      }
      message = { kind: 'sandstorm_sync', active, remainingTicks, seed, totalTicks }
      break
    }
    default:
      throw new Error('Unsupported YUNG’s Cave Biomes message: ' + discriminator)
  }
  reader.finish()
  return Object.freeze(message)
}

function createYungsCaveAdapter () {
  let sandstorm = null
  let lastShatter = null
  const handler = Object.freeze({
    version: VERSION,
    play (packet, _client, report = () => {}) {
      const { kind, ...event } = decodeYungsCaveMessage(packet)
      if (kind === 'sandstorm_sync') {
        // Replace the level's visual state atomically; keep the Java long
        // as a decimal string so logs and consumers retain all 64 bits.
        sandstorm = Object.freeze(event)
        report('yungs_cave_sandstorm_sync', sandstorm)
      } else {
        // A headless observer preserves the presentation intent without
        // simulating random graphical particles or modifying blocks.
        lastShatter = Object.freeze(event)
        report('yungs_cave_icicle_shatter', lastShatter)
      }
    }
  })

  function tick (ticks = 1) {
    if (!Number.isSafeInteger(ticks) || ticks < 0) throw new Error('Invalid YUNG’s cave tick count')
    if (!sandstorm?.active || ticks === 0) return
    // ClientLevel ticks remaining time down to zero; only the next tick
    // clears the visual active flag. Never send a packet or infer server time.
    sandstorm = Object.freeze({ ...sandstorm,
      active: ticks <= sandstorm.remainingTicks,
      remainingTicks: Math.max(0, sandstorm.remainingTicks - ticks)
    })
  }

  function resetLevel () {
    sandstorm = null
    lastShatter = null
  }

  return Object.freeze({
    handler,
    tick,
    resetLevel,
    state: () => Object.freeze({ sandstorm, lastShatter })
  })
}
module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, CHANNEL, VERSION, decodeYungsCaveMessage, createYungsCaveAdapter }
