'use strict'
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { decodeAlexsMobsClientbound, createAlexsMobsAdapter } = require('./pack-alexsmobs')

// Exact Alex’s Mobs + Citadel Java writers, with the pinned registration IDs.
const golden = new Map(Object.entries({
  0: '000000000400000013', 1: '010000000400000013',
  2: '02000000070000000c40100000116d696e6563726166743a67656e65726963',
  3: '030000000800000013', 4: '040000000800000013',
  5: '0500000002ffffffef00000053106d696e6563726166743a666f72657374',
  6: '06000000340000000801f9050300', 7: '070000003401f9050300',
  8: '08fffffbc000009fc301f9050300', 11: '0b0000000a4015000000000000c0388000000000004056300000000000',
  12: '0c0000000b00000025', 15: '0f0000001500000002',
  16: '10fffffff40000001f', 17: '110000001301f90503000001f9050300'
}).map(([id, bytes]) => [Number(id), Buffer.from(bytes, 'hex')]))

test('decodes all 14 S2C messages emitted by the exact original Java writers', () => {
  const events = Object.fromEntries([...golden].map(([id, data]) => [id, decodeAlexsMobsClientbound(data)]))
  assert.deepEqual(Object.values(events).map(value => value.kind), ['ride', 'ride', 'multipart_hurt', 'ride',
    'ride', 'mungus_biome_change', 'kangaroo_inventory', 'kangaroo_eat', 'capsid_stack', 'entity_position',
    'tarantula_hawk_sting', 'visual_flag', 'pupfish_chunk', 'transmutation_options'])
  assert.deepEqual(events[2], { kind: 'multipart_hurt', partId: 7, parentId: 12, damage: 2.25, damageType: 'minecraft:generic' })
  assert.deepEqual(events[5], { kind: 'mungus_biome_change', entityId: 2, x: -17, z: 83, chunkX: -2, chunkZ: 5, biome: 'minecraft:forest' })
  assert.equal(events[6].slotId, 8)
  assert.deepEqual(events[8].position, { x: -17, y: -61, z: 9 })
  assert.deepEqual(events[11], { kind: 'entity_position', entityId: 10, x: 5.25, y: -24.5, z: 88.75 })
  assert.deepEqual(events[17].stacks, [{ wireItemId: 761, count: 3, nbt: null }, null, { wireItemId: 761, count: 3, nbt: null }])
})

test('passive mount/removal, reset, and bounded observation state never send a response', () => {
  const adapter = createAlexsMobsAdapter()
  const client = new EventEmitter()
  const reports = []
  for (const id of [0, 1, 3, 6, 8, 17]) {
    assert.equal(adapter.handler.play(golden.get(id), client, (name, event) => reports.push([name, event])), undefined)
  }
  assert.deepEqual(adapter.state().observed.map(k => k.kind), ['ride', 'kangaroo_inventory', 'capsid_stack', 'transmutation_options'])
  assert.equal(adapter.state().observed[0].riderId, 8)
  assert.equal(reports.at(-1)[1].items[0].wireItemId, 761)
  client.emit('entity_destroy', { entityIds: [19, 52] })
  assert.deepEqual(adapter.state().observed.map(k => k.kind), ['capsid_stack'])
  assert.equal(adapter.state().last, null)
  for (let id = 0; id < 600; id++) {
    const msg = Buffer.from(golden.get(11))
    msg.writeInt32BE(id, 1)
    adapter.handler.play(msg, client)
  }
  assert.equal(adapter.state().observed.length, 512)
  assert.equal(adapter.state().evictions, 89)
  client.emit('respawn', {})
  assert.equal(adapter.state().observed.length, 0)
  assert.equal(adapter.state().retainedWireBytes, 0)
})

test('receiver rejects truncated, trailing, non-finite and inappropriate IDs', () => {
  for (const id of [9, 10, 13, 14, 18]) assert.throws(() => decodeAlexsMobsClientbound(Buffer.from([id])), /serverbound-only/)
  assert.throws(() => decodeAlexsMobsClientbound(Buffer.from([19])), /Unimplemented/)
  assert.throws(() => decodeAlexsMobsClientbound(golden.get(6).subarray(0, -1)))
  assert.throws(() => decodeAlexsMobsClientbound(Buffer.concat([golden.get(0), Buffer.from([0])])), /trailing/)
  const malformed = Buffer.from(golden.get(11))
  malformed.writeDoubleBE(Number.NaN, 5)
  assert.throws(() => decodeAlexsMobsClientbound(malformed), /position X/)
  const invalidSlot = Buffer.from(golden.get(6))
  invalidSlot.writeInt32BE(9, 5)
  assert.throws(() => decodeAlexsMobsClientbound(invalidSlot), /slot/)
})
