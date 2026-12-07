'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { buildPolicy, checkStatus } = require('./policy')
const { normalize } = require('./session')
const { Reader, integer, str, list, mapPairs, wrap } = require('./codecs')
const { attachFml3, parseModList } = require('./fml3')
const { parseForgeServerConfig } = require('./forge-config')

const inv = (channels = []) => ({ version: { protocol: 763 },
  forgeData: { fmlNetworkVersion: 3, channels, mods: [] } })

test('preflight distinguishes required, absent-allowed and FML inventory truncation', () => {
  const policy = buildPolicy()
  assert.throws(() => checkStatus(inv([{ res: 'alpha:main', version: '1', required: false }]), policy, {}), {
    code: 'REQUIRED_CHANNEL_UNSUPPORTED'
  })
  assert.equal(checkStatus(inv([{ res: 'alpha:main', version: '1', required: true }]), policy, {}).channels.size, 1)
  const packed = { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, d: 'x' } }
  assert.throws(() => checkStatus(packed, policy, {}, () => ({ truncated: true, channels: [], mods: [] })), {
    code: 'INCOMPLETE_FML_STATUS'
  })
})

test('refuses loopback test auth for nonliteral loopback', () => {
  for (const host of ['localhost', '127.0.0.2', 'example.org']) {
    assert.throws(() => normalize({ host, localTest: true, username: 'LocalBot' }), { code: 'LOCAL_ONLY_AUTH' })
  }
  assert.equal(normalize({ host: '::1', localTest: true, username: 'LocalBot' }).port, 25565)
})

test('profile cannot claim channels or mod identities without a local handler', () => {
  assert.throws(() => buildPolicy({ channels: { 'alpha:main': '1' } }), { code: 'HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ mods: ['alpha'] }), { code: 'MOD_HANDLER_MISSING' })
  assert.throws(() => buildPolicy({ channels: { 'fml:handshake': 'FML3' } }), { code: 'PROFILE_INVALID' })
})

test('bounded malformed VarInt, invalid UTF-8 and trailing bytes', () => {
  assert.throws(() => new Reader(Buffer.from([128])).count(), /end/)
  assert.throws(() => new Reader(Buffer.from([255, 255, 255, 255, 255, 0])).count(), /Oversized/)
  assert.throws(() => new Reader(Buffer.from([2, 0xc0, 0x80])).string())
  assert.throws(() => new Reader(Buffer.from([0])).finish(), /trailing/)
})

test('ModList parser requires the fourth registry section for 1.20.1', () => {
  assert.throws(() => parseModList(new Reader(Buffer.alloc(3))), /end/)
  assert.deepEqual(parseModList(new Reader(Buffer.alloc(4))).dataRegistries, [])
})

test('Forge profile only responds with implemented channels, never reflection', () => {
  const client = new EventEmitter()
  const replies = []
  const errors = []
  client.write = (_, packet) => replies.push(packet)
  const policy = buildPolicy()
  const inventory = checkStatus(inv([{ res: 'alpha:main', version: '99', required: true }]), policy, {})
  const fml = attachFml3(client, { inventory, policy, onFailure: e => errors.push(e), report: () => {} })
  const payload = Buffer.concat([integer(1), list(['alpha'], str), mapPairs([['alpha:main', '99'], ['fml:handshake', 'FML3']]), Buffer.alloc(2)])
  client.emit('login_plugin_request', { messageId: 4, channel: 'fml:loginwrapper', data: wrap('fml:handshake', payload) })
  assert.equal(errors.length, 0)
  assert.equal(replies.length, 1)
  const outer = new Reader(replies[0].data)
  assert.equal(outer.resource(), 'fml:handshake')
  const reply = new Reader(outer.bytes())
  assert.equal(reply.byte(), 2)
  assert.deepEqual(reply.list(r => r.string()), [])
  assert.deepEqual(reply.list(r => [r.resource(), r.string()]), [['fml:handshake', 'FML3']])
  assert.equal(reply.byte(), 0)
  reply.finish()
  fml.validatePlayStart()
})

test('FML does not answer unexpected login channels or before completing its preflight', () => {
  const client = new EventEmitter()
  client.write = () => assert.fail('Unexpected reply')
  const policy = buildPolicy()
  const errors = []
  const fml = attachFml3(client, { inventory: checkStatus(inv(), policy, {}), policy,
    onFailure: e => errors.push(e), report: () => {} })
  client.emit('login_plugin_request', { messageId: 1, channel: 'alpha:unsafe', data: Buffer.alloc(0) })
  assert.equal(errors[0].code, 'UNKNOWN_LOGIN_CHANNEL')
  assert.throws(() => fml.validatePlayStart(), { code: 'INVALID_FML_SEQUENCE' })
})

test('an explicit native login extension is only reached after Forge registry validation', () => {
  const ext = 'fabric_networking_api_v1:early_registration'
  let calls = 0
  const query = { messageId: 12, data: Buffer.from([0]), channel: ext }
  const open = () => {
    const client = new EventEmitter()
    const replies = []
    const errors = []
    client.write = (_, packet) => replies.push(packet)
    const policy = buildPolicy()
    attachFml3(client, { inventory: checkStatus(inv(), policy, {}), policy,
      onFailure: e => errors.push(e), report: () => {},
      localLoginExtensions: new Map([[ext, payload => {
        calls++
        assert.deepEqual(payload, Buffer.from([0]))
        return Buffer.from([0])
      }]]) })
    return { replies, errors, emit: packet => client.emit('login_plugin_request', packet) }
  }
  const incomplete = open()
  incomplete.emit(query)
  assert.equal(incomplete.errors.at(-1).code, 'UNKNOWN_LOGIN_CHANNEL')
  assert.equal(calls, 0)
  const listPayload = Buffer.concat([integer(1), list([], str), mapPairs([]), list(['minecraft:item'], str), list([], str)])
  const snapshot = Buffer.concat([integer(3), str('minecraft:item'), Buffer.from([0])])
  const listQuery = { messageId: 10, channel: 'fml:loginwrapper', data: wrap('fml:handshake', listPayload) }
  const snapshotQuery = { messageId: 11, channel: 'fml:loginwrapper', data: wrap('fml:handshake', snapshot) }
  const unvalidated = open()
  unvalidated.emit(listQuery)
  unvalidated.emit(query)
  assert.equal(unvalidated.errors.at(-1).code, 'UNKNOWN_LOGIN_CHANNEL')
  unvalidated.emit(snapshotQuery)
  unvalidated.emit(query)
  assert.equal(calls, 0)
  const valid = open()
  valid.emit(listQuery)
  valid.emit(snapshotQuery)
  valid.emit(query)
  assert.equal(calls, 1)
  assert.deepEqual(valid.replies.at(-1), { messageId: 12, data: Buffer.from([0]) })
})

test('Forge config parser rejects unsupported config and never writes paths', () => {
  assert.throws(() => parseForgeServerConfig(Buffer.from('[server]\ninvalid = true')), /Unsupported Forge/)
  const raw = Buffer.from('[server]\nremoveErroringBlockEntities = false\nremoveErroringEntities = false\nfullBoundingBoxLadders = false\nadvertiseDedicatedServerToLan = false\nuseItemWithDurationZero = false\nzombieBaseSummonChance = 0.1\nzombieBabyChance = 0.05\npermissionHandler = "forge:default_handler"')
  assert.equal(parseForgeServerConfig(raw).zombieBabyChance, 0.05)
})

test('stock Ore/tool tier order preserves order and refuses unimplemented extra tiers', () => {
  const { decodeTierOrder } = require('./forge-stock')
  const stock = ['wood', 'gold', 'stone', 'iron', 'diamond', 'netherite'].map(n => 'minecraft:' + n)
  const packet = order => Buffer.concat([integer(0), list(order, str)])
  assert.deepEqual(decodeTierOrder(packet(stock)), stock)
  assert.throws(() => decodeTierOrder(packet([...stock, 'alpha:tier'])), /unimplemented mod tier/)
  assert.throws(() => decodeTierOrder(Buffer.concat([packet(stock), Buffer.from([0])])), /trailing/)
})

test('stock registry maps actual IDs and rejects unsupported custom mappings', () => {
  const { installBaseRegistry } = require('./forge-stock')
  const basic = { aliases: new Map(), overrides: new Map(), blocked: [] }
  const data = installBaseRegistry('minecraft:recipe_serializer', {
    ...basic, entries: new Map([['minecraft:crafting_shapeless', 7]])
  })
  assert.equal(data.identifiers.get('minecraft:crafting_shapeless'), 7)
  assert.equal(data.ids.get(7), 'minecraft:crafting_shapeless')
  assert.throws(() => installBaseRegistry('minecraft:recipe_serializer',
    { ...basic, entries: new Map([['alpha:serializer', 7]]) }), /Unsupported entry/)
})

test('session preflight defers login and Forge dependencies until needed', () => {
  // Test from a fresh process: other tests intentionally load the Forge path.
  const { spawnSync } = require('node:child_process')
  const entry = require.resolve('./session')
  const script = `
    const assert = require('node:assert/strict')
    const { once } = require('node:events')
    const net = require('node:net')
    const { runSession } = require(${JSON.stringify(entry)})
    const loaded = id => Boolean(require.cache[require.resolve(id)])
    const fml = ${JSON.stringify(require.resolve('./fml3'))}
    const ping = ${JSON.stringify(require.resolve('minecraft-protocol/src/ping'))}
    const auth = ${JSON.stringify(require.resolve('minecraft-protocol/src/client/microsoftAuth'))}
    const server = ${JSON.stringify(require.resolve('minecraft-protocol/src/createServer'))}
    const input = { username: 'LocalBot', localTest: true, timeout: 2 }
    async function check () {
      await assert.rejects(runSession({ ...input, port: 0 }), { code: 'INVALID_LIMITS' })
      assert.equal(loaded(ping), false)
      await assert.rejects(runSession(input, { protocol: {
        async ping () {
          return { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3,
            channels: [{ name: 'fixture:unimplemented', version: '1', required: false }], mods: [] } }
        },
        createClient () { assert.fail('Rejected status cannot initialize a client') }
      } }), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
      assert.equal(loaded(ping), false)
      const peer = net.createServer(socket => { socket.on('error', () => {}); socket.end() })
      peer.listen(0, '127.0.0.1')
      await once(peer, 'listening')
      try {
        await assert.rejects(runSession({ ...input, port: peer.address().port }), { code: 'STATUS_UNAVAILABLE' })
      } finally { peer.close() }
      assert.equal(loaded(ping), true)
      assert.equal(loaded(fml), false)
      assert.equal(loaded(auth), false)
      assert.equal(loaded(server), false)
    }
    check().catch(err => { console.error(err); process.exitCode = 1 })`
  const run = spawnSync(process.execPath, ['-e', script], { timeout: 10_000, encoding: 'utf8' })
  assert.equal(run.status, 0, run.error?.message ?? run.stderr)
})
