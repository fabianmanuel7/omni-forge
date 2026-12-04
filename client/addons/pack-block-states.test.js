'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { loadStateAtlas, createBlockDeltaObserver } = require('./pack-block-states')
const atlas = loadStateAtlas('0\tminecraft:air\t\n31\tcreate:gearbox\taxis=x,waterlogged=false\n')
const snapshot = { entries: new Map([['minecraft:air', 0], ['create:gearbox', 90]]),
  aliases: new Map(), overrides: new Map(), blocked: [] }
test('block deltas use state IDs and actual properties, not numeric block IDs', () => {
  const client = new EventEmitter(); const model = createBlockDeltaObserver(atlas)
  model.install(snapshot, client)
  client.emit('multi_block_change', { chunkCoordinates: { x: -1, y: 3, z: -10 }, records: [(31 << 12) | 0x124] })
  assert.deepEqual(model.get(-15, 52, -158).properties, { axis: 'x', waterlogged: 'false' })
  assert.equal(model.get(-15, 52, -158).stateId, 31)
  client.emit('unload_chunk', { chunkX: -1, chunkZ: -10 })
  assert.equal(model.count(), 0)
})
test('unknown state rejects a whole delta batch before mutating the observer', () => {
  const client = new EventEmitter(); const model = createBlockDeltaObserver(atlas)
  const errors = []
  client.on('error', err => errors.push(err))
  model.install(snapshot, client)
  client.emit('multi_block_change', { chunkCoordinates: { x: 1, y: 2, z: 3 }, records: [31 << 12, 300 << 12] })
  assert.match(errors[0].message, /Unmapped block/)
  assert.equal(model.count(), 0)
})
