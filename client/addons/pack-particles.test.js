'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const { integer } = require('../codecs')
const { REGISTRY, IDENTIFIERS, createPackParticles } = require('./pack-particles')

const fromHex = text => Buffer.from(text, 'hex')
const snapshot = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const examples = [
  [41, 'minecraft:vibration', '0f6d696e6563726166743a626c6f636bffffff800000c04011',
    { positionType: 'minecraft:block', position: { x: -2, y: 64, z: 12 }, ticks: 17 }],
  [41, 'minecraft:vibration', '106d696e6563726166743a656e74697479c1023fe0000010',
    { positionType: 'minecraft:entity', entityId: 321, eyeHeight: 1.75, ticks: 16 }],
  [40, 'minecraft:item', '01f9050300', { item: { itemId: 761, count: 3, nbt: null } }],
  [96, 'tetra:sweeping_strike', '9601013f400000be800000', { duration: 150, reverse: true, pitch: 0.75, yaw: -0.25 }],
  [97, 'tetra:plain', '3e8000003f0000003f400000be8000003f600000',
    { red: 0.25, green: 0.5, blue: 0.75, gravity: -0.25, friction: 0.875 }],
  [130, 'yungscavebiomes:ancient_dust', '00', { blockState: 0 }],
  [158, 'fossil:bubble', '', null],
  [166, 'railways:chimneypush_small', '013e8000003f0000003f400000',
    { leadOnly: true, red: 0.25, green: 0.5, blue: 0.75 }],
  [183, 'create:cube', '3e8000003f0000003f400000400000000000014101',
    { red: 0.25, green: 0.5, blue: 0.75, scale: 2, averageAge: 321, hot: true }],
  [184, 'create:fluid_particle', '010f6d696e6563726166743a666c75696402ee050a000003000570726f62650000002a00',
    { fluid: { registry: 'minecraft:fluid', fluidId: 2, amount: 750, nbt: fromHex('0a000003000570726f62650000002a00') } }],
  [184, 'create:fluid_particle', '00', { fluid: null }],
  [191, 'create:soul_expanding_perimeter', '', null],
  [196, 'supplementaries:dripping_liquid', '', null]
]
const mapper = createPackParticles(snapshot(examples.map(([id, name]) => [name, id])), { requireExact: false })
const worldHeader = fromHex('013ff40000000000004004000000000000c00e0000000000003e000000be8000003f0000003f60000000000003')

test('exact Java particle body and world-packet examples roundtrip to typed values', () => {
  assert.equal(REGISTRY, 'minecraft:particle_type')
  assert.equal(IDENTIFIERS.length, 217)
  assert.equal(new Set(IDENTIFIERS).size, 217)
  for (const [id, name, wire, data] of examples) {
    const body = fromHex(wire)
    const value = { id, name, data }
    assert.deepEqual(mapper.readData(id, body), { size: body.length, value })
    const embedded = Buffer.concat([fromHex('ffaa'), integer(id), body, fromHex('aa77')])
    assert.deepEqual(mapper.readParticle(embedded, 2), { size: integer(id).length + body.length, value })
    const full = Buffer.concat([integer(id), worldHeader, body])
    assert.deepEqual(mapper.decodeWorldParticle(full), {
      longDistance: true, x: 1.25, y: 2.5, z: -3.75, offsetX: 0.125, offsetY: -0.25, offsetZ: 0.5,
      maxSpeed: 0.875, count: 3, ...value
    })
  }
})

test('maps by negotiated resource names and rejects incomplete or unaudited registries', () => {
  const s = snapshot(IDENTIFIERS.map((name, index) => [name, 3000 + index]))
  const exact = createPackParticles(s)
  const id = s.entries.get('minecraft:block')
  assert.deepEqual(exact.readData(id, fromHex('ac02')).value.data, { blockState: 300 })
  assert.throws(() => exact.readData(2, fromHex('ac02')), /Unmapped/)
  assert.throws(() => createPackParticles(snapshot([['minecraft:block', 2]])), /Incomplete/)
  assert.throws(() => createPackParticles(snapshot([['example:unverified', 2]]), { requireExact: false }), /Unaudited/)
  assert.throws(() => createPackParticles(snapshot([['minecraft:block', 2], ['minecraft:item', 2]]), { requireExact: false }), /Duplicate/)
  s.aliases.set('minecraft:bogus', 'minecraft:block')
  assert.throws(() => createPackParticles(s), /Unsupported/)
})

test('rejects unknown branches, truncated variants, trailing data, and bad scalar values', () => {
  assert.throws(() => mapper.readData(41, fromHex('076d6f643a626164')), /Unknown vibration/)
  assert.throws(() => mapper.readData(184, fromHex('01036d3a66020100')), /Unexpected particle fluid/)
  assert.throws(() => mapper.readData(184, fromHex('010f6d696e6563726166743a666c75696402ee050a000007000178ffffffff')), /NBT length/)
  assert.throws(() => mapper.readData(166, fromHex('02')), /Invalid boolean/)
  assert.throws(() => mapper.readData(97, fromHex('7fc00000')), /Non-finite/)
  assert.throws(() => mapper.readParticle(fromHex('00'), -1), /Invalid particle offset/)
  assert.throws(() => mapper.decodeWorldParticle(Buffer.concat([integer(158), worldHeader, fromHex('00')])), /trailing/)
  for (const [id, , wire] of examples.filter(row => row[2])) {
    assert.throws(() => mapper.readData(id, fromHex(wire).subarray(0, -1)), /Unexpected end/)
  }
})

test('decodes stock Java packet goldens for every exact registrant', { skip: !process.env.OMNI_PARTICLES_FIXTURE }, () => {
  const read = name => fs.readFileSync(path.join(process.env.OMNI_PARTICLES_FIXTURE, name), 'utf8').trim().split('\n').map(row => row.split('\t'))
  const table = createPackParticles(snapshot(read('omni-particles.tsv').map(([id, name]) => [name, +id])))
  let verified = 0
  for (const [rawId, testName, rawBody, packet] of read('omni-particles-golden.tsv')) {
    const id = +rawId
    const name = testName.split('#')[0]
    const body = fromHex(rawBody)
    const { value, size } = table.readData(id, body)
    const world = table.decodeWorldParticle(fromHex(packet))
    assert.equal(value.name, name)
    assert.equal(world.id, id)
    assert.equal(world.name, name)
    assert.equal(world.count, 3)
    assert.deepEqual(world.data, value.data)
    assert.equal(size, body.length)
    verified++
  }
  assert.equal(verified, 219)
})
