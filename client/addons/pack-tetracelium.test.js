'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { CHANNEL, VERSION, decodeTetraceliumClientbound, createTetraceliumAdapter } = require('./pack-tetracelium')

const frames = [
  '010041120000c1cc0000422b0000',
  '01013f0000004396a000c2c78000',
  '01023fa000000000000041420000'
].map(hex => Buffer.from(hex, 'hex'))

test('decodes all hand/sentinel forms from exact Tetracelium Java writer', () => {
  assert.equal(CHANNEL, 'tetracelium:main')
  assert.equal(VERSION, '1')
  assert.deepEqual(frames.map(decodeTetraceliumClientbound), [
    { kind: 'sap_particle', hand: 'main_hand', target: { x: 9.125, y: -25.5, z: 42.75 } },
    { kind: 'sap_particle', hand: 'off_hand', target: { x: 0.5, y: 301.25, z: -99.75 } },
    { kind: 'sap_particle', hand: null, target: { x: 1.25, y: 0, z: 12.125 } }
  ])
})

test('receives a single latest presentation event; no requests or particle simulation', () => {
  const client = new EventEmitter()
  client.write = () => assert.fail('should not send')
  const adapter = createTetraceliumAdapter()
  assert.equal(adapter.handler.login, undefined)
  adapter.handler.play(frames[0], client)
  adapter.handler.play(frames[2], client)
  assert.deepEqual(adapter.state().last, decodeTetraceliumClientbound(frames[2]))
  client.emit('respawn')
  assert.equal(adapter.state().last, null)
  adapter.handler.play(frames[1], client)
  client.emit('end')
  assert.equal(adapter.state().last, null)
})

test('rejects wrong direction, unknown forms, non-finite vectors and malformed lengths', () => {
  assert.throws(() => decodeTetraceliumClientbound(Buffer.of(0)), /serverbound-only/)
  assert.throws(() => decodeTetraceliumClientbound(Buffer.of(2)), /Unknown.*discriminator/)
  assert.throws(() => decodeTetraceliumClientbound(Buffer.of(1, 3)), /hand ordinal/)
  assert.throws(() => decodeTetraceliumClientbound(frames[0].subarray(0, -1)), /end of packet/)
  assert.throws(() => decodeTetraceliumClientbound(Buffer.concat([frames[0], Buffer.of(0)])), /trailing/)
  const nan = Buffer.from(frames[0])
  nan.writeFloatBE(NaN, 2)
  assert.throws(() => decodeTetraceliumClientbound(nan), /Non-finite/)
})
