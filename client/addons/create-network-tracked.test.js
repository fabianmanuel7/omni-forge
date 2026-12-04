'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { integer, str } = require('../codecs')
const { decodeCreateTracked, createTrackedCreateObserver, IMPLEMENTED } = require('./create-network-tracked')

const i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
function pos (x, y, z) {
  const b = Buffer.alloc(8)
  b.writeBigUInt64BE((BigInt.asUintN(26, BigInt(x)) << 38n) |
    (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y)))
  return b
}
function utf (s) {
  const b = Buffer.from(s)
  const h = Buffer.alloc(2)
  h.writeUInt16BE(b.length)
  return Buffer.concat([h, b])
}
function root (value) { return Buffer.concat([Buffer.of(10, 0, 0), compound(value)]) }
function compound (value) {
  return Buffer.concat([...Object.entries(value).flatMap(([key, tag]) => {
    const kind = typeof tag === 'string' ? 8 : typeof tag === 'number' ? 3 : 10
    return [Buffer.of(kind), utf(key), kind === 8 ? utf(tag) : kind === 3 ? i32(tag) : compound(tag)]
  }), Buffer.of(0)])
}
const options = {
  hasBlock: name => name === 'minecraft:oak_log',
  fluidName: id => id === 2 ? 'minecraft:water' : undefined,
  itemName: id => id === 7268 ? 'create:wrench' : undefined,
  hasItem: name => ['minecraft:air', 'minecraft:apple'].includes(name),
  hasFluid: name => ['minecraft:water', 'minecraft:empty'].includes(name)
}
const local = pos(-9, 64, 31)

test('Create receives bounded named block-state and optional Forge fluid data', () => {
  const packet = Buffer.concat([Buffer.of(71), i32(23), local, root({ Name: 'minecraft:oak_log', Properties: { axis: 'z' } })])
  const parsed = decodeCreateTracked(packet, options)
  assert.equal(parsed.state.name, 'minecraft:oak_log')
  assert.equal(parsed.state.properties.axis, 'z')
  const splash = Buffer.concat([Buffer.of(76), local, Buffer.of(1), str('minecraft:fluid'), integer(2), integer(250), Buffer.of(0)])
  assert.deepEqual(decodeCreateTracked(splash, options).fluid, { fluidId: 2, fluid: 'minecraft:water', amount: 250, nbt: null })
  assert.equal(decodeCreateTracked(Buffer.concat([Buffer.of(76), local, Buffer.of(0)]), options).fluid, null)
  assert.throws(() => decodeCreateTracked(packet), /Unmapped/)
  assert.throws(() => decodeCreateTracked(splash.subarray(0, -1), options))
})

test('mounted Create storage merges exact depot and tank typed position deltas', () => {
  const item = root({ type: 'create:depot', value: { id: 'minecraft:apple', Count: 5, tag: { yes: 'test' } } })
  const tank = root({ type: 'create:fluid_tank', capacity: 1000, fluid: { FluidName: 'minecraft:water', Amount: 250 } })
  const rail = root({ type: 'railways:fuel_tank', capacity: 1000, fluid: { FluidName: 'minecraft:empty', Amount: 0 } })
  const obs = createTrackedCreateObserver(options)
  const frame = (items, fluids) => Buffer.concat([Buffer.of(77), integer(23),
    integer(items.length), ...items.flat(), integer(fluids.length), ...fluids.flat()])
  obs.observe(frame([[local, item]], [[local, tank]]))
  obs.observe(frame([], [[pos(0, 0, 0), rail]]))
  const { itemStorage, fluidStorage } = obs.state().contraptions.get(23)
  assert.deepEqual(itemStorage.get('-9,64,31'), { type: 'create:depot', item: 'minecraft:apple', count: 5, hasTag: true })
  assert.deepEqual(fluidStorage.get('-9,64,31'), { type: 'create:fluid_tank', capacity: 1000, fluid: 'minecraft:water', amount: 250, hasTag: false })
  assert.equal(fluidStorage.get('0,0,0').type, 'railways:fuel_tank')
  assert.throws(() => obs.observe(frame([], [[local, root({ type: 'create:unknown' })]])), /Unsupported.*codec/)
  assert.throws(() => obs.observe(frame([[local, item], [local, item]], [])), /Duplicate/)
  assert.equal(obs.state().updates, 2)
  obs.forgetEntity(23)
  assert.equal(obs.state().contraptions.size, 0)
})

test('presentation records consume strict packet bodies and assigned range excludes siblings', () => {
  assert.deepEqual(IMPLEMENTED, [66, 68, 69, 70, 71, 72, 73, 74, 76, 77, 78, 79, 80, 81, 82, 83])
  const flaps = Buffer.concat([Buffer.of(80), local, Buffer.of(2, 4, 0, 5, 1)])
  assert.deepEqual(decodeCreateTracked(flaps).flaps, [{ direction: 'west', inwards: false }, { direction: 'east', inwards: true }])
  assert.throws(() => decodeCreateTracked(Buffer.concat([flaps, Buffer.of(0)])), /trailing/)
  assert.throws(() => decodeCreateTracked(Buffer.of(75)), /Unsupported/)
  assert.equal(decodeCreateTracked(Buffer.concat([Buffer.of(83), local, i32(6), Buffer.of(1)])).distance, 6)
})

const golden = process.env.OMNI_CREATE_TRACKED_JAVA_DIR
test('seven exact Create Java packet writers round-trip passive observations', { skip: !golden }, () => {
  const read = id => readFileSync(join(golden, id + '.bin'))
  const obs = createTrackedCreateObserver(options)
  assert.equal(obs.observe(read(68)).target.z, 6)
  assert.equal(obs.observe(read(69)).angle, 45)
  assert.equal(obs.observe(read(72)).direction, 'east')
  assert.equal(obs.observe(read(73)).seats[0].seat, 4)
  assert.equal(obs.observe(read(74)).swing, 0.25)
  assert.equal(obs.observe(read(78)).sequenceLimit, 3.125)
  assert.equal(obs.state().contraptions.size, 1)
  assert.equal(obs.observe(read(70)).transform.mirror, 'front_back')
  assert.equal(obs.state().contraptions.size, 0)
})
