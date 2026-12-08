'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { CHANNEL, VERSION, createPw2LiveSimpleBedrockHandler: make } = require('./pw2-simplebedrock')
const pkt = Buffer.from('64', 'hex')
const eligible = { phase: 'START', hasPlayer: true, animationEligible: true }
const noClientAccess = new Proxy({}, { get () { assert.fail('attempted client I/O or mutation') } })
const tables = join(__dirname, '../../evidence/fixtures')
const stockRows = file => readFileSync(join(tables, file), 'utf8').trim().split(/\r?\n/)
  .map(line => line.split('\t')).filter(row => row[0] === CHANNEL)

test('pinned stock registry rejects absence; exactly one clientbound PLAY record', () => {
  assert.equal(CHANNEL, 'simplebedrockmodel:network')
  assert.equal(VERSION, '0.1.0')
  assert.deepEqual(stockRows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(i => stockRows(`pw2-native-packets-${i}.tsv`)),
    [[CHANNEL, '100', '100', 'com.github.mcmodderanchor.simplebedrockmodel.v1.network.message.ServerMessageSwapItem', 'PLAY_TO_CLIENT', 'true', 'true']])
})

test('exact original 64 queues one bounded flag; only a suitable client START tick consumes it', () => {
  const a = make()
  assert.equal(a.version, VERSION)
  assert.equal(a.pending(), false)
  assert.equal(a.tick(eligible), false)
  const events = []
  const report = (type, info) => events.push([type, info])
  a.play(pkt, noClientAccess, report); a.play(pkt, noClientAccess, report)
  assert.deepEqual(events, Array(2).fill(['pw2_simplebedrock_hand_swap_visual_requested', { packetId: 100, pending: true }]))
  assert.ok(Object.isFrozen(events[0][1]))
  for (const ctx of [null, {}, { ...eligible, phase: 'END' }, { ...eligible, phase: undefined },
    { ...eligible, animationEligible: false }, { ...eligible, hasPlayer: false }, { ...eligible, hasPlayer: 1 }]) {
    assert.equal(a.tick(ctx), false)
    assert.equal(a.pending(), true)
  }
  assert.equal(a.tick(eligible), true)
  assert.equal(a.tick(eligible), false)
  assert.equal(a.pending(), false)
  a.play(pkt, noClientAccess); assert.equal(a.tick(eligible), true)
})

test('other ids, non-buffer, multi-byte discriminator and unexpected body fail before side effects', () => {
  const a = make()
  for (const initiallyPending of [false, true]) {
    if (initiallyPending) a.play(pkt, noClientAccess)
    for (const data of [null, '', [100], Uint8Array.of(100), Buffer.alloc(0), Buffer.of(0), Buffer.of(99),
      Buffer.of(101), Buffer.of(0xe4, 0), Buffer.of(100, 0), Buffer.alloc(0xffff, 100)]) {
      assert.throws(() => a.play(data, noClientAccess, () => assert.fail('invalid packet reported')), /Invalid PW2/)
      assert.equal(a.pending(), initiallyPending)
    }
  }
})

test('separate sessions, logout reset, late packet rejection, no stale tick or synthetic swap', () => {
  const a = make(); const b = make()
  a.play(pkt, noClientAccess)
  assert.equal(b.pending(), false)
  b.play(pkt, noClientAccess)
  a.disconnect(); a.disconnect()
  assert.equal(a.pending(), false)
  assert.equal(a.tick(eligible), false)
  assert.throws(() => a.play(pkt, noClientAccess), /session closed/)
  assert.equal(b.pending(), true)
  assert.equal(make().pending(), false)
})
