'use strict'

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const invalid = () => { throw new Error('Invalid or unsupported PW2 QuarryPlus SERVER config') }
const resource = /^(?:[a-z0-9_.-]+:)?[a-z0-9/._-]+$/

// This pack's SERVER document is one root list of dimension names. Retain
// ordered, literal strings, not a normalized set; never call quarry machinery.
function load (data) {
  if (!Buffer.isBuffer(data) || !data.length || data.length > 16384) invalid()
  let s
  try { s = decoder.decode(data) } catch { invalid() }
  if (s.startsWith('\uFEFF') || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(s)) invalid()
  s = s.replaceAll('\r\n', '\n')
  let i = 0
  function spaces () { while (s[i] === ' ' || s[i] === '\t') ++i }
  function trivia () {
    while (true) {
      spaces()
      if (s[i] === '#') while (i < s.length && s[i] !== '\n') ++i
      if (s[i] !== '\n') break
      ++i
    }
  }
  function take (literal) {
    if (!s.startsWith(literal, i)) invalid()
    i += literal.length
  }
  trivia(); take('unworkableDimensions'); spaces(); take('='); spaces(); take('['); trivia()
  const values = []
  while (s[i] !== ']') {
    if (values.length >= 128) invalid()
    const quote = s[i++]
    if (quote !== '"' && quote !== "'") invalid()
    const start = i
    while (i < s.length && s[i] !== quote && i - start < 256) {
      if (s[i] === '\n') invalid()
      ++i
    }
    const value = s.slice(start, i)
    if (s[i] !== quote || value.length > 255 || !resource.test(value)) invalid()
    ++i; values.push(value); trivia()
    if (s[i] === ']') break
    take(','); trivia()
  }
  take(']'); trivia()
  if (i !== s.length) invalid()
  return Object.freeze({ unworkableDimensions: Object.freeze(values) })
}

const quarryPlusConfigHandler = Object.freeze({ version: '1201.1.136', load })
module.exports = { quarryPlusConfigHandler }
