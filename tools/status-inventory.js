'use strict'

const { TextDecoder } = require('node:util')
const utf = new TextDecoder('utf-8', { fatal: true })

function decodePackedStatus (packed) {
  function fail (detail) { throw new Error('Invalid Forge status: ' + detail) }

  if (typeof packed !== 'string' || packed.length < 4) fail('missing packed header')
  for (let i = 0; i < packed.length; i++) {
    if (packed.charCodeAt(i) > 0x7fff) fail('invalid code unit')
  }
  const size = packed.charCodeAt(0) | (packed.charCodeAt(1) << 15)
  const complete = Math.ceil(size * 8 / 15)
  const forgeGroups = Math.floor((size - 1) * 8 / 15) + 1
  const groups = packed.length - 2
  if (size < 4 || size > 62_000 || (groups !== complete && groups !== forgeGroups)) fail('size')
  const raw = Buffer.alloc(size)
  let off = 0; let bits = 0; let cache = 0
  for (let i = 2; i < packed.length; i++) {
    cache |= packed.charCodeAt(i) << bits
    bits += 15
    while (bits >= 8 && off < size) {
      raw[off++] = cache & 255
      cache >>>= 8
      bits -= 8
    }
  }
  // Forge writes a single tail code unit. When that drops high bits of
  // the final count/boolean byte, its decoder zero-pads the final byte.
  if (off === size - 1 && groups === forgeGroups && groups < complete) raw[off++] = cache, cache = 0
  if (off !== size || cache !== 0) fail('encoding padding')

  let index = 0
  function byte () { if (index >= size) fail('short data'); return raw[index++] }
  function bool () { const b = byte(); if (b > 1) fail('boolean'); return b === 1 }
  function vint () {
    let val = 0
    for (let i = 0; i < 5; i++) {
      const b = byte()
      if (i === 4 && (b & 0xf8)) fail('varint overflow')
      val += (b & 0x7f) * (2 ** (7 * i))
      if (b < 128) return val
    }
    fail('varint overflow')
  }
  function string () {
    const len = vint()
    if (len > size - index) fail('string length')
    const s = utf.decode(raw.subarray(index, index + len))
    index += len
    return s
  }
  const truncated = bool()
  const count = byte() * 256 + byte()
  const channels = []; const mods = []; const channelIds = new Set(); const modIds = new Set()
  function channel (name) {
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(name) || channelIds.has(name)) fail('invalid or duplicate channel id')
    channelIds.add(name)
    // This is the field name of the wire structure, not an interpretation of membership.
    // Forge's exact NetworkRegistry decides whether a client may omit a channel.
    channels.push({ name, version: string(), required: bool() })
  }
  for (let i = 0; i < count; i++) {
    const tag = vint()
    const id = string()
    if (!/^[a-z0-9_.-]+$/.test(id) || modIds.has(id)) fail('invalid or duplicate mod id')
    modIds.add(id)
    mods.push({ id, version: (tag & 1) ? null : string() })
    for (let j = 0; j < (tag >>> 1); j++) channel(id + ':' + string())
  }
  const ungrouped = vint()
  for (let i = 0; i < ungrouped; i++) channel(string())
  if (index !== size) fail('unexpected trailing bytes')
  return { truncated, channels, mods }
}

module.exports = { decodePackedStatus }
