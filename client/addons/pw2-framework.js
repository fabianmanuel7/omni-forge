'use strict'

const { createHash } = require('node:crypto')
const { isPromise } = require('node:util/types')
const { Reader } = require('../codecs')
const rows = require('./pw2-framework-projection')

const CHANNEL = 'framework:handshake'
const VERSION = '1'
const MAX_FRAME_BYTES = 26719
const MESSAGE_ID = 3
const ACK_ID = 1

// No shared mutable session state. The only user-data lookup uses exact raw
// ASCII bytes (no Unicode normalization or lossy decoding).
const specs = rows.map(([key, length, digest, settings], index) => ({
  key, keyBytes: Buffer.from(key, 'ascii'), length, digest, settings, bit: 1 << index
}))
const byName = new Map(specs.map(spec => [spec.key, spec]))

function decodeFrameworkConfig (frame) {
  if (!Buffer.isBuffer(frame) || frame.length < 4 || frame.length > MAX_FRAME_BYTES) {
    throw new Error('Unsupported PW2 Framework config frame size')
  }
  const r = new Reader(frame)
  if (r.byte() !== MESSAGE_ID) throw new Error('Unknown PW2 Framework login message')
  const key = r.bytes(64)
  const spec = specs.find(s => s.keyBytes.equals(key))
  if (!spec) throw new Error('Unregistered PW2 Framework config')
  const bytes = r.bytes(spec.length)
  r.finish()
  if (bytes.length !== spec.length || createHash('sha256').update(bytes).digest('hex') !== spec.digest) {
    throw new Error('Unrecognized PW2 Framework config contents')
  }
  return Object.freeze({ key: spec.key, settings: spec.settings })
}

// Candidate for already-negotiated LOGIN only. The caller must synchronously
// apply this document to its own session consumers, including any applicable
// config-load hooks, and explicitly confirm success. Nothing is advertised by
// this factory and no play/gameplay implementation is implied.

function createPw2FrameworkConfigSession (applyConfig) {
  if (typeof applyConfig !== 'function') throw new TypeError('Framework config requires a session-bound sink')
  let installed = 0
  let applying = false
  const handler = Object.freeze({ version: VERSION, messages: specs.length, maxBytes: MAX_FRAME_BYTES, maxReplyBytes: 1, login (frame) {
    if (applying) throw new Error('Reentrant PW2 Framework config install')
    const { key, settings } = decodeFrameworkConfig(frame)
    const { bit } = byName.get(key)
    if (installed & bit) throw new Error('Repeated PW2 Framework config')
    applying = true
    try {
      const confirmation = applyConfig(key, settings)
      if (confirmation !== true) {
        // Async sinks are unsupported. A rejected native promise must not
        // become an unhandled rejection after the synchronous failure.
        if (isPromise(confirmation)) Promise.prototype.catch.call(confirmation, () => {})
        throw new Error('PW2 Framework config was not applied')
      }
      installed |= bit
      return Buffer.from([ACK_ID])
    } finally { applying = false }
  } })
  return Object.freeze({ handler,
    installed: key => {
      const spec = byName.get(key)
      return spec && (installed & spec.bit) ? spec.settings : undefined
    },
    complete: () => installed === (1 << specs.length) - 1
  })
}

// Dedicated replay sink: copies only projected values into private memory, and
// never invokes a caller-supplied callback or a runtime configuration loader.
const replayLogins = new WeakSet()
const isPw2FrameworkReplayLogin = fn => replayLogins.has(fn)

function createPw2FrameworkReplayConfigSession () {
  const projected = new Map()
  const session = createPw2FrameworkConfigSession((key, settings) => {
    if (projected.has(key)) return false
    projected.set(key, settings)
    return true
  })
  replayLogins.add(session.handler.login)
  return session
}

module.exports = { CHANNEL, VERSION, MAX_FRAME_BYTES, decodeFrameworkConfig, createPw2FrameworkConfigSession,
  createPw2FrameworkReplayConfigSession, isPw2FrameworkReplayLogin }
