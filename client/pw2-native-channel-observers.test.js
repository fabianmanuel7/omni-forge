'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { parseInventory } = require('../tools/pw2-channel-inventory')
const glitch = require('./addons/pw2-glitchcore')
const wither = require('./addons/pw2-wither')

const dir = process.env.OMNI_PW2_NATIVE_CHANNEL_OBSERVERS_DIR
const { lab, capture } = createPw2DetachedReplayLab(dir)
const definitions = [
  { channel: glitch.CHANNEL, observer: glitch.glitchCoreObserver, event: 'pw2_glitchcore_config_observed',
    id: 1, type: 'glitchcore.network.SyncConfigPacket', files: ['glitchcore-config-seasons.bin', 'glitchcore-config-fertility.bin'] },
  { channel: wither.CHANNEL, observer: wither.witherSyncObserver, event: 'pw2_wither_sync_observed',
    id: 0, type: 'net.witherspawnanimation.network.WitherSpawnAnimationModVariables$SavedDataSyncMessage',
    files: ['wither-map-false.bin', 'wither-map-true.bin', 'wither-world.bin'] }
]

function isolatedObserverLab () {
  const reports = []
  const policy = buildPolicy()
  const observers = new Map(definitions.map(({ channel, observer }) => [channel, (body, _client, report) => {
    // Structurally prove neither observer reads session state or sends a reply.
    const noClient = new Proxy({}, { get () { assert.fail('Passive observer attempted to use the client') } })
    assert.equal(observer.play(body, noClient, report), undefined)
  }]))
  for (const { channel } of definitions) assert.equal(policy.channels.has(channel), false)
  return { ...lab({ policy, localPlayObservers: observers, report: (...args) => reports.push(args) }), reports }
}

test('isolated passive fixtures never imply a negotiated channel in the ordinary policy', () => {
  for (const { channel } of definitions) {
    const f = lab({ policy: buildPolicy() })
    f.client.emit('custom_payload', { channel, data: Buffer.of(0) })
    assert.equal(f.failures[0]?.code, 'UNSUPPORTED_PLAY_CHANNEL')
    assert.equal(f.sent.length, 0)
  }
})

test('two mandatory native registrations and their five same-boot payloads reach only the detached observers', { skip: !dir }, () => {
  const inv = parseInventory(capture('channel-inventory.tsv', 512 * 1024), capture('channel-packets.tsv', 1024 * 1024))
  const f = isolatedObserverLab()
  for (const { channel, observer, event, type, id, files } of definitions) {
    assert.deepEqual(inv.get(channel), {
      nativeVersion: observer.version, absence: 'rejected', observation: 'simple-channel',
      messages: [{ wireId: id, registeredId: id, messageClass: type, direction: 'unspecified',
        writerPresent: true, readerPresent: true }]
    })
    for (const file of files) {
      const body = capture(file, 66 * 1024)
      assert.equal(body[0], id)
      const count = f.reports.length
      f.client.emit('custom_payload', { channel, data: body })
      assert.equal(f.reports.length, count + 1, file)
      assert.equal(f.reports.at(-1)[0], event)
    }
  }
  assert.deepEqual(f.reports.slice(0, 2).map(([, x]) => x.config), ['seasons', 'fertility'])
  assert.deepEqual(f.reports.slice(2).map(([, x]) => [x.scope, x.spawnFix]), [
    ['map', false], ['map', true], ['world', undefined]
  ])
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 0)
  assert.throws(() => f.session.validatePlayStart({}), /No Forge ModList before play/)
})

test('the isolated dispatch fails closed on cross-channel, unknown, truncated and trailing payloads', { skip: !dir }, () => {
  for (const [i, { channel, files }] of definitions.entries()) {
    const body = capture(files[0], 66 * 1024)
    const unregistered = Buffer.from(body)
    unregistered[0] = 255
    for (const bad of [unregistered, body.subarray(0, -1), Buffer.concat([body, Buffer.of(0)]),
      capture(definitions[1 - i].files[0], 66 * 1024)]) {
      const f = isolatedObserverLab()
      f.client.emit('custom_payload', { channel, data: bad })
      assert.equal(f.failures.length, 1)
      assert.equal(f.reports.length, 0)
      assert.equal(f.sent.length, 0)
    }
  }
})

test('verified native configurations and Wither state stay session-local and do not send a reply', { skip: !dir }, () => {
  const clientTrap = new Proxy({}, { get () { assert.fail('state projection accessed the client') } })
  const packets = Object.fromEntries(definitions[1].files.map(file => [file, capture(file, 22)]))
  const witherProof = wither.verifyPw2WitherNativeCapture(capture('wither-native-manifest.tsv', 4096), packets)
  const gl = glitch.createGlitchCoreConfigHandler()
  const wi = wither.createPw2WitherSyncSession(witherProof)
  const report = []
  const f = lab({
    policy: buildPolicy(),
    report: (...args) => report.push(args),
    localPlayObservers: new Map([
      [glitch.CHANNEL, (body, _, emit) => assert.equal(gl.play(body, clientTrap, emit), undefined)],
      [wither.CHANNEL, (body, _, emit) => assert.equal(wi.handler.play(body, clientTrap, emit), undefined)]
    ])
  })
  const emit = (channel, data) => f.client.emit('custom_payload', { channel, data })
  assert.equal(gl.getConfig('seasons'), null)
  assert.equal(wi.getState().mapReceived, false)
  for (const file of definitions[0].files) emit(glitch.CHANNEL, capture(file, 66 * 1024))
  const seasons = gl.getConfig('seasons')
  assert.ok(Object.isFrozen(seasons) && Object.isFrozen(seasons.season_properties.EARLY_SPRING))
  assert.equal(Object.keys(seasons.season_properties).length, 12)
  assert.equal(typeof gl.getConfig('fertility').general.seasonal_crops, 'boolean')

  emit(wither.CHANNEL, packets['wither-map-true.bin'])
  assert.equal(wi.getState().map.spawnFix, true)
  emit(wither.CHANNEL, packets['wither-world.bin'])
  assert.equal(wi.getState().worldReceived, true)
  assert.equal(wi.getState().map.spawnFix, true)
  emit(wither.CHANNEL, packets['wither-map-false.bin'])
  assert.equal(wi.getState().map.spawnFix, false)
  assert.equal(wither.createPw2WitherSyncSession(witherProof).getState().mapReceived, false)
  assert.equal(glitch.createGlitchCoreConfigHandler().getConfig('seasons'), null)
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 0)
  assert.deepEqual(Object.keys(report[0][1]).sort(), ['bytes', 'config', 'sha256'])

  // A late invalid update cannot replace state already projected in memory.
  const broken = Buffer.concat([capture(definitions[0].files[0], 66 * 1024), Buffer.of(0)])
  emit(glitch.CHANNEL, broken)
  assert.equal(f.failures.length, 1)
  assert.equal(gl.getConfig('seasons'), seasons)
  gl.reset()
  assert.equal(gl.getConfig('seasons'), null)
})
