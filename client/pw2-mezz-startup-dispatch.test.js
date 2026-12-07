'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { CHANNEL, createPw2MezzStartupObserver } = require('./addons/pw2-mezz-startup')
const identity = require('./addons/pw2-mezz-config')
const chunks = require('./addons/pw2-mezz-chunks')

const dir = process.env.OMNI_PW2_MEZZ_CHUNKS_NATIVE_DIR
const { lab, capture } = createPw2DetachedReplayLab(dir)

test('MezzConfig startup rejects unverified identity or schema receipts', () => {
  assert.throws(() => createPw2MezzStartupObserver(), /native evidence required/)
  assert.throws(() => createPw2MezzStartupObserver({ identityProof: { observedId: 0, samples: 3 } }), /native evidence required/)
  assert.equal(buildPolicy().channels.has(CHANNEL), false)
})

test('stock MezzConfig identity then JEI schema projects presence only and is fresh on reconnect', { skip: !dir }, () => {
  const idFiles = Object.fromEntries(identity.NATIVE_FILES.map(f => [f, capture(f, 17)]))
  const snapshots = Object.fromEntries(chunks.FILES.map(f => [f, capture(f, 259)]))
  const identityProof = identity.verifyPw2MezzConfigNativeCapture(capture('mezz-config-native-manifest.tsv', 1024), idFiles)
  const chunkProof = chunks.verifyPw2MezzChunkCapture(capture('mezz-chunks-native-manifest.tsv', 2048), snapshots)
  const observer = createPw2MezzStartupObserver({ identityProof, chunkProof })
  const originalPolicy = buildPolicy()
  const raw = lab({ policy: originalPolicy, localPlayObservers: new Map([[CHANNEL, bytes => observer.observe(bytes)]]) })
  const defaultPath = lab({ policy: originalPolicy })
  const schema = snapshots[chunks.FILES[0]]
  const serverIdentity = idFiles[identity.NATIVE_FILES[0]]
  const idle = { identityObserved: false, schemaObserved: false }
  const emit = (f, bytes) => f.client.emit('custom_payload', { channel: CHANNEL, data: bytes })

  assert.throws(() => observer.observe(schema), /before server identity/)
  assert.deepEqual(observer.snapshot(), idle)
  emit(defaultPath, serverIdentity)
  assert.equal(defaultPath.failures[0]?.code, 'UNSUPPORTED_PLAY_CHANNEL')
  emit(raw, serverIdentity)
  assert.deepEqual(observer.snapshot(), { identityObserved: true, schemaObserved: false })
  emit(raw, schema)
  assert.deepEqual(observer.snapshot(), { identityObserved: true, schemaObserved: true })
  assert.deepEqual(raw.failures, [])
  assert.equal(raw.sent.length, 0)
  assert.equal(defaultPath.sent.length, 0)
  assert.throws(() => raw.session.validatePlayStart({}), /No Forge ModList before play/)
  assert.throws(() => observer.observe(Buffer.of(2)), /Unexpected/)
  observer.disconnect()
  assert.deepEqual(observer.snapshot(), idle)
  assert.throws(() => observer.observe(serverIdentity), /closed/)
  assert.deepEqual(createPw2MezzStartupObserver({ identityProof, chunkProof }).snapshot(), idle)
})
