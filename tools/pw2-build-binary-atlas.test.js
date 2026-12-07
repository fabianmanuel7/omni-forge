'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { encode } = require('./pw2-build-binary-atlas')
const { loadBinaryStateAtlas, loadCompactStateAtlas, createBlockDeltaObserver } = require('../client/addons/pack-block-states')

const doc = JSON.stringify({ count: 11, runs: [[0, 'minecraft:air'], [2, 'minecraft:stone'], [8, 'create:shaft']] })

test('binary atlas maps the same states as the JSON atlas and owns its bytes', () => {
  const expected = loadCompactStateAtlas(doc)
  const bytes = encode(doc)
  const atlas = loadBinaryStateAtlas(bytes)
  bytes.fill(0)
  assert.equal(atlas.size, 11)
  for (let id = -1; id <= 11; id++) assert.deepEqual(atlas.get(id), expected.get(id))
  assert.deepEqual([...atlas.values()], [...expected.values()])
  assert.doesNotThrow(() => createBlockDeltaObserver(atlas))
})

test('malformed length, UTF-8, IDs, and extra data are rejected', () => {
  const source = encode(doc)
  for (const mutate of [
    b => b.writeUInt32LE(50001, 8), b => b.writeUInt32LE(1, 12),
    b => b.writeUInt16LE(9999, 16), b => { b[18] = 0xff }
  ]) {
    const bytes = Buffer.from(source)
    mutate(bytes)
    assert.throws(() => loadBinaryStateAtlas(bytes))
  }
  assert.throws(() => loadBinaryStateAtlas(source.subarray(0, -1)))
  assert.throws(() => loadBinaryStateAtlas(Buffer.concat([source, Buffer.alloc(1)])))
})

test('the pinned 9.3.0 asset is loadable without the full TSV', () => {
  const { loadPw2BlockNameAtlas } = require('../client/addons/pw2-block-name-atlas')
  const atlas = loadPw2BlockNameAtlas()
  assert.equal(atlas.size, 1073665)
  assert.deepEqual(atlas.get(0), { name: 'minecraft:air' })
  assert.equal([...atlas.values()].length, 14696)
})
