'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { CHANNEL, VERSION, createPw2LiveCreateAdditionHandler: make } = require('./pw2-createaddition')
const golden = readFileSync(path.join(__dirname, 'pw2-createaddition-vectors.tsv'))
const lines = golden.toString('ascii').trimEnd().split('\n').slice(1).map(line => line.split('\t'))
const fixtures = path.join(__dirname, '../../evidence/fixtures')
const channelRows = f => readFileSync(path.join(fixtures, f), 'utf8').trimEnd().split('\n')
  .filter(line => line.startsWith(CHANNEL + '\t')).map(line => line.split('\t'))
const noIO = new Proxy({}, { get () { assert.fail('No I/O or client mutation on this channel') } })
const native = process.env.OMNI_PW2_CREATEADDITION_NATIVE_DIR

test('exact two original Forge registrations: native versions and directions are not fabricated', () => {
  assert.deepEqual(channelRows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '2']])
  const prefix = 'com.mrh0.createaddition.network.'
  assert.deepEqual([0, 1, 2, 3].flatMap(i => channelRows('pw2-native-packets-' + i + '.tsv')),
    ['ObservePacket', 'EnergyNetworkPacket'].map((name, i) => [CHANNEL, String(i), String(i),
      prefix + name, 'unspecified', 'true', 'true']))
})

test('original Forge indexed frames and original Java cache callback match (including i32 overflow)', () => {
  assert.equal(lines.length, 16)
  const h = make()
  assert.deepEqual(h.current(), { demand: 0, buff: 0, saturation: 0 })
  const evt = []
  for (const [id, _x, _y, _z, demand, buff, saturation, bits] of lines) {
    const frame = Buffer.from(bits, 'hex')
    if (id === '0') {
      assert.equal(frame.length, 13)
      const before = h.current()
      assert.throws(() => h.play(frame, noIO), /Invalid PW2/)
      assert.equal(h.current(), before)
      continue
    }
    const expected = { demand: Number(demand), buff: Number(buff), saturation: Number(saturation) }
    assert.equal(h.play(frame, noIO, (...e) => evt.push(e)), undefined)
    assert.deepEqual(h.current(), expected)
    assert.ok(Object.isFrozen(h.current()))
    assert.deepEqual(evt.at(-1), ['pw2_createaddition_energy_cache_applied', expected])
    frame.fill(0)
    assert.deepEqual(h.current(), expected) // no frame alias
  }
  assert.equal(evt.length, 8)
})

test('reject wrong discriminator, truncated/trailing data and late sessions without writes or state changes', () => {
  const a = make(); const b = make()
  const frame = Buffer.from(lines[3][7], 'hex')
  a.play(frame, noIO)
  const before = a.current()
  assert.notDeepEqual(before, b.current())
  for (const bad of [null, '', new Uint8Array(frame), Buffer.concat([frame, Buffer.of(0)]),
    Buffer.concat([Buffer.from([0x81, 0x00]), frame.subarray(1)]), ...Array.from({ length: 17 }, (_, i) => frame.subarray(0, i)),
    Buffer.alloc(17), Buffer.alloc(17, 255)]) {
    assert.throws(() => a.play(bad, noIO, () => assert.fail()), /Invalid PW2/)
    assert.equal(a.current(), before)
  }
  const moved = Buffer.from(frame)
  moved.fill(0xff, 1, 9); a.play(moved, noIO)
  assert.deepEqual(a.current(), before)
  b.play(frame, noIO)
  a.disconnect(); a.disconnect()
  assert.deepEqual(a.current(), { demand: 0, buff: 0, saturation: 0 })
  assert.throws(() => a.play(frame, noIO), /session closed/)
  assert.deepEqual(b.current(), before)
})

test('loaded original channel writers match standalone originals byte-for-byte', { skip: !native }, () => {
  const bytes = readFileSync(path.join(native, 'createaddition-native.tsv'))
  assert.ok(golden.equals(bytes))
})
