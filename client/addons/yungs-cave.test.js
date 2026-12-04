'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createYungsCaveAdapter, decodeYungsCaveMessage, VERSION } = require('./yungs-cave')

// Actual bytes emitted by the pinned YUNG’s JAR encoder; see yungs-cave-encoder.java.
const shatter = Buffer.from('00c04ca00000000000402d0000000000004058480000000000', 'hex')
const storm = Buffer.from('010100000017f24b25a0bb2df4b20000007c', 'hex')

test('original Java senders decode to icicle presentation and exact synchronized sandstorm', () => {
  assert.deepEqual(decodeYungsCaveMessage(shatter), { kind: 'icicle_shatter', x: -57.25, y: 14.5, z: 97.125 })
  assert.deepEqual(decodeYungsCaveMessage(storm), {
    kind: 'sandstorm_sync', active: true, remainingTicks: 23, seed: '-987654321012345678', totalTicks: 124
  })
})

test('headless presentation keeps one immutable event/state, ticks locally and resets per level', () => {
  const adapter = createYungsCaveAdapter()
  assert.equal(adapter.handler.version, VERSION)
  const events = []
  const report = (key, value) => events.push([key, value])
  assert.equal(adapter.handler.play(storm, undefined, report), undefined)
  assert.equal(adapter.handler.play(shatter, undefined, report), undefined)
  assert.deepEqual(events.map(x => x[0]), ['yungs_cave_sandstorm_sync', 'yungs_cave_icicle_shatter'])
  assert.equal(adapter.state().lastShatter.y, 14.5)
  assert.throws(() => { adapter.state().sandstorm.active = false }, TypeError)
  adapter.tick(23)
  assert.equal(adapter.state().sandstorm.active, true)
  assert.equal(adapter.state().sandstorm.remainingTicks, 0)
  adapter.tick()
  assert.equal(adapter.state().sandstorm.active, false)
  assert.equal(events[0][1].remainingTicks, 23)
  adapter.resetLevel()
  assert.deepEqual(adapter.state(), { sandstorm: null, lastShatter: null })
})

test('a valid inactive snapshot replaces all presentation information', () => {
  const adapter = createYungsCaveAdapter()
  const next = Buffer.from(storm)
  next[1] = 0
  next.writeInt32BE(93, 2)
  next.writeBigInt64BE(0x7fffffffffffffffn, 6)
  adapter.handler.play(storm)
  adapter.handler.play(next)
  adapter.tick(1)
  assert.deepEqual(adapter.state().sandstorm, { active: false, remainingTicks: 93, seed: '9223372036854775807', totalTicks: 124 })
})

test('unknown frames, extra bytes, bad bools and values are rejected before mutating state', () => {
  const adapter = createYungsCaveAdapter()
  adapter.handler.play(storm)
  assert.throws(() => adapter.handler.play(Buffer.from([2])), /Unsupported/)
  assert.throws(() => adapter.handler.play(shatter.subarray(0, -1)), /Unexpected end/)
  assert.throws(() => adapter.handler.play(Buffer.concat([storm, Buffer.from([0])])), /trailing/)
  const bad = Buffer.from(storm)
  bad[1] = 2
  assert.throws(() => adapter.handler.play(bad), /boolean/)
  bad[1] = 1
  bad.writeInt32BE(-1, 2)
  assert.throws(() => adapter.handler.play(bad), /duration/)
  bad.writeInt32BE(125, 2)
  assert.throws(() => adapter.handler.play(bad), /duration/)
  const nan = Buffer.from(shatter)
  nan.writeDoubleBE(Number.NaN, 1)
  assert.throws(() => adapter.handler.play(nan), /position/)
  assert.throws(() => adapter.tick(-1), /tick count/)
  assert.equal(adapter.state().sandstorm.remainingTicks, 23)
})
