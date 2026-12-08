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
const { CHANNEL, VERSION, createPw2FarmersDelightHandler, createSkilletWitness } = require('./addons/pw2-farmers-delight')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { Reader } = require('./codecs')
const { readSnapshot } = require('./fml3')
const frames = process.env.OMNI_PW2_FARMERS_FRAMES
const keys = ['minecraft:command_argument_type', 'aether:moa_type', 'minecraft:villager_profession', 'minecraft:item']

const opts = { host: '127.0.0.1', username: 'PW2OfflineLab', localTest: true, diagnosticJoin: true,
  pw2LiveDatapacks: true, duration: 2, timeout: 3 }
const packed = compactStatus({ mods: stock.mods.map(([id, marker]) => ({ id, marker: marker ?? undefined })),
  channels: stock.channels.map(([res, version, required]) => ({ res, version, required })) })
const position = { x: 1, y: 80, z: 2, yaw: 0, pitch: 0, teleportId: 17 }

// No actual connection or game action. Exercise the production session work
// loop with the real Forge handlers, a parsed 1.20.1 login and in-memory writes.
async function lab (control = false, extras = {}) {
  const { profile, handlers } = createPw2CandidateProfile({ liveFarmersDelight: true })
  const writes = []
  const reports = []
  let actions
  const client = Object.assign(new EventEmitter(), {
    username: opts.username, state: 'login', version: '1.20.1',
    setSocket () { assert.fail('Synthetic client must not open a socket') },
    write (type, payload) { writes.push({ type, ...payload }) }
  })
  const session = runSession({ ...opts, profile, report (e) { reports.push(e) },
    ...(control && { pw2LiveCommands: true, pw2LiveMoa: true, pw2LiveVillagerProfessions: true, pw2LiveItems: true,
      onPw2FarmersActions (a) { actions = a } }) },
  { handlers, protocol: { async ping () { return { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, d: packed } } },
    createClient () { return client } }, ...extras })
  session.catch(() => {}) // failures observed below, after injecting a frame
  await new Promise(resolve => setImmediate(resolve))
  const send = (id, name, bytes) => client.emit('login_plugin_request', {
    channel: 'fml:loginwrapper', messageId: id, data: wrap(name, bytes)
  })
  const negotiate = (present = true) => {
    send(0, 'tacz:handshake', Buffer.from(originalEarly.mappingHex, 'hex'))
    send(1, 'tacztweaks:handshake', Buffer.from(originalEarly.tweaksHex, 'hex'))
    const versions = Object.entries(profile.loginOnly)
    if (present) versions.push([CHANNEL, VERSION])
    send(2, 'fml:handshake', Buffer.concat([integer(1), list([], str), mapPairs(versions), list(control ? keys : [], str), list(datapackRegistries, str)]))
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
  return { actions, client, writes, reports, session, negotiate, join, send,
    farmerWrites: () => writes.filter(p => p.type === 'custom_payload' && p.channel === CHANNEL) }
}

test('exact factory, direction witness, native original writer, native registered solitary ID', () => {
  const c = createPw2CandidateProfile({ liveFarmersDelight: true })
  assert.equal(capabilityVersion(buildPolicy(c.profile, c.handlers), CHANNEL), VERSION)
  assert.equal(capabilityVersion(buildPolicy(), CHANNEL), undefined)
  assert.throws(() => createPw2CandidateProfile({ liveFarmersDelight: 1 }), /boolean/)
  for (const role of ['earlyLogin', 'postLogin']) {
    assert.throws(() => buildPolicy({ ...c.profile, [role]: { [CHANNEL]: VERSION } }, c.handlers), { code: 'HANDLER_MISSING' })
  }
  assert.throws(() => buildPolicy(c.profile, { ...c.handlers, channels: { [CHANNEL]: () => createPw2FarmersDelightHandler() } }),
    { code: 'HANDLER_MISSING' })
  const native = 'vectorwing.farmersdelight.common.network.ModNetworking$FlipSkilletMessage'
  const read = file => readFileSync(join(__dirname, '../evidence/fixtures', file), 'utf8').split('\n').filter(l => l.startsWith(CHANNEL + '\t'))
  assert.deepEqual(read('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', 1].join('\t')])
  assert.deepEqual([0, 1, 2, 3].flatMap(n => read('pw2-native-packets-' + n + '.tsv')),
    [[CHANNEL, 0, 0, native, 'unspecified', true, true].join('\t')])
  let byte
  const h = createPw2FarmersDelightHandler(), a = h.bind(b => { byte = b })
  assert.equal(byte, undefined)
  assert.throws(() => a.flipSkillet(0), /takes no arguments/)
  a.flipSkillet()
  assert.equal(readFileSync(join(__dirname, 'addons/pw2-farmers.golden.txt'), 'utf8'),
    'OMNI_PW2_CODEC ' + native + ' ' + byte.toString('hex') + '\n')
  h.disconnect(); assert.throws(() => a.flipSkillet(), /No active/)
})

test('requires fresh evidence of active hand, registered skillet and no already-pending flip', () => {
  const w = createSkilletWitness(), id = 10811, good = { present: true, itemId: id, itemCount: 1 }
  const flags = (value, entityId = 10) => w.metadata({ entityId, metadata: [{ key: 8, type: 'byte', value }] })
  w.start(10); w.select(1)
  for (const bad of [{}, { ...good, itemCount: 2 }, { ...good, itemId: id - 1 }, { ...good, nbtData: { type: 'compound', name: '',
    value: { FlipTimeStamp: { type: 'long', value: [0, 1] } } } }]) {
    w.slot({ windowId: 0, slot: 37, item: bad }, id); flags(1); assert.equal(w.consume(), false)
  }
  w.slot({ windowId: 0, slot: 37, item: good }, id)
  flags(1, 11); assert.equal(w.consume(), false)
  flags(3); assert.equal(w.consume(), false)
  flags(1); assert.equal(w.consume(), true)
  flags(1); assert.equal(w.consume(), false)
  flags(0); flags(1); assert.equal(w.consume(), true)
  w.clear(); flags(3); assert.equal(w.consume(), false)
  const items = Array(46).fill({ present: false }); items[45] = good
  w.content({ windowId: 0, items }, id); flags(3); assert.equal(w.consume(), true)
  flags(0); flags(3); w.slot({ windowId: -2, slot: 40, item: { present: false } }, id)
  assert.equal(w.consume(), false)
})

test('no default send, rejected on any inbound direction or mismatched negotiation', async () => {
  for (const data of [Buffer.alloc(0), Buffer.of(0), Buffer.of(1, 0)]) {
    const f = await lab(); f.negotiate(); f.join(); f.client.emit('position', position)
    assert.ok(f.reports.includes('spawned'))
    f.client.emit('custom_payload', { channel: CHANNEL, data })
    await assert.rejects(f.session, { code: 'INVALID_PW2_FARMERS_DIRECTION' })
    assert.deepEqual(f.farmerWrites(), [])
  }
  const missing = await lab(); missing.negotiate(false)
  await assert.rejects(missing.session, { code: 'NEGOTIATION_INVENTORY_CHANGED' })
  for (const key of ['localPlayObservers', 'localLoginExtensions']) {
    const f = await lab(false, { [key]: new Map([[CHANNEL, () => assert.fail()]]) })
    await assert.rejects(f.session, { code: 'CLIENT_INIT_FAILED' })
  }
})

test('loopback-shaped in-memory session, original registry frames: explicit flip only after physical login and confirmed skillet use', { skip: !frames }, async () => {
  const f = await lab(true)
  const a = f.actions
  assert.deepEqual(Object.keys(a), ['flipSkillet'])
  const denied = () => assert.throws(() => a.flipSkillet(), { code: 'PW2_SKILLET_NOT_READY' })
  denied(); f.negotiate(); denied()
  let id
  for (let i = 1; i <= 4; i++) {
    const frame = readFileSync(join(frames, 'forge-registry-' + i + '.bin'))
    if (i === 4) {
      const r = new Reader(frame); assert.equal(r.byte(), 3); assert.equal(r.resource(), keys[3]); assert.equal(r.bool(), true)
      id = readSnapshot(r).entries.get('farmersdelight:skillet'); assert.ok(Number.isInteger(id))
    }
    f.send(2 + i, 'fml:handshake', frame)
  }
  f.join(); assert.ok(f.reports.includes('join_game')); denied()
  f.client.emit('position', position); denied()
  const flags = n => f.client.emit('entity_metadata', { entityId: 42, metadata: [{ key: 8, type: 'byte', value: n }] })
  f.client.emit('held_item_slot', { slot: 4 }); flags(1); denied()
  f.client.emit('set_slot', { windowId: 0, slot: 40, item: { present: true, itemId: id, itemCount: 1 } }); denied()
  flags(1)
  assert.deepEqual(f.farmerWrites(), [])
  assert.throws(() => a.flipSkillet({}), /takes no arguments/)
  a.flipSkillet(); denied()
  assert.deepEqual(f.farmerWrites(), [{ type: 'custom_payload', channel: CHANNEL, data: Buffer.of(0) }])
  f.client.emit('respawn', {}); denied(); f.client.emit('position', position); flags(1); denied()
  f.client.emit('end'); await assert.rejects(f.session, { code: 'CONNECTION_ENDED' }); assert.throws(() => a.flipSkillet(), /No active/)
})
