'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { integer, str } = require('../codecs')
const { TYPES, farmersRecipeReaders, readFarmersRecipe, readFarmersIngredient } = require('./farmers-recipes')
const { readMixedRecipes } = require('./mixed-forge-recipes')

// Representative bodies produced by the original exact Java serializers,
// independently extracted using Java-recorded offsets and identifiers.
const FIXTURES = new Map([
  ['farmersdelight:cutting', ['tetracelium:cutting/dandelion',
    '000101c4010100ffffffff0f1a6661726d65727364656c696768743a746f6f6c5f616374696f6e09626c6164655f63757401018c0702003f80000000']],
  ['sliceanddice:cutting', ['sliceanddice:cutting/farmersdelight/cutting/ink_sac',
    '01010185070100000101970702003f800000000000ffffffff0f0e666f7267653a636f6d706f756e6402ffffffff0f1a6661726d65727364656c696768743a746f6f6c5f616374696f6e096b6e6966655f6469670501840e010a000003000644616d616765000000000001850e010a000003000644616d616765000000000001860e010a000003000644616d616765000000000001880e010a000003000644616d616765000000000001870e010a000003000644616d6167650000000000']],
  ['farmersdelight:cooking', ['farmersdelight:cooking/apple_cider',
    '00066472696e6b73030101f70501000101f705010001019a07010001a10e010001be0701003f800000c801']],
  ['farmersdelight:food_serving', ['farmersdelight:food_serving', '03']],
  ['farmersdelight:dough', ['farmersdelight:wheat_dough_from_water', '03']]
])

const body = type => Buffer.from(FIXTURES.get(type)[1], 'hex')
const read = type => {
  const bytes = body(type)
  const output = readFarmersRecipe(type, Buffer.concat([Buffer.from([29]), bytes, Buffer.from([255])]), 1)
  assert.equal(output.size, bytes.length)
  return output.value
}

test('exact Java cutting body consumes its tool action, output stack, chance and sound', () => {
  const item = read('farmersdelight:cutting')
  assert.equal(item.input.stacks[0].itemId, 196)
  assert.deepEqual(item.tool, { type: 'farmersdelight:tool_action', action: 'blade_cut' })
  assert.deepEqual(item.results, [{ stack: { itemId: 908, count: 2, nbt: null }, chance: 1 }])
  assert.equal(item.sound, '')
})

test('Slice & Dice tail uses an audited nested tool action and preserves item NBT', () => {
  const p = read('sliceanddice:cutting')
  const [action, tools] = p.tool.children
  assert.deepEqual(action, { type: 'farmersdelight:tool_action', action: 'knife_dig' })
  assert.equal(tools.stacks.length, 5)
  assert.ok(Buffer.isBuffer(tools.stacks[0].nbt))
  assert.equal(p.itemOutputs[0].stack.itemId, 919)
  assert.equal(p.heat, 'none')
})

test('exact Java cooking and simple serializers preserve semantic fields', () => {
  const food = read('farmersdelight:cooking')
  assert.equal(food.tab, 'drinks')
  assert.equal(food.ingredients.length, 3)
  assert.equal(food.result.itemId, 1825)
  assert.equal(food.container.itemId, 958)
  assert.equal(food.experience, 1)
  assert.equal(food.cookTicks, 200)
  assert.deepEqual(read('farmersdelight:food_serving'), { category: 3 })
  assert.deepEqual(read('farmersdelight:dough'), { category: 3 })
})

test('all five extensions decode as one mixed recipe packet with exact boundaries', () => {
  const ext = farmersRecipeReaders()
  const packet = Buffer.concat([integer(TYPES.length), ...TYPES.flatMap(type => [str(type), str(FIXTURES.get(type)[0]), body(type)])])
  assert.equal(readMixedRecipes(packet, ext).recipes.size, TYPES.length)
  assert.throws(() => readMixedRecipes(Buffer.concat([packet, Buffer.from([0])]), ext), /trailing/)
  assert.throws(() => readMixedRecipes(packet.subarray(0, packet.length - 1), ext), /end of packet/)
  ext.clear()
  assert.equal(farmersRecipeReaders().size, TYPES.length)
})

test('malformed action, deep nested ingredients, invalid category and non-finite float fail closed', () => {
  const marker = Buffer.from('ffffffff0f', 'hex')
  const compound = Buffer.concat([marker, str('forge:compound'), integer(1)])
  const leaf = Buffer.concat([marker, str('farmersdelight:tool_action'), str('knife_dig')])
  const empty = Buffer.concat([marker, str('farmersdelight:tool_action'), str('')])
  assert.throws(() => readFarmersIngredient(empty), /Empty/)
  assert.throws(() => readFarmersIngredient(Buffer.concat([...Array(25).fill(compound), leaf])), /nesting/)
  assert.throws(() => readFarmersRecipe('farmersdelight:dough', Buffer.from([4])), /Invalid VarInt/)
  const malformed = body('farmersdelight:cooking')
  malformed.writeFloatBE(Infinity, malformed.length - 6)
  assert.throws(() => readFarmersRecipe('farmersdelight:cooking', malformed), /cooking experience/)
  assert.throws(() => readFarmersRecipe('fixture:unknown', Buffer.alloc(0)), /Unsupported/)
})
