'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { IMPLEMENTED, decodeCreateLogistics, createCreateLogisticsAdapter } = require('./create-network-logistics')
const packets = require('./create-network-logistics.golden.json').map(hex => Buffer.from(hex, 'hex'))
const all = id => packets.filter(p => p[0] === id)
const first = id => decodeCreateLogistics(all(id)[0])
const position = { x: -3, y: 17, z: 240 }
const a = '00112233-4455-6677-8899-aabbccddeeff'
const b = '11002233-4455-6677-8899-aabbccddeeff'

test('all exact Java Create logistics writer IDs decode with pinned fields', () => {
  assert.deepEqual([...new Set(packets.map(p => p[0]))], IMPLEMENTED)
  for (const packet of packets) assert.equal(typeof decodeCreateLogistics(packet).kind, 'string')
  assert.deepEqual(first(100), { kind: 'contraption_actor', entityId: 27, enabled: true, filter: { itemId: 761, count: 3, nbt: null } })
  assert.deepEqual(first(101), { kind: 'collider_lock', entityId: 28, senderId: 39, offset: -3.25 })
  assert.deepEqual(first(102), { kind: 'computer_attachment', position, attached: true })
  assert.deepEqual(first(103).sections, [{ name: 'root', entries: [{ name: 'nested', entries: [{ name: 'key', value: 'value' }] }] }])
  assert.deepEqual(first(104).position, { x: 4.125, y: -25.5, z: 11.25 })
  assert.equal(first(104).package.count, 3)
  assert.equal(first(105).items[0].count, 1_000_000_000)
  assert.deepEqual(decodeCreateLogistics(all(105)[1]), { kind: 'stock_response', lastPacket: true, position, items: [] })
  assert.deepEqual(first(106), { kind: 'factory_panel_effect', from: { position, slot: 'top_right' },
    to: { position: { x: 11, y: -13, z: -4 }, slot: 'bottom_left' }, success: true })
  assert.deepEqual(first(107), { kind: 'wifi_effect', position })
  assert.equal(first(108).success, false)
  assert.deepEqual(first(109), { kind: 'knockback', strength: 1.5, yRot: 60 })
  const train = first(110).entries[0]
  assert.equal(train.id, a)
  assert.deepEqual(train.positions, [1.25, -4.5, 19.5])
  assert.deepEqual(train.dimensions, ['minecraft:overworld', null])
  assert.equal(train.signalState, 'block_signal')
  assert.equal(train.waitingForTrain, b)
  assert.equal(decodeCreateLogistics(all(110)[1]).entries[0].ownerName, undefined)
  assert.deepEqual(first(111), { kind: 'chain_conveyor_riders', riders: [a, b] })
  assert.deepEqual(first(112), { kind: 'shop_render_invalidation', position })
})

test('observations replace conveyor rider membership, expire and never write actions', () => {
  const client = new EventEmitter()
  client.write = () => assert.fail('passive receiver must not write')
  const observer = createCreateLogisticsAdapter()
  for (const p of packets) observer.observe(p, client)
  const state = observer.state().observed
  assert.deepEqual(state.find(row => row.kind === 'chain_conveyor_riders').riders, [])
  assert.deepEqual(state.find(row => row.kind === 'server_debug'), { kind: 'server_debug', sectionCount: 1 })
  assert.equal(state.filter(row => row.kind === 'train_map').length, 2)
  const shop = state.find(row => row.kind === 'shop_render_invalidation')
  shop.position.x = 17
  assert.equal(observer.state().observed.find(row => row.kind === 'shop_render_invalidation').position.x, -3)
  client.emit('entity_destroy', { entityIds: [27] })
  assert.ok(!observer.state().observed.some(row => row.entityId === 27))
  client.emit('respawn')
  assert.deepEqual(observer.state(), { observed: [], retainedWireBytes: 0 })
})

test('truncation, trailing bytes, direction, bogus cardinality and non-finite values fail closed', () => {
  for (const p of packets) {
    assert.throws(() => decodeCreateLogistics(p.subarray(0, -1)))
    assert.throws(() => decodeCreateLogistics(Buffer.concat([p, Buffer.of(0)])), /trailing packet data/)
  }
  assert.throws(() => decodeCreateLogistics(Buffer.of(40)), /serverbound-only/)
  assert.throws(() => decodeCreateLogistics(Buffer.of(113)), /Unsupported Create logistics/)
  assert.throws(() => decodeCreateLogistics(Buffer.from('6e7fffffff00', 'hex')), /dimension count/)
  assert.throws(() => decodeCreateLogistics(Buffer.from('6f818001', 'hex')), /Invalid VarInt/)
  const invalid = Buffer.from(all(109)[0])
  invalid.writeFloatBE(Infinity, 1)
  assert.throws(() => decodeCreateLogistics(invalid), /Non-finite/)
})
