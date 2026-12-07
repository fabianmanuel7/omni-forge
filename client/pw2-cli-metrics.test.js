'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { UNKNOWN, startForgeFixture } = require('../tests/forge-fixture')
const { startVanillaFixture } = require('../tests/vanilla-fixture')
const { runCli, fixtureArgs } = require('../tests/runner')

function checkMetrics (run, stage, status) {
  assert.equal(run.timedOut, false, JSON.stringify(run))
  const rows = run.events.filter(row => row.event === 'ram_metrics')
  assert.equal(rows.length, 1, JSON.stringify(run))
  const metric = rows[0]
  assert.equal(run.events.at(-1), metric)
  assert.deepEqual(Object.keys(metric).sort(), ['event', 'maxRssKiB', 'rssBytes', 'stage', 'status'])
  assert.equal(metric.stage, stage)
  assert.equal(metric.status, status)
  assert.ok(Number.isSafeInteger(metric.maxRssKiB) && metric.maxRssKiB > 0)
  assert.ok(Number.isSafeInteger(metric.rssBytes) && metric.rssBytes > 0)
  return metric
}

test('RAM metrics are opt-in and report the failed preflight without logging extra data', async t => {
  const fixture = await startForgeFixture({
    status: { fmlNetworkVersion: 3, channels: [{ res: UNKNOWN, version: '1', required: false }], mods: [] }
  })
  t.after(() => fixture.close())
  const args = fixtureArgs(fixture)
  const measured = await runCli([...args, '--ram-metrics'])
  const control = await runCli(args)
  for (const run of [measured, control]) {
    assert.equal(run.code, 1)
    assert.equal(run.events[0].code, 'REQUIRED_CHANNEL_UNSUPPORTED')
    assert.equal(run.stderr, '')
  }
  assert.deepEqual(control.events.map(event => event.event), ['failure'])
  checkMetrics(measured, 'preflight', 'failure')
  assert.equal(fixture.evidence.pings, 2)
  assert.deepEqual(fixture.evidence.logins, [])
})

test('RAM metrics follow a successful and clean loopback play session', async t => {
  const fixture = await startVanillaFixture()
  t.after(() => fixture.close())
  const run = await runCli(fixtureArgs(fixture, ['--vanilla', '--require-keepalive', '--ram-metrics']))
  assert.equal(run.code, 0, JSON.stringify(run))
  const verified = run.events.at(-2)
  assert.equal(verified.event, 'session_verified')
  const metric = checkMetrics(run, 'play', 'success')
  assert.ok(metric.maxRssKiB >= verified.maxRssKiB)
  assert.deepEqual(fixture.errors, [])
  assert.equal(fixture.sessions[0].ended, true)
})

test('RAM metrics are listed in help, but requesting help does not emit them', async () => {
  const run = await runCli(['--help', '--ram-metrics'])
  assert.equal(run.code, 0)
  assert.match(run.stdout, /\[--ram-metrics\]/)
  assert.deepEqual(run.events, [])
  assert.equal(run.stderr, '')
})
