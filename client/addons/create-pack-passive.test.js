'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { createExactCreatePassive } = require('./create-pack-passive')
const packet = hex => Buffer.from(hex, 'hex')

test('headless Create router observes exact timer, signal groups and roll call without output', () => {
  const client = new EventEmitter()
  client.write = () => assert.fail('This exact observation must not send anything')
  const p = createExactCreatePassive()
  assert.equal(p.handler.play(packet('43'), client), undefined)
  assert.equal(p.initialSignalGroups(), false)
  // Java TrackGraphSync always emits the initially empty set in a fresh world.
  p.handler.play(packet('56010000'), client)
  assert.equal(p.initialSignalGroups(), true)
  p.handler.play(packet('5f00'), client)
  assert.deepEqual([...p.observed()], [[67, 1], [86, 1], [95, 1]])
  assert.throws(() => p.handler.play(packet('5f020000000100000002'), client), /repair is not implemented/)
  assert.equal(p.observed().get(95), 1)
  client.emit('respawn', {})
})

test('unknown and unowned frames never become implicit capabilities', () => {
  const p = createExactCreatePassive()
  assert.throws(() => p.handler.play(packet('00')), /Unsupported/)
  assert.throws(() => p.handler.play(packet('42')), /Unsupported/)
  assert.throws(() => createExactCreatePassive({ groups: [{ ids: [67], observe () {} }] }), /overlapping/)
  const observer = createExactCreatePassive({ groups: [{ ids: [66], observe () {} }] })
  assert.throws(() => observer.handler.play(packet('42')), /Unconfirmed/)
})
