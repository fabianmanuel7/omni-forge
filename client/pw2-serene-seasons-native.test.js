'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { parseInventory } = require('../tools/pw2-channel-inventory')
const serene = require('./addons/pw2-serene-seasons')

const dir = process.env.OMNI_PW2_SERENE_SEASONS_NATIVE_DIR
const { lab, capture } = createPw2DetachedReplayLab(dir)

const entries = [
  [serene.CHANNEL, serene.VERSION, 1, 'sereneseasons.network.SyncSeasonCyclePacket']
]

test('ordinary policy still declines unsupported native channels without advertising the replay fixtures', () => {
  for (const [channel] of entries) {
    const policy = buildPolicy()
    assert.equal(policy.channels.has(channel), false)
    const f = lab({ policy })
    f.client.emit('custom_payload', { channel, data: Buffer.of(0) })
    assert.equal(f.failures[0]?.code, 'UNSUPPORTED_PLAY_CHANNEL')
    assert.equal(f.sent.length, 0)
  }
})

test('the same-boot Forge inventory reports precisely the original Serene Seasons codec', { skip: !dir }, () => {
  const inventory = parseInventory(capture('channel-inventory.tsv', 512 * 1024), capture('channel-packets.tsv', 1024 * 1024))
  for (const [channel, nativeVersion, id, messageClass] of entries) {
    assert.deepEqual(inventory.get(channel), {
      nativeVersion, absence: 'rejected', observation: 'simple-channel',
      messages: [{ wireId: id, registeredId: id, messageClass, direction: 'unspecified', writerPresent: true, readerPresent: true }]
    })
  }
})

test('same-boot Serene Seasons observes only its current dimension and never writes to a connection', { skip: !dir }, () => {
  const rows = Object.fromEntries(serene.NATIVE_FILES.map(file => [file, capture(file, serene.MAX_FRAME)]))
  const proof = serene.verifyPw2SereneSeasonsNativeCapture(capture('serene-seasons-native-manifest.tsv', serene.MANIFEST_MAX), rows)
  const observer = serene.createPw2SereneSeasonsSession(proof)
  const reports = []
  const clientTrap = new Proxy({}, { get () { assert.fail('Passive observer attempted to use the client') } })
  const f = lab({
    policy: buildPolicy(),
    report: (...args) => reports.push(args),
    localPlayObservers: new Map([[serene.CHANNEL, (data, _, report) =>
      assert.equal(observer.handler.play(data, clientTrap, report), undefined)]])
  })
  const emit = file => f.client.emit('custom_payload', { channel: serene.CHANNEL, data: rows[file] })
  observer.setCurrentDimension('minecraft:overworld')
  emit('serene-overworld-min.bin')
  assert.equal(observer.getState().ticks, -2147483648)
  emit('serene-nether-max.bin')
  assert.equal(observer.getState().ticks, -2147483648)
  observer.setCurrentDimension('minecraft:the_nether')
  emit('serene-nether-max.bin')
  assert.equal(observer.getState().ticks, 2147483647)
  emit('serene-overworld-zero.bin')
  assert.equal(observer.getState().ticks, 2147483647)
  assert.deepEqual(f.failures, [])
  observer.disconnect()
  emit('serene-nether-max.bin')
  assert.deepEqual(observer.getState(), { dimension: null, ticks: null })
  assert.ok(reports.length >= 2)
  assert.equal(f.failures.length, 1)
  assert.equal(f.sent.length, 0)
})
