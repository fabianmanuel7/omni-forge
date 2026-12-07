'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { CHANNEL, VERSION, decodePw2WitherSync, witherSyncObserver } = require('./pw2-wither')

// Exact SavedDataSyncMessage.buffer output, with Forge's 1-byte id prepended.
// Reproduce with evidence/pw2-audit-wither.md; do not roundtrip a JS encoder.
const MAP_FALSE = Buffer.from('00000000000a0000010009737061776e5f6669780000', 'hex')
const MAP_TRUE = Buffer.from('00000000000a0000010009737061776e5f6669780100', 'hex')
const WORLD = Buffer.from('00000000010a000000', 'hex')

function changed (source, offset, value) {
  const packet = Buffer.from(source)
  packet[offset] = value
  return packet
}

test('exact PW2 Wither Spawn Animation saves both map flag values on the wire', () => {
  assert.equal(CHANNEL, 'wither_spawn_animation:wither_spawn_animation')
  assert.equal(VERSION, '1')
  assert.deepEqual(decodePw2WitherSync(MAP_FALSE), { scope: 'map', spawnFix: false })
  assert.deepEqual(decodePw2WitherSync(MAP_TRUE), { scope: 'map', spawnFix: true })
})

test('exact PW2 Wither Spawn Animation world save emits an empty compound', () => {
  assert.deepEqual(decodePw2WitherSync(WORLD), { scope: 'world' })
})

test('rejects unsupported ID, scope and noncanonical NBT shape', () => {
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 0, 1)), /message ID/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 4, 2)), /scope/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 5, 0)), /root compound/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 7, 1)), /root compound/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 8, 1)), /empty world/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 8, 2)), /spawn_fix NBT/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 10, 10)), /spawn_fix NBT/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 11, 0x71)), /spawn_fix NBT/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 20, 2)), /boolean/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 21, 1)), /end of the map/)
})

test('rejects truncated, padded, swapped and non-buffer payloads', () => {
  for (const packet of [MAP_TRUE, WORLD]) {
    for (let i = 0; i < packet.length; i++) {
      assert.throws(() => decodePw2WitherSync(packet.subarray(0, i)))
    }
    assert.throws(() => decodePw2WitherSync(Buffer.concat([packet, Buffer.of(0)])), /length/)
  }
  assert.throws(() => decodePw2WitherSync(Buffer.concat([WORLD, Buffer.alloc(13)])), /trailing/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 4, 1)), /empty world/)
  assert.throws(() => decodePw2WitherSync(Buffer.alloc(1024)), /length/)
  assert.throws(() => decodePw2WitherSync(new Uint8Array(WORLD)), /length/)
})

test('passive observer reports only decoded scalars without access to the client', () => {
  const reports = []
  const client = new Proxy({}, { get: () => assert.fail('Observer must not access the client') })
  assert.equal(witherSyncObserver.play(MAP_TRUE, client, (...args) => reports.push(args)), undefined)
  assert.deepEqual(reports, [['pw2_wither_sync_observed', { scope: 'map', spawnFix: true }]])
})
