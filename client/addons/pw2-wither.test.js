'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { EventEmitter } = require('node:events')
const { closeSync, constants, fstatSync, openSync, readSync } = require('node:fs')
const { join } = require('node:path')
const { attachFml3 } = require('../fml3')
const { buildPolicy, checkStatus } = require('../policy')
const { Reader, integer, list, mapPairs, str, wrap } = require('../codecs')
const { CHANNEL, VERSION, MANIFEST_MAX, NATIVE_FILES, decodePw2WitherSync, witherSyncObserver,
  verifyPw2WitherNativeCapture, createPw2WitherSyncSession } = require('./pw2-wither')

// Exact SavedDataSyncMessage.buffer output, with Forge's 1-byte id prepended.
// Reproduce with evidence/pw2-audit-wither.md; do not roundtrip a JS encoder.
const MAP_FALSE = Buffer.from('00000000000a0000010009737061776e5f6669780000', 'hex')
const MAP_TRUE = Buffer.from('00000000000a0000010009737061776e5f6669780100', 'hex')
const WORLD = Buffer.from('00000000010a000000', 'hex')

function changed (source, offset, value) {
  const packet = Buffer.from(source)
  packet[offset] = value
  return packet
}

test('exact PW2 Wither Spawn Animation saves both map flag values on the wire', () => {
  assert.equal(CHANNEL, 'wither_spawn_animation:wither_spawn_animation')
  assert.equal(VERSION, '1')
  assert.deepEqual(decodePw2WitherSync(MAP_FALSE), { scope: 'map', spawnFix: false })
  assert.deepEqual(decodePw2WitherSync(MAP_TRUE), { scope: 'map', spawnFix: true })
})

test('exact PW2 Wither Spawn Animation world save emits an empty compound', () => {
  assert.deepEqual(decodePw2WitherSync(WORLD), { scope: 'world' })
})

test('rejects unsupported ID, scope and noncanonical NBT shape', () => {
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 0, 1)), /message ID/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 4, 2)), /scope/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 5, 0)), /root compound/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 7, 1)), /root compound/)
  assert.throws(() => decodePw2WitherSync(changed(WORLD, 8, 1)), /empty world/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 8, 2)), /spawn_fix NBT/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 10, 10)), /spawn_fix NBT/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 11, 0x71)), /spawn_fix NBT/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 20, 2)), /boolean/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 21, 1)), /end of the map/)
})

test('rejects truncated, padded, swapped and non-buffer payloads', () => {
  for (const packet of [MAP_TRUE, WORLD]) {
    for (let i = 0; i < packet.length; i++) {
      assert.throws(() => decodePw2WitherSync(packet.subarray(0, i)))
    }
    assert.throws(() => decodePw2WitherSync(Buffer.concat([packet, Buffer.of(0)])), /length/)
  }
  assert.throws(() => decodePw2WitherSync(Buffer.concat([WORLD, Buffer.alloc(13)])), /trailing/)
  assert.throws(() => decodePw2WitherSync(changed(MAP_TRUE, 4, 1)), /empty world/)
  assert.throws(() => decodePw2WitherSync(Buffer.alloc(1024)), /length/)
  assert.throws(() => decodePw2WitherSync(new Uint8Array(WORLD)), /length/)
})

test('passive observer reports only decoded scalars without access to the client', () => {
  const reports = []
  const client = new Proxy({}, { get: () => assert.fail('Observer must not access the client') })
  assert.equal(witherSyncObserver.play(MAP_TRUE, client, (...args) => reports.push(args)), undefined)
  assert.deepEqual(reports, [['pw2_wither_sync_observed', { scope: 'map', spawnFix: true }]])
})

const PAPER_PACKETS = Object.freeze({
  'wither-map-false.bin': MAP_FALSE,
  'wither-map-true.bin': MAP_TRUE,
  'wither-world.bin': WORLD
})
const sha = payload => createHash('sha256').update(payload).digest('hex')

function paperManifest (packets = PAPER_PACKETS) {
  // Unit-only evidence around previously captured original vectors. The
  // stock capture below never uses this generator or fills a missing file.
  const rows = [
    'channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tscope\tspawnFix\tbytes\tsha256',
    ...Object.entries(packets).map(([file, packet]) => [CHANNEL, VERSION, '0', 'unspecified', 'PLAY_TO_CLIENT',
      file, file === 'wither-world.bin' ? 'world' : 'map', file.includes('world') ? '-' : String(file.includes('true')),
      packet.length, sha(packet)].join('\t'))
  ]
  return Buffer.from(rows.join('\n') + '\n', 'ascii')
}

test('stock evidence rejects wrong registration, surplus files, rewritten bytes and forged receipts', () => {
  const manifest = paperManifest()
  const proof = verifyPw2WitherNativeCapture(manifest, PAPER_PACKETS)
  assert.equal(proof.responses, 0)
  assert.deepEqual(proof.registeredIds, [0])
  assert.equal(proof.registeredDirection, 'unspecified')
  assert.equal(proof.observedDirection, 'PLAY_TO_CLIENT')
  assert.throws(() => createPw2WitherSyncSession({ ...proof }), /verified/)
  const replaced = (before, after) => Buffer.from(manifest.toString('ascii').replace(before, after))
  assert.throws(() => verifyPw2WitherNativeCapture(replaced('\t1\t0\t', '\t2\t0\t'), PAPER_PACKETS), /registration/)
  assert.throws(() => verifyPw2WitherNativeCapture(replaced('PLAY_TO_CLIENT', 'PLAY_TO_SERVER'), PAPER_PACKETS), /registration/)
  assert.throws(() => verifyPw2WitherNativeCapture(manifest, { ...PAPER_PACKETS, other: WORLD }), /census/)
  assert.throws(() => verifyPw2WitherNativeCapture(Buffer.alloc(MANIFEST_MAX + 1), PAPER_PACKETS), /size/)
  assert.throws(() => verifyPw2WitherNativeCapture(manifest, { ...PAPER_PACKETS,
    get 'wither-map-false.bin' () { assert.fail('Artifact getter must not be invoked') } }), /hash mismatch/)
  const swapped = { ...PAPER_PACKETS, 'wither-map-false.bin': MAP_TRUE }
  assert.throws(() => verifyPw2WitherNativeCapture(manifest, swapped), /hash/)
  assert.throws(() => verifyPw2WitherNativeCapture(paperManifest(swapped), swapped), /original reader/)
  const retagged = { ...PAPER_PACKETS, 'wither-map-false.bin': changed(MAP_FALSE, 8, 2) }
  assert.throws(() => verifyPw2WitherNativeCapture(paperManifest(retagged), retagged), /spawn_fix/)
})

test('valid Wither map/world updates are session isolated and never send or mutate gameplay', () => {
  const proof = verifyPw2WitherNativeCapture(paperManifest(), PAPER_PACKETS)
  const a = createPw2WitherSyncSession(proof)
  const b = createPw2WitherSyncSession(proof)
  const normal = { map: { spawnFix: false }, mapReceived: false, world: {}, worldReceived: false }
  const client = new Proxy({}, { get: () => assert.fail('Projection must not access the client') })
  const reports = []
  const apply = packet => a.handler.play(packet, client, (...args) => reports.push(args))
  assert.deepEqual(a.getState(), normal)
  assert.equal(apply(MAP_TRUE), undefined)
  assert.deepEqual(a.getState(), { ...normal, map: { spawnFix: true }, mapReceived: true })
  assert.equal(apply(WORLD), undefined)
  assert.deepEqual(a.getState(), { ...normal, map: { spawnFix: true }, mapReceived: true, worldReceived: true })
  assert.equal(apply(MAP_FALSE), undefined)
  const final = a.getState()
  assert.deepEqual(final, { ...normal, mapReceived: true, worldReceived: true })
  assert.ok(Object.isFrozen(final) && Object.isFrozen(final.world) && Object.isFrozen(final.map))
  assert.deepEqual(b.getState(), normal)
  assert.throws(() => apply(changed(MAP_TRUE, 20, 255)), /boolean/)
  assert.throws(() => apply(changed(WORLD, 0, 5)), /message ID/)
  assert.deepEqual(a.getState(), final)
  assert.deepEqual(reports, [MAP_TRUE, WORLD, MAP_FALSE].map(packet => ['pw2_wither_sync_observed', decodePw2WitherSync(packet)]))
})

const DIR = process.env.OMNI_PW2_WITHER_NATIVE_DIR
function readFixture (file, max) {
  const fd = openSync(join(DIR, file), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, 'Invalid bounded Wither fixture size')
    const data = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < data.length) {
      const got = readSync(fd, data, offset, data.length - offset, null)
      if (!got) break
      offset += got
    }
    assert.equal(offset, stat.size, 'Wither fixture changed while reading')
    return data.subarray(0, offset)
  } finally { closeSync(fd) }
}

test('properly negotiated explicit Wither channel decodes every native specimen and sends no reply', { skip: !DIR }, () => {
  const packets = Object.fromEntries(NATIVE_FILES.map(file => [file, readFixture(file, 22)]))
  const proof = verifyPw2WitherNativeCapture(readFixture('wither-native-manifest.tsv', MANIFEST_MAX), packets)
  for (const file of NATIVE_FILES) assert.deepEqual(packets[file], PAPER_PACKETS[file])
  const { handler, getState } = createPw2WitherSyncSession(proof)
  const policy = buildPolicy({ channels: { [CHANNEL]: VERSION } }, { channels: { [CHANNEL]: handler } })
  const core = 'fml:handshake'
  const status = { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, mods: [], channels: [
    { name: CHANNEL, version: VERSION, required: false }, { name: core, version: 'FML3', required: true }
  ] } }
  assert.throws(() => checkStatus(status, buildPolicy(), {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  const stockMods = require('../../evidence/prehistoric-world-2-9.3.0.json').inventory.channels
  const stock = { ...status, forgeData: { ...status.forgeData,
    channels: stockMods.map(([name, version, required]) => ({ name, version, required })) } }
  assert.throws(() => checkStatus(stock, policy, {}), { code: 'REQUIRED_CHANNEL_UNSUPPORTED' })
  const inventory = checkStatus(status, policy, {})
  const client = new EventEmitter()
  const writes = []; const failures = []; const reports = []
  client.write = (...args) => writes.push(args)
  const session = attachFml3(client, { inventory, policy, onFailure: error => failures.push(error), report: (...args) => reports.push(args) })
  client.emit('login_plugin_request', { channel: 'fml:loginwrapper', messageId: 1, data: wrap(core,
    Buffer.concat([integer(1), list([], str), mapPairs([[CHANNEL, VERSION], [core, 'FML3']]), list([], str), list([], str)])) })
  assert.deepEqual(failures, [])
  session.validatePlayStart({})
  assert.equal(writes.length, 1, 'Only the ordinary ModList reply')
  const wrapper = new Reader(writes[0][1].data)
  assert.equal(wrapper.resource(), core)
  const response = new Reader(wrapper.bytes())
  wrapper.finish()
  assert.equal(response.byte(), 2)
  assert.deepEqual(response.list(r => r.string()), [])
  assert.equal(new Map(response.list(r => [r.resource(), r.string()])).get(CHANNEL), VERSION)
  assert.equal(response.byte(), 0)
  response.finish()
  for (const file of NATIVE_FILES) client.emit('custom_payload', { channel: CHANNEL, data: packets[file] })
  assert.deepEqual(failures, [])
  assert.equal(writes.length, 1, 'No Wither PLAY replies')
  assert.deepEqual(getState(), { map: { spawnFix: true }, mapReceived: true, world: {}, worldReceived: true })
  assert.deepEqual(reports.filter(([event]) => event === 'pw2_wither_sync_observed').map(([, value]) => value),
    NATIVE_FILES.map(file => decodePw2WitherSync(packets[file])))
  client.emit('custom_payload', { channel: CHANNEL, data: changed(packets[NATIVE_FILES[0]], 20, 2) })
  assert.equal(failures.length, 1)
  assert.equal(writes.length, 1)
  assert.equal(getState().map.spawnFix, true)
})

test('live receiver shares the stock reader, resets on disconnect, and never replies', () => {
  const { createPw2LiveWitherHandler } = require('./pw2-wither')
  const a = createPw2LiveWitherHandler(); const b = createPw2LiveWitherHandler()
  const normal = { map: { spawnFix: false }, mapReceived: false, world: {}, worldReceived: false }
  const reports = []
  const client = new Proxy({}, { get: () => assert.fail('Wither receiver must not access its client') })
  const apply = bytes => a.play(bytes, client, (...args) => reports.push(args))
  assert.deepEqual(a.getState(), normal)
  apply(MAP_TRUE); apply(WORLD)
  assert.throws(() => apply(changed(MAP_FALSE, 20, 2)), /boolean/)
  assert.deepEqual(a.getState(), { ...normal, map: { spawnFix: true }, mapReceived: true, worldReceived: true })
  // A dimension change sends only the empty world data, not a fresh map.
  apply(WORLD)
  assert.equal(a.getState().map.spawnFix, true)
  apply(MAP_FALSE)
  assert.deepEqual(a.getState(), { ...normal, mapReceived: true, worldReceived: true })
  assert.deepEqual(b.getState(), normal)
  a.disconnect(); a.disconnect()
  assert.deepEqual(a.getState(), normal)
  assert.throws(() => apply(MAP_TRUE), /closed/)
  assert.deepEqual(reports, [MAP_TRUE, WORLD, WORLD, MAP_FALSE].map(bytes => ['pw2_wither_sync_observed', decodePw2WitherSync(bytes)]))
})

test('candidate routes the three audited wire forms through the negotiated live receiver without a reply', () => {
  // A one-channel transport fixture, not a substitute for the full server.
  const { createPw2CandidateProfile } = require('../pw2-candidate-profile')
  const { profile, handlers } = createPw2CandidateProfile({ liveWitherSpawnAnimation: true })
  const policy = buildPolicy({ identity: profile.identity, channels: profile.channels }, { channels: handlers.channels })
  const core = 'fml:handshake'
  const channels = [[core, 'FML3'], [CHANNEL, VERSION]]
  const status = { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, mods: [],
    channels: channels.map(([name, version]) => ({ name, version, required: false })) } }
  const client = new EventEmitter()
  const writes = []; const reports = []; const failures = []
  client.write = (...args) => writes.push(args)
  const session = attachFml3(client, { inventory: checkStatus(status, policy, {}), policy,
    onFailure: err => failures.push(err), report: (...args) => reports.push(args) })
  client.emit('login_plugin_request', { channel: 'fml:loginwrapper', messageId: 1, data: wrap(core,
    Buffer.concat([integer(1), list([], str), mapPairs(channels), list([], str), list([], str)])) })
  session.validatePlayStart({})
  assert.equal(writes.length, 1)
  const wrapper = new Reader(writes[0][1].data)
  assert.equal(wrapper.resource(), core)
  const response = new Reader(wrapper.bytes()); wrapper.finish()
  assert.equal(response.byte(), 2)
  assert.deepEqual(response.list(r => r.string()), [])
  assert.equal(new Map(response.list(r => [r.resource(), r.string()])).get(CHANNEL), VERSION)
  assert.equal(response.byte(), 0); response.finish()
  for (const bytes of [MAP_FALSE, MAP_TRUE, WORLD]) client.emit('custom_payload', { channel: CHANNEL, data: bytes })
  assert.deepEqual(failures, [])
  assert.deepEqual(reports.filter(([key]) => key === 'pw2_wither_sync_observed').map(([, value]) => value),
    [MAP_FALSE, MAP_TRUE, WORLD].map(decodePw2WitherSync))
  assert.equal(policy.channels.get(CHANNEL).getState().map.spawnFix, true)
  assert.equal(writes.length, 1)
})
