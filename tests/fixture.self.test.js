'use strict'

const assert = require('node:assert/strict')
const { setTimeout: delay } = require('node:timers/promises')
const { test } = require('node:test')
const mc = require('minecraft-protocol')
const { compactStatus, loginModList, startForgeFixture } = require('./forge-fixture')
const { startVanillaFixture } = require('./vanilla-fixture')

async function waitFor (condition) {
  for (let i = 0; i < 60; i++) {
    if (condition()) return
    await delay(50)
  }
  assert.fail('fixture evidence did not arrive within 3 seconds')
}

test('fixture itself: reference wire client receives position and server records confirms and keepalive', async t => {
  const fixture = await startVanillaFixture()
  t.after(() => fixture.close())
  const client = mc.createClient({ host: fixture.host, port: fixture.port, version: '1.20.1', username: 'RefFixture', auth: 'offline' })
  client.on('position', ({ teleportId }) => client.write('teleport_confirm', { teleportId }))
  client.on('error', err => fixture.errors.push(err))
  await waitFor(() => fixture.sessions[0]?.keepalive.length >= 2)
  assert.deepEqual(fixture.errors, [])
  assert.deepEqual(fixture.sessions[0].confirmed, [1200])
})

test('fixture itself: TCP login query carries synthetic FML3 ModList bytes', async t => {
  const payload = loginModList({ channels: [{ res: 'fixture:synthetic', version: '1' }] })
  const status = { fmlNetworkVersion: 3, channels: [], mods: [], d: compactStatus() }
  const fixture = await startForgeFixture({ status, loginRequest: payload })
  t.after(() => fixture.close())
  const ping = await mc.ping({ host: fixture.host, port: fixture.port, version: '1.20.1' })
  assert.equal(ping.forgeData.d, status.d)
  const client = mc.createClient({ host: fixture.host, port: fixture.port, version: '1.20.1', username: 'RefFixture', auth: 'offline' })
  const packets = []
  client.once('login_plugin_request', packet => packets.push(packet))
  client.on('error', err => fixture.evidence.errors.push(err))
  await waitFor(() => packets.length)
  assert.deepEqual(fixture.evidence.errors, [])
  assert.equal(packets[0].channel, 'fml:loginwrapper')
  assert.deepEqual(packets[0].data, payload)
})
