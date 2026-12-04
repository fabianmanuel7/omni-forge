'use strict'

const fs = require('node:fs')
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { str } = require('../codecs')
const { decodePackGeckoLibPlay: decode, createPackGeckoLibObserver: create } = require('./pack-geckolib')
const packets = fs.readFileSync(process.env.OMNI_GECKOLIB_WRITERS ?? __dirname + '/pack-geckolib-writers.hex', 'utf8')
  .trim().split(/\r?\n/).map(hex => { assert.match(hex, /^(?:[0-9a-f]{2})+$/); return Buffer.from(hex, 'hex') })
const singleton = { type: 'singleton', syncableId: 'omni.fixture.Shelf', instanceId: '-9007199254740993' }
const block = { type: 'block_entity', x: -18, y: -53, z: 71 }
const entity = { type: 'entity', entityId: 720, replaced: false }
const replaced = { ...entity, replaced: true }

test('all 15 audited Java writers decode to the same discriminator, family and target', () => {
  const targets = [singleton, singleton, singleton, entity, entity, replaced, block, block, block,
    singleton, singleton, replaced, replaced, block, block]
  const kinds = ['data', 'trigger', 'stop_trigger', 'data', 'trigger', 'stop_trigger', 'data', 'trigger',
    'stop_trigger', 'play', 'stop', 'play', 'stop', 'play', 'stop']
  assert.deepEqual(packets.slice(0, 15).map((packet, id) => {
    const value = decode(packet)
    assert.equal(value.id, id)
    assert.deepEqual(value.target, targets[id])
    return value.kind
  }), kinds)
})

test('exact Java sync tickets on singleton, entity and block preserve all seven wire types', () => {
  const expected = [['geckolib:anim_state', -36], ['geckolib:active', true], ['geckolib:direction', 'north'],
    ['geckolib:anim', 'idle'], ['geckolib:use_ticks', 127], ['geckolib:open', true], ['geckolib:closed', false]]
  assert.deepEqual([0, 3, 6, 15, 16, 17, 18].map(index => {
    const { ticket, value } = decode(packets[index])
    return [ticket, value]
  }), expected)
})

test('Java play/wait/hold chains and trigger/stop selectors preserve wire intent', () => {
  const { stages } = decode(packets[9])
  assert.deepEqual(stages, [
    { name: 'book.open', wireLoop: 'false', loop: 'play_once', additionalTicks: 0 },
    { name: 'internal.wait', wireLoop: 'false', loop: 'play_once', additionalTicks: 17 },
    { name: 'book.rest', wireLoop: 'hold_on_last_frame', loop: 'hold_on_last_frame', additionalTicks: 0 }
  ])
  assert.deepEqual(decode(packets[13]).stages, stages)
  assert.deepEqual(decode(packets[11]).stages, [{ name: 'book.spin', wireLoop: 'true', loop: 'loop', additionalTicks: 0 }])
  assert.deepEqual(decode(packets[1]), { id: 1, kind: 'trigger', target: singleton, controller: 'shelf', animation: 'open' })
  assert.deepEqual(decode(packets[5]), { id: 5, kind: 'stop_trigger', target: replaced, controller: '', animation: '' })
  assert.equal(decode(packets[14]).animation, 'book.open')
})

test('observer replaces data/request within target scope, bounds state and never mutates it on failure', () => {
  const obs = create({ maxEntries: 2 })
  const old = obs.observe(packets[1])
  assert.equal(Object.isFrozen(old.target), true)
  obs.observe(packets[2]); obs.observe(packets[3])
  assert.deepEqual(obs.snapshot().map(event => event.id), [2, 3])
  assert.throws(() => obs.observe(Buffer.from([255])), /discriminator/)
  assert.deepEqual(obs.snapshot().map(event => event.id), [2, 3])
  obs.observe(packets[5])
  assert.deepEqual(obs.snapshot().map(event => event.id), [3, 5])
  obs.reset()
  assert.deepEqual(obs.snapshot(), [])
  const tight = create({ maxPayloadBytes: 8 })
  assert.equal(tight.observe(packets[5]).kind, 'stop_trigger')
  tight.observe(packets[9])
  assert.deepEqual(tight.snapshot().map(event => event.id), [5])
})

test('fail closed on unknown ticket and loop, malformed fields, or oversized rows', () => {
  for (const a of packets) {
    assert.throws(() => decode(a.subarray(0, -1)))
    assert.throws(() => decode(Buffer.concat([a, Buffer.from([99])])), /trailing/)
  }
  assert.throws(() => decode(Buffer.concat([packets[3].subarray(0, 3), str('test:unknown'), Buffer.from([1])])), /ticket/)
  const invalidLoop = Buffer.from(packets[11]); invalidLoop.write('fake', invalidLoop.indexOf('true'))
  assert.throws(() => decode(invalidLoop), /loop type/)
  assert.throws(() => decode(Buffer.from('0bd005018101', 'hex')), /VarInt/)
  const invalidBoolean = Buffer.from(packets[5]); invalidBoolean[3] = 2
  assert.throws(() => decode(invalidBoolean), /boolean/)
  assert.throws(() => decode(Buffer.concat([Buffer.from([1]), str('class'), Buffer.alloc(10, 255)])), /VarLong/)
  assert.throws(() => decode(Buffer.alloc(128 * 1024 + 1)), /length/)
})
