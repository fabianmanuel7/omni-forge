'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { CHANNEL, VERSION, decodeTetraWearClientbound, createTetraWearAdapter } = require('./pack-tetrawear')

const empty = Buffer.from('010f737465616c74685f6566666563747300000000', 'hex')
const sample = Buffer.from('010f737465616c74685f6566666563747300000001117465747261776561723a666978747572652e5b7b22656666656374223a227465747261776561723a66697874757265222c22616d6f756e74223a312e32357d5d', 'hex')
const energy = Buffer.from('0240204000000000000000001b01', 'hex')

test('exact TetraWear Java frames carry empty/nonempty data snapshots and energy', () => {
  assert.equal(CHANNEL, 'tetrawear:main')
  assert.equal(VERSION, '1')
  assert.deepEqual(decodeTetraWearClientbound(empty), { kind: 'stealth_effects', directory: 'stealth_effects', entries: [] })
  assert.deepEqual(decodeTetraWearClientbound(sample), { kind: 'stealth_effects', directory: 'stealth_effects',
    entries: [{ resource: 'tetrawear:fixture', effects: [{ effect: 'tetrawear:fixture', amount: 1.25 }] }] })
  assert.deepEqual(decodeTetraWearClientbound(energy), { kind: 'energy', current: 8.125, cooldown: 27, exhausted: true })
})

test('latest bounded state is immutable, resettable, and is not used to send actions', () => {
  const client = new EventEmitter()
  const adapter = createTetraWearAdapter()
  client.write = () => assert.fail('must not send')
  const play = bytes => adapter.handler.play(bytes, client)
  play(sample)
  play(energy)
  assert.throws(() => { adapter.state().stealth.entries[0].effects[0].amount = 7 }, TypeError)
  client.emit('respawn')
  assert.equal(adapter.state().stealth.entries.length, 1)
  assert.equal(adapter.state().energy, null)
  play(empty)
  assert.equal(adapter.state().stealth.entries.length, 0)
  client.emit('end')
  assert.deepEqual(adapter.state(), { stealth: null, energy: null })
})

test('rejects wrong direction, malformed input, truncated input and trailing bytes', () => {
  for (const id of [0, 3]) assert.throws(() => decodeTetraWearClientbound(Buffer.of(id)), /serverbound-only/)
  assert.throws(() => decodeTetraWearClientbound(Buffer.of(4)), /Unknown.*discriminator/)
  for (const valid of [sample, energy]) {
    assert.throws(() => decodeTetraWearClientbound(valid.subarray(0, -1)), /end of packet/)
    assert.throws(() => decodeTetraWearClientbound(Buffer.concat([valid, Buffer.of(0)])), /trailing/)
  }
  const invalidEnergy = Buffer.from(energy)
  invalidEnergy.writeDoubleBE(Infinity, 1)
  assert.throws(() => decodeTetraWearClientbound(invalidEnergy), /Non-finite/)
  const invalidCount = Buffer.from(empty)
  invalidCount.writeInt32BE(-1, invalidCount.length - 4)
  assert.throws(() => decodeTetraWearClientbound(invalidCount), /entry count/)
  const invalidJson = Buffer.from(sample)
  invalidJson[invalidJson.length - 1] = 0x7b
  assert.throws(() => decodeTetraWearClientbound(invalidJson), /Malformed.*JSON/)
})
