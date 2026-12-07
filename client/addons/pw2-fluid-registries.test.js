'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { Reader, integer, str, list } = require('../codecs')
const {
  FLUID, FLUID_TYPE, STOCK_COUNTS, MAX_FRAME_BYTES, MAX_RELATIONS_BYTES,
  projectPw2FluidRegistry, decodePw2FluidRegistryFrame, decodePw2FluidRegistries
} = require('./pw2-fluid-registries')

function names (count, seeds) {
  return [
    ...seeds,
    ...Array.from({ length: count - seeds.length }, (unused, i) => 'fixture:object_' + i)
  ]
}
function records () {
  return {
    fluid: names(STOCK_COUNTS[FLUID], ['minecraft:empty', 'minecraft:water', 'minecraft:flowing_water', 'fixture:other'])
      .map((name, i) => [name, i * 20 + 2]),
    type: names(STOCK_COUNTS[FLUID_TYPE], ['minecraft:empty', 'minecraft:water', 'fixture:render_type', 'fixture:other'])
      .map((name, i) => [name, i * 18 + 3])
  }
}
const fluidSnapshot = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const aliases = value => list(value, ([a, b]) => Buffer.concat([str(a), str(b)]))
function frame (registry, entries, { aliasRows = [], overrideRows = [], blockedIds = [] } = {}) {
  return Buffer.concat([
    Buffer.from([3]), str(registry), Buffer.from([1]),
    list(entries, ([name, id]) => Buffer.concat([str(name), integer(id)])),
    aliases(aliasRows), aliases(overrideRows), list(blockedIds, integer)
  ])
}
function pairs (data) {
  return data.fluid.map(([name]) => [name, 'fixture:render_type'])
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
}
const tsv = (data, header = 'fluid\ttype') =>
  Buffer.from([header, ...data.map(([fluid, type]) => fluid + '\t' + type), ''].join('\n'))

test('Forge fluid and fluid-type ID spaces stay independent; never infer links', () => {
  const data = records()
  const fluid = frame(FLUID, data.fluid)
  const type = frame(FLUID_TYPE, data.type)
  const result = decodePw2FluidRegistries(fluid, type)
  assert.deepEqual(result.fluids.getById(22), { id: 22, name: 'minecraft:water' })
  assert.deepEqual(result.fluidTypes.getByName('minecraft:water'), { id: 21, name: 'minecraft:water' })
  assert.equal(result.fluids.getByName('minecraft:water'), result.fluids.getById(22))
  assert.equal(result.typeForFluid('minecraft:water'), undefined)
  assert.equal(result.relationCount, 0)
  assert.equal(result.fluids.getById('22'), undefined)
  assert.equal(result.fluidTypes.getById(0), undefined)
  fluid.fill(0)
  type.fill(0)
  assert.deepEqual(result.fluids.getByName('minecraft:empty'), { id: 2, name: 'minecraft:empty' })
  assert.throws(() => decodePw2FluidRegistries(frame(FLUID_TYPE, data.type), frame(FLUID, data.fluid)), /pair order/)
})

test('standalone validated snapshots are copied and permit sparse native signed-int IDs', () => {
  const data = records()
  data.fluid[0][1] = 0x7fffffff
  const snap = fluidSnapshot(data.fluid)
  const result = projectPw2FluidRegistry(FLUID, snap)
  snap.entries.clear()
  assert.ok(Object.isFrozen(result))
  assert.ok(Object.isFrozen(result.getById(0x7fffffff)))
  assert.deepEqual(result.getById(0x7fffffff), { id: 0x7fffffff, name: 'minecraft:empty' })
  assert.equal(decodePw2FluidRegistryFrame(frame(FLUID, data.fluid)).getById(0x7fffffff).name, 'minecraft:empty')
  const duplicate = fluidSnapshot(records().fluid)
  duplicate.entries.set('minecraft:water', duplicate.entries.get('minecraft:empty'))
  assert.throws(() => projectPw2FluidRegistry(FLUID, duplicate), /entry ID or duplicate/)
})

test('rejects stock census drift, forged names, noncanonical counts and remapping tables', () => {
  const data = records()
  const good = frame(FLUID, data.fluid)
  for (const n of [0, 1, 2, 6, good.length - 1]) {
    assert.throws(() => decodePw2FluidRegistryFrame(good.subarray(0, n)))
  }
  assert.throws(() => decodePw2FluidRegistryFrame(Buffer.alloc(MAX_FRAME_BYTES + 1)), /length/)
  assert.throws(() => decodePw2FluidRegistryFrame(Buffer.concat([good, Buffer.from([0])])), /trailing/)
  assert.throws(() => decodePw2FluidRegistryFrame(frame('forge:display_contexts', data.type)), /key/)
  assert.throws(() => decodePw2FluidRegistryFrame(frame(FLUID_TYPE, data.type.slice(1))), /stock count/)
  const raw = new Reader(good)
  raw.byte()
  raw.string()
  const flagOffset = raw.pos
  const badFlag = Buffer.from(good)
  badFlag[flagOffset] = 2
  assert.throws(() => decodePw2FluidRegistryFrame(badFlag), /boolean/)
  assert.throws(() => decodePw2FluidRegistryFrame(Buffer.concat([
    good.subarray(0, flagOffset + 1), Buffer.from([0xb4, 0]), good.subarray(flagOffset + 2)
  ])), /VarInt/)
  const duplicate = records().fluid
  duplicate[1][0] = duplicate[0][0]
  assert.throws(() => decodePw2FluidRegistryFrame(frame(FLUID, duplicate)), /duplicate name/)
  for (const badName of ['\uFEFFminecraft:empty', 'minecraft:empty\n', 'Minecraft:empty']) {
    const rows = records().type
    rows[0][0] = badName
    assert.throws(() => decodePw2FluidRegistryFrame(frame(FLUID_TYPE, rows)), /resource name/)
  }
  for (const metadata of [{ aliasRows: [['fixture:from', 'fixture:object_0']] },
    { overrideRows: [['fixture:object_0', 'fixture']] }, { blockedIds: [0] }]) {
    assert.throws(() => decodePw2FluidRegistryFrame(frame(FLUID, data.fluid, metadata)), /remapping/)
  }
})

test('the independent native relation is used exactly, never by inferred IDs or type names', () => {
  const data = records()
  const result = decodePw2FluidRegistries(frame(FLUID, data.fluid), frame(FLUID_TYPE, data.type), tsv(pairs(data)))
  const kind = result.fluidTypes.getByName('fixture:render_type')
  assert.equal(result.relationCount, 52)
  assert.equal(result.typeForFluid('minecraft:water'), kind)
  assert.equal(result.typeForFluid(22), kind)
  assert.equal(result.typeForFluid('minecraft:flowing_water'), kind)
  assert.equal(result.typeForFluid('fixture:other'), kind)
  assert.notEqual(result.typeForFluid('fixture:other'), result.fluidTypes.getByName('fixture:other'))
  assert.equal(result.typeForFluid('fixture:missing'), undefined)
  assert.equal(result.typeForFluid(-1), undefined)
})

test('rejects incomplete, duplicate, reordered, non-native and malformed relations', () => {
  const data = records()
  const parse = relation => decodePw2FluidRegistries(frame(FLUID, data.fluid), frame(FLUID_TYPE, data.type), relation)
  assert.throws(() => parse(Buffer.alloc(MAX_RELATIONS_BYTES + 1)), /relations length/)
  assert.throws(() => parse(tsv(pairs(data).slice(1))), /census/)
  assert.throws(() => parse(tsv(pairs(data), 'type\tfluid')), /header/)
  const wrongType = pairs(data)
  wrongType[0][1] = 'fixture:unknown'
  assert.throws(() => parse(tsv(wrongType)), /relations target/)
  const malformed = pairs(data)
  malformed[0][1] += '\textra'
  assert.throws(() => parse(tsv(malformed)), /relations row/)
  const duplicate = pairs(data)
  duplicate[1][0] = duplicate[0][0]
  assert.throws(() => parse(tsv(duplicate)), /unordered or duplicate/)
  assert.throws(() => parse(tsv(pairs(data).reverse())), /unordered or duplicate/)
})
