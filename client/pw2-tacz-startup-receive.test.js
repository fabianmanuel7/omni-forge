'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { CHANNEL, FRAME_MAX } = require('./addons/pw2-tacz-startup')
const { createPw2TaCzStartupReceive } = require('./addons/pw2-tacz-startup-receive')

const dir = process.env.OMNI_PW2_TACZ_DATA_DIR
const { lab, capture } = createPw2DetachedReplayLab(dir)

test('TaCZ detached receiver has no default mapping or declared profile capability', () => {
  assert.throws(() => createPw2TaCzStartupReceive(), /mapping length/)
  assert.equal(buildPolicy().channels.has(CHANNEL), false)
})

test('same-boot TaCZ data, assets and clock stay receive-only; neither ACK nor admission follows', { skip: !dir }, () => {
  const receive = createPw2TaCzStartupReceive(capture('early-tacz.bin', 400))
  const data = capture('tacz-data-entity-full.bin', 67)
  const clock = capture('tacz-clock-notice.bin', 1)
  const ack = capture('tacz-clock-ack.bin', 1)
  const asset = capture('tacz-assets-empty.bin', FRAME_MAX)
  const policy = buildPolicy()
  const emitted = []
  const f = lab({ policy, localPlayObservers: new Map([[CHANNEL, bytes => { emitted.push(receive.observe(CHANNEL, bytes)) }]]) })
  const normal = lab({ policy })
  const emit = (fixture, payload) => fixture.client.emit('custom_payload', { channel: CHANNEL, data: payload })

  emit(normal, data)
  assert.equal(normal.failures[0]?.code, 'UNSUPPORTED_PLAY_CHANNEL')
  for (const payload of [clock, asset, data]) emit(f, payload)
  assert.deepEqual(emitted[0], { type: 'tacz-play-clock-notice' })
  assert.equal(emitted[1].allPartsObserved, true)
  assert.deepEqual(emitted[2], { type: 'tacz-entity-data', entries: 9 })
  assert.deepEqual(f.failures, [])
  assert.equal(f.sent.length, 0)
  assert.throws(() => receive.observe(CHANNEL, ack), /Unexpected clientbound/)
  assert.throws(() => f.session.validatePlayStart({}), /No Forge ModList before play/)
  receive.disconnect()
  assert.throws(() => receive.observe(CHANNEL, clock), /closed/)
})
