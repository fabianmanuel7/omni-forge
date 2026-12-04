'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { decodePackedStatus } = require('./status-inventory')

function pack (bytes) {
  let result = String.fromCharCode(bytes.length & 0x7fff, bytes.length >>> 15)
  let bits = 0; let acc = 0
  for (const b of bytes) {
    acc |= b << bits
    bits += 8
    if (bits >= 15) {
      result += String.fromCharCode(acc & 0x7fff)
      bits -= 15
      acc >>>= 15
    }
  }
  return result + (bits ? String.fromCharCode(acc) : '')
}
const s = value => [Buffer.byteLength(value), ...Buffer.from(value)]
function sample (...tail) {
  return [0, 0, 1, 2, ...s('tetra'), ...s('6.17.0'), ...s('main'), ...s('1'), 0,
    1, ...s('forge:test'), ...s('wire-1'), 1, ...tail]
}
test('packed status decodes grouped and ungrouped channels without reinterpreting the flag', () => {
  assert.deepEqual(decodePackedStatus(pack(sample())), {
    truncated: false,
    mods: [{ id: 'tetra', version: '6.17.0' }],
    channels: [{ name: 'tetra:main', version: '1', required: false }, { name: 'forge:test', version: 'wire-1', required: true }]
  })
})
test('truncation and server-only sentinel remain observable', () => {
  assert.deepEqual(decodePackedStatus(pack([1, 0, 1, 1, ...s('foo'), 0])), {
    truncated: true, mods: [{ id: 'foo', version: null }], channels: []
  })
})
test('corrupt size, data and trailing bytes fail explicitly', () => {
  assert.throws(() => decodePackedStatus(pack(sample(0))), /trailing/)
  assert.throws(() => decodePackedStatus(pack(sample().slice(0, -2))), /length/)
  assert.throws(() => decodePackedStatus(pack(sample()).slice(0, -2)), /size/)
  assert.throws(() => decodePackedStatus(String.fromCharCode(32767, 32767) + '00'), /size/)
})

test('actual Forge tail drops high zero bits of the final boolean byte', () => {
  for (let length = 1; length < 30; length++) {
    const bytes = [0, 0, 0, 1, ...s('forge:tail'), ...s('A'.repeat(length)), 1]
    const full = pack(bytes)
    const officialSize = 2 + Math.floor((bytes.length - 1) * 8 / 15) + 1
    const official = full.slice(0, officialSize)
    if (official.length !== full.length) {
      assert.deepEqual(decodePackedStatus(official), decodePackedStatus(full))
      return
    }
  }
  assert.fail('No truncating fixture was generated')
})
