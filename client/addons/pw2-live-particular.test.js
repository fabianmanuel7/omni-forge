'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { CHANNEL, VERSION, createPw2LiveParticularHandler } = require('./pw2-live-particular')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const className = 'com.leclowndu93150.particular.network.NetworkHandler$DummyPacket'

function rows (file) {
  return fs.readFileSync(path.join(__dirname, '../../evidence/fixtures', file), 'utf8')
    .split('\n').map(s => s.split('\t')).filter(row => row[0] === CHANNEL)
}

test('PW2 Particular native registration is one two-codec message and rejects absence', () => {
  assert.deepEqual(inventory.channels.filter(([c]) => c === CHANNEL), [[CHANNEL, VERSION, false]])
  assert.deepEqual(rows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(n => rows('pw2-native-packets-' + n + '.tsv')),
    [[CHANNEL, '0', '0', className, 'unspecified', 'true', 'true']])
})

test('exact original vector has no reply, side effect, telemetry or session-bound payload state', () => {
  const trap = new Proxy({}, { get: () => assert.fail('no network client reads') })
  const golden = fs.readFileSync(path.join(__dirname, 'pw2-particular.golden.txt'), 'ascii')
  assert.equal(golden, 'OMNI_PW2_CODEC ' + className + ' 00\n')
  const bytes = Buffer.from(golden.trim().split(' ').at(-1), 'hex')
  const a = createPw2LiveParticularHandler()
  const b = createPw2LiveParticularHandler()
  assert.equal(a.version, VERSION)
  for (let i = 0; i < 32; i++) {
    assert.equal(a.play(bytes, trap, () => assert.fail('original has no report')), undefined)
  }
  a.disconnect()
  a.disconnect()
  assert.throws(() => a.play(bytes), /closed/)
  assert.equal(b.play(bytes, trap), undefined)
})

test('PW2 Particular rejects every other discriminator, padding, wrong types and truncation', () => {
  const h = createPw2LiveParticularHandler()
  for (let id = 1; id <= 255; id++) assert.throws(() => h.play(Buffer.of(id)), /frame/)
  for (const malformed of [undefined, null, '', [], Uint8Array.of(0), Buffer.alloc(0),
    Buffer.of(0, 0), Buffer.of(0, 1), Buffer.alloc(4097)]) {
    assert.throws(() => h.play(malformed), /frame/)
  }
  assert.equal(h.play(Buffer.of(0)), undefined)
})
