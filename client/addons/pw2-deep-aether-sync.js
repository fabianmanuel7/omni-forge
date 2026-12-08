'use strict'

// Detached only: no channel declaration, socket, sender, or entity lookup.
// These are the five field keys on the exact stock Deep Aether attachments.
const { Reader } = require('../codecs')
const CHANNEL = 'deep_aether:main'
const VERSION = '1'
const FIELDS = Object.freeze([
  Object.freeze({ setSliderSlamActivated: 3, setBladeOfLuckDamage: 0, setWindShieldCooldown: 0, setFloatyScarfWrappedAroundNeck: 3 }),
  Object.freeze({ setMoaEffectAmplifier: 0 })
])

function readDeepAetherSync (frame) {
  if (!Buffer.isBuffer(frame) || frame.length > 64) throw new Error('Invalid Deep Aether sync frame')
  const r = new Reader(frame)
  const index = r.count(1)
  const entityId = r.take(4).readInt32BE()
  // These exact wire keys are ASCII, not user-facing strings; no Unicode BOM, normalization, or truncation.
  const field = r.bytes(40).toString('latin1')
  const ordinal = r.take(4).readInt32BE()
  if (!Object.hasOwn(FIELDS[index], field) || FIELDS[index][field] !== ordinal) {
    throw new Error('Unknown Deep Aether owner field or type')
  }
  const value = !r.bool() ? null : ordinal === 3 ? r.bool() : r.take(4).readInt32BE()
  r.finish()
  return Object.freeze({ index, entityId, field, value })
}

module.exports = { CHANNEL, VERSION, readDeepAetherSync }
