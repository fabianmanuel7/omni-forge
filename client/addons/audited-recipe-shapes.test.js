'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createSerializer, createDeserializer } = require('minecraft-protocol')
const { recipeShapes, installAuditedRecipeShapes } = require('./audited-recipe-shapes')
const entries = new Map([...recipeShapes().keys()].map((name, i) => [name, 60 + i]))
function snapshot (ids) { return { entries: ids, aliases: new Map(), overrides: new Map(), blocked: [] } }
test('wire aliases verified by exact Java serializer declarations still decode vanilla shapes', () => {
  const client = { version: '1.20.1' }
  const registry = installAuditedRecipeShapes(snapshot(entries), client)
  const add = { state: 'play', version: '1.20.1', customPackets: client.customPackets }
  const encoder = createSerializer({ ...add, isServer: true })
  const decoder = createDeserializer({ ...add, isServer: false })
  const pkt = { name: 'declare_recipes', params: { recipes: [
    { type: 'alexsmobs:bison_upgrade', recipeId: 'alexsmobs:fixture', data: { category: 1 } },
    { type: 'bf_blockpack:crafting_shapeless', recipeId: 'bf_blockpack:fixture',
      data: { group: '', category: 0, ingredients: [[{ present: false }]], result: { present: false } } }
  ] } }
  const data = decoder.parsePacketBuffer(encoder.createPacketBuffer(pkt)).data
  assert.equal(data.name, pkt.name)
  assert.equal(data.params.recipes[0].data.category, 1)
  assert.equal(data.params.recipes[1].data.ingredients.length, 1)
  assert.equal(registry.ids.get(60), 'alexsmobs:bison_upgrade')
})
test('recipes of unrelated mod or a missing audited serializer are rejected', () => {
  const client = { version: '1.20.1' }
  assert.throws(() => installAuditedRecipeShapes(snapshot(new Map([['future:recipe', 90]])), client), /Missing audited/)
  assert.throws(() => installAuditedRecipeShapes(snapshot(new Map([...entries, ['future:recipe', 90]])), client), /Unsupported entry/)
})
