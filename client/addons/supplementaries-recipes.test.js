'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { readFileSync } = require('node:fs')
const { Reader, MAX_PACKET, integer, str } = require('../codecs')
const { SPECIAL_TYPES, SUSPICIOUS, TYPES, readSupplementariesRecipe, createSupplementariesRecipeReaders } =
  require('./supplementaries-recipes')
const { readMixedRecipes } = require('./mixed-forge-recipes')

const capturedBody = hex => Buffer.from(hex, 'hex')
const suspiciousBodies = [
  ['sus_gravel', '030101300100012e0100', 48, 46],
  ['sus_bricks', '030101f444010001f5440100', 8820, 8821],
  ['sus_sand', '0301012c0100012d0100', 44, 45]
]

test('13 exact special factories expose only category and preserve boundaries', () => {
  assert.equal(SPECIAL_TYPES.length, 13)
  assert.equal(new Set(TYPES).size, 14)
  for (const type of SPECIAL_TYPES) {
    assert.deepEqual(readSupplementariesRecipe(type, Buffer.from([127, 3, 127]), 1),
      { value: { category: 3 }, size: 1 })
    assert.deepEqual(readSupplementariesRecipe(type, Buffer.from([1])), { value: { category: 1 }, size: 1 })
  }
  const map = createSupplementariesRecipeReaders()
  map.clear()
  assert.equal(createSupplementariesRecipeReaders().size, 14)
})

test('actual suspicious gravel, bricks, and sand preserve input and output item IDs', () => {
  for (const [id, golden, sourceId, resultId] of suspiciousBodies) {
    const body = capturedBody(golden)
    const parsed = readSupplementariesRecipe(SUSPICIOUS, Buffer.concat([Buffer.from([125]), body, Buffer.from([127])]), 1)
    assert.deepEqual(parsed, { size: body.length, value: {
      category: 3, ingredient: { type: 'vanilla', stacks: [{ itemId: sourceId, count: 1, nbt: null }] },
      result: { itemId: resultId, count: 1, nbt: null }
    } }, id)
  }
})

test('truncation, unsupported category/type and noncanonical VarInts reject', () => {
  assert.throws(() => readSupplementariesRecipe('supplementaries:unknown', Buffer.from([3])), /Unsupported Supplementaries/)
  assert.throws(() => readSupplementariesRecipe(SPECIAL_TYPES[0], Buffer.from([4])), /VarInt/)
  assert.throws(() => readSupplementariesRecipe(SPECIAL_TYPES[0], Buffer.from([0x83, 0])), /VarInt/)
  assert.throws(() => readSupplementariesRecipe(SPECIAL_TYPES[0], Buffer.from([3]), 2), /offset/)
  assert.throws(() => readSupplementariesRecipe(SUSPICIOUS, Buffer.from([3, 1, 1, 44, 1, 0, 1, 45, 1])), /end of packet/)
})

test('can register only the verified recipe readers into a mixed packet', () => {
  const body = Buffer.concat([integer(3),
    str(SPECIAL_TYPES[0]), str('test:first'), Buffer.from([3]),
    str(SUSPICIOUS), str('test:second'), capturedBody(suspiciousBodies[0][1]),
    str(SPECIAL_TYPES[1]), str('test:third'), Buffer.from([2])
  ])
  const { recipes } = readMixedRecipes(body, createSupplementariesRecipeReaders())
  assert.equal(recipes.get('test:first').data.category, 3)
  assert.equal(recipes.get('test:second').data.result.itemId, 46)
  assert.equal(recipes.get('test:third').data.category, 2)
})

const corpus = process.env.OMNI_SUPPLEMENTARIES_RECIPE_CORPUS
test('all 16 exact indexed Java bodies independently consume their expected boundaries', { skip: !corpus }, () => {
  const packet = readFileSync(join(corpus, 'omni-pack-recipe-fixture.bin'))
  const lines = readFileSync(join(corpus, 'omni-pack-recipe-index.tsv'), 'utf8').trim().split('\n')
  const counts = new Map()
  const ids = new Set()
  for (const line of lines) {
    const [startText, endText, type, id] = line.split('\t')
    if (!type.startsWith('supplementaries:')) continue
    const start = Number(startText)
    const end = Number(endText)
    assert.ok(start >= 0 && end <= packet.length && end > start, line)
    const header = new Reader(packet.subarray(start, start + MAX_PACKET))
    assert.equal(header.resource(), type, line)
    assert.equal(header.resource(), id, line)
    const bodyOffset = start + header.pos
    // The reader sees subsequent entries; the index's end isn't used as
    // a parsing boundary. It must establish that boundary itself.
    const parsed = readSupplementariesRecipe(type, packet, bodyOffset)
    assert.equal(bodyOffset + parsed.size, end, line)
    assert.equal(parsed.value.category, 3, line)
    assert.ok(!ids.has(id))
    ids.add(id)
    counts.set(type, (counts.get(type) ?? 0) + 1)
  }
  assert.equal(ids.size, 16)
  assert.equal(counts.size, 14)
  for (const type of SPECIAL_TYPES) assert.equal(counts.get(type), 1, type)
  assert.equal(counts.get(SUSPICIOUS), 3)
})
