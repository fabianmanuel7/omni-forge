'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { str, integer } = require('../codecs')
const { createPw2Architectury } = require('./pw2-passive-architectury')
const { SYNC_ID } = require('./pack-architectury-network')
const { SYNC_STAGES, ADD_STAGE, REMOVE_STAGE } = require('./pack-kubejs-network')
const { SYNC_KNOWN_REGISTRIES } = require('./pack-ftblibrary-network')

const packet = (id, ...body) => Buffer.concat([str(id), ...body])
const prefix = 'artifacts:networking_channel/'
const booleanId = prefix + '42a7ad70b1cc371599a0eff744096b8a'
const integerId = prefix + '74a5e841822a3a87854ae896a33430d6'
const soundId = prefix + '97ad64b7ecaf33209991c4f031501a58'
const chorusId = prefix + 'ea038224ea783d40b2863f52239e2604'
const noWrites = { write: () => assert.fail('Unrequested C2S traffic') }

test('PW2 Artifacts: S2C rule snapshots, sound and chorus notifications consume exact frames without actions', () => {
  const session = createPw2Architectury()
  const enabled = str('artifacts.everlastingBeef.enabled')
  const duration = str('artifacts.noveltyDrinkingHat.drinkingDurationMultiplier')
  const sound = str('minecraft:block.note_block.harp')
  const coordinates = Buffer.from('3f800000400000000000000000000003', 'hex')
  const valid = [
    packet(booleanId, enabled, Buffer.of(1)), packet(integerId, duration, Buffer.of(0, 0, 0, 30)),
    packet(chorusId), packet(soundId, sound, coordinates)
  ]
  const events = []
  for (const bytes of valid) {
    const report = (type, event) => events.push([type, event.identifier])
    assert.equal(session.play(bytes, noWrites, report), undefined)
    assert.throws(() => session.play(bytes.subarray(0, -1), noWrites, report))
    assert.throws(() => session.play(Buffer.concat([bytes, Buffer.of(0)]), noWrites, report), /trailing/)
  }
  assert.deepEqual(events, [booleanId, integerId, chorusId, soundId].map(id => ['architectury_mod_payload_observed', id]))
  assert.throws(() => session.play(packet(booleanId, enabled, Buffer.of(2))), /boolean/)
  assert.throws(() => session.play(packet(booleanId, str('other.enabled'), Buffer.of(0))), /game rule/)
  coordinates.writeFloatBE(NaN, 4)
  assert.throws(() => session.play(packet(soundId, sound, coordinates)), /Non-finite/)
})

test('PW2 Architectury: only sync_ids replies, with just its own local receiver, no opaque fallback', () => {
  const session = createPw2Architectury()
  const sync = packet(SYNC_ID, Buffer.of(0, 0, 0, 2), str(SYNC_ID), str('kubejs:test'))
  const reply = packet(SYNC_ID, Buffer.of(0, 0, 0, 1), str(SYNC_ID))
  assert.deepEqual(session.play(sync, noWrites), reply)
  for (const id of [prefix + '00000000000000000000000000000000', 'fossil:cap_channel/unknown', 'kubejs:test']) {
    assert.throws(() => session.play(packet(id), noWrites), /Unsupported Architectury/)
  }
  assert.throws(() => session.play(packet('\ufeff' + chorusId)), /Invalid/)
  assert.throws(() => session.play(packet(SYNC_ID, Buffer.of(0, 0, 0, 0))), /lacks/)
  session.close()
  session.close()
  assert.throws(() => session.play(sync), /closed/)
  const events = []
  assert.deepEqual(createPw2Architectury().play(sync, noWrites, (_, e) => events.push(e.updates)), reply)
  assert.deepEqual(events, [1])
})

test('PW2 Architectury: FTB startup writers, FML dependent advancement icons and KubeJS stages', () => {
  const session = createPw2Architectury({ itemName: id => id === 1234 ? 'create:wrench' : undefined })
  const fixture = readFileSync(join(__dirname, 'pack-ftb-startup-writers.hex'), 'utf8').trim().split(/\r?\n/)
  for (const hex of fixture) assert.equal(session.play(Buffer.from(hex, 'hex'), noWrites), undefined)
  const registry = packet(SYNC_KNOWN_REGISTRIES, Buffer.of(0, 1), str('test:advancement'),
    str('{"text":"Test"}'), Buffer.of(1), integer(1234), Buffer.of(1, 0))
  assert.equal(session.play(registry, noWrites), undefined)
  assert.throws(() => createPw2Architectury().play(registry), /Unmapped/)
  const uuid = Buffer.from('00112233445566778899aabbccddeeff', 'hex')
  assert.equal(session.play(packet(SYNC_STAGES, uuid, Buffer.of(0)), noWrites), undefined)
  for (const id of [ADD_STAGE, REMOVE_STAGE]) {
    assert.equal(session.play(packet(id, uuid, str('zinc')), noWrites), undefined)
    assert.throws(() => session.play(packet(id, uuid, str('zinc'), Buffer.of(0))), /trailing/)
  }
})
