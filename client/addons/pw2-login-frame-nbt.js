'use strict'

const { Reader } = require('../codecs')

const MAX_BYTES = 512 * 1024
const MAX_NODES = 65536
const unsafe = Buffer.from('__proto__')

// Read one physical, unnamed 1.20.1 NBT compound, not an EOF-terminated
// permissive decode. The view bounds traversal without allocating payload
// copies; the original reader advances only by the completed compound.
function takePw2DimensionNbt (reader) {
  const start = reader.pos
  const r = new Reader(reader.buffer.subarray(start, start + MAX_BYTES))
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
  return reader.take(r.pos)
}

module.exports = { takePw2DimensionNbt, MAX_BYTES }
