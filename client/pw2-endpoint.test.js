'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter, once } = require('node:events')
const { mkdtempSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { selectSrv, resolveEndpoint } = require('./endpoint')
const { runSession } = require('./session')

const srv = (name, port, priority, weight) => ({ name, port, priority, weight })
const forgeStatus = {
  version: { protocol: 763 },
  forgeData: { fmlNetworkVersion: 3, channels: [], mods: [] }
}

test('SRV selects one record at the lowest priority and honors its weight', () => {
  const records = [srv('lower.example', 26000, 2, 200),
    srv('first.example', 26001, 1, 3), srv('second.example', 26002, 1, 1)]
  assert.deepEqual(selectSrv(records, bound => { assert.equal(bound, 4); return 2 }),
    { host: 'first.example', port: 26001 })
  assert.deepEqual(selectSrv(records, () => 3), { host: 'second.example', port: 26002 })
  assert.deepEqual(selectSrv([srv('first.example', 26001, 0, 0), srv('second.example', 26002, 0, 0)],
    bound => { assert.equal(bound, 2); return 1 }), { host: 'second.example', port: 26002 })
  assert.throws(() => selectSrv([srv('.', 0, 0, 0)]), /unavailable/)
  assert.throws(() => selectSrv([srv('path/invalid', 26000, 0, 0)]), /Invalid/)
  assert.throws(() => selectSrv([srv('first.example', 0, 0, 0)]), /Invalid/)
})

test('SRV falls back only when absent; literal IP and explicit port do not query it', async () => {
  const hostname = 'example.test'
  const direct = { host: hostname, port: 25565 }
  for (const code of ['ENOTFOUND', 'ENODATA']) {
    const result = await resolveEndpoint(hostname, 25565, {
      srv: true, resolveSrv: async () => { throw Object.assign(new Error(code), { code }) }
    })
    assert.deepEqual(result, direct)
  }
  const fail = () => assert.fail('Unexpected DNS query')
  assert.deepEqual(await resolveEndpoint(hostname, 25565, { srv: false, resolveSrv: fail }), direct)
  assert.deepEqual(await resolveEndpoint('127.0.0.1', 25565, { srv: true, resolveSrv: fail }),
    { host: '127.0.0.1', port: 25565 })
  await assert.rejects(resolveEndpoint(hostname, 25565, {
    srv: true, resolveSrv: async () => { throw Object.assign(new Error('temporary'), { code: 'SERVFAIL' }) }
  }), /temporary/)
})

test('status and authenticated login dispatch to the same selected SRV endpoint; keep virtual host', async t => {
  const profileFolder = mkdtempSync(join(tmpdir(), 'omni-pw2-endpoint-'))
  t.after(() => rmSync(profileFolder, { recursive: true, force: true }))
  const signal = new AbortController()
  const targets = []
  const client = new EventEmitter()
  client.setSocket = () => {}
  let lookups = 0
  let auth
  const rejected = assert.rejects(runSession({
    host: 'world.example', username: 'LabPlayer', profilesFolder: profileFolder, timeout: 2, signal: signal.signal
  }, {
    async resolveSrv (name) {
      assert.equal(name, '_minecraft._tcp.world.example')
      assert.equal(++lookups, 1)
      return [srv('instance.example', 26000, 1, 0)]
    },
    openSocket (target) {
      targets.push(target)
      return { destroyed: false, destroy () { this.destroyed = true } }
    },
    protocol: {
      async ping (options) {
        assert.equal(options.host, 'world.example')
        assert.equal(options.port, 25565)
        options.connect(client)
        return forgeStatus
      },
      createClient (options) {
        auth = options.auth
        assert.equal(options.host, 'world.example')
        assert.equal(options.port, 25565)
        options.connect(client)
        queueMicrotask(() => client.emit('ready-for-test'))
        return client
      }
    }
  }), { code: 'ABORTED' })
  await once(client, 'ready-for-test')
  signal.abort()
  await rejected
  assert.equal(auth, 'microsoft')
  assert.equal(targets.length, 2)
  assert.equal(targets[0], targets[1])
  assert.deepEqual(targets[0], { host: 'instance.example', port: 26000 })
})

test('incompatible status on an SRV endpoint never initializes authentication', async () => {
  await assert.rejects(runSession({ host: 'world.example', username: 'LabPlayer', timeout: 2 }, {
    async resolveSrv () { return [srv('instance.example', 26000, 1, 0)] },
    protocol: {
      async ping () {
        return {
          ...forgeStatus, forgeData: {
            ...forgeStatus.forgeData, channels: [{ name: 'lab:missing', version: '1', required: false }]
          }
        }
      },
      createClient () { assert.fail('No auth on incompatible status') }
    }
  }), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
})

test('an unexpected authenticated Java identity is stopped before opening a login socket', async t => {
  const profileFolder = mkdtempSync(join(tmpdir(), 'omni-pw2-identity-'))
  t.after(() => rmSync(profileFolder, { recursive: true, force: true }))
  await assert.rejects(runSession({
    host: '127.0.0.1', username: 'FixtureLookup', expectPlayer: 'LabPlayer',
    profilesFolder: profileFolder, timeout: 2
  }, {
    openSocket () { assert.fail('Wrong Java profile cannot open an authenticated login socket') },
    protocol: {
      async ping () { return forgeStatus },
      createClient (options) {
        assert.equal(options.auth, 'microsoft')
        const client = new EventEmitter()
        client.username = 'OtherPlayer'
        queueMicrotask(() => options.connect(client))
        return client
      }
    }
  }), { stage: 'authentication', code: 'WRONG_PLAYER_IDENTITY' })
})
