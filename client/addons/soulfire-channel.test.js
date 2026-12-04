'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { str } = require('../codecs')
const { VERSION, decodeSoulFirePacket, createSoulFireAdapter } = require('./soulfire-channel')

function register (fire, damage, invert, source, campfire) {
  const f32 = Buffer.alloc(4)
  f32.writeFloatBE(damage)
  const optional = value => value ? [Buffer.of(1), str(value)] : [Buffer.of(0)]
  return Buffer.concat([Buffer.of(0), str(fire), f32, Buffer.of(invert), ...optional(source), ...optional(campfire)])
}

const unregister = fire => Buffer.concat([Buffer.of(1), str(fire)])

test('mirrors first registration, discard duplicate, unregister, and new registration without sending packets', () => {
  const adapter = createSoulFireAdapter()
  const client = { write: () => assert.fail('Unexpected Soul Fire outbound packet') }
  const events = []
  const play = data => adapter.handler.play(data, client, (name, fields) => events.push([name, fields]))
  assert.equal(adapter.handler.version, VERSION)
  assert.equal(adapter.state().fires.get('minecraft:soul').campfireBlock, 'minecraft:soul_campfire')
  const type = 'omnitest:green'
  play(register(type, -1.25, 1, 'omnitest:fire', 'omnitest:campfire'))
  assert.deepEqual(adapter.state().fires.get(type), { fireType: type, damage: -1.25,
    invertHealAndHarm: true, sourceBlock: 'omnitest:fire', campfireBlock: 'omnitest:campfire' })
  play(register(type, 5, 0, null, null))
  assert.equal(adapter.state().fires.get(type).damage, -1.25)
  play(unregister(type))
  play(unregister(type))
  play(register(type, 5, 0, null, 'omnitest:campfire'))
  assert.deepEqual(adapter.state().fires.get(type), { fireType: type, damage: 5,
    invertHealAndHarm: false, sourceBlock: null, campfireBlock: 'omnitest:campfire' })
  assert.deepEqual(events.map(([name, event]) => [name, event.changed]),
    [true, false, true, false, true].map(value => ['soulfire_definition_sync', value]))
  adapter.state().fires.clear()
  assert.equal(adapter.state().fires.size, 2)
})

test('rejects unsupported/truncated/trailing and noncanonical packets without partial state', () => {
  const adapter = createSoulFireAdapter()
  const complete = register('omnitest:one', 1, 0, 'minecraft:fire', null)
  assert.equal(decodeSoulFirePacket(complete).campfireBlock, null)
  for (const packet of [
    Buffer.of(2), complete.subarray(0, -1), Buffer.concat([complete, Buffer.of(1)]),
    register('omnitest:slash/path', 1, 0, null, null),
    register('omnitest:infinite', Infinity, 0, null, null),
    register('omnitest:invalid_boolean', 1, 3, null, null)
  ]) assert.throws(() => adapter.handler.play(packet))
  assert.equal(adapter.state().updates, 0)
})
