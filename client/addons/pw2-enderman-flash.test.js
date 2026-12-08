'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { CHANNEL, VERSION, createPw2LiveEndermanFlashHandler: create } = require('./pw2-enderman-flash')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const clazz = 'tech.alexnijjar.endermanoverhaul.networking.messages.ClientboundFlashScreenPacket'
const trap = new Proxy({}, { get: () => assert.fail('no protocol writes, player actions or renderer') })

function rows (file) {
  return readFileSync(join(__dirname, '../../evidence/fixtures', file), 'utf8')
    .trimEnd().split('\n').map(line => line.split('\t')).filter(row => row[0] === CHANNEL)
}
test('stock Enderman registration rejects absence and has exactly ID 1, encode + decode', () => {
  assert.deepEqual(inventory.channels.filter(([c]) => c === CHANNEL), [[CHANNEL, VERSION, false]])
  assert.deepEqual(rows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(i => rows('pw2-native-packets-' + i + '.tsv')),
    [[CHANNEL, '1', '1', clazz, 'unspecified', 'true', 'true']])
})

test('a flash request is a sticky session-local bit, not simulated damage or a timed flash', () => {
  const a = create(); const b = create()
  const events = []
  const report = (...event) => events.push(event)
  const frame = Buffer.of(1)
  const before = a.state()
  assert.deepEqual(before, { requested: false })
  for (let i = 0; i < 1024; i++) assert.equal(a.play(frame, trap, report), undefined)
  frame[0] = 0
  assert.deepEqual(events, [['pw2_enderman_flash_requested', {}]])
  assert.ok(Object.isFrozen(a)); assert.ok(Object.isFrozen(a.state()))
  assert.deepEqual(a.state(), { requested: true })
  assert.deepEqual(before, { requested: false })
  assert.deepEqual(b.state(), { requested: false })
  a.disconnect(); a.disconnect()
  assert.deepEqual(a.state(), { requested: false })
  assert.throws(() => a.play(Buffer.of(1), trap), /closed/)
  assert.equal(b.play(Buffer.of(1), trap), undefined)
})
test('only the single registered exact byte is accepted; rejected data never creates/cancels the request', () => {
  const h = create()
  const bad = [null, [], '1', Uint8Array.of(1), Buffer.alloc(0), Buffer.of(1, 0), Buffer.of(0x81, 0), Buffer.alloc(65536, 1)]
  for (let i = 0; i <= 255; i++) if (i !== 1) bad.push(Buffer.of(i))
  for (const expected of [false, true]) {
    if (expected) h.play(Buffer.of(1), trap)
    for (const value of bad) {
      assert.throws(() => h.play(value, trap, () => assert.fail('unexpected transition')), /frame/)
      assert.equal(h.state().requested, expected)
    }
  }
})

const vector = process.env.OMNI_PW2_ENDERMAN_FLASH_VECTOR
test('original Forge-indexed + mod writer, decoder, re-encoder and idempotent original latch', { skip: !vector }, () => {
  const [prefix, hex, flag] = readFileSync(vector, 'ascii').trimEnd().split(' ')
  assert.deepEqual([prefix, hex, flag], ['OMNI_PW2_ENDERMAN_FLASH', '01', 'true'])
  const h = create()
  assert.equal(h.play(Buffer.from(hex, 'hex'), trap), undefined)
  assert.equal(h.state().requested, true)
})
