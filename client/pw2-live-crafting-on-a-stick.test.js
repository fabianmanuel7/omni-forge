'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createDeserializer } = require('minecraft-protocol/src/transforms/serializer')
const { proto } = require('prismarine-nbt')
const { runSession } = require('./session')
const { capabilityVersion, buildPolicy } = require('./policy')
const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
const { integer, str, list, mapPairs, wrap } = require('./codecs')
const { compactStatus } = require('../tests/forge-fixture')
const stock = require('../evidence/prehistoric-world-2-9.3.0.json').inventory
const originalEarly = require('../evidence/fixtures/pw2-stock-early-login.json')
const { datapackRegistries } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const { syntheticCodec } = require('./addons/pw2-datapack-test-fixture')
const { CHANNEL, VERSION, createPw2CraftingOnAStickHandler } = require('./addons/pw2-crafting-on-a-stick')

const opts = { host: '127.0.0.1', username: 'PW2OfflineLab', localTest: true, diagnosticJoin: true,
  pw2LiveDatapacks: true, duration: 2, timeout: 3 }
const packed = compactStatus({ mods: stock.mods.map(([id, marker]) => ({ id, marker: marker ?? undefined })),
  channels: stock.channels.map(([res, version, required]) => ({ res, version, required })) })
const position = { x: 1, y: 80, z: 2, yaw: 0, pitch: 0, teleportId: 17 }

// No actual connection or game action. Exercise the production session work
// loop with the real Forge handlers, a parsed 1.20.1 login and in-memory writes.
async function lab (input = {}, extras = {}) {
  const { profile, handlers } = createPw2CandidateProfile({ liveCraftingOnAStick: true })
  const writes = []
  const reports = []
  let actions
  const client = Object.assign(new EventEmitter(), {
    username: opts.username, state: 'login', version: '1.20.1',
    setSocket () { assert.fail('Synthetic client must not open a socket') },
    write (type, payload) { writes.push({ type, ...payload }) }
  })
  const session = runSession({ ...opts, profile, report (e) { reports.push(e) },
    onPw2CraftingActions (a) { actions = a }, ...input },
  { handlers, protocol: { async ping () { return { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, d: packed } } },
    createClient () { return client } }, ...extras })
  session.catch(() => {}) // failures observed below, after injecting a frame
  await new Promise(resolve => setImmediate(resolve))
  const send = (id, name, bytes) => client.emit('login_plugin_request', {
    channel: 'fml:loginwrapper', messageId: id, data: wrap(name, bytes)
  })
  const negotiate = (coas = true) => {
    send(0, 'tacz:handshake', Buffer.from(originalEarly.mappingHex, 'hex'))
    send(1, 'tacztweaks:handshake', Buffer.from(originalEarly.tweaksHex, 'hex'))
    const versions = Object.entries(profile.loginOnly)
    if (coas) versions.push([CHANNEL, VERSION])
    send(2, 'fml:handshake', Buffer.concat([integer(1), list([], str), mapPairs(versions), list([], str), list(datapackRegistries, str)]))
  }
  const join = () => {
    const world = 'minecraft:overworld'
    const nbt = proto.createPacketBuffer('nbt', { ...syntheticCodec(), name: '' })
    const full = Buffer.concat([Buffer.from([0x28, 0, 0, 0, 42, 0, 1, 0xff]), list([world], str), nbt, str(world),
      str(world), Buffer.alloc(8), integer(20), integer(6), integer(5), Buffer.from([0, 1, 0, 0, 0]), integer(0)])
    const parsed = createDeserializer({ state: 'play', version: '1.20.1', noErrorLogging: true }).parsePacketBuffer(full)
    client.state = 'play'
    client.emit('packet', parsed.data.params, { ...parsed.metadata, name: 'login', state: 'play' }, parsed.buffer, parsed.fullBuffer)
  }
  return { actions, client, writes, reports, session, negotiate, join,
    craftWrites: () => writes.filter(p => p.type === 'custom_payload' && p.channel === CHANNEL) }
}

test('canonical send-only profile has one new capability and rejects partial, overlapping or fake factories', async () => {
  const { profile, handlers } = createPw2CandidateProfile({ liveCraftingOnAStick: true })
  const one = buildPolicy(profile, handlers)
  assert.equal(capabilityVersion(one, CHANNEL), VERSION)
  assert.notEqual(one.channels.get(CHANNEL), buildPolicy(profile, handlers).channels.get(CHANNEL))
  const base = createPw2CandidateProfile()
  assert.equal(capabilityVersion(buildPolicy(base.profile, base.handlers), CHANNEL), undefined)
  const impostor = { version: VERSION, play () {} }
  for (const supplied of [impostor, () => createPw2CraftingOnAStickHandler(), one.channels.get(CHANNEL)]) {
    assert.throws(() => buildPolicy(profile, { ...handlers, channels: { [CHANNEL]: supplied } }), { code: 'HANDLER_MISSING' })
  }
  for (const role of ['earlyLogin', 'postLogin']) {
    assert.throws(() => buildPolicy({ ...profile, [role]: { [CHANNEL]: VERSION } }, handlers), { code: 'HANDLER_MISSING' })
  }
  assert.throws(() => createPw2CandidateProfile({ liveCraftingOnAStick: 1 }), /boolean/)
  await assert.rejects(runSession({ host: 'example.invalid', username: 'Fixture', profile }, { handlers }), { code: 'INVALID_PW2_CRAFT_MODE' })
  await assert.rejects(runSession({ ...opts, profile: base.profile, onPw2CraftingActions () {} }, { handlers: base.handlers }), { code: 'INVALID_PW2_CRAFT_MODE' })
})

test('the explicit Curios action cannot write before negotiation, PLAY and teleport confirmation or after teardown', async () => {
  const f = await lab()
  assert.deepEqual(Object.keys(f.actions), ['openCurios'])
  assert.ok(Object.isFrozen(f.actions))
  const assertNotReady = () => assert.throws(() => f.actions.openCurios(), { code: 'PW2_CRAFT_NOT_READY' })
  assertNotReady(); f.negotiate(); assertNotReady()
  f.join(); assert.ok(f.reports.includes('join_game')); assertNotReady()
  f.client.emit('position', position)
  assert.ok(f.reports.includes('spawned'))
  assert.deepEqual(f.craftWrites(), [])
  assert.throws(() => f.actions.openCurios('extra'), /takes no arguments/)
  assert.deepEqual(f.craftWrites(), [])
  f.client.emit('open_window', { windowId: 7 })
  assertNotReady()
  f.client.emit('close_window', { windowId: 6 }); assertNotReady()
  f.client.emit('close_window', { windowId: 7 })
  f.actions.openCurios()
  assert.deepEqual(f.craftWrites(), [{ type: 'custom_payload', channel: CHANNEL, data: Buffer.of(0) }])
  f.client.emit('open_book', { hand: 0 }); assertNotReady()
  f.client.emit('close_window', { windowId: 0 }); assertNotReady()
  f.client.emit('respawn', {})
  assertNotReady()
  f.client.emit('position', { ...position, teleportId: 18 })
  assert.equal(f.craftWrites().length, 1)
  f.client.emit('end')
  await assert.rejects(f.session, { code: 'CONNECTION_ENDED' })
  assert.throws(() => f.actions.openCurios(), /No active/)
  const second = await lab()
  assert.notEqual(f.actions, second.actions)
  assert.throws(() => second.actions.openCurios(), { code: 'PW2_CRAFT_NOT_READY' })
  second.client.emit('end')
  await assert.rejects(second.session)
})

test('missing negotiated version, incoming PLAY packets and overlapping raw observers fail without a write', async () => {
  const missing = await lab(); missing.negotiate(false)
  await assert.rejects(missing.session, { code: 'NEGOTIATION_INVENTORY_CHANGED' })
  assert.deepEqual(missing.craftWrites(), [])
  for (const data of [Buffer.of(0), Buffer.alloc(0), Buffer.of(1, 2)]) {
    const f = await lab({ onPw2CraftingActions: undefined })
    f.negotiate(); f.join(); f.client.emit('position', position)
    f.client.emit('custom_payload', { channel: CHANNEL, data })
    await assert.rejects(f.session, { code: 'INVALID_PW2_CRAFT_DIRECTION' })
    assert.deepEqual(f.craftWrites(), [])
  }
  for (const name of ['localPlayObservers', 'localLoginExtensions']) {
    const f = await lab({}, { [name]: new Map([[CHANNEL, () => assert.fail('observer cannot receive')]]) })
    await assert.rejects(f.session, { code: 'CLIENT_INIT_FAILED' })
    assert.deepEqual(f.craftWrites(), [])
  }
})
