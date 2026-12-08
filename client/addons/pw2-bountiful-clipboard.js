'use strict'

const { Reader } = require('../codecs')
const CHANNEL = 'bountiful:clipboard_copy'
const VERSION = '1'
const MAX_CHARS = 32767
const MAX_BYTES = MAX_CHARS * 3
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Single required field. Parsing a whole object with JSON.parse would erase
// duplicate fields; string-token parsing preserves escapes without that loss.
function readText (json) {
  let i = 0
  function bad () { throw new Error('Invalid PW2 Bountiful ClipboardCopy JSON') }
  function ws () {
    while (json[i] === ' ' || json[i] === '\r' || json[i] === '\n' || json[i] === '\t') i++
  }
  function punct (c) {
    ws()
    if (json[i++] !== c) bad()
  }
  function string () {
    ws()
    const start = i
    if (json[i++] !== '"') bad()
    while (i < json.length) {
      const c = json[i++]
      if (c === '\\') { i++; continue }
      if (c !== '"') continue
      try { return JSON.parse(json.slice(start, i)) } catch { bad() }
    }
    bad()
  }
  punct('{')
  if (string() !== 'text') bad()
  punct(':')
  const text = string()
  punct('}')
  ws()
  if (i !== json.length) bad()
  return text
}

// No OS clipboard, system calls, logs, reply or historical values. Model
// KeyboardHandler#setClipboard's empty-string guard and ClipboardManager's
// UTF-8, NUL-terminated GLFW input at a virtual per-session boundary.
function createPw2LiveBountifulClipboardHandler () {
  let closed = false
  let clipboard = null
  function clear () {
    if (clipboard) clipboard.fill(0)
    clipboard = null
  }
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report = () => {}) {
      if (closed) throw new Error('PW2 Bountiful clipboard session closed')
      if (!Buffer.isBuffer(frame) || frame.length > MAX_BYTES + 4) throw new Error('Invalid PW2 Bountiful frame length')
      const r = new Reader(frame)
      if (r.byte() !== 1) throw new Error('Invalid PW2 Bountiful discriminator')
      const source = utf8.decode(r.bytes(MAX_BYTES))
      r.finish()
      if (source.length > MAX_CHARS) throw new Error('PW2 Bountiful JSON exceeds native UTF-16 limit')
      const value = readText(source)
      if (value.length) {
        const nul = value.indexOf('\0')
        const prefix = nul < 0 ? value : value.slice(0, nul)
        // Java UTF_8.getBytes substitutes '?' for an unpaired surrogate.
        const normalized = prefix.replace(/[\uD800-\uDFFF]/gu, '?')
        const next = Buffer.alloc(Buffer.byteLength(normalized))
        next.write(normalized, 'utf8')
        clear()
        clipboard = next
      }
      report('pw2_bountiful_clipboard_received', { updated: value.length !== 0 })
    },
    // Local assertion surface, not exported text and never exposed on the wire.
    matchesClipboard (expected) {
      return clipboard !== null && typeof expected === 'string' && expected.length <= MAX_CHARS &&
        clipboard.toString('utf8') === expected
    },
    disconnect () { clear(); closed = true }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveBountifulClipboardHandler }
