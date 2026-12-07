'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { Reader } = require('./codecs')
const { readSnapshot } = require('./fml3')
const { MAX_FRAME_BYTES, FLUID, FLUID_TYPE } = require('./addons/pw2-fluid-registries')
const {
  PW2_FLUID_AUTHORITY_MAX_BYTES, makePw2FluidSessionWitness, isPw2FluidSessionWitness, installPw2FluidTypeView
} = require('./pw2-fluid-session-witness')

const lab = process.env.OMNI_PW2_FLUID_SESSION_DIR

function fixture (name, max) {
  const file = path.join(lab, name)
  const stat = fs.statSync(file)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
  const out = fs.readFileSync(file)
  assert.equal(out.length, stat.size, name)
  return out
}

function evidence () {
  return [
    fixture('forge-registry-14.bin', MAX_FRAME_BYTES),
    fixture('forge-registry-21.bin', MAX_FRAME_BYTES),
    fixture('forge-fluid-relations.tsv', 32 * 1024),
    fixture('forge-fluid-authority.tsv', PW2_FLUID_AUTHORITY_MAX_BYTES)
  ]
}

function actualSnapshot (frame, registry = FLUID) {
  const reader = new Reader(frame)
  assert.equal(reader.byte(), 3)
  assert.equal(reader.resource(), registry)
  assert.equal(reader.bool(), true)
  const snapshot = readSnapshot(reader)
  reader.finish()
  return snapshot
}

test('the exact stock relation and branded evidence are required even for detached lookups', () => {
  const guessed = { registry: FLUID, count: 52, getById () {} }
  assert.equal(isPw2FluidSessionWitness(guessed), false)
  assert.equal(isPw2FluidSessionWitness(null), false)
  assert.throws(() => installPw2FluidTypeView(null, guessed, guessed), /branded witness/)
  for (const wrong of [undefined, Buffer.alloc(2557), Buffer.alloc(2558), Buffer.alloc(2559)]) {
    assert.throws(() => makePw2FluidSessionWitness(null, null, wrong, null), /stock relation evidence/)
  }
})

test('same-boot witnesses verify all 52 fluids and 25 type IDs before offering only a detached preview', { skip: !lab }, () => {
  const input = evidence()
  const snapshot = actualSnapshot(input[0])
  assert.equal(actualSnapshot(input[1], FLUID_TYPE).entries.size, 25)
  const witness = makePw2FluidSessionWitness(...input)
  input.forEach(bytes => bytes.fill(0)) // no lazily retained mutable authority
  assert.ok(isPw2FluidSessionWitness(witness) && Object.isFrozen(witness))
  assert.equal(isPw2FluidSessionWitness({ ...witness }), false)
  assert.equal(witness.registry, FLUID)
  assert.equal(witness.count, 52)
  assert.equal(witness.typeForFluid, undefined)
  assert.equal(witness.fluidTypes, undefined)
  for (const [name, id] of snapshot.entries) {
    const item = witness.getByName(name)
    assert.ok(Object.isFrozen(item), name)
    assert.deepEqual(item, { id, name }, name)
    assert.equal(witness.getById(id), item, name)
  }
  const view = witness.install(snapshot)
  assert.ok(Object.isFrozen(view))
  assert.equal(view.registry, FLUID)
  assert.equal(view.count, 52)
  assert.equal(view.relationCount, 52)
  assert.equal(view.fluidTypes, undefined)
  assert.equal(view.install, undefined)
  assert.ok(!isPw2FluidSessionWitness(view))
  for (const [name, id] of snapshot.entries) {
    assert.equal(view.getById(id), witness.getByName(name), name)
    const type = view.typeForFluid(name)
    assert.ok(type && Object.isFrozen(type), name)
    assert.equal(view.typeForFluid(id), type, name)
  }
  assert.notEqual(view.getByName('minecraft:flowing_water'), view.getByName('minecraft:water'))
  assert.equal(view.typeForFluid('securitycraft:fake_water'), view.typeForFluid('minecraft:water'))
  assert.equal(view.typeForFluid('minecraft:unobserved'), undefined)
})

test('a valid incoming fluid census still refuses stale IDs, invented entries, and remaps', { skip: !lab }, () => {
  const input = evidence()
  const witness = makePw2FluidSessionWitness(...input)
  assert.throws(() => witness.install(undefined), /snapshot shape/)
  const swapped = actualSnapshot(input[0])
  const still = swapped.entries.get('minecraft:water')
  const flowing = swapped.entries.get('minecraft:flowing_water')
  swapped.entries.set('minecraft:water', flowing)
  swapped.entries.set('minecraft:flowing_water', still)
  assert.throws(() => witness.install(swapped), /snapshot identity or native ID/)
  const renamed = actualSnapshot(input[0])
  renamed.entries.delete('minecraft:water')
  renamed.entries.set('minecraft:made_up_water', still)
  assert.throws(() => witness.install(renamed), /snapshot identity or native ID/)
  for (const field of ['aliases', 'overrides', 'blocked']) {
    const snapshot = actualSnapshot(input[0])
    if (field === 'blocked') snapshot[field].push(still)
    else snapshot[field].set('minecraft:water', 'minecraft:flowing_water')
    assert.throws(() => witness.install(snapshot), /snapshot shape or remapping/)
  }
})

test('both original frames must agree with the complete native authority and pinned native relations', { skip: !lab }, () => {
  const [fluid, fluidType, relations, authority] = evidence()
  const parse = ({ frame = fluid, type = fluidType, relation = relations, native = authority } = {}) =>
    makePw2FluidSessionWitness(frame, type, relation, native)
  assert.throws(() => parse({ frame: fluidType, type: fluid }), /pair order/)
  assert.throws(() => parse({ native: Buffer.alloc(0) }), /authority size/)
  assert.throws(() => parse({ native: authority.subarray(0, -1) }), /header or census/)
  assert.throws(() => parse({ native: Buffer.concat([authority, Buffer.from('\n')]) }), /header or census/)
  const text = authority.toString('latin1')
  for (const registry of [FLUID, FLUID_TYPE]) {
    const oldId = actualSnapshot(registry === FLUID ? fluid : fluidType, registry).entries.get('minecraft:water')
    const prefix = registry + '\tminecraft:water\t'
    const badId = Buffer.from(text.replace(prefix + oldId + '\n', prefix + (oldId + 1000) + '\n'))
    assert.notDeepEqual(badId, authority)
    assert.throws(() => parse({ native: badId }), /authority identity or native ID/)
    const leadingZero = Buffer.from(text.replace(prefix + oldId + '\n', prefix + '0' + oldId + '\n'))
    assert.throws(() => parse({ native: leadingZero }), /authority order or row/)
    const cr = Buffer.from(text.replace(prefix + oldId + '\n', prefix + oldId + '\r\n'))
    assert.throws(() => parse({ native: cr }), /authority order or row/)
  }
  const subtlyChangedRelation = Buffer.from(relations.toString('latin1')
    .replace('minecraft:water\tminecraft:water\n', 'minecraft:water\tminecraft:empty\n'))
  assert.equal(subtlyChangedRelation.length, relations.length)
  assert.notDeepEqual(subtlyChangedRelation, relations)
  assert.throws(() => parse({ relation: subtlyChangedRelation }), /stock relation evidence/)
})

test('actual #21 snapshot completes an immutable 25-type reverse relation only after the exact prior #14 view', { skip: !lab }, () => {
  const input = evidence()
  const fluidFrame = actualSnapshot(input[0], FLUID)
  const typeFrame = actualSnapshot(input[1], FLUID_TYPE)
  const witness = makePw2FluidSessionWitness(...input)
  assert.equal(witness.fluidsForType, undefined)
  assert.equal(witness.fluidTypes, undefined)
  assert.throws(() => installPw2FluidTypeView(typeFrame, witness), /exact prior installed fluid view/)
  const prior = witness.install(fluidFrame)
  assert.equal(prior.fluidsForType, undefined)
  assert.equal(prior.fluidTypes, undefined)
  assert.throws(() => installPw2FluidTypeView(typeFrame, witness, { ...prior }), /exact prior installed fluid view/)
  assert.throws(() => installPw2FluidTypeView(typeFrame, witness,
    makePw2FluidSessionWitness(...input).install(fluidFrame)), /exact prior installed fluid view/)

  const view = installPw2FluidTypeView(typeFrame, witness, prior)
  assert.ok(Object.isFrozen(view))
  assert.equal(view.registry, FLUID_TYPE)
  assert.equal(view.count, 25)
  assert.equal(view.relationCount, 52)
  const encountered = new Set()
  for (const [name, id] of typeFrame.entries) {
    const type = view.getById(id)
    assert.ok(Object.isFrozen(type))
    assert.deepEqual(type, { id, name })
    assert.equal(view.getByName(name), type)
    const group = view.fluidsForType(name)
    assert.ok(Object.isFrozen(group) && group.length > 0, name)
    assert.equal(view.fluidsForType(id), group)
    for (const fluid of group) {
      assert.equal(prior.getByName(fluid.name), fluid)
      assert.equal(prior.getById(fluid.id), fluid)
      assert.equal(prior.typeForFluid(fluid.name), type)
      assert.ok(!encountered.has(fluid), fluid.name)
      encountered.add(fluid)
    }
  }
  assert.equal(encountered.size, fluidFrame.entries.size, 'complete forward and reverse coverage')
  assert.deepEqual(view.fluidsForType('minecraft:water').map(fluid => fluid.name), [
    'minecraft:flowing_water', 'minecraft:water', 'securitycraft:fake_water', 'securitycraft:flowing_fake_water'
  ])
  assert.equal(view.fluidsForType('minecraft:unsupported'), undefined)
  assert.equal(view.fluidsForType(-1), undefined)
  for (const bytes of input) bytes.fill(0)
  typeFrame.entries.clear()
  assert.equal(view.fluidsForType('minecraft:water').length, 4)
})

test('the optional #21 lane fails closed on wrong, missing, stale or remapped incoming type authority', { skip: !lab }, () => {
  const input = evidence()
  const fluidFrame = actualSnapshot(input[0], FLUID)
  const witness = makePw2FluidSessionWitness(...input)
  const fluid = witness.install(fluidFrame)
  const typeSnapshot = () => actualSnapshot(input[1], FLUID_TYPE)
  const install = candidate => installPw2FluidTypeView(candidate, witness, fluid)
  assert.throws(() => install(undefined), /snapshot shape/)
  assert.throws(() => install(fluidFrame), /snapshot shape/)
  assert.throws(() => installPw2FluidTypeView(typeSnapshot(), { ...witness }, fluid), /branded witness/)
  const stale = typeSnapshot()
  const water = stale.entries.get('minecraft:water')
  const lava = stale.entries.get('minecraft:lava')
  stale.entries.set('minecraft:water', lava)
  stale.entries.set('minecraft:lava', water)
  assert.throws(() => install(stale), /snapshot identity or native ID/)
  stale.entries.delete('minecraft:water')
  assert.throws(() => install(stale), /snapshot shape/)
  stale.entries.set('fixture:fake_water', lava)
  assert.throws(() => install(stale), /snapshot identity or native ID/)
  stale.entries.set('fixture:fake_water', water)
  assert.throws(() => install(stale), /duplicate/)
  for (const field of ['aliases', 'overrides', 'blocked']) {
    const remapped = typeSnapshot()
    if (field === 'blocked') remapped[field].push(water)
    else remapped[field].set('minecraft:water', 'minecraft:lava')
    assert.throws(() => install(remapped), /snapshot shape or remapping/)
  }
})
