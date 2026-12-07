'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const comforts = require('./comforts')
const polymorph = require('./pack-polymorph')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')

const path = process.env.OMNI_PW2_POLYMORPH_COMFORTS_GOLDEN ?? join(__dirname, 'pw2-polymorph-comforts-golden.txt')
const rows = readFileSync(path, 'utf8').trimEnd().split('\n')
const vectors = new Map(rows.map(row => {
  const m = /^OMNI_PW2_CODEC ([a-z-]+) ((?:[0-9a-f]{2})+)$/.exec(row)
  assert.ok(m, 'invalid encoder output: ' + row)
  return [m[1], Buffer.from(m[2], 'hex')]
}))
assert.equal(rows.length, 10)
assert.equal(vectors.size, rows.length)

test('PW2 lists Comforts and Polymorph as mandatory v1 channels', () => {
  for (const [name, version] of [[comforts.CHANNEL, comforts.CHANNEL_VERSION], [polymorph.CHANNEL, polymorph.VERSION]]) {
    assert.deepEqual(inventory.channels.find(entry => entry[0] === name), [name, version, false])
  }
})

test('PW2 exact Comforts packet encoders match both headless observations without replies', () => {
  const local = comforts.createComfortsReceiveAdapter()
  const client = { write () { assert.fail('Comforts must not initiate server actions') } }
  const position = { x: -77, y: -20, z: 849 }
  local.handler.play(vectors.get('comforts-auto-sleep'), client)
  local.handler.play(vectors.get('comforts-place-bag'), client)
  assert.deepEqual(local.state().autoSleepPositions.get(1337), position)
  assert.deepEqual(local.state().latestBagPlacement.get(1337), {
    kind: 'place_bag', entityId: 1337, hand: 'off_hand', hit: { x: -76.75, y: -19.5, z: 849.125 },
    direction: 'east', position, inside: true
  })
})

test('PW2 Polymorph 0.49.11 real clientbound encoders preserve all four discriminator layouts', () => {
  const observer = polymorph.createPolymorphObserver()
  for (const label of ['empty-list', 'highlight', 'empty-sync', 'block-sync']) {
    observer.observe(vectors.get('polymorph-' + label))
  }
  assert.deepEqual(observer.state(), {
    observed: 4,
    recipeList: { recipes: [], selected: null },
    highlighted: 'minecraft:stick',
    playerSync: { recipes: [], selected: null },
    blocks: [{ position: { x: -20, y: -53, z: 38 }, selected: 'minecraft:apple' }]
  })
})

test('PW2 Polymorph 0.49.11 requests match original encoders, and are not accepted on receive', () => {
  const observer = polymorph.createPolymorphObserver()
  for (const [label, kind, value] of [
    ['player-request', 'player_selection', 'minecraft:apple'],
    ['persistent-request', 'persistent_selection', 'minecraft:apple'],
    ['stack-request', 'stack_selection', 'minecraft:apple'],
    ['listener-request', 'block_entity_listener', true]
  ]) {
    const actual = polymorph.encodePolymorphRequest(kind, value)
    assert.deepEqual(actual, vectors.get('polymorph-' + label))
    assert.throws(() => observer.observe(actual), /clientbound discriminator/)
  }
  assert.equal(observer.state().observed, 0)
})
