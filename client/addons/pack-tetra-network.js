'use strict'

const { Reader } = require('../codecs')
const { decodeTetraClientbound, MODS, CHANNEL, CHANNEL_VERSION } = require('./tetra-mutil')
const { createPackParticles } = require('./pack-particles')

const UPDATE_BOOSTER = 5
const SPAWN_PARTICLES = 20

function triple (r, bytes, get) {
  const value = [0, 1, 2].map(() => r.take(bytes)[get]())
  if (!value.every(Number.isFinite)) throw new Error('Invalid Tetra particle scalar')
  return Object.freeze(value)
}

function decodePackTetraPlay (packet, { particles } = {}) {
  const r = new Reader(packet)
  const type = r.byte()
  if (type === UPDATE_BOOSTER) throw new Error('Tetra booster packet is serverbound')
  if (type !== SPAWN_PARTICLES) return decodeTetraClientbound(packet)
  if (typeof particles?.readData !== 'function') throw new Error('Tetra particle payload requires a validated active particle registry')

  // SpawnParticlesPacket puts the particle ID first but its type-specific
  // options last. Stock world particle decoding uses a different header.
  const id = r.count(0x7fffffff)
  const position = triple(r, 8, 'readDoubleBE')
  const argumentsXYZ = triple(r, 4, 'readFloatBE')
  const randomizeVelocity = r.bool()
  const count = r.take(4).readInt32BE()
  if (count < 0) throw new Error('Invalid Tetra particle count')
  const decoded = particles.readData(id, packet, r.pos)
  if (!decoded || !Number.isSafeInteger(decoded.size) || decoded.size < 0 || decoded.value?.id !== id ||
      typeof decoded.value?.name !== 'string') throw new Error('Invalid mapped Tetra particle payload')
  r.take(decoded.size)
  r.finish()

  // Some real packet senders repurpose the f32s, e.g. the sputtering-power
  // particle gets an entity ID as its first argument. Do not relabel all
  // inputs as speed vectors or perform simulation.
  return Object.freeze({ kind: 'particle_spawn', position, argumentsXYZ, randomizeVelocity, count,
    particle: Object.freeze(decoded.value) })
}

function createPackTetraNetwork (snapshot) {
  const particles = createPackParticles(snapshot)
  let lastParticle = null
  return Object.freeze({
    observe (packet) {
      const event = decodePackTetraPlay(packet, { particles })
      if (event.kind === 'particle_spawn') lastParticle = structuredClone(event)
      return event
    },
    lastParticle: () => structuredClone(lastParticle),
    reset: () => { lastParticle = null }
  })
}

module.exports = { CHANNEL, CHANNEL_VERSION, MODS, UPDATE_BOOSTER, SPAWN_PARTICLES,
  decodePackTetraPlay, createPackTetraNetwork }
