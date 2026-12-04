'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { str } = require('../codecs')
const {
  decodePolymorphClientbound: decode, encodePolymorphRequest: encode, createPolymorphObserver
} = require('./pack-polymorph')

test('real Polymorph Forge IndexedMessageCodec wire samples cover both directions', () => {
  const path = process.env.OMNI_POLYMORPH_GOLDEN ?? join(__dirname, 'pack-polymorph-golden.txt')
  const golden = new Map(readFileSync(path, 'utf8').trimEnd().split('\n').map(row => {
    const [prefix, label, hex] = row.split(' ')
    assert.equal(prefix, 'OMNI_POLYMORPH')
    return [label, Buffer.from(hex, 'hex')]
  }))
  assert.equal(golden.size, 9)
  const list = decode(golden.get('list'))
  assert.equal(list.kind, 'recipe_list')
  assert.equal(list.selected, 'minecraft:stick')
  assert.deepEqual(list.recipes.map(row => [row.recipe, row.output.count]), [['minecraft:apple', 1], ['minecraft:stick', 4]])
  assert.deepEqual(decode(golden.get('empty_list')), { kind: 'recipe_list', recipes: [], selected: null })
  assert.deepEqual(decode(golden.get('highlight')), { kind: 'highlight', recipe: 'minecraft:stick' })
  assert.deepEqual(decode(golden.get('player_sync')), { ...list, kind: 'player_sync', selected: null })
  assert.deepEqual(decode(golden.get('block_sync')), {
    kind: 'block_entity_sync', position: { x: -20, y: -53, z: 38 }, selected: 'minecraft:apple'
  })
  assert.deepEqual(encode('player_selection', 'minecraft:apple'), golden.get('player_request'))
  assert.deepEqual(encode('persistent_selection', 'minecraft:apple'), golden.get('persistent_request'))
  assert.deepEqual(encode('stack_selection', 'minecraft:apple'), golden.get('stack_request'))
  assert.deepEqual(encode('block_entity_listener', true), golden.get('listener_request'))
})

test('receiver is atomic, bounded, direction-aware, and preserves outputs and client-local observations', () => {
  const observer = createPolymorphObserver()
  const nbt = Buffer.from('0a0000030001410000007b00', 'hex')
  const stack = Buffer.concat([Buffer.from([1, 1, 3]), nbt])
  const list = Buffer.concat([Buffer.from([0, 0, 0, 0, 1]), str('test:recipe'), stack])
  const report = []
  observer.observe(list, (event, payload) => report.push({ event, payload }))
  observer.state().recipeList.recipes[0].output.nbt.fill(0)
  assert.deepEqual(observer.state().recipeList.recipes[0].output, { itemId: 1, count: 3, nbt })
  assert.throws(() => observer.observe(list.subarray(0, -1)), /end of packet/)
  assert.throws(() => observer.observe(Buffer.from([0, 0xff, 0xff, 0xff, 0xff])), /count/)
  assert.throws(() => observer.observe(Buffer.from([0, 0, 0, 4, 1])), /count/)
  assert.throws(() => observer.observe(Buffer.from([0, 0, 0, 0, 0])), /count/)
  assert.throws(() => observer.observe(genericHighlight(Buffer.from([0]))), /trailing/)
  assert.throws(() => observer.observe(encode('player_selection', 'test:recipe')), /discriminator/)
  assert.throws(() => encode('block_entity_listener', 1), /boolean/)
  assert.throws(() => encode('player_selection', 'not-qualified'), /identifier/)
  observer.observe(genericHighlight())
  assert.equal(observer.state().highlighted, 'test:recipe')
  observer.observe(Buffer.from([0]))
  assert.deepEqual(observer.state(), { observed: 3, recipeList: { recipes: [], selected: null }, highlighted: null, playerSync: null, blocks: [] })
  assert.deepEqual(report, [{ event: 'polymorph_observed', payload: { kind: 'recipe_list', observed: 1, recipeCount: 1 } }])
})

function genericHighlight (suffix = Buffer.alloc(0)) {
  return Buffer.concat([Buffer.from([1]), str('test:recipe'), suffix])
}
