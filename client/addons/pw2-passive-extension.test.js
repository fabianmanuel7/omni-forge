'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readExtension } = require('./pw2-passive-extension')
const { decodePw2TaczTweaksConfig, MAX_CONFIG_FRAME_BYTES } = require('./pw2-tacz-tweaks')
const { tweaksHex } = require('../../evidence/fixtures/pw2-stock-early-login.json')

const addon = 'taczaddon:sync_data'
const tweaks = 'tacztweaks:channel'
const bytes = (...values) => Buffer.from(values)
const original = Buffer.from(tweaksHex, 'hex')
const play = Buffer.from(original)
play[0] = 4

test('PW2 addon login/respawn config accepts only the bounded VarInt and two strict flags', () => {
  for (const limit of [1, 64]) {
    for (const a of [0, 1]) {
      for (const b of [0, 1]) {
        const frame = bytes(3, limit, a, b)
        const event = readExtension(addon, frame)
        frame.fill(0)
        assert.deepEqual(event, { type: 'taczaddon-config', id: 3, batchCraftMax: limit,
          enableShootWhileReloading: Boolean(a), enableFastSwapGun: Boolean(b) })
        assert.ok(Object.isFrozen(event))
      }
    }
  }
  for (const bad of [bytes(3), bytes(3, 1), bytes(3, 1, 1), bytes(3, 0, 0, 1), bytes(3, 65, 1, 1),
    bytes(3, 0x81, 0, 1, 1), bytes(3, 1, 2, 1), bytes(3, 1, 0, 2), bytes(3, 2, 1, 0, 0)]) {
    assert.throws(() => readExtension(addon, bad))
  }
})

test('Tweaks PLAY refresh uses the stock schema without mutating either packet or LOGIN state', () => {
  const frame = Buffer.from(play)
  const before = decodePw2TaczTweaksConfig(original)
  const event = readExtension(tweaks, frame)
  assert.deepEqual(frame, play)
  assert.deepEqual(event, { type: 'tacztweaks-config', id: 4, settings: before })
  assert.ok(Object.isFrozen(event) && Object.isFrozen(event.settings))
  frame[5] ^= 1
  assert.notDeepEqual(readExtension(tweaks, frame).settings, before)
  frame.fill(0)
  assert.deepEqual(event.settings, before)
  assert.throws(() => decodePw2TaczTweaksConfig(play), /discriminator/)
})

test('Tweaks refresh rejects truncated, malformed, oversized and cross-channel config', () => {
  for (let n = 0; n < play.length; n++) assert.throws(() => readExtension(tweaks, play.subarray(0, n)))
  const bad = Buffer.from(play)
  bad[5] = 2
  const large = Buffer.alloc(MAX_CONFIG_FRAME_BYTES + 1)
  large[0] = 4
  for (const frame of [null, new Uint8Array(play), bad, large, Buffer.concat([play, bytes(0)]), original]) {
    assert.throws(() => readExtension(tweaks, frame))
  }
  for (const [channel, frame] of [[addon, play], [addon, bytes(8, 0)], [tweaks, bytes(3, 64, 1, 1)],
    [tweaks, bytes(6)], ['tacztweaks:handshake', original], ['example:other', play]]) {
    assert.throws(() => readExtension(channel, frame), /Unsupported/)
  }
})
