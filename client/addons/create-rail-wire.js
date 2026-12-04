'use strict'

const { Reader } = require('../codecs')

const i32 = r => r.take(4).readInt32BE(0)
function signedVarInt (r) {
  let value = 0
  for (let i = 0; i < 5; i++) {
    const byte = r.byte()
    if (i === 4 && byte > 15) throw new Error('Invalid Create rail signed VarInt')
    value |= (byte & 127) << (7 * i)
    if (!(byte & 128)) {
      if (i && byte === 0) throw new Error('Non-canonical Create rail signed VarInt')
      return value
    }
  }
  throw new Error('Oversized Create rail signed VarInt')
}
function uuid (r) {
  const h = r.take(16).toString('hex')
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20)
}
function blockPos (r) {
  const n = r.take(8).readBigUInt64BE(0)
  return { x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)), z: Number(BigInt.asIntN(26, n >> 12n)) }
}
function finiteDouble (r) {
  const n = r.take(8).readDoubleBE(0)
  if (!Number.isFinite(n)) throw new Error('Non-finite Create rail geometry')
  return n
}
function vec (r) { return [finiteDouble(r), finiteDouble(r), finiteDouble(r)] }

function optionalNbtHex (r) {
  const start = r.pos
  const root = r.byte()
  if (root === 0) return null
  if (root !== 10) throw new Error('Expected Create rail compound NBT')
  const str = () => r.take(r.take(2).readUInt16BE(0))
  const sizes = [0, 1, 2, 4, 8, 4, 8]
  let nodes = 0
  const records = () => {
    const count = i32(r)
    if (count < 0 || count > 65536) throw new Error('Oversized Create rail NBT array')
    return count
  }
  const walk = (kind, depth) => {
    if (++nodes > 8192 || depth > 32) throw new Error('Oversized Create rail NBT tree')
    if (kind >= 1 && kind <= 6) return r.take(sizes[kind])
    switch (kind) {
      case 7: return r.take(records())
      case 8: return str()
      case 9: {
        const child = r.byte()
        const len = records()
        if (child > 12 || (child === 0 && len) || len > 8192) throw new Error('Invalid Create rail NBT list')
        for (let j = 0; j < len; j++) walk(child, depth + 1)
        return
      }
      case 10:
        for (let child; (child = r.byte());) { str(); walk(child, depth + 1) }
        return
      case 11: return r.take(records() * 4)
      case 12: return r.take(records() * 8)
      default: throw new Error('Unknown Create rail NBT tag')
    }
  }
  str()
  walk(root, 0)
  if (r.pos - start > 65536) throw new Error('Oversized Create rail NBT body')
  return r.buffer.toString('hex', start, r.pos)
}

function freezeRecord (tree) {
  let count = 0
  function walk (value, depth) {
    if (depth > 48 || ++count > 131072) throw new Error('Oversized Create rail record')
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) walk(child, depth + 1)
      Object.freeze(value)
    }
    return value
  }
  return walk(tree, 0)
}

function decodeRailBody (payload, opcode, decode) {
  const r = new Reader(payload)
  if (r.byte() !== opcode) throw new Error('Unexpected Create rail discriminator')
  const out = decode(r)
  r.finish()
  return freezeRecord(out)
}

module.exports = { blockPos, decodeRailBody, finiteDouble, freezeRecord, i32, optionalNbtHex, signedVarInt, uuid, vec }
