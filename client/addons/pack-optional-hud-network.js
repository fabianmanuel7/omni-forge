'use strict'

const { Reader } = require('../codecs')
const APPLESKIN = 'appleskin:sync'
const PUZZLES = 'puzzleslib:1'
const SPECTRE = 'spectrelib:main'
const VERSION = '1'
const SPECTRE_PART_MAX = 1024 * 1024
const SPECTRE_AGGREGATE_MAX = 4 * SPECTRE_PART_MAX
const UTF8 = new TextDecoder('utf-8', { fatal: true })

function decodeAppleSkinClientbound (payload) {
  const r = new Reader(payload)
  const id = r.byte()
  if (id !== 1 && id !== 2) throw new Error('Unknown AppleSkin discriminator ' + id)
  const value = r.take(4).readFloatBE()
  if (!Number.isFinite(value)) throw new Error('Non-finite AppleSkin HUD value')
  r.finish()
  return Object.freeze({ kind: id === 1 ? 'exhaustion' : 'saturation', value })
}

function decodePuzzlesJoinClientbound (payload) {
  const r = new Reader(payload)
  const id = r.byte()
  if (id !== 3) throw new Error('Unaudited PuzzlesLib built-in message ' + id)
  const mods = r.list(r => {
    const id = r.string(128)
    if (!/^[a-z][a-z0-9_]*$/.test(id)) throw new Error('Invalid PuzzlesLib mod context ID')
    return id
  }, 4096)
  if (new Set(mods).size !== mods.length) throw new Error('Duplicate PuzzlesLib mod context ID')
  r.finish()
  return Object.freeze({ kind: 'mod_contexts', mods: Object.freeze(mods) })
}

// SpectreLib's original splitter can send exactly 1 MiB plus the one-byte
// Forge discriminator; the common Reader's cap is per 1 MiB packet.
function decodeSpectreConfigFrame (payload) {
  if (!Buffer.isBuffer(payload) || payload.length < 1 || payload.length > SPECTRE_PART_MAX + 1) {
    throw new Error('Invalid SpectreLib config fragment size')
  }
  if (payload[0] !== 0) throw new Error('Unknown SpectreLib discriminator ' + payload[0])
  return Object.freeze({ kind: payload.length === 1 ? 'config_end' : 'config_fragment', data: payload.subarray(1) })
}

function decodeSpectreConfigMap (chunks) {
  const size = chunks.reduce((n, b) => n + b.length, 0)
  if (!size || size > SPECTRE_AGGREGATE_MAX) throw new Error('Invalid SpectreLib config batch size')
  const buffer = Buffer.concat(chunks, size)
  let at = 0
  function length (max) {
    let n = 0
    for (let i = 0; i < 5; i++) {
      if (at >= size) throw new Error('Truncated SpectreLib config VarInt')
      const next = buffer[at++]
      n += (next & 127) * 2 ** (7 * i)
      if (!(next & 128)) {
        if (n > max || (i && next === 0)) throw new Error('Invalid SpectreLib config length')
        return n
      }
    }
    throw new Error('Oversized SpectreLib config VarInt')
  }
  function read (n) {
    if (n > size - at) throw new Error('Truncated SpectreLib config value')
    const out = buffer.subarray(at, at + n)
    at += n
    return out
  }
  const count = length(1024)
  const filenames = new Set()
  const entries = []
  for (let i = 0; i < count; i++) {
    const filename = UTF8.decode(read(length(4096)))
    if (!filename || filenames.has(filename)) throw new Error('Invalid or duplicate SpectreLib config label')
    filenames.add(filename)
    const config = read(length(SPECTRE_AGGREGATE_MAX))
    // Untrusted byte bodies are discarded rather than loaded, persisted or
    // interpreted as TOML or app instructions. Names never become filesystem paths.
    entries.push(Object.freeze({ filename, bytes: config.length }))
  }
  if (at !== size) throw new Error('Unexpected trailing SpectreLib config bytes')
  return Object.freeze({ kind: 'spectre_config_batch', entries: Object.freeze(entries), wireBytes: size })
}

function createOptionalHudNetworkAdapter () {
  let exhaustion = null
  let saturation = null
  let puzzles = null
  let spectre = null
  let pending = []
  let pendingBytes = 0
  const attached = new WeakSet()
  function clearPending () { pending = []; pendingBytes = 0 }
  function resetSession () {
    exhaustion = null
    saturation = null
    puzzles = null
    spectre = null
    clearPending()
  }
  function attach (client) {
    if (!client || typeof client.on !== 'function' || attached.has(client)) return
    attached.add(client)
    client.on('end', resetSession)
  }
  const handlers = Object.freeze({
    [APPLESKIN]: Object.freeze({
      version: VERSION,
      play (payload, client, report = () => {}) {
        const obs = decodeAppleSkinClientbound(payload)
        attach(client)
        if (obs.kind === 'exhaustion') exhaustion = obs.value
        else saturation = obs.value
        report('appleskin_observed', { kind: obs.kind, value: obs.value })
      }
    }),
    [PUZZLES]: Object.freeze({
      version: VERSION,
      play (payload, client, report = () => {}) {
        const obs = decodePuzzlesJoinClientbound(payload)
        attach(client)
        puzzles = obs
        report('puzzleslib_observed', { kind: obs.kind, count: obs.mods.length })
      }
    }),
    [SPECTRE]: Object.freeze({
      version: VERSION,
      play (payload, client, report = () => {}) {
        let frame
        try { frame = decodeSpectreConfigFrame(payload) } catch (e) { clearPending(); throw e }
        attach(client)
        if (frame.kind === 'config_fragment') {
          if (pending.length >= 4 || pendingBytes + frame.data.length > SPECTRE_AGGREGATE_MAX ||
              (pending.length && pending[pending.length - 1].length !== SPECTRE_PART_MAX)) {
            clearPending()
            throw new Error('Invalid SpectreLib config fragment sequence')
          }
          pending.push(Buffer.from(frame.data))
          pendingBytes += frame.data.length
          return
        }
        try {
          spectre = decodeSpectreConfigMap(pending)
          report('spectrelib_observed', { kind: spectre.kind, count: spectre.entries.length, wireBytes: spectre.wireBytes })
        } finally { clearPending() }
      }
    })
  })
  return Object.freeze({
    handlers,
    resetSession,
    state: () => Object.freeze({ exhaustion, saturation, puzzles, spectre, pendingBytes })
  })
}

module.exports = { APPLESKIN, PUZZLES, SPECTRE, VERSION, decodeAppleSkinClientbound, decodePuzzlesJoinClientbound, decodeSpectreConfigFrame,
  createOptionalHudNetworkAdapter }
