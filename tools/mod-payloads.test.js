'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { decodeDecursioSnapshot, decodeTetraUpdate } = require('./mod-payloads')
const s = value => [Buffer.byteLength(value), ...Buffer.from(value)]
test('Decursio snapshot replaces previous stages; empty snapshot is valid', () => {
  assert.deepEqual(decodeDecursioSnapshot(Buffer.from([0, 0, 0, 0, 2, ...s('uno'), ...s('dos')])), ['uno', 'dos'])
  assert.deepEqual(decodeDecursioSnapshot(Buffer.from([0, 0, 0, 0, 0])), [])
})
test('unimplemented/oversized/truncated stage payloads are rejected', () => {
  assert.throws(() => decodeDecursioSnapshot(Buffer.from([1, 0, 0, 0, 0])), /Not a/)
  assert.throws(() => decodeDecursioSnapshot(Buffer.from([0, 255, 255, 255, 255])), /entry count/)
  assert.throws(() => decodeDecursioSnapshot(Buffer.from([0, 0, 0, 0, 1, ...s('a'.repeat(65))])), /character limit/)
  assert.throws(() => decodeDecursioSnapshot(Buffer.from([0, 0, 0, 0, 1, 1])), /Truncated/)
})
test('Tetra update parses a named resource mapping but never handles other packets', () => {
  const result = decodeTetraUpdate(Buffer.from([9, ...s('modules'), 0, 0, 0, 1, ...s('tetra:abc'), ...s('{"value":1}')]))
  assert.deepEqual(result, { directory: 'modules', values: new Map([['tetra:abc', { value: 1 }]]) })
  assert.throws(() => decodeTetraUpdate(Buffer.from([3])), /Not a/)
  assert.throws(() => decodeTetraUpdate(Buffer.from([9, ...s('modules'), 0, 0, 0, 1, ...s('tetra:abc'), ...s('bad')])), SyntaxError)
})
