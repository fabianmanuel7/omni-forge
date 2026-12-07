'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { str } = require('../codecs')
const { MAX_BLUEPRINT_FRAME, decodePw2BlueprintPlay } = require('./pw2-blueprint-play')

const frame = (kind, body) => Buffer.concat([Buffer.from([kind]), body])
const signed = (...values) => {
  const bytes = Buffer.alloc(values.length * 4)
  values.forEach((n, i) => bytes.writeInt32BE(n, i * 4))
  return bytes
}
const doubles = (...values) => {
  const bytes = Buffer.alloc(values.length * 8)
  values.forEach((n, i) => bytes.writeDoubleBE(n, i * 8))
  return bytes
}
const position = { x: 12.25, y: 64.5, z: -7.25 }
const motion = { x: 0.125, y: -0.25, z: 0 }
const smoke = {
  type: 'particle', particle: 'minecraft:smoke', position, motion
}
const particleTail = doubles(...Object.values(position), ...Object.values(motion))
const particle = name => frame(2, Buffer.concat([str(name), particleTail]))
const endimation = frame(0, signed(42, 0))
const teleport = frame(1, Buffer.concat([signed(42), doubles(...Object.values(position))]))

test('Blueprint decodes fixed widths and retains signed IDs, endimation zero, and doubles', () => {
  assert.deepEqual(decodePw2BlueprintPlay(endimation), { type: 'endimation', entityId: 42, endimationId: 0 })
  assert.deepEqual(decodePw2BlueprintPlay(frame(0, signed(-0x80000000, 0x7fffffff))),
    { type: 'endimation', entityId: -0x80000000, endimationId: 0x7fffffff })
  const decoded = decodePw2BlueprintPlay(teleport)
  assert.deepEqual(decoded, { type: 'teleport', entityId: 42, position })
  assert.ok(Object.isFrozen(decoded))
  assert.ok(Object.isFrozen(decoded.position))
})

test('Blueprint preserves particle position and motion and recognizes default namespace', () => {
  assert.deepEqual(decodePw2BlueprintPlay(particle('minecraft:smoke')), smoke)
  assert.deepEqual(decodePw2BlueprintPlay(particle('smoke')), smoke)
  const limit = particle('a'.repeat(128))
  assert.equal(limit.length, MAX_BLUEPRINT_FRAME)
  assert.equal(decodePw2BlueprintPlay(limit).particle, 'minecraft:' + 'a'.repeat(128))
})

test('Blueprint rejects unknown/serverbound IDs, bounds, all truncations and trailing bytes', () => {
  for (const bytes of [Buffer.alloc(0), Buffer.alloc(MAX_BLUEPRINT_FRAME + 1), Buffer.from([3]),
    Buffer.from([4]), Buffer.from([255]), new Uint8Array([0])]) {
    assert.throws(() => decodePw2BlueprintPlay(bytes), /Invalid|Unsupported/)
  }
  for (const raw of [endimation, teleport, particle('minecraft:smoke')]) {
    for (let length = 0; length < raw.length; length++) assert.throws(() => decodePw2BlueprintPlay(raw.subarray(0, length)))
    assert.throws(() => decodePw2BlueprintPlay(Buffer.concat([raw, Buffer.from([0])])), /trailing/)
  }
})

test('Blueprint rejects malformed particle name/VarInt and nonfinite position/motion', () => {
  for (const name of ['', 'Minecraft:smoke', ':smoke', 'minecraft:', 'minecraft:smoke\n', '\uFEFFsmoke', 'minécraft:smoke']) {
    assert.throws(() => decodePw2BlueprintPlay(particle(name)), /particle name/)
  }
  const noncanonical = frame(2, Buffer.concat([Buffer.from([0x81, 0, 0x61]), particleTail]))
  assert.throws(() => decodePw2BlueprintPlay(noncanonical), /VarInt/)
  assert.throws(() => decodePw2BlueprintPlay(frame(1, Buffer.concat([signed(42), doubles(Infinity, 64, 0)]))), /Nonfinite/)
  assert.throws(() => decodePw2BlueprintPlay(frame(2, Buffer.concat([str('smoke'), doubles(12, 64, 0, 0, 0, NaN)]))), /Nonfinite/)
})

const captured = process.env.OMNI_PW2_LIBRARY_PLAY_DIR
test('original Blueprint SimpleChannel writer emits the fixed PW2 endimation, teleport and particle samples', { skip: !captured }, () => {
  const samples = new Map([
    ['blueprint-play-endimation.bin', [endimation, { type: 'endimation', entityId: 42, endimationId: 0 }]],
    ['blueprint-play-teleport.bin', [teleport, { type: 'teleport', entityId: 42, position }]],
    ['blueprint-play-particle.bin', [particle('minecraft:smoke'), smoke]]
  ])
  for (const [name, [expectedBytes, expectedFields]] of samples) {
    const file = path.join(captured, name)
    const stat = fs.statSync(file)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= MAX_BLUEPRINT_FRAME)
    const bytes = fs.readFileSync(file)
    assert.deepEqual(bytes, expectedBytes, name)
    assert.deepEqual(decodePw2BlueprintPlay(bytes), expectedFields, name)
  }
})
