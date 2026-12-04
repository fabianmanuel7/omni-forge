'use strict'

// Bounded, typed 1.20.1 network NBT. Java strings in NBT are modified
// UTF-8 rather than the UTF-8 used for ResourceLocation packet fields.
function modifiedUtf (r) {
  const bytes = r.take(r.take(2).readUInt16BE())
  let result = ''
  for (let i = 0; i < bytes.length;) {
    const a = bytes[i++]
    let value
    if (a >= 1 && a < 128) value = a
    else if (a >= 192 && a < 224 && i < bytes.length) {
      const b = bytes[i++]
      value = ((a & 31) << 6) | (b & 63)
      if ((b & 192) !== 128 || (value < 128 && value !== 0)) throw new Error('Invalid Create NBT modified UTF')
    } else if (a >= 224 && a < 240 && i + 1 < bytes.length) {
      const b = bytes[i++]; const c = bytes[i++]
      value = ((a & 15) << 12) | ((b & 63) << 6) | (c & 63)
      if ((b & 192) !== 128 || (c & 192) !== 128 || value < 2048) throw new Error('Invalid Create NBT modified UTF')
    } else throw new Error('Invalid Create NBT modified UTF')
    result += String.fromCharCode(value)
  }
  return result
}

function readTrackedCompound (r, nullable = false, budget = { nodes: 20000 }) {
  const start = r.pos
  const type = r.byte()
  if (!type && nullable) return null
  if (type !== 10) throw new Error('Expected Create network compound NBT')
  modifiedUtf(r)

  function listSize (limit) {
    const size = r.take(4).readInt32BE()
    if (size < 0 || size > limit) throw new Error('Create NBT list exceeds bound')
    return size
  }
  function tag (type, depth) {
    if (--budget.nodes < 0 || depth > 32) throw new Error('Create NBT tree exceeds bound')
    let value
    switch (type) {
      case 1: value = r.take(1).readInt8(); break
      case 2: value = r.take(2).readInt16BE(); break
      case 3: value = r.take(4).readInt32BE(); break
      case 4: value = r.take(8).readBigInt64BE(); break
      case 5: value = r.take(4).readFloatBE(); break
      case 6: value = r.take(8).readDoubleBE(); break
      case 7: value = r.take(listSize(65536)).toString('hex'); break
      case 8: value = modifiedUtf(r); break
      case 9: {
        const elementType = r.byte()
        const size = listSize(8192)
        if (elementType > 12 || (!elementType && size)) throw new Error('Invalid Create NBT list type')
        value = Object.freeze({ elementType, values: Object.freeze(Array.from({ length: size }, () => tag(elementType, depth + 1))) })
        break
      }
      case 10: {
        const rows = Object.create(null)
        let child
        while ((child = r.byte()) !== 0) {
          const name = modifiedUtf(r)
          if (Object.hasOwn(rows, name)) throw new Error('Duplicate Create NBT key')
          rows[name] = tag(child, depth + 1)
        }
        value = Object.freeze(rows)
        break
      }
      case 11: {
        const size = listSize(8192)
        const data = r.take(size * 4)
        value = Object.freeze(Array.from({ length: size }, (_, index) => data.readInt32BE(index * 4)))
        break
      }
      case 12: {
        const size = listSize(8192)
        const data = r.take(size * 8)
        value = Object.freeze(Array.from({ length: size }, (_, index) => data.readBigInt64BE(index * 8)))
        break
      }
      default: throw new Error('Invalid Create NBT tag type')
    }
    return Object.freeze({ type, value })
  }
  const parsed = tag(type, 0)
  return Object.freeze({ value: parsed.value, bytes: r.pos - start })
}

module.exports = { readTrackedCompound }
