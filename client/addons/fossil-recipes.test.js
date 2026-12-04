'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { Reader, MAX_PACKET, integer, str } = require('../codecs')
const { JAR_SHA256, TYPES, readFossilRecipe, createFossilRecipeReaders } = require('./fossil-recipes')
const { readMixedRecipes } = require('./mixed-forge-recipes')

const realBodies = Object.freeze({
  'fossil:culture_vat': '0101b21401000101d311010001e11101000000177000001770',
  'fossil:worktable': '0101a91301000101d211010001aa1301000000012c0000012c',
  'fossil:analyzer': '0101aa06010002401400000000000001e5140100405900000000000000',
  'fossil:sifter': '0101300100103ff000000000000001a4120100401000000000000001d5080100403800000000000001980701004041000000000000019b080100404880000000000001f2060100404b00000000000001160100404d80000000000001c8060100404e80000000000001b3110100404f80000000000001b41101004050c0000000000001bb0701004051c0000000000001df080100405240000000000001b20701004056000000000000019c080100405740000000000001d21101004057c0000000000001b1070100405900000000000000'
})
const bytes = type => Buffer.from(realBodies[type], 'hex')
function f64 (value) {
  const out = Buffer.alloc(8)
  out.writeDoubleBE(value)
  return out
}
function i32 (value) {
  const out = Buffer.alloc(4)
  out.writeInt32BE(value)
  return out
}

test('recognizes only the four audited Fossil serializers', () => {
  const map = createFossilRecipeReaders()
  assert.deepEqual([...map.keys()], TYPES)
  assert.equal(JAR_SHA256, 'e880ec182c1609ee85d56fc90df8017c75d095c4e2befab6581290a22f62ca03')
  map.delete('fossil:analyzer')
  assert.equal(createFossilRecipeReaders().size, 4)
  assert.throws(() => readFossilRecipe('fossil:unknown', Buffer.from([0])), /Unsupported Fossil/)
  assert.throws(() => readFossilRecipe('fossil:sifter', Buffer.alloc(1), -1), /offset/)
})

test('decodes authentic culture vat and worktable field ordering, preserving signed durations', () => {
  const culture = readFossilRecipe('fossil:culture_vat', bytes('fossil:culture_vat'))
  assert.equal(culture.size, 25)
  assert.deepEqual(culture.value, {
    input: { type: 'vanilla', stacks: [{ itemId: 2610, count: 1, nbt: null }] },
    fuel: { type: 'vanilla', stacks: [{ itemId: 2259, count: 1, nbt: null }] },
    result: { itemId: 2273, count: 1, nbt: null },
    durationTicks: 6000, fuelDurationTicks: 6000
  })
  const worktable = readFossilRecipe('fossil:worktable', bytes('fossil:worktable'))
  assert.equal(worktable.size, 25)
  assert.equal(worktable.value.durationTicks, 300)
  assert.equal(worktable.value.result.itemId, 2474)
  const signed = Buffer.concat([Buffer.from([0, 0, 0]), i32(-2), i32(15)])
  assert.deepEqual(readFossilRecipe('fossil:worktable', signed).value, {
    input: { type: 'vanilla', stacks: [] }, fuel: { type: 'vanilla', stacks: [] },
    result: null, durationTicks: -2, fuelDurationTicks: 15
  })
})

test('decodes genuine analyzer and sifter cumulative outputs, including explicit empty slots', () => {
  const analyzer = readFossilRecipe('fossil:analyzer', bytes('fossil:analyzer'))
  assert.deepEqual(analyzer.value.weightedOutputs, [
    { threshold: 5, stack: { itemId: 2661, count: 1, nbt: null } },
    { threshold: 100, stack: null }
  ])
  const sifter = readFossilRecipe('fossil:sifter', bytes('fossil:sifter'))
  assert.equal(sifter.size, 209)
  assert.equal(sifter.value.input.stacks[0].itemId, 48)
  assert.equal(sifter.value.weightedOutputs.length, 16)
  assert.deepEqual(sifter.value.weightedOutputs[0], {
    threshold: 1, stack: { itemId: 2340, count: 1, nbt: null }
  })
  assert.deepEqual(sifter.value.weightedOutputs.at(-1), { threshold: 100, stack: null })
})

test('body readers enforce truncation, bounded counts, correct offsets and canonical thresholds', () => {
  const body = bytes('fossil:culture_vat')
  const withBoundaries = Buffer.concat([Buffer.from([125, 13]), body, Buffer.from([255])])
  assert.equal(readFossilRecipe('fossil:culture_vat', withBoundaries, 2).size, body.length)
  assert.throws(() => readFossilRecipe('fossil:culture_vat', body.subarray(0, -1)), /end of packet/)
  const unsafeNumber = Buffer.concat([Buffer.from([0, 1]), f64(Infinity), Buffer.from([0])])
  const descending = Buffer.concat([Buffer.from([0, 2]), f64(20), Buffer.from([0]), f64(10), Buffer.from([0])])
  const extra = Buffer.concat([Buffer.from([0]), integer(2049)])
  assert.throws(() => readFossilRecipe('fossil:sifter', unsafeNumber), /threshold/)
  assert.throws(() => readFossilRecipe('fossil:sifter', descending), /threshold/)
  assert.throws(() => readFossilRecipe('fossil:sifter', extra), /Invalid VarInt/)
  assert.throws(() => readFossilRecipe('fossil:sifter', bytes('fossil:sifter').subarray(0, -1)), /end of packet/)
})

test('works as an opt-in extension of a mixed body dispatcher', () => {
  const packet = Buffer.concat([integer(TYPES.length), ...TYPES.flatMap((type, i) => [
    str(type), str('fixture:recipe/' + i), bytes(type)
  ])])
  const decoded = readMixedRecipes(packet, createFossilRecipeReaders()).recipes
  assert.deepEqual([...decoded.values()].map(value => value.type), TYPES)
})

const corpus = process.env.OMNI_FOSSIL_RECIPE_CORPUS
test('all 190 Fossil bodies consume exact indexed network boundaries in the real packet', { skip: !corpus }, () => {
  const packet = readFileSync(join(corpus, 'omni-pack-recipe-fixture.bin'))
  const lines = readFileSync(join(corpus, 'omni-pack-recipe-index.tsv'), 'utf8').trim().split('\n')
  const counts = {}
  let emptyWeightedOutputs = 0
  let longestWeightList = 0
  for (const line of lines) {
    const [startText, endText, type, id] = line.split('\t')
    if (!TYPES.includes(type)) continue
    const start = Number(startText)
    const end = Number(endText)
    assert.ok(start >= 0 && end <= packet.length && end > start, line)
    // Do not clamp the parser to the index's end; it sees subsequent entries
    // and must independently stop exactly on the known Java body boundary.
    const header = new Reader(packet.subarray(start, start + MAX_PACKET))
    assert.equal(header.resource(), type, line)
    assert.equal(header.resource(), id, line)
    const bodyOffset = start + header.pos
    const parsed = readFossilRecipe(type, packet, bodyOffset)
    assert.equal(bodyOffset + parsed.size, end, line)
    counts[type] = (counts[type] ?? 0) + 1
    const outputs = parsed.value.weightedOutputs
    if (outputs) {
      emptyWeightedOutputs += outputs.filter(output => output.stack === null).length
      longestWeightList = Math.max(longestWeightList, outputs.length)
    }
  }
  assert.deepEqual(counts, { 'fossil:culture_vat': 122, 'fossil:worktable': 30, 'fossil:sifter': 2, 'fossil:analyzer': 36 })
  assert.equal(longestWeightList, 98)
  assert.equal(emptyWeightedOutputs, 7)
})
