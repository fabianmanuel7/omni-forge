'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { performance } = require('node:perf_hooks')
const { createLabProof } = require('./pw2-lab-proof')

const origin = { x: -16.125, y: 63, z: 2.25, yaw: 67, pitch: -2 }
const login = { entityId: 123456789, worldName: 'minecraft:overworld' }
const emptySection = Buffer.alloc(24 * 8)
const arrival = { ...origin, teleportId: 7654321, flags: 0 }
const chunk = { x: -2, z: 0, chunkData: emptySection }
const echo = { ...origin, onGround: false }
const move = { x: origin.x + 0.0625, y: origin.y, z: origin.z, onGround: true }
const end = 'omni-session-ended'
const keepAliveId = [-1, -123456]

function setup (t) {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const client = Object.assign(new EventEmitter(), {
    state: 'play',
    write (name, packet) {
      if (name === 'failed') throw new Error('write failure')
      return this
    }
  })
  const original = client.write
  const proof = createLabProof(client)
  const send = (name, p) => client.write(name, p)
  const receive = (name, p, state = 'play') => client.emit('packet', p, { state, name })
  const tick = ms => { now += ms }
  const ping = (ms, id = keepAliveId) => {
    tick(ms)
    receive('keep_alive', { keepAliveId })
    send('keep_alive', { keepAliveId: id })
  }
  const spawn = (dest = arrival, terrain = chunk) => {
    receive('login', login)
    receive('position', dest)
    send('teleport_confirm', { teleportId: dest.teleportId })
    send('position_look', echo)
    receive('map_chunk', terrain)
  }
  const finish = (ms, reason = end) => { tick(ms); client.emit('end', reason) }
  return { client, original, send, receive, tick, ping, spawn, finish, proof }
}

test('pinned 1.20.1 deserializer and vanilla keepalive produce proof without any socket or observer writes', t => {
  const mc = require('../client/node_modules/minecraft-protocol')
  const keepAlive = require('../client/node_modules/minecraft-protocol/src/client/keepalive')
  const client = new mc.Client(false, '1.20.1', undefined, true)
  const original = client.write
  let now = 200, output = 0
  t.mock.method(performance, 'now', () => now)
  const proof = createLabProof(client)
  client.state = 'play'
  client.serializer.on('data', () => { output++ })
  keepAlive(client, {})
  const wire = mc.createSerializer({ isServer: true, version: '1.20.1', state: 'play' })
  const receive = (name, params) => client.deserializer.write(wire.createPacketBuffer({ name, params }))
  const nbt = { type: 'compound', name: '', value: {} }
  receive('login', {
    ...login, isHardcore: false, gameMode: 0, previousGameMode: -1, worldNames: [login.worldName],
    dimensionCodec: nbt, worldType: login.worldName, hashedSeed: [0, 0], maxPlayers: 5,
    viewDistance: 6, simulationDistance: 6, reducedDebugInfo: false, enableRespawnScreen: true,
    isDebug: false, isFlat: false, portalCooldown: 0
  })
  receive('map_chunk', {
    ...chunk, heightmaps: nbt, blockEntities: [], skyLightMask: [], blockLightMask: [],
    emptySkyLightMask: [], emptyBlockLightMask: [], skyLight: [], blockLight: []
  })
  receive('position', arrival)
  assert.equal(output, 0)
  client.write('teleport_confirm', { teleportId: arrival.teleportId })
  client.write('position_look', echo)
  client.write('position', move)
  for (let i = 1; i <= 60; i++) {
    now += 15000
    receive('keep_alive', { keepAliveId: [-1, -i] })
  }
  client.emit('end', end)
  const s = proof.assertComplete(900)
  assert.equal(s.elapsedMs, 900000)
  assert.equal(s.keepaliveReplies, 60)
  assert.equal(s.horizontalMoves, 1)
  assert.equal(s.positionEchoes, 1)
  assert.equal(s.maxKeepaliveGapMs, 15000)
  assert.equal(output, 63)
  assert.equal(client.write, original)
  assert.equal(Object.hasOwn(client, 'write'), false)
})

test('isolated snapshots retain no identifiers and freeze on end; write preserves this, return, errors and ownership', t => {
  const { client, original, send, receive, tick, spawn, ping, finish, proof } = setup(t)
  const actor = {}
  assert.equal(client.write.call(actor, 'position', move), actor)
  assert.throws(() => send('failed', {}), /write failure/)
  tick(5000)
  spawn()
  assert.equal(send('position', move), client)
  ping(15000, -123456n)
  ping(15000)
  assert.throws(() => proof.assertComplete(30), /planned session end/)
  finish(4900)
  assert.equal(client.write, original)
  assert.equal(client.listenerCount('packet'), 0)
  const s = proof.assertComplete(35)
  assert.equal(s.elapsedMs, 34900)
  assert.doesNotMatch(JSON.stringify(s), /123456|7654321|-16\.125|minecraft:overworld/)
  tick(900000)
  receive('disconnect', { reason: 'should not leak' })
  send('position', move)
  assert.deepEqual(proof.snapshot(), s)
  s.joined = false
  assert.equal(proof.snapshot().joined, true)
  assert.throws(() => proof.assertComplete(36), /early/)
  for (const value of [0, -1, 1.5, 901, NaN, undefined]) assert.throws(() => proof.assertComplete(value), RangeError)
})

test('login phase, unrelated chunks, empty chunk, repeated coordinates, fall or camera movement are not enough', t => {
  for (const mode of ['login', 'wrong chunk', 'empty chunk', 'repeat', 'fall', 'look', 'unload', 'no writer']) {
    const { client, receive, send, spawn, ping, finish, proof } = setup(t)
    if (mode === 'login') {
      receive('login', login, 'login')
      receive('position', arrival)
    } else spawn(arrival, mode === 'wrong chunk' ? { ...chunk, x: -1 } : mode === 'empty chunk' ? { ...chunk, chunkData: Buffer.alloc(0) } : chunk)
    if (mode === 'unload') receive('unload_chunk', { chunkX: -2, chunkZ: 0 })
    if (mode === 'no writer') client.serializer = { writable: false }
    if (mode === 'repeat') send('position_look', echo)
    else if (mode === 'look') send('look', { yaw: 90, pitch: 3, onGround: true })
    else send('position', mode === 'fall' ? { ...echo, y: 60 } : move)
    client.serializer = { writable: true }
    ping(15000)
    finish(5000)
    assert.throws(() => proof.assertComplete(20), /Incomplete/, mode)
  }
})

test('teleport proof checks order, exact target, flags, and matching confirmations', t => {
  for (const mode of ['no confirm', 'wrong id', 'missing look', 'wrong yaw', 'wrong position', 'grounded', 'unresolved flags', 'duplicate']) {
    const { receive, send, ping, finish, proof } = setup(t)
    receive('login', login)
    receive('position', mode === 'unresolved flags' ? { ...arrival, flags: 1 } : arrival)
    if (mode !== 'no confirm') send('teleport_confirm', { teleportId: mode === 'wrong id' ? 0 : arrival.teleportId })
    if (mode === 'duplicate') send('teleport_confirm', { teleportId: arrival.teleportId })
    send(mode === 'missing look' ? 'position' : 'position_look',
      { ...echo, yaw: mode === 'wrong yaw' ? 0 : echo.yaw, x: mode === 'wrong position' ? 1 : echo.x, onGround: mode === 'grounded' })
    receive('map_chunk', chunk)
    send('position', move)
    ping(15000)
    finish(5000)
    assert.throws(() => proof.assertComplete(20), /Incomplete/, mode)
  }
})

test('server correction requires fresh displacement; subsequent relative sync uses last sent coordinates', t => {
  for (const retry of [false, true]) {
    const { receive, send, spawn, ping, finish, proof } = setup(t)
    spawn()
    send('position', move)
    ping(1000)
    receive('position', { ...arrival, x: -0.0625, yaw: -2, flags: 9, teleportId: 2 })
    send('teleport_confirm', { teleportId: 2 })
    send('position_look', { ...echo, yaw: echo.yaw - 2 })
    if (retry) send('position', move)
    ping(15000)
    finish(4000)
    if (retry) assert.equal(proof.assertComplete(20).positionEchoes, 2)
    else assert.throws(() => proof.assertComplete(20), /no horizontal/)
  }
})

test('a step repeated after reloading terrain or a delayed answer to an earlier challenge is not fresh evidence', t => {
  const a = setup(t)
  a.spawn()
  a.receive('unload_chunk', { chunkX: -2, chunkZ: 0 })
  assert.equal(a.proof.snapshot().spawnChunk, false)
  a.send('position', move)
  a.receive('map_chunk', chunk)
  a.send('position', move)
  a.ping(15000)
  a.finish(5000)
  assert.throws(() => a.proof.assertComplete(20), /no horizontal/)

  const b = setup(t)
  b.spawn()
  b.receive('keep_alive', { keepAliveId })
  b.send('position', move)
  b.send('keep_alive', { keepAliveId })
  b.finish(20000)
  assert.throws(() => b.proof.assertComplete(20), /missing keepalive/)

  const c = setup(t)
  c.spawn()
  c.send('position', move)
  c.receive('keep_alive', { keepAliveId })
  c.tick(15000)
  c.send('keep_alive', { keepAliveId })
  c.ping(17000)
  c.finish(3000)
  assert.throws(() => c.proof.assertComplete(35), /gap/)
})

test('one early heartbeat, invalid replies, idle tail, unexpected termination and respawns cannot verify a session', t => {
  for (const mode of ['missing', 'wrong high bits', 'wrong low bits', 'bad input', 'no response', 'early', 'gap', 'ended', 'rejoin', 'disconnect', 'respawn']) {
    const { receive, send, spawn, ping, finish, proof } = setup(t)
    spawn()
    if (mode === 'early') ping(1)
    send('position', move)
    if (mode === 'wrong high bits') ping(1, [0, -123456])
    else if (mode === 'wrong low bits') ping(1, [-1, 123456])
    else if (mode === 'bad input') receive('keep_alive', { keepAliveId: [1] })
    else if (mode === 'no response') receive('keep_alive', { keepAliveId })
    else if (mode === 'gap') ping(32000)
    else if (!['missing', 'early'].includes(mode)) ping(15000)
    if (mode === 'disconnect' || mode === 'respawn') receive(mode, {})
    if (mode === 'rejoin') receive('login', login)
    finish(20000, mode === 'ended' ? 'socketClosed' : end)
    assert.throws(() => proof.assertComplete(20), /Incomplete/, mode)
  }
  const { spawn, send, ping, finish, proof } = setup(t)
  spawn()
  send('position', move)
  ping(15000)
  finish(885000)
  assert.throws(() => proof.assertComplete(900), /gap/)
})

test('second connection cannot borrow first session evidence; downstream wrappers remain intact', t => {
  const a = setup(t)
  a.spawn()
  a.send('position', move)
  a.ping(15000)
  a.finish(5000)
  const b = setup(t)
  const downstream = b.client.write.bind(b.client)
  b.client.write = downstream
  b.finish(20000)
  assert.equal(a.proof.assertComplete(20).chunks, 1)
  assert.throws(() => b.proof.assertComplete(20), /no PLAY login/)
  assert.equal(b.client.write, downstream)
})

const marker = 'PW2-LAB-RECONNECT'
const labReason = JSON.stringify({ text: marker })

function beforeKick (t, seconds = 115) {
  const run = setup(t)
  run.spawn()
  run.send('position', move)
  for (let n = 0; n < 7; n++) run.ping(15000)
  run.tick((seconds - 105) * 1000)
  return run
}

test('server reconnect requires exactly the isolated PLAY kick, a real close and at least 115 s before that kick', t => {
  for (const reason of [labReason, JSON.stringify(marker)]) {
    const { receive, finish, proof } = beforeKick(t)
    receive('kick_disconnect', { reason })
    assert.throws(() => proof.assertServerClose(120), /no verified/)
    finish(7000, 'socketClosed')
    const verified = proof.assertServerClose(120)
    assert.equal(verified.elapsedMs, 115000)
    assert.equal(verified.labKick, true)
    assert.equal(verified.serverClose, true)
    assert.equal(verified.cleanEnd, false)
    assert.equal(verified.keepaliveReplies, 7)
    assert.throws(() => proof.assertComplete(115), /planned/)
    assert.throws(() => proof.assertServerClose(121), /early/)
    assert.throws(() => proof.assertServerClose(0), RangeError)
    assert.doesNotMatch(JSON.stringify(verified), /PW2-LAB|123456|7654321/)
  }
  const early = beforeKick(t, 114.999)
  early.receive('kick_disconnect', { reason: labReason })
  early.finish(6000, 'socketClosed')
  assert.throws(() => early.proof.assertServerClose(120), /early/)
})

test('no wrong reason, premature client stop, bare EOF, duplicate or post-kick packet can pass for a lab reconnect', t => {
  for (const reason of [undefined, marker, 'not-json', '{"text":"do-not-retry","text":"PW2-LAB-RECONNECT"}', JSON.stringify({ text: marker + '!' }),
    JSON.stringify({ text: marker, extra: [{ text: 'private' }] }), JSON.stringify({ translate: marker }),
    JSON.stringify({ text: 'maintenance' }), JSON.stringify([marker])]) {
    const run = beforeKick(t)
    run.receive('kick_disconnect', { reason })
    run.finish(0, 'socketClosed')
    assert.throws(() => run.proof.assertServerClose(120))
    assert.doesNotMatch(JSON.stringify(run.proof.snapshot()), /maintenance|private|PW2-LAB/)
  }
  for (const mode of ['login', 'disconnect', 'duplicate', 'write', 'late', 'destroyed', 'ended', 'local', 'eof', 'planned']) {
    const { client, receive, send, finish, proof } = beforeKick(t, 120)
    if (mode === 'destroyed') client.socket = { destroyed: true }
    if (mode === 'ended') client.serializer = { writableEnded: true }
    if (mode === 'local') client._endReason = undefined
    if (mode !== 'eof') receive(mode === 'disconnect' ? 'disconnect' : 'kick_disconnect', { reason: labReason }, mode === 'login' ? 'login' : 'play')
    if (mode === 'duplicate') receive('kick_disconnect', { reason: labReason })
    if (mode === 'write') send('position', move)
    if (mode === 'late') receive('map_chunk', chunk)
    finish(0, mode === 'planned' ? end : 'socketClosed')
    assert.throws(() => proof.assertServerClose(120), /Incomplete/, mode)
    assert.throws(() => proof.assertComplete(120), /Incomplete/, mode)
  }
})

async function controlSession (t, kicked) {
  const { Duplex } = require('node:stream')
  const { runSession } = require('../client/session')
  const { attachMovement } = require('./pw2-connect-lab')
  const mc = require('../client/node_modules/minecraft-protocol')
  const keepAlive = require('../client/node_modules/minecraft-protocol/src/client/keepalive')
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] })
  t.mock.method(performance, 'now', () => Date.now())
  // Vanilla control exercises the production session timer and FIN path.
  // No actual network, authentication, Forge admission or PW2 result here.
  const transport = new Duplex({
    read () {},
    write (_bytes, _encoding, done) { done() },
    final (done) { this.push(null); done() }
  })
  const client = new mc.Client(false, '1.20.1', undefined, true)
  const proof = createLabProof(client)
  const outgoing = mc.createDeserializer({ isServer: true, state: 'play', version: '1.20.1' })
  const packets = []
  const session = runSession({
    localTest: true, vanilla: true, username: 'PW2OfflineLab', duration: kicked ? 145 : 35, requireKeepalive: true
  }, {
    openSocket: () => transport,
    protocol: {
      async ping () { return { version: { protocol: 763 } } },
      createClient (opts) {
        client.username = opts.username
        opts.connect(client)
        client.state = 'play'
        client.serializer.on('data', data => packets.push(outgoing.parsePacketBuffer(data).data))
        keepAlive(client, opts)
        attachMovement(client, proof)
        return client
      }
    }
  })
  await new Promise(resolve => setImmediate(resolve))
  const incoming = (name, params) => {
    client.emit('packet', params, { name, state: 'play' })
    client.emit(name, params)
  }
  incoming('login', login)
  incoming('position', arrival)
  await Promise.resolve()
  t.mock.timers.tick(1500)
  assert.deepEqual(packets.map(p => p.name), ['settings', 'teleport_confirm', 'position_look'])
  incoming('map_chunk', chunk)
  t.mock.timers.tick(100)
  assert.deepEqual(packets.at(-1), { name: 'position', params: { ...move, x: origin.x - 0.0625 } })
  t.mock.timers.tick(13400)
  incoming('keep_alive', { keepAliveId })
  t.mock.timers.tick(15000)
  incoming('keep_alive', { keepAliveId: [1, 0] })
  if (kicked) {
    for (let n = 0; n < 6; n++) {
      t.mock.timers.tick(15000)
      incoming('keep_alive', { keepAliveId: [1, n + 1] })
    }
    const rejected = assert.rejects(session, { code: 'SERVER_DISCONNECTED', message: marker })
    const closed = new Promise(resolve => client.once('end', resolve))
    const wire = mc.createSerializer({ isServer: true, version: '1.20.1', state: 'play' })
    client.deserializer.write(wire.createPacketBuffer({ name: 'kick_disconnect', params: { reason: labReason } }))
    await rejected
    assert.equal(await closed, 'socketClosed')
    const first = proof.assertServerClose(120)
    assert.equal(first.elapsedMs, 120000)
    assert.equal(first.keepaliveReplies, 8)
    assert.equal(first.horizontalMoves, 1)
    assert.equal(packets.length, 12)
    assert.throws(() => proof.assertComplete(120), /planned/)
    return
  }
  t.mock.timers.tick(5000)
  const result = await session
  assert.equal(result.forcedTcpClose, false)
  assert.equal(result.elapsedMs, 35000)
  assert.equal(result.keepalives, 2)
  assert.equal(proof.assertComplete(35).horizontalMoves, 1)
  assert.throws(() => proof.assertServerClose(35), /no verified/)
  assert.equal(packets.length, 6)
}

test('runSession and the lab movement helper agree on the actual confirm, echo, delayed step and planned close in memory',
  t => controlSession(t, false))
test('pinned PLAY kick decoded after 120 simulated seconds is recognized despite runSession rejecting before socket close',
  t => controlSession(t, true))
