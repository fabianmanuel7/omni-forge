'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { integer } = require('../codecs')
const { CHANNEL, VERSION, createPw2LiveMezzConfigHandler: create } = require('./pw2-live-mezz-config')
const identities = require('./pw2-mezz-config')
const chunks = require('./pw2-mezz-chunks')

const names = ['enableCheatModeForOp', 'enableCheatModeForCreative', 'enableCheatModeForGive']
const expected = bits => Object.fromEntries(names.map((n, i) => [n, Boolean(bits & (1 << i))]))
const i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
const str = s => { const b = Buffer.from(s); return Buffer.concat([i32(b.length), b]) }
const id = byte => Buffer.concat([Buffer.of(0), Buffer.alloc(16, byte)])
function schema (bits, { order = [0, 1, 2], count = 1, file = 'jei-server.ini', value } = {}) {
  const body = Buffer.concat([str('jei'), str(file), i32(order.length),
    ...order.flatMap(i => [str('permissions'), str(names[i]), str(value ?? String(Boolean(bits & (1 << i))))])])
  const header = Buffer.alloc(25)
  header.write('MZCF')
  header[4] = 1
  header.writeBigInt64BE(1n, 5)
  header.writeInt32BE(count, 17)
  header.writeInt32BE(body.length, 21)
  return Buffer.concat([Buffer.of(1), integer(header.length + body.length), header, body])
}

const neverUseClient = new Proxy({}, { get () { assert.fail('receive-only handler accessed the network client') } })

test('first copied server identity wins; repeats are silent, conflicts reveal neither UUID; reset ends connection', () => {
  const a = create()
  const b = create()
  const events = []
  const emit = p => a.play(p, neverUseClient, (...event) => events.push(event))
  assert.equal(CHANNEL, 'mezz_config:server_config')
  assert.equal(a.version, VERSION)
  assert.equal(VERSION, '2')
  assert.equal(a.hasIdentity(), false)
  assert.equal(a.getConfig(), null)
  assert.throws(() => emit(schema(1)), /before server identity/)
  for (const bad of [null, new Uint8Array(17), Buffer.alloc(0), Buffer.alloc(16), Buffer.alloc(18), Buffer.of(255)]) {
    assert.throws(() => emit(bad))
  }
  const packet = id(0xab)
  assert.equal(emit(packet), undefined)
  packet.fill(0x12, 1)
  assert.equal(emit(id(0xab)), undefined)
  assert.equal(a.hasIdentity(), true)
  assert.equal(b.hasIdentity(), false)
  assert.deepEqual(events, [])
  assert.equal(emit(id(0x12)), undefined)
  assert.equal(emit(id(0xab)), undefined)
  assert.deepEqual(events, [['pw2_mezz_config_identity_conflict', {}]])
  emit(schema(5))
  const old = a.getConfig()
  emit(packet)
  assert.equal(a.getConfig(), old)
  a.disconnect()
  a.disconnect()
  assert.equal(a.hasIdentity(), false)
  assert.equal(a.getConfig(), null)
  assert.throws(() => emit(packet), /closed/)
  assert.throws(() => emit(schema(1)), /closed/)
  assert.deepEqual(Object.keys(a).sort(), ['disconnect', 'getConfig', 'hasIdentity', 'play', 'version'])
})

test('all eight JEI settings apply as typed immutable atomic replacements, with no sends or flag telemetry', () => {
  const h = create()
  const events = []
  const emit = p => h.play(p, neverUseClient, (...event) => events.push(event))
  emit(id(0))
  for (let bits = 0; bits < 8; bits++) {
    const pkt = schema(bits, { order: [2, 0, 1] })
    assert.equal(emit(pkt), undefined)
    pkt.fill(0)
    const actual = h.getConfig()
    assert.deepEqual(actual, expected(bits))
    assert.ok(Object.isFrozen(actual))
    assert.deepEqual(events.pop(), ['pw2_mezz_config_applied', { entries: 3 }])
    for (const bad of [schema(bits, { order: [1, 1, 2] }), schema(bits, { order: [0, 1] }), schema(bits, { count: 2 }),
      schema(bits, { file: '../jei-server.ini' }), schema(bits, { value: 'TRUE' }), schema(bits, { value: Buffer.of(255) }),
      schema(bits).subarray(0, -1), Buffer.concat([schema(bits), Buffer.of(1)]), Buffer.of(2), Buffer.alloc(260, 1)]) {
      assert.throws(() => emit(bad))
      assert.equal(h.getConfig(), actual)
    }
  }
  assert.deepEqual(events, [])
  const fresh = create()
  assert.equal(fresh.getConfig(), null)
  assert.throws(() => fresh.play(schema(0), neverUseClient, () => {}), /before server identity/)
  h.disconnect()
  assert.equal(h.getConfig(), null)
})

const native = process.env.OMNI_PW2_MEZZ_CHUNKS_NATIVE_DIR
test('both original registered writers decoded consecutively reproduce exact typed settings on one connection', { skip: !native }, () => {
  const load = f => fs.readFileSync(path.join(native, f))
  const loadFiles = files => Object.fromEntries(files.map(f => [f, load(f)]))
  const ids = loadFiles(identities.NATIVE_FILES)
  const frames = loadFiles(chunks.FILES)
  identities.verifyPw2MezzConfigNativeCapture(load('mezz-config-native-manifest.tsv'), ids)
  chunks.verifyPw2MezzChunkCapture(load('mezz-chunks-native-manifest.tsv'), frames)
  const h = create()
  const events = []
  const emit = p => h.play(p, neverUseClient, (...event) => events.push(event))
  emit(ids['mezz-id-order.bin'])
  for (const [f, bits] of [['mezz-chunks-native-a.bin', 5], ['mezz-chunks-native-b.bin', 2]]) {
    assert.equal(emit(frames[f]), undefined)
    assert.deepEqual(h.getConfig(), expected(bits))
  }
  assert.deepEqual(events, Array(2).fill(['pw2_mezz_config_applied', { entries: 3 }]))
  h.disconnect()
  assert.equal(h.getConfig(), null)
})
