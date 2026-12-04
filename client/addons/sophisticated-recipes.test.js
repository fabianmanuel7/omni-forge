'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { Reader, integer, str } = require('../codecs')
const { readMixedRecipes } = require('./mixed-forge-recipes')
const { JAR_SHA256, TYPES, readSophisticatedRecipe, sophisticatedRecipeReaders } = require('./sophisticated-recipes')

const captured = {
  'sophisticatedbackpacks:backpack_upgrade': '0303000300010182060100000101820601000101f70c0100010182060100000101820601000001f80c010001',
  'sophisticatedcore:upgrade_next_tier': '030200030101860601000101fe0c01000101860601000101fb0401000101fb0401000101fb04010001ff0c010001',
  'sophisticatedcore:upgrade_clear': '03',
  'sophisticatedbackpacks:backpack_dye': '03',
  'sophisticatedbackpacks:smithing_backpack_upgrade': '0101c20901000101fa0c010001018706010001fb0c0100',
  'sophisticatedbackpacks:basic_backpack': '030300030101aa0601000101e90601000101aa0601000101aa0601001e0195020100019005010001844101000188410100018c41010001904101000194410100019841010001a0410100019c41010001854101000189410100018d41010001914101000195410100019941010001a1410100019d41010001b53d010001b63d010001d33d010001d43d010001a441010001a541010001973d010001983d010001ac41010001ad41010001a841010001a94101000101aa0601000101e90601000101e90601000101e906010001f60c010001'
}
const body = type => Buffer.from(captured[type], 'hex')

test('six Sophisticated serializers are exported via fresh opt-in reader Maps', () => {
  const readers = sophisticatedRecipeReaders()
  assert.deepEqual([...readers.keys()], TYPES)
  readers.clear()
  assert.equal(sophisticatedRecipeReaders().size, 6)
  assert.throws(() => readSophisticatedRecipe('sophisticatedcore:unsupported', Buffer.alloc(0)), /Unsupported/)
})

test('stock wrappers preserve shapes, holes, tag alternatives, category, result and notification', () => {
  for (const [type, expected] of [
    ['sophisticatedcore:upgrade_next_tier', [3, 2, 1663]],
    ['sophisticatedbackpacks:backpack_upgrade', [3, 3, 1656]],
    ['sophisticatedbackpacks:basic_backpack', [3, 3, 1654]]
  ]) {
    const { size, value } = readSophisticatedRecipe(type, body(type))
    assert.equal(size, body(type).length)
    assert.deepEqual([value.width, value.height, value.result.itemId], expected)
    assert.equal(value.group, '')
    assert.equal(value.category, 3)
    assert.equal(value.ingredients.length, expected[0] * expected[1])
    assert.equal(value.showNotification, true)
  }
  const upgrade = 'sophisticatedbackpacks:backpack_upgrade'
  assert.deepEqual(readSophisticatedRecipe(upgrade, body(upgrade)).value.ingredients[0], { type: 'vanilla', stacks: [] })
  const basic = 'sophisticatedbackpacks:basic_backpack'
  assert.equal(readSophisticatedRecipe(basic, body(basic)).value.ingredients[4].stacks.length, 30)
})

test('smithing wrapper preserves ordered template, base, addition and result', () => {
  const type = 'sophisticatedbackpacks:smithing_backpack_upgrade'
  const parsed = readSophisticatedRecipe(type, body(type))
  assert.equal(parsed.size, 23)
  assert.deepEqual(Object.values(parsed.value).map(v => v.stacks?.[0].itemId ?? v.itemId), [1218, 1658, 775, 1659])
})

test('body readers reject truncation, invalid framing, dimensions, enum and boolean', () => {
  for (const type of TYPES) {
    const valid = body(type)
    const framed = Buffer.concat([Buffer.from([126, 125]), valid, Buffer.from([255])])
    assert.equal(readSophisticatedRecipe(type, framed, 2).size, valid.length)
    for (const length of [0, valid.length - 1]) {
      assert.throws(() => readSophisticatedRecipe(type, valid.subarray(0, length)), /end of packet/)
    }
  }
  const type = 'sophisticatedcore:upgrade_next_tier'
  const invalid = body(type)
  invalid[invalid.length - 1] = 2
  assert.throws(() => readSophisticatedRecipe(type, invalid), /Invalid boolean/)
  assert.throws(() => readSophisticatedRecipe(type, Buffer.from([17, 16])), /dimensions/)
  assert.throws(() => readSophisticatedRecipe(type, Buffer.concat([Buffer.from([1, 1]), str('a'.repeat(32768))])), /group/)
  assert.throws(() => readSophisticatedRecipe(type, invalid, NaN), /offset/)
  for (const simple of ['sophisticatedcore:upgrade_clear', 'sophisticatedbackpacks:backpack_dye']) {
    assert.deepEqual(readSophisticatedRecipe(simple, body(simple)).value, { category: 3 })
    assert.throws(() => readSophisticatedRecipe(simple, Buffer.from([4])), /Invalid VarInt/)
  }
})

test('mixed recipe packet consumes exactly the six adjacent wire bodies', () => {
  const packet = Buffer.concat([integer(TYPES.length), ...TYPES.flatMap((type, i) => [
    str(type), str('fixture:item' + i), body(type)
  ])])
  assert.deepEqual([...readMixedRecipes(packet, sophisticatedRecipeReaders()).recipes.values()].map(r => r.type), TYPES)
})

const corpus = process.env.OMNI_SOPHISTICATED_RECIPE_CORPUS
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
test('31 recipes consume exact body sizes from the total Forge pack packet with jar provenance', { skip: !corpus }, () => {
  const packet = readFileSync(join(corpus, 'omni-pack-recipe-fixture.bin'))
  const index = readFileSync(join(corpus, 'omni-pack-recipe-index.tsv'))
  assert.equal(hash(packet), '3193def1e9084a6d17fbaff6f4eee918b93c847ef9901341c9fc2079d92123f1')
  assert.equal(hash(index), 'fce31c85c07e7fb30618e07f84bb6c53ebd0b653d69815caae5e44e41db44b29')
  for (const [filename, digest] of [
    ['sophisticatedcore-1.20.1-1.3.84.2308.jar', JAR_SHA256.core],
    ['sophisticatedbackpacks-1.20.1-3.24.67.2109.jar', JAR_SHA256.backpacks]
  ]) {
    assert.equal(hash(readFileSync(join(corpus, 'mods', filename))), digest)
  }
  const readers = sophisticatedRecipeReaders()
  const counts = Object.fromEntries(TYPES.map(type => [type, 0]))
  for (const row of index.toString('utf8').trim().split('\n')) {
    const [rawStart, rawEnd, type, id] = row.split('\t')
    if (!type.startsWith('sophisticated')) continue
    assert.ok(readers.has(type), type)
    const [start, end] = [Number(rawStart), Number(rawEnd)]
    const header = new Reader(packet.subarray(start, end))
    assert.equal(header.resource(), type, id)
    assert.equal(header.resource(), id)
    const position = start + header.pos
    const { size } = readers.get(type)(packet, position)
    assert.equal(position + size, end, id)
    counts[type]++
  }
  assert.deepEqual(Object.values(counts), [22, 5, 1, 1, 1, 1])
})
