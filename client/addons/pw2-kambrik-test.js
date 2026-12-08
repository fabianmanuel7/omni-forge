'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'kambrik:test_msg'
const VERSION = '1'
const MAX_CHARS = 32767 // FriendlyByteBuf.readUtf()/writeUtf(): Java UTF-16 units
const MAX_BYTES = 3 * MAX_CHARS
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// The stock writer emits exactly one required JSON string property. Read that
// shape directly: JSON.parse on the entire object would erase duplicate keys.
// No property is assigned, and no parser exception can expose server text.
function readMessageLength (source) {
  let i = 0
  function invalid () { throw new Error('Invalid PW2 Kambrik TestMsg JSON') }
  function skip () {
    while (source[i] === ' ' || source[i] === '\t' || source[i] === '\n' || source[i] === '\r') i++
  }
  function punct (c) {
    skip()
    if (source[i++] !== c) invalid()
  }
  function string () {
    skip()
    const start = i
    if (source[i++] !== '"') invalid()
    while (i < source.length) {
      const char = source[i++]
      if (char === '\\') { i++; continue }
      if (char !== '"') continue
      try { return JSON.parse(source.slice(start, i)) } catch { invalid() }
    }
    invalid()
  }
  punct('{')
  if (string() !== 'msg') invalid()
  punct(':')
  const length = string().length
  punct('}')
  skip()
  if (i !== source.length) invalid()
  return length
}

function createPw2LiveKambrikTestHandler () {
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report) {
      if (closed) throw new Error('PW2 Kambrik session closed')
      if (!Buffer.isBuffer(frame) || frame.length > MAX_BYTES + 4) throw new Error('Invalid PW2 Kambrik frame size')
      const r = new Reader(frame)
      if (r.byte() !== 1) throw new Error('Unknown PW2 Kambrik TestMsg discriminator')
      const bytes = r.bytes(MAX_BYTES)
      r.finish()
      const source = utf8.decode(bytes)
      if (source.length > MAX_CHARS) throw new Error('PW2 Kambrik JSON exceeds native UTF-16 limit')
      // Original effect: local diagnostic only. Never echo untrusted text to
      // the console, a host clipboard, or the wire; retain no per-packet data.
      report('pw2_kambrik_test_observed', { messageUtf16Length: readMessageLength(source) })
    },
    disconnect () { closed = true }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveKambrikTestHandler }
