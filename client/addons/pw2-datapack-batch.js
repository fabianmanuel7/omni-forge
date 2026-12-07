'use strict'

const { Reader } = require('../codecs')
const { assertPw2DatapackNames, decodePw2DatapackSet } = require('./pw2-datapack-set')

const MAX_BYTES = 512 * 1024
const MAX_NODES = 65536
const unsafe = Buffer.from('__proto__')

// Validate physical compound terminators BEFORE prismarine-nbt: its 1.20
// reader accepts EOF as an implicit terminator. Also cap traversal before
// it allocates list/array storage. Java's root network name here is empty.
function checkEnvelope (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 4 || bytes.length > MAX_BYTES) throw new Error('Invalid PW2 dimension frame size')
  const r = new Reader(bytes)
  if (r.byte() !== 10 || r.take(2).readUInt16BE() !== 0) throw new Error('Expected unnamed root compound in PW2 dimension frame')
  let budget = MAX_NODES
  const length = () => r.take(4).readInt32BE()
  const utf = () => r.take(r.take(2).readUInt16BE())
  const array = width => {
    const n = length()
    if (n < 0 || n > MAX_NODES) throw new Error('Invalid PW2 NBT array count')
    r.take(n * width)
  }
  function walk (tag, depth) {
    if (--budget < 0 || depth > 48) throw new Error('PW2 dimension NBT exceeds traversal budget')
    switch (tag) {
      case 1: r.take(1); break
      case 2: r.take(2); break
      case 3: case 5: r.take(4); break
      case 4: case 6: r.take(8); break
      case 7: array(1); break
      case 8: utf(); break
      case 9: {
        const child = r.byte(); const n = length()
        if (n < 0 || n > budget || child > 12 || (!child && n)) throw new Error('Invalid PW2 NBT list')
        for (let i = 0; i < n; i++) walk(child, depth + 1)
        break
      }
      case 10: {
        let child
        while ((child = r.byte()) !== 0) {
          if (utf().equals(unsafe)) throw new Error('Unsupported PW2 compound field')
          walk(child, depth + 1)
        }
        break
      }
      case 11: array(4); break
      case 12: array(8); break
      default: throw new Error('Unknown PW2 NBT type')
    }
  }
  walk(10, 0)
  r.finish()
}

// Only the exact original field is an input. Verifying the native bytes
// also rules out duplicate keys normalized by the object decoder. No field
// bytes, original NBT graph or scratch encoder buffer are retained.
function decode (bytes, names) {
  assertPw2DatapackNames(names)
  checkEnvelope(bytes)
  const { proto } = require('prismarine-nbt')
  const value = proto.parsePacketBuffer('nbt', bytes)
  if (value.metadata.size !== bytes.length || !proto.createPacketBuffer('nbt', value.data).equals(bytes)) {
    throw new Error('PW2 dimension NBT did not round-trip exactly')
  }
  return decodePw2DatapackSet(value.data, names)
}

const PW2_DATAPACK_BATCH = Object.freeze({ assertNames: assertPw2DatapackNames, decode })

module.exports = { PW2_DATAPACK_BATCH }
