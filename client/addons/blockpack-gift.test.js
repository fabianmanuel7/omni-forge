'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { createBlockpackGiftAdapter } = require('./blockpack-gift')

test('Block Factory headless gift state mirrors enabled and locked independently, with no outbound traffic', () => {
  const adapter = createBlockpackGiftAdapter()
  const other = createBlockpackGiftAdapter()
  const client = { write: () => assert.fail('Unexpected outbound packet') }
  const reports = []
  assert.equal(adapter.handler.version, '1')
  assert.deepEqual(adapter.state(), { enabled: true, locked: false, updates: 0 })
  const cases = [
    ['010000', false, false],
    ['010001', false, true],
    ['010100', true, false],
    ['010101', true, true]
  ]
  for (const [hex, enabled, locked] of cases) {
    adapter.handler.play(Buffer.from(hex, 'hex'), client, (...args) => reports.push(args))
    const expected = { enabled, locked, updates: reports.length }
    assert.deepEqual(adapter.state(), expected)
    assert.deepEqual(reports.at(-1), ['blockpack_gift_state_updated', expected])
  }
  assert.deepEqual(other.state(), { enabled: true, locked: false, updates: 0 })
})

test('Block Factory rejects serverbound kind, noncanonical booleans, truncation and trailing data atomically', () => {
  const adapter = createBlockpackGiftAdapter()
  adapter.handler.play(Buffer.of(1, 0, 1))
  for (const invalid of ['', '0001', '020000', '0100', '010002', '01000000', '81000000']) {
    assert.throws(() => adapter.handler.play(Buffer.from(invalid, 'hex')))
  }
  assert.deepEqual(adapter.state(), { enabled: false, locked: true, updates: 1 })
})
