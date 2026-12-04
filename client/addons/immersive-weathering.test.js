'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { decodeDecayingLeaves, createImmersiveWeatheringAdapter } = require('./immersive-weathering')
// Golden: Weathering 2.0.5's own Java writer, not the JS decoder.
const fixture = Buffer.from('000001e24000fff3f1ffe1dc0fc4', 'hex')
test('real Weathering Java writer round-trips 26/26/12 signed axes', () => {
  assert.deepEqual(decodeDecayingLeaves(fixture), { blockStateId: 123456, x: -12345, y: -60, z: -123456 })
})
test('Weathering preserves one bounded event and never sends a response', () => {
  const w = createImmersiveWeatheringAdapter({ particles: false, sound: true })
  assert.equal(w.handler.play(fixture, undefined), undefined)
  assert.equal(w.state().last.particles, 0)
  assert.equal(w.state().observed, 1)
  assert.throws(() => decodeDecayingLeaves(fixture.subarray(0, 10)), /end/)
  const wrong = Buffer.from(fixture)
  wrong[5] = 1
  assert.throws(() => decodeDecayingLeaves(wrong), /Unsupported/)
})
