'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readCraftTweakerRecipe } = require('./crafttweaker-recipes')
const golden = Buffer.from('0a666978747572652e7a73010f2f2f20666978747572652068c3ba0a', 'hex')
test('real Java ScriptSerializer fixture is decoded to inert metadata and exact cursor', () => {
  const before = Buffer.from([0x22, 0xff])
  const p = readCraftTweakerRecipe('crafttweaker:script', Buffer.concat([before, golden, before]), before.length)
  assert.equal(p.size, golden.length)
  const contents = '// fixture hú\n'
  assert.deepEqual(p.value, { fileName: 'fixture.zs', chunks: 1, characters: contents.length,
    sha256: createHash('sha256').update(contents).digest('hex') })
  assert.throws(() => readCraftTweakerRecipe('crafttweaker:script', golden.subarray(0, -1)), /end/)
})
test('shaped height, width and mirror order follow pinned serializer and preserve buffer boundaries', () => {
  const p = readCraftTweakerRecipe('crafttweaker:shaped', Buffer.from([1, 2, 0, 0, 3, 0, 77]))
  assert.equal(p.size, 6)
  assert.deepEqual([p.value.height, p.value.width, p.value.mirror, p.value.ingredients.length], [1, 2, 'none', 2])
  assert.throws(() => readCraftTweakerRecipe('crafttweaker:shaped', Buffer.from([64, 64])), /dimensions/)
})
