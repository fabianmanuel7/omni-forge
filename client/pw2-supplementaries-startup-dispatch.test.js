'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { CHANNEL, GLOBE_BYTES } = require('./addons/pw2-supplementaries-datapack')
const { createPw2SupplementariesStartupObserver } = require('./addons/pw2-supplementaries-startup')

const dir = process.env.OMNI_PW2_SUPPLEMENTARIES_DATAPACK_DIR
const { lab, capture } = createPw2DetachedReplayLab(dir)
const empty = { globeObserved: false, usernameCount: null }

test('Supplementaries startup accepts the empty username map without exposing data; no profile change', () => {
  const observer = createPw2SupplementariesStartupObserver()
  assert.equal(buildPolicy().channels.has(CHANNEL), false)
  assert.deepEqual(observer.snapshot(), empty)
  assert.equal(observer.observe(Buffer.of(2, 0)), undefined)
  assert.deepEqual(observer.snapshot(), { globeObserved: false, usernameCount: 0 })
  assert.throws(() => observer.observe(Buffer.of(3)), /Unsupported/)
  assert.throws(() => observer.observe(Buffer.of(1)), /frame size/)
  assert.deepEqual(observer.snapshot(), { globeObserved: false, usernameCount: 0 })
  observer.disconnect()
  assert.deepEqual(observer.snapshot(), empty)
  assert.throws(() => observer.observe(Buffer.of(2, 0)), /closed/)
})

test('same-boot Supplementaries globe and username cache are received without replies in both orderings', { skip: !dir }, () => {
  const rawGlobe = capture('supplementaries-globe-first.bin', GLOBE_BYTES)
  const rawNames = capture('supplementaries-login-ascii.bin', 32)
  const policy = buildPolicy()
  const normal = lab({ policy })
  function emit (fixture, body) { fixture.client.emit('custom_payload', { channel: CHANNEL, data: body }) }
  emit(normal, rawGlobe)
  assert.equal(normal.failures[0]?.code, 'UNSUPPORTED_PLAY_CHANNEL')
  assert.equal(normal.sent.length, 0)
  for (const order of [[rawGlobe, rawNames], [rawNames, rawGlobe]]) {
    const observer = createPw2SupplementariesStartupObserver()
    const f = lab({ policy, localPlayObservers: new Map([[CHANNEL, data => observer.observe(data)]]) })
    for (const frame of order) emit(f, frame)
    assert.deepEqual(f.failures, [])
    assert.deepEqual(observer.snapshot(), { globeObserved: true, usernameCount: 1 })
    assert.equal(f.sent.length, 0)
    assert.throws(() => f.session.validatePlayStart({}), /No Forge ModList before play/)
    observer.disconnect()
    assert.deepEqual(observer.snapshot(), empty)
  }
})
