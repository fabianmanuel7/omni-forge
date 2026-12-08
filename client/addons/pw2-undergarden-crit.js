'use strict'

// Detached receive-side projection, not a SimpleChannel declaration or a world implementation.
const { Reader } = require('../codecs')
const PARTICLE = 'undergarden:utherium_crit'
const REGISTRY = 'minecraft:particle_type'

function observePw2UndergardenCrit (frame, particles, world) {
  if (!Buffer.isBuffer(frame) || frame.length < 10 || frame.length > 14) throw new Error('Invalid crit frame length')
  const r = new Reader(frame)
  if (r.byte() !== 0) throw new Error('Unknown Undergarden message')
  const entityId = r.take(4).readInt32BE(0)
  const duration = r.take(4).readInt32BE(0)
  const id = r.count(0x7fffffff)
  r.finish()
  if (duration !== 2) throw new Error('Unsupported crit emitter duration')
  if (particles?.registry !== REGISTRY || typeof particles.getById !== 'function' ||
      typeof particles.getByName !== 'function') throw new Error('Missing particle registry')
  const forward = particles.getById(id)
  const reverse = particles.getByName(PARTICLE)
  // Only the original producer's native singleton is known to be a ParticleOptions.
  if (forward?.name !== PARTICLE || forward.id !== id || reverse?.name !== PARTICLE ||
      reverse.id !== id) throw new Error('Unproven crit particle')
  // Caller's world view must represent complete, current entity lifecycle; no synthetic entities.
  const level = world?.level
  if (!level || typeof level !== 'object' || typeof world.getById !== 'function') {
    throw new Error('Missing current entity view')
  }
  const entity = world.getById(entityId)
  if (world.level !== level) throw new Error('Changed entity view')
  if (entity == null) return null
  if (entity.id !== entityId || entity.level !== level) throw new Error('Mismatched current entity')
  return Object.freeze({ kind: 'tracking-emitter-request', entityId, particle: PARTICLE, duration })
}
module.exports = { observePw2UndergardenCrit }
