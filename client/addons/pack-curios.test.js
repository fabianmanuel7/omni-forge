'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { CHANNEL, VERSION, decodeCuriosClientbound, createCuriosAdapter } = require('./pack-curios')

// Exact Java Curios encoders, not reimplemented writer logic. See encoder.java.
const goldens = [
  '07000000130472696e670000000201f9050300000000010a000003000453697a650000000200',
  '080000000400000002',
  '0900000013000000010472696e670a000003000453697a650000000200',
  '0a000000130472696e6700000002',
  '0b01f9050300',
  '0c000000010472696e6710637572696f733a736c6f742f72696e67',
  '0d000000130472696e670000000201',
  '0e00000013000000010472696e670a000003000453697a650000000200',
  '0f0a0000090008536c6f74446174610a0000000103000453697a65000000020009000a456e7469747944617461000000000000',
  '100000000400000002',
  '1100000004ffffffff'
].map(hex => Buffer.from(hex, 'hex'))

const slot = { entityId: 19, slotType: 'ring', slotIndex: 2 }
const stack = { itemId: 761, count: 3, nbt: null }
const tag = Buffer.from('0a000003000453697a650000000200', 'hex')

test('all 11 exact clientbound Curios Java goldens retain the intended fields', () => {
  assert.equal(CHANNEL, 'curios:main')
  assert.equal(VERSION, '1')
  assert.deepEqual(goldens.map(decodeCuriosClientbound), [
    { kind: 'stack', ...slot, stack, handlerType: 'cosmetic', curioNbt: tag },
    { kind: 'scroll', windowId: 4, index: 2 },
    { kind: 'curios_snapshot', entityId: 19, slots: [{ slotType: 'ring', nbt: tag }] },
    { kind: 'break', ...slot },
    { kind: 'grabbed_item', stack },
    { kind: 'icons', icons: [{ slotType: 'ring', icon: 'curios:slot/ring' }] },
    { kind: 'render', ...slot, visible: true },
    { kind: 'modifiers', entityId: 19, slots: [{ slotType: 'ring', nbt: tag }] },
    { kind: 'definition_data', slotCount: 1, entityCount: 0, nbt: goldens[8].subarray(1) },
    { kind: 'page', windowId: 4, page: 2 },
    { kind: 'quick_move', windowId: 4, moveIndex: -1 }
  ])
})

test('exact PW2 Curios writers preserve clear/empty updates and nonempty entity definitions', () => {
  // Produced by pack-curios-encoder.java --pw2-edges against the exact PW2 JAR.
  const blank = [
    '07000000130472696e6700000002000000000000',
    '090000001300000000',
    '0b00',
    '0d000000130472696e670000000200',
    '0f0a0000090008536c6f7444617461000000000009000a456e74697479446174610a0000000103000453697a65000000020000'
  ].map(hex => Buffer.from(hex, 'hex'))
  assert.deepEqual(blank.map(decodeCuriosClientbound), [
    { kind: 'stack', ...slot, stack: null, handlerType: 'equipment', curioNbt: null },
    { kind: 'curios_snapshot', entityId: 19, slots: [] },
    { kind: 'grabbed_item', stack: null },
    { kind: 'render', ...slot, visible: false },
    { kind: 'definition_data', slotCount: 0, entityCount: 1, nbt: blank[4].subarray(1) }
  ])
  const adapter = createCuriosAdapter()
  const client = new EventEmitter()
  client.write = () => assert.fail('passive observation must not send')
  adapter.handler.play(goldens[0], client)
  adapter.handler.play(blank[0], client)
  adapter.handler.play(blank[1], client)
  assert.deepEqual(adapter.state().observed, [{ kind: 'curios_snapshot', entityId: 19, slots: [] }])
  adapter.handler.play(goldens[4], client)
  adapter.handler.play(blank[2], client)
  assert.deepEqual(adapter.state().last, { kind: 'grabbed_item', stack: null })
})

test('observer bounds state and drops stale entity/menu/session observations without requests', () => {
  const client = new EventEmitter()
  const adapter = createCuriosAdapter()
  client.write = () => assert.fail('should not send')
  const observe = packet => adapter.handler.play(packet, client)
  for (const packet of goldens) observe(packet)
  assert.equal(adapter.state().last.kind, 'quick_move')
  assert.ok(!adapter.state().observed.some(e => e.kind === 'stack'), 'full entity snapshot supersedes slot changes')
  const exposed = adapter.state().observed.find(e => e.kind === 'modifiers')
  exposed.slots[0].nbt[0] = 0
  assert.deepEqual(adapter.state().observed.find(e => e.kind === 'modifiers').slots[0].nbt, tag)
  client.emit('entity_destroy', { entityIds: [19] })
  assert.ok(!adapter.state().observed.some(e => e.entityId === 19))
  client.emit('close_window', { windowId: 4 })
  assert.ok(!adapter.state().observed.some(e => e.windowId === 4 || e.kind === 'grabbed_item'))
  for (let i = 0; i < 514; i++) {
    const packet = Buffer.from(goldens[3])
    packet.writeInt32BE(i, 1)
    observe(packet)
  }
  assert.equal(adapter.state().observed.length, 512)
  assert.equal(adapter.state().evictions, 4)
  client.emit('respawn')
  assert.deepEqual(adapter.state().observed, [])
  observe(goldens[8])
  client.emit('respawn')
  assert.equal(adapter.state().observed[0].kind, 'definition_data')
  client.emit('end')
  assert.deepEqual(adapter.state(), { last: null, observed: [], retainedWireBytes: 0, evictions: 0 })
})

test('malformed or wrong-direction bytes are rejected without accepting partial messages', () => {
  for (let i = 0; i < 7; i++) assert.throws(() => decodeCuriosClientbound(Buffer.of(i)), /serverbound-only/)
  assert.throws(() => decodeCuriosClientbound(Buffer.of(18)), /Unknown Curios/)
  for (const packet of goldens) {
    assert.throws(() => decodeCuriosClientbound(packet.subarray(0, -1)))
    assert.throws(() => decodeCuriosClientbound(Buffer.concat([packet, Buffer.of(0)])), /trailing/)
  }
  assert.throws(() => decodeCuriosClientbound(Buffer.from('0c7fffffff', 'hex')), /row count/)
  assert.throws(() => decodeCuriosClientbound(Buffer.from('0f0a0000090000097fffffff00', 'hex')), /NBT count/)
})
