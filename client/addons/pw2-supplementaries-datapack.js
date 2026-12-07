'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'supplementaries:channel'
const VERSION = '0'
const DIRECTION = 'PLAY_TO_CLIENT'
const GLOBE_ID = 1
const GLOBE_BYTES = 1034
const COLORS = Buffer.from('colors_')
const SEED = Buffer.from('seed')
const ROWS = 32
const COLUMNS = 16
const OBSERVATION = Object.freeze({ type: 'supplementaries-globe-sync', rows: ROWS, columns: COLUMNS })

function invalid () { throw new Error('Invalid PW2 Supplementaries globe schema') }

// A shape-only observer for the exact stock globe writer. Valid NBT compound
// field order is unrestricted. Do not return the seed, pixels or their hash.
function inspectPw2SupplementariesGlobe (channel, version, direction, buffer) {
  if (channel !== CHANNEL || version !== VERSION || direction !== DIRECTION) throw new Error('Unexpected PW2 Supplementaries globe binding')
  if (!Buffer.isBuffer(buffer) || buffer.length !== GLOBE_BYTES) throw new Error('Invalid PW2 Supplementaries globe frame size')
  const r = new Reader(buffer)
  if (r.byte() !== GLOBE_ID || r.byte() !== 10 || r.take(2).readUInt16BE() !== 0) invalid()
  let seen = 0
  let sawSeed = false
  for (let i = 0; i < ROWS + 1; i++) {
    const tag = r.byte()
    const n = r.take(2).readUInt16BE()
    if (tag === 4 && n === 4) {
      if (sawSeed || !r.take(n).equals(SEED)) invalid()
      sawSeed = true
      r.take(8) // Deliberately do not parse or preserve a world seed.
      continue
    }
    if (tag !== 7 || (n !== 8 && n !== 9)) invalid()
    const key = r.take(n)
    if (!key.subarray(0, 7).equals(COLORS)) invalid()
    let row = key[7] - 48
    if (row < 0 || row > 9) invalid()
    if (n === 9) {
      const digit = key[8] - 48
      if (row === 0 || digit < 0 || digit > 9) invalid()
      row = row * 10 + digit
    }
    if (row >= ROWS || (seen & (1 << row)) !== 0 || r.take(4).readInt32BE() !== COLUMNS) invalid()
    seen |= 1 << row
    r.take(COLUMNS)
  }
  if (!sawSeed || seen !== -1 || r.byte() !== 0) invalid()
  r.finish()
  return OBSERVATION
}

module.exports = { CHANNEL, VERSION, DIRECTION, GLOBE_ID, GLOBE_BYTES, inspectPw2SupplementariesGlobe }
