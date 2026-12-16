'use strict'

// Passive PW2/Forge-47.4.20: typed adapters for the straight-line
// FriendlyByteBuf readers in the original mod JARs. All lengths are bytes.
// A missing layout is *not* an empty message: use an explicit specialized
// decoder, or reject. No arbitrary payloads, reflection or download execution.
const { Reader } = require('../codecs')
const { takePw2DimensionNbt } = require('./pw2-login-frame-nbt')

const utf = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const string = r => {
  const text = utf.decode(r.bytes(3 * 32767))
  if (text.length > 32767) throw new Error('String exceeds FriendlyByteBuf limit')
  return text
}
function compound (r) {
  if (r.buffer[r.pos] === 0) { r.byte(); return null }
  // Retain decoded structural information, not underlying network buffers.
  const body = takePw2DimensionNbt(r)
  return { bytes: body.length, empty: body.length === 4 }
}
function finite (n) {
  if (!Number.isFinite(n)) throw new Error('Nonfinite packet coordinate or scalar')
  return n
}
function varLong (r) {
  let result = 0n
  for (let i = 0; i < 10; i++) {
    const byte = r.byte()
    if (i === 9 && byte > 1) throw new Error('Oversized VarLong')
    result |= BigInt(byte & 127) << BigInt(7 * i)
    if (byte < 128) {
      if (i && !byte) throw new Error('Noncanonical VarLong')
      return BigInt.asIntN(64, result)
    }
  }
  throw new Error('Unterminated VarLong')
}
function readField (r, op) {
  switch (op) {
    case 'i': return r.take(4).readInt32BE()
    case '?': return r.bool()
    case 'f': return finite(r.take(4).readFloatBE())
    case 'd': return finite(r.take(8).readDoubleBE())
    case 'q': return r.take(8).readBigInt64BE()
    case 'b': return r.take(1).readInt8()
    case 'h': return r.take(2).readInt16BE()
    case 'v': return r.count(0xffffffff) | 0
    case 'e': return r.count(0x7fffffff)
    case 'u': return r.take(16).toString('hex')
    case 's': return string(r)
    case 'r': return r.resource()
    case 'p': {
      const n = r.take(8).readBigUInt64BE()
      return { x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)), z: Number(BigInt.asIntN(26, n >> 12n)) }
    }
    case 'n': return compound(r)
    case 'I': return r.bool() ? { item: r.count(0x7fffffff), count: r.take(1).readInt8(), data: compound(r) } : null
    case 'B': return { bytes: r.bytes().length }
    case 'l': return varLong(r)
    case 'a': return r.list(r => r.count(0xffffffff) | 0, 4096)
    case 'C': {
      const json = string(r)
      const component = JSON.parse(json)
      if (component === null) throw new Error('Empty text component')
      return component
    }
    default: throw new Error('Unsupported FriendlyByteBuf field')
  }
}

function decodeFields (frame, id, layout) {
  if (typeof layout !== 'string' || layout.length > 128) throw new Error('No typed passive reader for discriminator ' + id)
  const r = new Reader(frame)
  if (r.byte() !== id) throw new Error('Mismatched indexed message')
  const values = Array.from(layout, field => readField(r, field))
  r.finish()
  return values
}

function readTradeDelta (frame) {
  const r = new Reader(frame)
  const id = r.byte()
  if (id !== 1 && id !== 2) throw new Error('Unsupported Trading Post update')
  const container = r.count(255)
  const rows = r.list(r => ({ merchant: r.take(4).readInt32BE(), offers: id === 2 ? r.count(4096) : null }), 4096)
  r.finish()
  return { container, rows }
}

function readKnight (name, frame) {
  const r = new Reader(frame)
  if (r.byte() !== 0) throw new Error('Not a clientbound KnightLib envelope')
  const key = r.resource()
  // CompanionsPackets.registerS2C() is empty in 1.3.9; its wrapper has
  // no valid submessage. KnightLib always encodes a ResourceLocation first.
  if (name !== 'knightlib:main' || key !== 'knightlib:bossbar_link') throw new Error('Unknown KnightLib message')
  const values = Array.from('uvurr', op => readField(r, op))
  r.finish()
  return { key, values }
}

module.exports = { decodeFields, readField, readTradeDelta, readKnight }
