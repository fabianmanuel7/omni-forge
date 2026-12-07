'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { test } = require('node:test')
const { CHANNEL, CHANNEL_VERSION, createComfortsReceiveAdapter, decodeComfortsClientbound } = require('./comforts')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const { parseInventory } = require('../../tools/pw2-channel-inventory')

const baseline = { x: -77, y: -20, z: 849 }
const cases = [
  ['comforts-auto-sleep.bin', '0000000539ffffecc000351fec', {
    kind: 'auto_sleep', entityId: 1337, position: baseline
  }],
  ['comforts-auto-sleep-extremes.bin', '007fffffff8000001ffffff800', {
    kind: 'auto_sleep', entityId: 2147483647, position: { x: -33554432, y: -2048, z: 33554431 }
  }],
  ['comforts-place-bag.bin', '010000053901c2998000c19c00004454480005ffffecc000351fec01', {
    kind: 'place_bag', entityId: 1337, hand: 'off_hand',
    hit: { x: -76.75, y: -19.5, z: 849.125 }, direction: 'east', position: baseline, inside: true
  }],
  ['comforts-place-bag-origin.bin', '0100000000003e800000bf0000003f400000020000000000000fff00', {
    kind: 'place_bag', entityId: 0, hand: 'main_hand',
    hit: { x: 0.25, y: -0.5, z: 0.75 }, direction: 'north', position: { x: 0, y: -1, z: 0 }, inside: false
  }]
]
const nativeDir = process.env.OMNI_PW2_COMFORTS_NATIVE_DIR

test('all PW2 Comforts projections from expected frames and rejection of any truncated frame', () => {
  assert.deepEqual(inventory.channels.find(row => row[0] === CHANNEL), [CHANNEL, CHANNEL_VERSION, false])
  const adapter = createComfortsReceiveAdapter()
  const client = new Proxy({}, { get () { assert.fail('Comforts observation attempted to use a client') } })
  for (const [, hex, expected] of cases) {
    const frame = Buffer.from(hex, 'hex')
    assert.deepEqual(decodeComfortsClientbound(frame), expected)
    assert.equal(adapter.handler.play(frame, client), undefined)
    const before = adapter.state()
    for (let length = 0; length < frame.length; length++) {
      assert.throws(() => adapter.handler.play(frame.subarray(0, length), client), /end of packet/)
    }
    assert.throws(() => adapter.handler.play(Buffer.concat([frame, Buffer.of(0)]), client), /trailing packet/)
    assert.deepEqual(adapter.state(), before)
  }
  const { received, autoSleepPositions, latestBagPlacement } = adapter.state()
  assert.equal(received, 4)
  assert.deepEqual([...autoSleepPositions], cases.slice(0, 2).map(([, , sample]) => [sample.entityId, sample.position]))
  assert.deepEqual([...latestBagPlacement], cases.slice(2).map(([, , sample]) => [sample.entityId, sample]))
  assert.equal(createComfortsReceiveAdapter().state().received, 0)
})

test('PW2 same-boot Comforts registrations and round-trip samples match the bounded decoder', { skip: !nativeDir }, () => {
  const { capture } = require('../pw2-detached-replay-test-fixture').createPw2DetachedReplayLab(nativeDir)
  const catalog = parseInventory(capture('channel-inventory.tsv', 512 * 1024), capture('channel-packets.tsv', 1024 * 1024))
  assert.deepEqual(catalog.get(CHANNEL), {
    nativeVersion: CHANNEL_VERSION,
    absence: 'rejected',
    observation: 'simple-channel',
    messages: ['SPacketAutoSleep', 'SPacketPlaceBag'].map((name, id) => ({
      wireId: id, registeredId: id, messageClass: 'com.illusivesoulworks.comforts.common.network.' + name,
      direction: 'unspecified', writerPresent: true, readerPresent: true
    }))
  })
  const rows = ['channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tbytes\tsha256']
  for (const [file, hex, expected] of cases) {
    const frame = capture(file, 28)
    assert.deepEqual(frame, Buffer.from(hex, 'hex'))
    assert.deepEqual(decodeComfortsClientbound(frame), expected)
    rows.push([CHANNEL, CHANNEL_VERSION, frame[0], 'unspecified', 'PLAY_TO_CLIENT', file, frame.length,
      createHash('sha256').update(frame).digest('hex')].join('\t'))
  }
  assert.equal(capture('comforts-native-manifest.tsv', 4096).toString('ascii'), rows.join('\n') + '\n')
})

test('native Comforts payloads dispatch only through explicit detached observers, with no network writes', { skip: !nativeDir }, () => {
  const { capture, lab } = require('../pw2-detached-replay-test-fixture').createPw2DetachedReplayLab(nativeDir)
  const adapter = createComfortsReceiveAdapter()
  const trap = new Proxy({}, { get () { assert.fail('Comforts observation attempted to use a client') } })
  const events = []
  const observed = lab({
    localPlayObservers: new Map([[CHANNEL, (data, _, report) => adapter.handler.play(data, trap, report)]]),
    report: (...args) => events.push(args)
  })
  const ordinary = lab()
  const frame = capture('comforts-place-bag.bin', 28)
  const payload = { channel: CHANNEL, data: frame }
  ordinary.client.emit('custom_payload', payload)
  assert.equal(ordinary.failures[0]?.code, 'UNSUPPORTED_PLAY_CHANNEL')
  assert.equal(ordinary.sent.length, 0)
  observed.client.emit('custom_payload', payload)
  assert.deepEqual(observed.failures, [])
  assert.deepEqual(events, [['comforts_place_bag_observed', { entityId: 1337, hand: 'off_hand' }]])
  assert.equal(observed.sent.length, 0)
  assert.equal(adapter.state().received, 1)
  assert.throws(() => observed.session.validatePlayStart({}), /No Forge ModList before play/)
})
