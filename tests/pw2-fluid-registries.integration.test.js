'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { Reader } = require('../client/codecs')
const {
  FLUID, FLUID_TYPE, MAX_FRAME_BYTES, MAX_RELATIONS_BYTES, decodePw2FluidRegistries
} = require('../client/addons/pw2-fluid-registries')

const lab = process.env.OMNI_PW2_REMAP_DIR

function scan () {
  const result = new Map()
  for (let index = 1; index <= 28; index++) {
    const filename = path.join(lab, 'forge-registry-' + index + '.bin')
    const fd = fs.openSync(filename, 'r')
    try {
      const stat = fs.fstatSync(fd)
      assert.ok(stat.isFile() && stat.size > 1 && stat.size <= 1024 * 1024, filename)
      const prefix = Buffer.alloc(Math.min(260, stat.size))
      assert.equal(fs.readSync(fd, prefix, 0, prefix.length, 0), prefix.length, filename)
      const reader = new Reader(prefix)
      assert.equal(reader.byte(), 3, filename)
      const name = reader.resource()
      if (name !== FLUID && name !== FLUID_TYPE) continue
      assert.ok(!result.has(name) && stat.size <= MAX_FRAME_BYTES, name)
      result.set(name, fs.readFileSync(fd))
    } finally {
      fs.closeSync(fd)
    }
  }
  assert.equal(result.size, 2)
  return result
}

test('original Forge registry frames establish PW2 fluid identity without assuming type links', { skip: !lab }, () => {
  const frames = scan()
  const result = decodePw2FluidRegistries(frames.get(FLUID), frames.get(FLUID_TYPE))
  assert.equal(result.fluids.count, 52)
  assert.equal(result.fluidTypes.count, 25)
  for (const name of ['minecraft:empty', 'minecraft:water', 'minecraft:flowing_water', 'minecraft:lava', 'minecraft:flowing_lava']) {
    const entry = result.fluids.getByName(name)
    assert.ok(entry, name)
    assert.equal(result.fluids.getById(entry.id), entry, name)
    assert.equal(result.typeForFluid(entry.id), undefined, name)
  }
  for (const name of ['minecraft:empty', 'minecraft:water', 'minecraft:lava']) {
    const entry = result.fluidTypes.getByName(name)
    assert.ok(entry, name)
    assert.equal(result.fluidTypes.getById(entry.id), entry, name)
  }
})

test('same-run native getFluidType projection links every fluid; still and flowing stay distinct', { skip: !lab }, () => {
  const frames = scan()
  const file = path.join(lab, 'forge-fluid-relations.tsv')
  const stat = fs.statSync(file)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= MAX_RELATIONS_BYTES)
  const result = decodePw2FluidRegistries(frames.get(FLUID), frames.get(FLUID_TYPE), fs.readFileSync(file))
  assert.equal(result.relationCount, 52)
  for (const [still, flowing] of [['minecraft:water', 'minecraft:flowing_water'], ['minecraft:lava', 'minecraft:flowing_lava']]) {
    const a = result.fluids.getByName(still)
    const b = result.fluids.getByName(flowing)
    assert.notEqual(a.id, b.id)
    const kind = result.fluidTypes.getByName(still)
    assert.equal(result.typeForFluid(a.id), kind)
    assert.equal(result.typeForFluid(b.name), kind)
  }
  assert.equal(result.typeForFluid('minecraft:empty'), result.fluidTypes.getByName('minecraft:empty'))

  // The stock native export contains these four cross-namespace edges. A
  // same-namespace lookup or stripping just "flowing_" would miss them.
  for (const kind of ['water', 'lava']) {
    const type = result.fluidTypes.getByName('minecraft:' + kind)
    for (const variant of ['fake_', 'flowing_fake_']) {
      const name = 'securitycraft:' + variant + kind
      const fluid = result.fluids.getByName(name)
      assert.ok(fluid, name)
      assert.notEqual(fluid.id, result.fluids.getByName('minecraft:' + kind).id, name)
      assert.equal(result.fluidTypes.getByName(name), undefined, name)
      assert.equal(result.typeForFluid(fluid.id), type, name)
    }
  }
})
