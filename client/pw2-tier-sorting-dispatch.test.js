'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { buildPolicy } = require('./policy')
const { createPw2DetachedReplayLab } = require('./pw2-detached-replay-test-fixture')
const { integer, list, str, mapPairs } = require('./codecs')
const tier = require('./addons/pw2-tier-sorting')

const dir = process.env.OMNI_PW2_TIER_SORTING_DIR
const { lab, capture } = createPw2DetachedReplayLab(dir)

// Scope the test to the core tier dispatcher. This is not a PW2 ModList,
// a player login, or permission for the socket-free full replay to enter PLAY.
const discriminator = 1
const scopedModList = Buffer.concat([
  integer(discriminator), list([], str), mapPairs([[tier.CHANNEL, tier.VERSION]]),
  list([], str), list([], str)
])

test('the tier dispatcher uses the genuine PW2 order only with an explicitly supplied local decoder', { skip: !dir }, () => {
  const body = capture('tier-sorting-native.bin', 65536)
  const manifest = capture('tier-sorting-native.tsv', 66048)
  const native = tier.verifyPw2TierSortingCapture(manifest, body)
  assert.ok(native.tiers.length > 6)

  const report = []
  const projection = tier.createPw2TierSortingSession(native)
  const scoped = lab({
    policy: buildPolicy(),
    localTierOrderDecoder (data) {
      projection.receive(data)
      return projection.snapshot()
    },
    report: (...args) => report.push(args)
  })
  const stockCore = lab({ policy: buildPolicy() })
  for (const f of [scoped, stockCore]) {
    f.emit(0, scopedModList)
    assert.equal(f.sent.length, 1)
    assert.deepEqual(f.failures, [])
    assert.throws(() => f.session.validateSessionComplete(), { code: 'MISSING_TIER_SYNC' })
    f.client.emit('custom_payload', { channel: tier.CHANNEL, data: body })
    assert.equal(f.sent.length, 1, 'PLAY tier sync never sends a reply')
  }
  assert.deepEqual(scoped.failures, [])
  assert.doesNotThrow(() => scoped.session.validateSessionComplete())
  assert.deepEqual(report.at(-1), ['forge_tiers_synced', { tiers: native.tiers.length }])
  assert.equal(stockCore.failures.length, 1)
  assert.match(stockCore.failures[0].message, /unimplemented mod tier/)
})

const otherDir = process.env.OMNI_PW2_TIER_SORTING_OTHER_DIR
test('two native boots can order the same tiers differently; neither proof accepts the other order', { skip: !dir || !otherDir }, () => {
  const firstFrame = capture('tier-sorting-native.bin', 65536)
  const first = tier.verifyPw2TierSortingCapture(capture('tier-sorting-native.tsv', 66048), firstFrame)
  const other = createPw2DetachedReplayLab(otherDir).capture
  const otherFrame = other('tier-sorting-native.bin', 65536)
  const second = tier.verifyPw2TierSortingCapture(other('tier-sorting-native.tsv', 66048), otherFrame)
  assert.deepEqual([...first.tiers].sort(), [...second.tiers].sort())
  assert.notDeepEqual(first.tiers, second.tiers)
  for (const [proof, own, wrong] of [[first, firstFrame, otherFrame], [second, otherFrame, firstFrame]]) {
    const session = tier.createPw2TierSortingSession(proof)
    session.receive(own)
    assert.throws(() => session.receive(wrong), /differs from local capture/)
    assert.deepEqual(session.snapshot(), proof.tiers)
  }
})
