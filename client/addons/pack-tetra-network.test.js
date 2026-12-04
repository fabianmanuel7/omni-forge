'use strict'

const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createPackParticles, REGISTRY } = require('./pack-particles')
const { decodePackTetraPlay: decode, createPackTetraNetwork: create } = require('./pack-tetra-network')
const fixture = readFileSync(process.env.OMNI_TETRA_NETWORK_WRITERS ?? __dirname + '/pack-tetra-network-writers.hex', 'utf8')
  .trim().split(/\r?\n/).map(hex => { assert.match(hex, /^(?:[0-9a-f]{2})+$/); return Buffer.from(hex, 'hex') })
const snapshot = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const exactIds = [['minecraft:dust', 14], ['tetra:sweeping_strike', 96], ['tetra:splintered_power', 99], ['tetra:sputtering_power', 100]]
const particles = createPackParticles(snapshot(exactIds), { requireExact: false })

test('real Tetra #20 Java writer splits particle ID/header/options at the right offsets', () => {
  assert.deepEqual(decode(fixture[0], { particles }), {
    kind: 'particle_spawn', position: [-21.25, 116.5, 18.125], argumentsXYZ: [1, -9.5, 128.75],
    randomizeVelocity: false, count: 13, particle: { id: 14, name: 'minecraft:dust',
      data: { red: 0.25, green: 0.5, blue: 0.75, scale: 1.5 } }
  })
  const randomized = decode(fixture[1], { particles })
  assert.equal(randomized.randomizeVelocity, true)
  assert.equal(randomized.count, 0)
  assert.throws(() => decode(fixture[0]), /validated active particle registry/)
})

test('read Tetra-specific options only through the active registry codec and keep arguments raw', () => {
  // Composite: exact Java Tetra envelope + independently exported particle registry ID/options.
  const header = fixture[0].subarray(2, 43)
  for (const [id, name] of [[99, 'tetra:splintered_power'], [100, 'tetra:sputtering_power']]) {
    const result = decode(Buffer.concat([Buffer.from([20, id]), header]), { particles })
    assert.deepEqual(result.particle, { id, name, data: null })
    assert.deepEqual(result.argumentsXYZ, [1, -9.5, 128.75])
  }
  const sweepOptions = Buffer.from('9601013f400000be800000', 'hex')
  const sweep = decode(Buffer.concat([Buffer.from([20, 96]), header, sweepOptions]), { particles })
  assert.deepEqual(sweep.particle, { id: 96, name: 'tetra:sweeping_strike',
    data: { duration: 150, reverse: true, pitch: 0.75, yaw: -0.25 } })
})

test('actual #5 is rejected, known previous Tetra data packet still dispatches', () => {
  assert.deepEqual(fixture[2], Buffer.from([5, 1, 1]))
  assert.throws(() => decode(fixture[2], { particles }), /serverbound/)
  assert.deepEqual(decode(Buffer.from('0907756e6c6f636b7300000000', 'hex'), { particles }),
    { kind: 'data', directory: 'unlocks', entries: new Map() })
  assert.throws(() => create(snapshot(exactIds)), /Incomplete/)
})

test('fails closed on unknown particle IDs, malformed header, and trailing options', () => {
  const unmapped = Buffer.from(fixture[0]); unmapped[1] = 15
  assert.throws(() => decode(unmapped, { particles }), /Unmapped/)
  const nan = Buffer.from(fixture[0]); nan.writeDoubleBE(NaN, 2)
  assert.throws(() => decode(nan, { particles }), /scalar/)
  const flags = Buffer.from(fixture[0]); flags[38] = 2
  assert.throws(() => decode(flags, { particles }), /boolean/)
  const count = Buffer.from(fixture[0]); count.writeInt32BE(-1, 39)
  assert.throws(() => decode(count, { particles }), /count/)
  assert.throws(() => decode(fixture[0].subarray(0, -1), { particles }), /end of packet/)
  assert.throws(() => decode(Buffer.concat([fixture[0], Buffer.from([0])]), { particles }), /trailing/)
})

test('optional actual pack registry: receive and reset against Forge exported ID map', {
  skip: !process.env.OMNI_TETRA_PARTICLE_REGISTRY
}, () => {
  const data = readFileSync(process.env.OMNI_TETRA_PARTICLE_REGISTRY, 'utf8').trim().split('\n')
    .map(line => line.trim().split('\t')).filter(parts => parts[0] === REGISTRY)
    .map(([, id, name]) => [name, Number(id)])
  const observer = create(snapshot(data))
  assert.equal(observer.lastParticle(), null)
  const event = observer.observe(fixture[0])
  assert.equal(event.particle.name, 'minecraft:dust')
  event.particle.data.red = 0
  assert.equal(observer.lastParticle().particle.data.red, 0.25)
  assert.throws(() => observer.observe(fixture[2]), /serverbound/)
  assert.equal(observer.lastParticle().count, 13)
  observer.reset()
  assert.equal(observer.lastParticle(), null)
})
