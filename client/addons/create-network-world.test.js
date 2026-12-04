'use strict'

const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { CREATE_WORLD_IDS, decodeCreateWorld: decode, createCreateWorldObserver: create } = require('./create-network-world')
const { str } = require('../codecs')

const vector = readFileSync(process.env.OMNI_CREATE_WORLD_WRITERS ?? __dirname + '/create-network-world-writers.hex', 'utf8')
  .trim().split(/\r?\n/).map(line => { assert.match(line, /^(?:[0-9a-f]{2})+$/); return Buffer.from(line, 'hex') })
const trainId = '00112233-4455-6677-8899-aabbccddeeff'
const position = { x: -122, y: -53, z: 617 }
const events = vector.map(decode)

test('exact Create Java writers confirm all eleven registered discriminators and world layout', () => {
  assert.deepEqual([...new Set(events.map(e => e.id))], CREATE_WORLD_IDS)
  assert.deepEqual(events[0], { id: 88, kind: 'block_entity_remove', position })
  assert.deepEqual(events[5], { id: 92, kind: 'train_honk', trainId, honk: true })
  assert.deepEqual(events[6], { id: 92, kind: 'train_honk', trainId, honk: false })
  assert.deepEqual(events[8], { id: 94, kind: 'contraption_relocation', entityId: -813 })
  assert.deepEqual(events[12], { id: 99, kind: 'elevator_floors', entityId: 687,
    floors: [{ y: -18, shortName: 'S1', longName: 'Sótano' }, { y: 123, shortName: '5', longName: 'Mirador' }] })
  assert.deepEqual(events[13], { id: 99, kind: 'elevator_floors', entityId: 687, floors: [] })
})

test('exact Create Java train updates preserve component, null throttle and signed color', () => {
  assert.deepEqual(events[1], { id: 89, kind: 'train_edit_state', trainId,
    name: 'Azul 🚂', icon: 'create:test_icon', mapColor: -1 })
  assert.deepEqual(events[2], { id: 90, kind: 'controls_stop' })
  assert.deepEqual(events[3], { id: 91, kind: 'train_hud', trainId, throttle: null, speed: -0.875, fuelTicks: 120 })
  assert.deepEqual(events[4], { ...events[3], throttle: 0.625 })
  assert.deepEqual(events[7], { id: 93, kind: 'train_prompt', component: { text: 'Espera' }, shadow: true, displayTicks: 30 })
})

test('actual arm/ejector registration, not mislabeled enum names, plus package-port preview', () => {
  assert.deepEqual(events.slice(9, 12).map(e => [e.id, e.mechanism, e.position]), [
    [96, 'mechanical_arm', position], [97, 'weighted_ejector', position], [98, 'package_port', position]
  ])
})

test('bounded world observation replaces elevator/horn state, never exchanges replies', () => {
  const obs = create()
  const stale = obs.observe(vector[12])
  assert.throws(() => { stale.floors[0].shortName = 'modified' }, TypeError)
  obs.observe(vector[5]); obs.observe(vector[6])
  assert.throws(() => obs.observe(vector[13].subarray(0, -1)))
  assert.equal(obs.snapshot()[0].floors.length, 2)
  obs.observe(vector[13]); obs.observe(vector[11])
  assert.deepEqual(obs.snapshot(), [events[6], events[13], events[11]])
  obs.reset()
  assert.deepEqual(obs.snapshot(), [])
})

test('unknown, delegated #95, invalid floats, excess floor count and malformed components fail closed', () => {
  for (const packet of vector) {
    assert.throws(() => decode(packet.subarray(0, -1)))
    assert.throws(() => decode(Buffer.concat([packet, Buffer.from([0])])), /trailing/)
  }
  for (const id of [44, 87, 95, 100, 113]) {
    assert.throws(() => decode(Buffer.from([id])), /Unsupported/)
  }
  const hud = Buffer.from(vector[3]); hud.writeDoubleBE(Infinity, 18)
  assert.throws(() => decode(hud), /Non-finite/)
  const floor = Buffer.from(vector[13]); floor.writeInt32BE(1025, 5)
  assert.throws(() => decode(floor), /floor count/)
  assert.throws(() => decode(Buffer.concat([Buffer.from([93]), str('{x}'), Buffer.from([0])])), /Malformed/)
})
