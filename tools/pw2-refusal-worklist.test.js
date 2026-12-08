'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { buildRefusalWorklist, readStockRegistration } = require('./pw2-refusal-worklist')

test('prioritize only named candidate refusals and carry direction uncertainty explicitly', () => {
  const candidate = ['lost_aether_content:main', 'undergarden:channel', 'inventorysorter:net', 'deep_aether:deep_aether']
  const result = buildRefusalWorklist({ reference: [...candidate, 'simplebedrockmodel:network'], candidate }, ...readStockRegistration())
  assert.deepEqual(result.rows.map(r => r.name),
    ['deep_aether:deep_aether', 'inventorysorter:net', 'undergarden:channel', 'lost_aether_content:main'])
  assert.deepEqual([result.candidateRefusals, result.zeroIndexed, result.oneIndexed, result.twoIndexed, result.indexedMessages],
    [4, 1, 2, 1, 4])
  assert.equal(result.rows[2].unspecified, 1)
  assert.equal(result.rows[2].explicitClientbound, 0)
})

test('invalid scopes, optional channels, duplicate names and altered original meta never produce a worklist', () => {
  const [channels, packets] = readStockRegistration()
  const actual = 'undergarden:channel'
  for (const list of [[], [actual, actual], ['ae2:main'], ['bogus:missing']]) {
    assert.throws(() => buildRefusalWorklist({ reference: [actual], candidate: list }, channels, packets), /distinct required/)
  }
  const changedPackets = Buffer.from(packets.toString().replace('AetherTravelPacket', 'FakeTravelPacket'))
  assert.throws(() => buildRefusalWorklist({ reference: [actual], candidate: [actual] }, channels, changedPackets), /pinned/)
})
