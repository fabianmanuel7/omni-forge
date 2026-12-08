'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readPw2OfflineRejectionPair: read, verifyPw2OfflineRejectionDelta: verify } = require('./pw2-offline-rejection-delta')
const forge = '[12:20:40] [Netty Server IO #1/ERROR] [ne.mi.ne.NetworkRegistry/NETREGISTRY]: '
const refused = (a, b) => 'irrelevant text\n' + forge + 'Channels [' + a +
  '] rejected their client side version number\r\n' + forge + 'Channels [' + b +
  '] rejected their client side version number\n[12:21:56] [Server thread/INFO] [minecraft/MinecraftServer]: Stopping server\n'
function result (a = 3, b = 2) {
  const view = { diagnosticJoin: true, statusSha256: 'ee7923291513f86647f92fbb2cfcc8114c2a1a2e5a8f7d03a32caea459c98f10',
    required: 93, clientConstructed: true, joined: false, spawned: false, keepalives: 0, sessionVerified: false }
  return { mode: 'offline-loopback', joinVerified: false, diagnosticSpawnVerified: false, diagnosticReconnectVerified: false,
    referenceDiagnostic: { ...view, missing: a }, diagnostic: { ...view, missing: b } }
}
test('actual server sets, not just equal cardinality, prove exactly the intended removals', () => {
  const input = refused('test:a, test:b,test:c', 'test:c,test:a')
  assert.deepEqual(verify(input, result(), ['test:b']), { reference: 3, candidate: 2, removed: ['test:b'], added: [] })
  assert.throws(() => verify(input, result(), ['test:c']), /difference/)
  assert.throws(() => verify(refused('test:a,test:b,test:c', 'test:a,test:d'), result(), ['test:b']), /difference/)
  assert.throws(() => verify(refused('test:a,test:a,test:b', 'test:a,test:c'), result(), ['test:b']), /Duplicate/)
  assert.throws(() => verify(input, result(2, 1), ['test:b']), /disagree/)
})
test('a missing stock boot, success, extra attempt or player login cannot be summarized as two refusals', () => {
  const input = refused('test:a,test:b,test:c', 'test:a,test:c')
  assert.throws(() => verify(input + forge + 'Channels [test:z] rejected their client side version number\n', result(), ['test:b']), /two refused/)
  assert.throws(() => verify(input.replace('Stopping server', 'still running'), result(), ['test:b']), /clean/)
  assert.throws(() => verify(input + 'PW2OfflineLab joined the game\n', result(), ['test:b']), /clean/)
  const bad = result(); bad.diagnostic.statusSha256 = 'other'
  assert.throws(() => verify(input, bad, ['test:b']), /disagree/)
  bad.diagnostic = result().diagnostic; bad.diagnostic.spawned = true
  assert.throws(() => verify(input, bad, ['test:b']), /disagree/)
})

test('a reference/candidate control can persist sorted immutable native rejection names', () => {
  const input = refused('test:b, test:a', 'test:a,test:b')
  assert.deepEqual(verify(input, result(2, 2), []), { reference: 2, candidate: 2, removed: [], added: [] })
  const pair = read(input, result(2, 2))
  assert.deepEqual(pair, { reference: ['test:a', 'test:b'], candidate: ['test:a', 'test:b'] })
  assert.ok(Object.isFrozen(pair) && Object.isFrozen(pair.candidate))
  assert.throws(() => verify(refused('test:a,test:b', 'test:a,test:c'), result(2, 2), []), /difference/)
  assert.throws(() => verify(input, result(2, 2)), /Invalid/)
})
