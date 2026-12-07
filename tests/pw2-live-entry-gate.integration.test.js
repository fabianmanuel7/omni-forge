'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { compactStatus, startForgeFixture } = require('./forge-fixture')
const { inspectLiveEntryGate, validatePort } = require('../tools/pw2-live-entry-gate')
const baseline = require('../evidence/prehistoric-world-2-9.3.0.json')

test('live entry gate is loopback-only and has no argument for an account or host', () => {
  assert.equal(validatePort('25764'), 25764)
  for (const port of ['127.0.0.1', 'localhost:25764', 'service.example', '1023', '65536', '-1', '0']) {
    assert.throws(() => validatePort(port), /LOOPBACK_PORT/)
  }
})

test('actual session preflight on the wire credits only the two canonical login capabilities', async t => {
  const { mods, channels } = baseline.inventory
  const f = await startForgeFixture({ status: { fmlNetworkVersion: 3, d: compactStatus({
    mods: mods.map(([id, marker]) => ({ id, marker: marker ?? undefined })),
    channels: channels.map(([res, version, required]) => ({ res, version, required }))
  }) } })
  t.after(() => f.close())

  const evidence = await inspectLiveEntryGate(f.port)
  assert.equal(evidence.mode, 'live-loopback-session-preflight')
  assert.equal(evidence.joinVerified, false)
  const [base, candidate] = evidence.runs
  for (const run of evidence.runs) {
    assert.equal(run.stage, 'preflight')
    assert.equal(run.code, 'REQUIRED_CHANNEL_UNSUPPORTED')
    assert.equal(run.inventorySha256, baseline.statusSha256)
    assert.equal(run.requiredChannels, 93)
    assert.equal(run.loginBoundaryReached, false)
    assert.equal(run.authenticationAttempted, false)
    assert.equal(run.loginSocketOpened, false)
    assert.equal(run.joinVerified, false)
  }
  assert.equal(base.missingRequiredChannels, 92)
  assert.equal(candidate.missingRequiredChannels, 90)
  assert.deepEqual(base.unsupported.filter(name => !candidate.unsupported.includes(name)), ['tacz:handshake', 'tacztweaks:handshake'])
  assert.equal(f.evidence.pings, 2)
  assert.deepEqual(f.evidence.logins, [])
  assert.deepEqual(f.evidence.pluginResponses, [])
})

test('a different server does not produce a PW2 or successful-login report', async t => {
  const f = await startForgeFixture({ status: { fmlNetworkVersion: 3, d: compactStatus({ mods: [{ id: 'other' }] }) } })
  t.after(() => f.close())
  await assert.rejects(inspectLiveEntryGate(f.port), { code: 'STATUS_UNAVAILABLE' })
  assert.equal(f.evidence.pings, 1)
  assert.deepEqual(f.evidence.logins, [])
})
