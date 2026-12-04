'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { CHANNEL, createAnvilCoreAdapter } = require('./anvilcore')

test('audited AnvilCore v1 defines no payloads in either direction', () => {
  const { handler } = createAnvilCoreAdapter()
  assert.equal(CHANNEL, 'anvilcore:anvilcore')
  assert.equal(handler.version, '1')
  assert.equal(handler.login, undefined)
  assert.throws(() => handler.play(Buffer.alloc(0)), /audited empty/)
  assert.throws(() => handler.play(Buffer.from([0])), /audited empty/)
})
