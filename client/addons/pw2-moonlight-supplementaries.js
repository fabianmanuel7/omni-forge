'use strict'

const { Reader, MAX_PACKET } = require('../codecs')

const MOONLIGHT = 'moonlight:channel'
const SUPPLEMENTARIES = 'supplementaries:channel'
const VERSION = '0'
const MAX_ENTRIES = 4096 // Local observation budget, not a stock protocol constant.
const MAX_USERNAME_UNITS = 32767 // FriendlyByteBuf default UTF-16 code-unit limit.
const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// These two original channels send PLAY messages from their player login
// listeners. This reader has no channel installation, cache, or reply API.
function decodePw2MoonlightSupplementaries (channel, version, payload) {
  if (version !== VERSION || (channel !== MOONLIGHT && channel !== SUPPLEMENTARIES)) {
    throw new Error('Unexpected PW2 Moonlight/Supplementaries channel or version')
  }
  if (!Buffer.isBuffer(payload) || payload.length === 0 || payload.length > MAX_PACKET) {
    throw new Error('Invalid PW2 Moonlight/Supplementaries frame size')
  }
  const r = new Reader(payload)
  const id = r.byte() // Forge SimpleChannel indexes by one unsigned byte.
  if (channel === MOONLIGHT) {
    if (id !== 4) throw new Error('Unsupported PW2 Moonlight message')
    r.finish()
    return Object.freeze({ type: 'moonlight-play-login-notice' })
  }

  if (id !== 2) throw new Error('Unsupported PW2 Supplementaries message')
  const entries = r.count(MAX_ENTRIES)
  // Reject duplicate UUIDs instead of allowing the original map reader's
  // last value to overwrite the first. The set is never returned or retained.
  const unique = new Set()
  for (let i = 0; i < entries; i++) {
    const key = r.take(16).toString('hex')
    if (unique.has(key)) throw new Error('Duplicate Supplementaries username-cache UUID')
    unique.add(key)
    const name = STRICT_UTF8.decode(r.bytes(3 * MAX_USERNAME_UNITS))
    if (name.length > MAX_USERNAME_UNITS) throw new Error('Supplementaries username-cache string too long')
  }
  r.finish()
  // The game uses this cache for GUI suggestions. OmniForge has no GUI and
  // exposes only a count, not a name, UUID, cache, or hash of private values.
  return Object.freeze({ type: 'supplementaries-play-login-cache', entries })
}

module.exports = { MOONLIGHT, SUPPLEMENTARIES, VERSION, MAX_ENTRIES, MAX_USERNAME_UNITS,
  decodePw2MoonlightSupplementaries }
