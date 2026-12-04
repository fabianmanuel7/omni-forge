'use strict'
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createObserverSounds } = require('./observer-sound-registry')
const wire = { entries: new Map([['alexsmobs:alligator_snapping_turtle_hurt', 2300]]), aliases: new Map(), overrides: new Map(), blocked: [] }
const standard = { soundCategory: 'neutral', volume: 1, pitch: 1 }
test('headless audio observer follows actual registry IDs and wire holder offsets, no outbound actions', () => {
  const client = new EventEmitter()
  const model = createObserverSounds()
  model.install(wire, client)
  client.emit('sound_effect', { ...standard, sound: { soundId: 2300 }, x: 8, y: -8, z: 400 })
  assert.equal(model.state().last.name, 'alexsmobs:alligator_snapping_turtle_hurt')
  assert.equal(model.state().last.y, -1)
  client.emit('entity_sound_effect', { ...standard, soundId: 2301, entityId: 200 })
  assert.equal(model.state().last.entityId, 200)
  assert.equal(model.state().count, 2)
})
test('headless audio observer rejects unknown holders and can track explicit named stops', () => {
  const client = new EventEmitter()
  const model = createObserverSounds()
  const errors = []
  client.on('error', e => errors.push(e.message))
  model.install(wire, client)
  client.emit('entity_sound_effect', { ...standard, soundId: 99, entityId: 10 })
  assert.equal(model.state().count, 0)
  assert.match(errors[0], /No mapped/)
  client.emit('stop_sound', { flags: 3, source: 4, sound: 'minecraft:test' })
  assert.deepEqual(model.state().last, { kind: 'stop', category: 'block', name: 'minecraft:test' })
})
