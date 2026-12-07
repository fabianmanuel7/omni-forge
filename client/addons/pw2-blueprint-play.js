'use strict'

const { Reader } = require('../codecs')

// Passive projection for Blueprint Forge 7.1.5. No entity lookup/movement,
// animation, particle spawn, tracked data, outgoing traffic, or registration.
const BLUEPRINT_CHANNEL = 'blueprint:net'
const BLUEPRINT_VERSION = 'BP1'
const BLUEPRINT_JAR_SHA256 = 'ab6782901ffb7b08b86325897fb3a2194e0fb1a346af316d74707101c36afb9f'
const MAX_PARTICLE_NAME = 128
const MAX_BLUEPRINT_FRAME = 1 + 2 + MAX_PARTICLE_NAME + 48
const particlePattern = /^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/

function coordinates (reader) {
  const x = reader.take(8).readDoubleBE()
  const y = reader.take(8).readDoubleBE()
  const z = reader.take(8).readDoubleBE()
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    throw new Error('Nonfinite PW2 Blueprint coordinates')
  }
  return Object.freeze({ x, y, z })
}

function particleName (reader) {
  // ResourceLocation names are ASCII; inspect raw bytes instead of accepting a
  // TextDecoder's BOM normalization or silently substituting malformed UTF-8.
  const name = reader.bytes(MAX_PARTICLE_NAME).toString('latin1')
  if (!particlePattern.test(name) || /\s/.test(name)) throw new Error('Invalid PW2 Blueprint particle name')
  return name.includes(':') ? name : 'minecraft:' + name
}

function decodePw2BlueprintPlay (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_BLUEPRINT_FRAME) {
    throw new Error('Invalid PW2 Blueprint frame length')
  }
  const reader = new Reader(bytes)
  const discriminator = reader.byte()
  let message
  switch (discriminator) {
    case 0: // Two signed Java ints. The numeric animation table is not resolved here.
      message = { type: 'endimation', entityId: reader.take(4).readInt32BE(), endimationId: reader.take(4).readInt32BE() }
      break
    case 1:
      message = { type: 'teleport', entityId: reader.take(4).readInt32BE(), position: coordinates(reader) }
      break
    case 2:
      message = { type: 'particle', particle: particleName(reader), position: coordinates(reader), motion: coordinates(reader) }
      break
    default:
      throw new Error('Unsupported PW2 Blueprint PLAY discriminator')
  }
  reader.finish()
  return Object.freeze(message)
}

module.exports = {
  BLUEPRINT_CHANNEL, BLUEPRINT_VERSION, BLUEPRINT_JAR_SHA256, MAX_BLUEPRINT_FRAME, decodePw2BlueprintPlay
}
