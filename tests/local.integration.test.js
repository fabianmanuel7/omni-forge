'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UNKNOWN, compactStatus, loginModList, startForgeFixture } = require('./forge-fixture')
const { startVanillaFixture } = require('./vanilla-fixture')
const { runCli, fixtureArgs } = require('./runner')

function failure (run, expected = {}) {
  const debug = JSON.stringify(run)
  assert.equal(run.timedOut, false, debug)
  assert.equal(typeof run.code, 'number', debug)
  assert.notEqual(run.code, 0, debug)
  assert.ok(!run.events.some(event => event.event === 'session_verified'), debug)
  const actual = run.events.find(event => event.event === 'failure')
  assert.ok(actual, debug)
  for (const [key, value] of Object.entries(expected)) assert.equal(actual[key], value, debug)
  return actual
}

test('vanilla wire fixture receives two independent joins, teleport confirms and keepalives', async t => {
  const fixture = await startVanillaFixture()
  t.after(() => fixture.close())
  for (let i = 0; i < 2; i++) {
    const run = await runCli(fixtureArgs(fixture, ['--vanilla', '--require-keepalive']))
    const debug = JSON.stringify(run)
    assert.equal(run.timedOut, false, debug)
    assert.equal(run.code, 0, debug)
    assert.ok(run.events.some(event => event.event === 'spawned'), debug)
    assert.ok(run.events.some(event => event.event === 'session_verified'), debug)
    assert.deepEqual(fixture.errors, [])
    assert.equal(fixture.sessions.length, i + 1)
    const evidence = fixture.sessions[i]
    assert.equal(evidence.username, 'FixtureBot')
    assert.deepEqual(evidence.confirmed, [evidence.teleportSent])
    assert.ok(evidence.keepalive.length >= 2, JSON.stringify(evidence))
    assert.deepEqual(evidence.keepalive, evidence.sentKeepalive.slice(0, evidence.keepalive.length))
  }
})

test('play login without position or a later clean session is not success', async t => {
  const fixture = await startVanillaFixture({ sendPosition: false, disconnectAfterMs: 300 })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture, ['--vanilla', '--require-keepalive']))
  failure(run)
  assert.ok(!run.events.some(event => event.event === 'spawned'), JSON.stringify(run))
  assert.equal(fixture.sessions.length, 1)
  assert.deepEqual(fixture.sessions[0].confirmed, [])
})

test('expanded Forge status rejects an unsupported required channel before any login', async t => {
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, channels: [{ res: UNKNOWN, version: '1', required: false }], mods: [] }
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run, { stage: 'preflight', code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  assert.ok(fixture.evidence.pings > 0)
  assert.deepEqual(fixture.evidence.logins, [])
})

test('packed Forge inventory overrides empty legacy lists and finds its unsupported required channel', async t => {
  const fixture = await startForgeFixture({
    status: {
      fmlNetworkVersion: 3, channels: [], mods: [],
      d: compactStatus({
        mods: [{ id: 'fixture' }],
        channels: [
          { res: UNKNOWN, version: '1', required: false },
          { res: 'other:optional', version: '2', required: true }
        ]
      })
    }
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run, { stage: 'preflight', code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  assert.ok(fixture.evidence.pings > 0)
  assert.deepEqual(fixture.evidence.logins, [])
})

test('malformed packed Forge data cannot be replaced by empty expanded lists', async t => {
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, channels: [], mods: [], d: '\u0001' }
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run, { stage: 'preflight' })
  assert.deepEqual(fixture.evidence.logins, [])
})

test('truncation in packed Forge inventory overrides legacy false', async t => {
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, channels: [], mods: [], truncated: false, d: compactStatus({ truncated: true }) }
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run, { stage: 'preflight' })
  assert.deepEqual(fixture.evidence.logins, [])
})

test('Forge login ModList cannot introduce and reflect an unsupported channel', async t => {
  const fixture = await startForgeFixture({
    loginRequest: loginModList({ channels: [{ res: UNKNOWN, version: '1' }] })
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run, { stage: 'forge_login', code: 'NEGOTIATION_INVENTORY_CHANGED' })
  assert.deepEqual(fixture.evidence.logins, ['FixtureBot'])
  assert.ok(fixture.evidence.pluginResponses.every(reply => !reply.data?.length))
})

test('non-loopback local-test never reaches networking', async () => {
  const run = await runCli(fixtureArgs({ host: '192.0.2.1', port: 25565 }, ['--vanilla']))
  failure(run)
  assert.ok(!run.events.some(event => event.event === 'spawned'), JSON.stringify(run))
})

test('Forge optional unsupported channel can be omitted but is never reflected', async t => {
  const entry = { res: UNKNOWN, version: '1', required: true }
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, channels: [entry], mods: [] },
    loginRequest: loginModList({ channels: [entry] }),
    disconnectOnReply: true
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run)
  assert.deepEqual(fixture.evidence.logins, ['FixtureBot'])
  assert.equal(fixture.evidence.pluginResponses.length, 1, JSON.stringify(run))
  // Forge protocol ModListReply with zero locally implemented mods, zero
  // negotiated channels and zero registry hashes. It must not echo this ad.
  const expected = Buffer.concat([Buffer.from([13]), Buffer.from('fml:handshake'), Buffer.from([4, 2, 0, 0, 0])])
  assert.deepEqual(fixture.evidence.pluginResponses[0].data, expected)
})

test('Forge data pack registry with no local codec is rejected during wire login', async t => {
  const fixture = await startForgeFixture({
    loginRequest: loginModList({ datapacks: ['fixture:unknown_registry'] })
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run, { stage: 'forge_login', code: 'UNSUPPORTED_DATAPACK_REGISTRY' })
  assert.deepEqual(fixture.evidence.logins, ['FixtureBot'])
  assert.ok(fixture.evidence.pluginResponses.every(reply => !reply.data?.length))
})

test('a truncated FML3 ModList cannot become an empty wire login', async t => {
  const fixture = await startForgeFixture({
    loginRequest: loginModList({ datapacks: ['fixture:truncated'] }).subarray(0, -1)
  })
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture))
  failure(run, { stage: 'forge_login', code: 'FML_MESSAGE_REJECTED' })
  assert.deepEqual(fixture.evidence.logins, ['FixtureBot'])
  assert.ok(fixture.evidence.pluginResponses.every(reply => !reply.data?.length))
})
