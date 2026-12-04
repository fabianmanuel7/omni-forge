'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { integer, str } = require('../codecs')
const { readMixedRecipes } = require('./mixed-forge-recipes')
const pack = (type, id, payload) => Buffer.concat([str(type), str(id), payload])
const script = Buffer.from('0a666978747572652e7a73010f2f2f20666978747572652068c3ba0a', 'hex')
test('mixed packet preserves boundaries across simple, CraftTweaker and Create bodies', () => {
  const rows = [
    pack('alexsmobs:bison_upgrade', 'fixture:a', Buffer.from([2])),
    pack('crafttweaker:script', 'fixture:b', script),
    pack('create:pressing', 'fixture:c', Buffer.from([0, 0, 0, 0, 40, 0]))
  ]
  const p = readMixedRecipes(Buffer.concat([integer(rows.length), ...rows])).recipes
  assert.equal(p.get('fixture:a').data.category, 2)
  assert.equal(p.get('fixture:b').data.fileName, 'fixture.zs')
  assert.equal(p.get('fixture:c').data.durationTicks, 40)
})
test('unknown serializer is reported at a known boundary, without skipping bytes', () => {
  assert.throws(() => readMixedRecipes(Buffer.concat([integer(1),
    pack('unimplemented:recipe', 'fixture:u', Buffer.from([1, 2]))])), /fixture:u.*at byte.*Unimplemented/)
  assert.throws(() => readMixedRecipes(Buffer.from([0, 1])), /trailing/)
})
