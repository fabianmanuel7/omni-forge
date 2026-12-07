'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { compactStatus, startForgeFixture } = require('./forge-fixture')
const baseline = require('../evidence/prehistoric-world-2-9.3.0.json')

const invoke = promisify(execFile)
const cli = path.resolve(__dirname, '../tools/prehistoric-status.js')

test('the CLI compares the PW2 inventory on the wire without a login', async t => {
  const { mods, channels } = baseline.inventory
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, d: compactStatus({
      mods: mods.map(([id, marker]) => ({ id, marker: marker ?? undefined })),
      channels: channels.map(([res, version, required]) => ({ res, version, required }))
    }) }
  })
  t.after(() => fixture.close())
  const { stdout, stderr } = await invoke(process.execPath,
    [cli, '--host', fixture.host, '--port', String(fixture.port), '--details'], { timeout: 10000 })
  assert.equal(stderr, '')
  const result = JSON.parse(stdout)
  assert.equal(result.inventoryMatchesLocalFixture, true)
  assert.equal(result.joinVerified, false)
  assert.equal(result.advertisedModIds, mods.length)
  assert.equal(result.channels, channels.length)
  assert.equal(result.requiredChannelsMissingInCoreClient, result.missing.length)
  assert.equal(fixture.evidence.pings, 1)
  assert.deepEqual(fixture.evidence.logins, [])
  assert.deepEqual(fixture.evidence.pluginResponses, [])
  assert.deepEqual(fixture.evidence.errors, [])
})

test('the CLI reports a different pack without trying to join it', async t => {
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, d: compactStatus({ mods: [{ id: 'fixture' }] }) }
  })
  t.after(() => fixture.close())
  await assert.rejects(invoke(process.execPath,
    [cli, '--host', fixture.host, '--port', String(fixture.port), '--details'], { timeout: 10000 }),
  error => {
    assert.equal(error.code, 2, error.stderr)
    const result = JSON.parse(error.stdout)
    assert.equal(result.inventoryMatchesLocalFixture, false)
    assert.equal(result.joinVerified, false)
    assert.deepEqual(result.inventoryDifferences.modIds.added, ['fixture'])
    return true
  })
  assert.equal(fixture.evidence.pings, 1)
  assert.deepEqual(fixture.evidence.logins, [])
})

test('the actual OmniForge client stops before login when PW2 handlers are missing', async t => {
  const { mods, channels } = baseline.inventory
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, d: compactStatus({
      mods: mods.map(([id, marker]) => ({ id, marker: marker ?? undefined })),
      channels: channels.map(([res, version, required]) => ({ res, version, required }))
    }) }
  })
  t.after(() => fixture.close())
  const client = path.resolve(__dirname, '../client/cli.js')
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-pw2-no-auth-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const profiles = path.join(folder, 'profiles')
  await assert.rejects(invoke(process.execPath,
    [client, '--host', fixture.host, '--port', String(fixture.port), '--username', 'PW2Fixture',
      '--profiles-directory', profiles, '--require-keepalive'],
    { timeout: 10000 }),
  error => {
    assert.equal(error.code, 1, error.stderr)
    const result = error.stdout.trim().split('\n').map(line => JSON.parse(line)).at(-1)
    assert.equal(result.event, 'failure')
    assert.equal(result.code, 'REQUIRED_CHANNEL_UNSUPPORTED')
    assert.equal(result.stage, 'preflight')
    assert.equal(error.stderr, '')
    return true
  })
  assert.equal(fixture.evidence.pings, 1)
  assert.deepEqual(fixture.evidence.logins, [])
  assert.deepEqual(fixture.evidence.pluginResponses, [])
  assert.equal(fs.existsSync(profiles), false)
})

test('actual STATUS reaches the SRV target with the original virtual address on the wire', async t => {
  const { runSession } = require('../client/session')
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, channels: [{ res: 'lab:missing', version: '1', required: false }], mods: [] }
  })
  t.after(() => fixture.close())
  await assert.rejects(runSession({ host: 'pw2.example', username: 'FixtureBot', timeout: 2 }, {
    async resolveSrv (name) {
      assert.equal(name, '_minecraft._tcp.pw2.example')
      return [{ name: fixture.host, port: fixture.port, priority: 0, weight: 0 }]
    }
  }), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  assert.equal(fixture.evidence.pings, 1)
  assert.deepEqual(fixture.evidence.handshakes, [
    { serverHost: 'pw2.example', serverPort: 25565, nextState: 1 }
  ])
  assert.deepEqual(fixture.evidence.logins, [])
})
