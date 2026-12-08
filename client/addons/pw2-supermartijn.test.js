'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { Reader, str } = require('../codecs')
const { CHANNEL, VERSION, NATIVE_FILE, MANIFEST_MAX, decodePw2ConfigLib, decodePw2ConfigLibStateDigest,
  makePw2ConfigLibObserver, verifyPw2ConfigLibNativeCapture, createPw2ConfigLibSyncSession } = require('./pw2-supermartijn')

const [GOLDEN, NONDEFAULT] = readFileSync(path.join(__dirname, 'pw2-supermartijn-writers.hex'), 'ascii').trim()
  .split('\n').map(line => Buffer.from(line, 'hex'))
const settings = new Map()
const r = new Reader(GOLDEN)
r.byte()
r.string(64)
const countOffset = r.pos
const count = r.take(4).readInt32BE()
for (let i = 0; i < count; i++) {
  const n = r.take(4).readInt32BE()
  const keyPos = r.pos
  const key = r.take(n).toString('ascii')
  const lenPos = r.pos
  const len = r.take(4).readInt32BE()
  settings.set(key, { keyPos, lenPos, valuePos: r.pos })
  r.take(len)
}
r.finish()

function modified (edit) {
  const candidate = Buffer.from(GOLDEN)
  edit(candidate)
  return candidate
}

test('exact Better Archeology schema and original ConfigLib Java writer, all 25 entries', () => {
  assert.equal(CHANNEL, 'supermartijn642configlib:sync_configs')
  assert.equal(VERSION, '1.1.8')
  assert.deepEqual(decodePw2ConfigLib(GOLDEN), {
    config: 'betterarcheology-common.toml',
    entries: 25,
    bytes: 1217,
    sha256: '65095af2c87d3441904a251085fcbcfefcb4d728cb440f0cb82329e9ca94e169'
  })
})

test('reordered config settings and legitimate nondefault values stay valid', () => {
  const lengths = [...settings.values()].map((x, i, rows) =>
    [x.keyPos - 4, i + 1 < rows.length ? rows[i + 1].keyPos - 4 : GOLDEN.length])
  const out = Buffer.concat([GOLDEN.subarray(0, countOffset + 4), ...lengths.reverse().map(([a, b]) => GOLDEN.subarray(a, b))])
  assert.equal(decodePw2ConfigLib(out).entries, 25)
  assert.notEqual(decodePw2ConfigLib(out).sha256, decodePw2ConfigLib(GOLDEN).sha256)
  assert.equal(decodePw2ConfigLibStateDigest(out), decodePw2ConfigLibStateDigest(GOLDEN))
  assert.equal(decodePw2ConfigLib(NONDEFAULT).entries, 25)
  assert.notEqual(decodePw2ConfigLibStateDigest(NONDEFAULT), decodePw2ConfigLibStateDigest(GOLDEN))
  assert.equal(NONDEFAULT.readInt32BE(settings.get('Totems.Growth.growthTotemGrowRadius').valuePos), 50)
  assert.equal(NONDEFAULT.readDoubleBE(settings.get('Artifacts.SoaringWinds.soaringWindsBoost').valuePos), 3)
  assert.equal(NONDEFAULT[settings.get('Fossils.guardianFossilEffectsEnabled').valuePos], 0)
  assert.equal(decodePw2ConfigLib(modified(b => b.writeInt32BE(50, settings.get('Totems.Growth.growthTotemGrowRadius').valuePos))).entries, 25)
})

test('rejects changed identifiers, invalid framing and incomplete inputs without retaining them', () => {
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[0] = 1 })), /message ID/)
  assert.throws(() => decodePw2ConfigLib(Buffer.alloc(2049)), /packet length/)
  assert.throws(() => decodePw2ConfigLib(Buffer.concat([
    GOLDEN.subarray(0, 1), str('\uFEFFbetterarcheology-common.toml'), GOLDEN.subarray(countOffset)
  ])), /identifier/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeInt32BE(-1, countOffset))), /setting count/)
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[settings.get('Fossils.fossilEffectsEnabled').keyPos] = 0xff })), /encoding/i)
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[settings.get('Fossils.fossilEffectsEnabled').keyPos] = 0x5a })), /key/)
  for (let n = 0; n < GOLDEN.length; n++) assert.throws(() => decodePw2ConfigLib(GOLDEN.subarray(0, n)))
  assert.throws(() => decodePw2ConfigLib(Buffer.concat([GOLDEN, Buffer.of(0)])), /trailing/)
})

test('rejects duplicate keys, failed serializers and malformed values', () => {
  const original = settings.get('Fossils.chickenFossilEffectsEnabled')
  const other = settings.get('Fossils.guardianFossilEffectsEnabled')
  const dup = Buffer.concat([GOLDEN.subarray(0, other.keyPos - 4),
    GOLDEN.subarray(original.keyPos - 4, original.valuePos + 1), GOLDEN.subarray(other.valuePos + 1)])
  assert.throws(() => decodePw2ConfigLib(dup), /repeated/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeInt32BE(-1, original.lenPos))), /setting length/)
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[original.valuePos] = 9 })), /boolean/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeInt32BE(51, settings.get('Totems.Growth.growthTotemGrowRadius').valuePos))), /validated range/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeDoubleBE(NaN, settings.get('Totems.Torrent.torrentTotemBoost').valuePos))), /validated range/)
})

test('passive observer emits only frozen metadata; no channel response or config data', () => {
  const calls = []
  const observer = makePw2ConfigLibObserver()
  assert.equal(observer.version, VERSION)
  const client = new Proxy({}, { get: () => assert.fail('Observer must not access the client') })
  assert.equal(observer.play(GOLDEN, client, (...args) => calls.push(args)), undefined)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'pw2_configlib_sync_observed')
  assert.ok(Object.isFrozen(calls[0][1]))
  assert.deepEqual(Object.keys(calls[0][1]), ['config', 'entries', 'bytes', 'sha256'])
})

// Test inputs, not capture receipts. The exact native manifest is created only
// under the gated stock Forge runner and checked by the same-boot replay test.
const header = 'channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tconfig\tentries\tbooleans\tintegers\tdoubles\tbytes\tsha256\tstateSha256'
function localManifest (packet, edit = () => {}) {
  const row = [CHANNEL, VERSION, '0', 'unspecified', 'PLAY_TO_CLIENT', NATIVE_FILE,
    'betterarcheology-common.toml', '25', '16', '6', '3', String(packet.length),
    createHash('sha256').update(packet).digest('hex'),
    '6bdeefb634fca1450011854ee28b3f1610c3791c71fdb9aeae740bad2813e7bd']
  edit(row)
  return Buffer.from(header + '\n' + row.join('\t') + '\n', 'ascii')
}

test('native receipt verification refuses manifest and specimen mismatches', () => {
  assert.throws(() => verifyPw2ConfigLibNativeCapture(Buffer.alloc(MANIFEST_MAX + 1), GOLDEN), /encoding or size/)
  assert.throws(() => verifyPw2ConfigLibNativeCapture(Buffer.concat([localManifest(GOLDEN), Buffer.of(10)]), GOLDEN), /census/)
  assert.throws(() => verifyPw2ConfigLibNativeCapture(localManifest(GOLDEN, r => { r[4] = 'PLAY_TO_SERVER' }), GOLDEN), /registration/)
  assert.throws(() => verifyPw2ConfigLibNativeCapture(localManifest(GOLDEN, r => { r[8] = '17' }), GOLDEN), /registration/)
  assert.throws(() => verifyPw2ConfigLibNativeCapture(localManifest(GOLDEN, r => { r[5] = '../config.toml' }), GOLDEN), /registration/)
  assert.throws(() => verifyPw2ConfigLibNativeCapture(localManifest(GOLDEN), NONDEFAULT), /length or hash/)
  assert.throws(() => verifyPw2ConfigLibNativeCapture(localManifest(NONDEFAULT), NONDEFAULT), /scalar reader state/)
  const malformed = modified(b => { b[0] = 1 })
  assert.throws(() => verifyPw2ConfigLibNativeCapture(localManifest(malformed), malformed), /message ID/)
  assert.throws(() => createPw2ConfigLibSyncSession({ channel: CHANNEL, version: VERSION }), /Expected verified/)
})

test('detached ConfigLib sync records only the last validated state digest without replying', () => {
  const proof = verifyPw2ConfigLibNativeCapture(localManifest(GOLDEN), GOLDEN)
  assert.deepEqual(proof.registeredIds, [0])
  assert.equal(proof.observedDirection, 'PLAY_TO_CLIENT')
  assert.equal(proof.responses, 0)
  assert.ok(Object.isFrozen(proof) && Object.isFrozen(proof.observation))
  assert.throws(() => createPw2ConfigLibSyncSession({ ...proof }), /Expected verified/)
  const first = createPw2ConfigLibSyncSession(proof)
  const second = createPw2ConfigLibSyncSession(proof)
  const initial = { config: 'betterarcheology-common.toml', received: false, entries: 0, stateSha256: null }
  assert.deepEqual(first.getState(), initial)
  assert.deepEqual(second.getState(), initial)
  const events = []
  const client = new Proxy({}, { get: () => assert.fail('Observer must not access the client') })
  const receive = packet => first.handler.play(packet, client, (...args) => events.push(args))
  assert.equal(receive(GOLDEN), undefined)
  const prior = first.getState()
  assert.ok(Object.isFrozen(prior))
  assert.deepEqual(prior, { ...initial, received: true, entries: 25, stateSha256: proof.observation.stateSha256 })
  assert.throws(() => receive(GOLDEN.subarray(0, -1)), /packet/)
  assert.equal(first.getState(), prior)
  assert.equal(receive(NONDEFAULT), undefined)
  assert.equal(first.getState().stateSha256, decodePw2ConfigLibStateDigest(NONDEFAULT))
  assert.notEqual(first.getState().stateSha256, prior.stateSha256)
  assert.deepEqual(second.getState(), initial)
  assert.deepEqual(events, [GOLDEN, NONDEFAULT].map(b => ['pw2_configlib_sync_observed', decodePw2ConfigLib(b)]))
})

function typedDigest (values) {
  const hash = createHash('sha256')
  for (const key of Object.keys(values).sort()) {
    const { lenPos } = settings.get(key)
    const len = GOLDEN.readInt32BE(lenPos)
    const value = values[key]
    const header = Buffer.alloc(4 + key.length + 4)
    header.writeInt32BE(key.length, 0); header.write(key, 4, 'ascii'); header.writeInt32BE(len, 4 + key.length)
    const bytes = Buffer.alloc(len)
    if (len === 1) {
      assert.equal(typeof value, 'boolean')
      bytes.writeUInt8(value ? 1 : 0)
    } else if (len === 4) {
      assert.ok(Number.isInteger(value))
      bytes.writeInt32BE(value)
    } else {
      assert.equal(typeof value, 'number')
      bytes.writeDoubleBE(value)
    }
    hash.update(header).update(bytes)
  }
  return hash.digest('hex')
}

test('scoped ConfigLib session installs all 25 typed values atomically, without retaining or sending the frame', () => {
  const { createPw2LiveConfigLibHandler } = require('./pw2-supermartijn')
  const a = createPw2LiveConfigLibHandler(); const b = createPw2LiveConfigLibHandler()
  const events = []
  const client = new Proxy({}, { get: () => assert.fail('No network calls') })
  const receive = packet => a.play(packet, client, (...args) => events.push(args))
  assert.equal(a.getConfig(), null)
  const copy = Buffer.from(GOLDEN)
  receive(copy); copy.fill(0)
  const before = a.getConfig()
  assert.deepEqual(Object.keys(before).sort(), [...settings.keys()].sort())
  assert.equal(typedDigest(before), '6bdeefb634fca1450011854ee28b3f1610c3791c71fdb9aeae740bad2813e7bd')
  assert.ok(Object.isFrozen(before))
  assert.equal(Object.getPrototypeOf(before), null)
  assert.throws(() => receive(NONDEFAULT.subarray(0, -1)))
  assert.equal(a.getConfig(), before)
  receive(NONDEFAULT)
  assert.equal(typedDigest(a.getConfig()), decodePw2ConfigLibStateDigest(NONDEFAULT))
  assert.equal(a.getConfig()['Totems.Growth.growthTotemGrowRadius'], 50)
  assert.equal(a.getConfig()['Artifacts.SoaringWinds.soaringWindsBoost'], 3)
  assert.equal(a.getConfig()['Fossils.guardianFossilEffectsEnabled'], false)
  assert.equal(typedDigest(before), decodePw2ConfigLibStateDigest(GOLDEN))
  assert.equal(b.getConfig(), null)
  a.disconnect(); a.disconnect()
  assert.equal(a.getConfig(), null)
  assert.throws(() => receive(GOLDEN), /closed/)
  assert.deepEqual(events, [GOLDEN, NONDEFAULT].map(buf => ['pw2_configlib_sync_applied', decodePw2ConfigLib(buf)]))
})

test('ConfigLib canonical receiver is routed through negotiated PLAY and never replies', () => {
  const { EventEmitter } = require('node:events')
  const { attachFml3 } = require('../fml3')
  const { buildPolicy, checkStatus } = require('../policy')
  const { integer, list, mapPairs, wrap } = require('../codecs')
  const { createPw2CandidateProfile } = require('../pw2-candidate-profile')
  const { profile, handlers } = createPw2CandidateProfile({ liveConfigLib: true })
  const policy = buildPolicy({ identity: profile.identity, channels: profile.channels }, { channels: handlers.channels })
  const core = 'fml:handshake'
  const channels = [[core, 'FML3'], [CHANNEL, VERSION]]
  const status = { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, mods: [],
    channels: channels.map(([name, version]) => ({ name, version, required: false })) } }
  const client = new EventEmitter()
  const reports = []; const writes = []; const errors = []
  client.write = (...args) => writes.push(args)
  const session = attachFml3(client, { inventory: checkStatus(status, policy, {}), policy,
    onFailure: e => errors.push(e), report: (...args) => reports.push(args) })
  client.emit('login_plugin_request', { channel: 'fml:loginwrapper', messageId: 1, data: wrap(core,
    Buffer.concat([integer(1), list([], str), mapPairs(channels), list([], str), list([], str)])) })
  session.validatePlayStart({})
  assert.equal(writes.length, 1)
  for (const data of [GOLDEN, NONDEFAULT]) client.emit('custom_payload', { channel: CHANNEL, data })
  assert.deepEqual(errors, [])
  assert.deepEqual(reports.filter(([k]) => k === 'pw2_configlib_sync_applied').map(([, v]) => v),
    [GOLDEN, NONDEFAULT].map(decodePw2ConfigLib))
  assert.equal(typedDigest(policy.channels.get(CHANNEL).getConfig()), decodePw2ConfigLibStateDigest(NONDEFAULT))
  assert.equal(writes.length, 1)
})

const captureRoot = process.env.OMNI_PW2_CONFIGLIB_CAPTURE_DIR
test('fresh registered stock writer and per-field Java serializers agree with the live typed overlay', { skip: !captureRoot }, () => {
  const buf = readFileSync(path.join(captureRoot, NATIVE_FILE))
  const proof = verifyPw2ConfigLibNativeCapture(readFileSync(path.join(captureRoot, 'configlib-native-manifest.tsv')), buf)
  const handler = require('./pw2-supermartijn').createPw2LiveConfigLibHandler()
  handler.play(buf, null, () => {})
  assert.equal(typedDigest(handler.getConfig()), proof.observation.stateSha256)
  assert.equal(Object.keys(handler.getConfig()).length, 25)
})
