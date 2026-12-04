'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { CHANNEL, VERSION, createFarmersNetworkAdapter } = require('./pack-farmers-network')

test('pinned Farmer’s Delight channel has no server-to-client or login payloads', () => {
  const adapter = createFarmersNetworkAdapter()
  assert.equal(CHANNEL, 'farmersdelight:main')
  assert.equal(VERSION, '1')
  assert.equal(adapter.handler.version, '1')
  assert.equal(adapter.handler.login, undefined)
  assert.throws(() => adapter.handler.play(Buffer.of(0)), /serverbound-only.*FlipSkilletMessage/)
  for (const packet of [Buffer.alloc(0), Buffer.of(0, 0), Buffer.of(1), Buffer.of(255), null]) {
    assert.throws(() => adapter.handler.play(packet), /Invalid clientbound payload/)
  }
})
