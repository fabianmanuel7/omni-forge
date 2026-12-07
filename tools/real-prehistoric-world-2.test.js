'use strict'

const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const reference = require('../evidence/prehistoric-world-2-9.3.0.json')
const { CORE } = require('../client/policy')

const harness = path.join(__dirname, 'real-prehistoric-world-2.sh')
const status = () => ({
  protocol: 763, fml: 3, truncated: false,
  mods: reference.inventory.mods.map(([id, version]) => ({ id, version })).reverse(),
  channels: reference.inventory.channels.map(([name, version, required]) => ({ name, version, required })).reverse()
})
const invoke = (args, options) => spawnSync('bash', [harness, ...args], { encoding: 'utf8', timeout: 5000, ...options })

function input (t, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw2-status-test-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'inventory.json')
  fs.writeFileSync(file, body)
  return file
}

test('exact, reordered stock STATUS produces a read-only join plan and safe prerequisites', t => {
  const run = invoke(['--join-readiness', input(t, JSON.stringify(status()))])
  assert.equal(run.status, 0, run.stderr)
  const plan = JSON.parse(run.stdout)
  assert.equal(plan.mode, 'read-only-join-plan')
  assert.equal(plan.inventorySha256, reference.statusSha256)
  assert.equal(plan.inventoryMatchesLocalFixture, true)
  assert.equal(plan.joinVerified, false)
  assert.equal(plan.authenticationAttempted, false)
  assert.equal(plan.requiredChannels, 93)
  const missing = reference.inventory.channels.filter(([name, version, required]) => required === false &&
    (!Object.hasOwn(CORE, name) || CORE[name] !== version)).map(([name, version]) => [name, version])
  assert.equal(plan.requiredChannelsMissingInCoreClient, missing.length)
  assert.deepEqual(plan.missingCoreCapabilities, missing)
  assert.equal(plan.futureTest.endpoint, '127.0.0.1')
  assert.deepEqual(plan.futureTest.serverSettings, {
    'online-mode': true, 'enforce-secure-profile': true, 'white-list': true, 'enforce-whitelist': true
  })
  assert.ok(plan.futureTest.requiredEvidence.includes('join_after_reconnect'))
})

test('drift, missing versions, and truncated captures cannot produce a plan', t => {
  for (const [mutate, error] of [
    [s => { s.channels[0].version += 'old' }, /does not match/],
    [s => { s.channels[0].required = !s.channels[0].required }, /does not match/],
    [s => { delete s.mods.find(mod => mod.version === null).version }, /complete local Forge STATUS/],
    [s => { s.truncated = true }, /complete local Forge STATUS/]
  ]) {
    const sample = status()
    mutate(sample)
    const run = invoke(['--join-readiness', input(t, JSON.stringify(sample))])
    assert.equal(run.status, 2)
    assert.equal(run.stdout, '')
    assert.match(run.stderr, error)
  }
})

test('malformed and oversized evidence are rejected without printing input', t => {
  for (const sample of ['SENSITIVE_MARKER', 'SENSITIVE_MARKER'.repeat(20_000),
    Buffer.concat([Buffer.from('{"x":"'), Buffer.from([0xff]), Buffer.from('"}')])]) {
    const run = invoke(['--join-readiness', input(t, sample)])
    assert.equal(run.status, 2)
    assert.equal(run.stdout, '')
    assert.match(run.stderr, /at most 256 KiB/)
    assert.doesNotMatch(run.stderr, /SENSITIVE_MARKER/)
  }
})

test('no sign-in switches accepted; readiness capture cannot add the registry probe', t => {
  const sample = input(t, JSON.stringify(status()))
  const rejected = invoke(['--join-readiness', sample, '--auth-cache'])
  assert.equal(rejected.status, 1)
  assert.equal(rejected.stdout, '')
  const dummyInputs = [path.dirname(sample), process.execPath, sample, path.dirname(sample)]
  const gateWithoutStock = invoke(dummyInputs, {
    env: { ...process.env, OMNI_PW2_JOIN_READINESS: '0', OMNI_PW2_CLIENT_GATE: '1' }
  })
  assert.equal(gateWithoutStock.status, 1)
  assert.match(gateWithoutStock.stderr, /requires exact stock join readiness/)
  const overlap = invoke(dummyInputs, {
    env: { ...process.env, OMNI_PW2_JOIN_READINESS: '1', OMNI_PW2_EXPORT_REGISTRIES: '1' }
  })
  assert.equal(overlap.status, 1)
  assert.match(overlap.stderr, /unmodified stock fixture/)
  const noProbe = invoke(dummyInputs, {
    env: { ...process.env, OMNI_PW2_EXPORT_LOGIN_MANIFEST: '1', OMNI_PW2_EXPORT_REGISTRIES: '0' }
  })
  assert.equal(noProbe.status, 1)
  assert.match(noProbe.stderr, /requires the isolated registry probe/)
})
