'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { integer, str } = require('../codecs')
const { decodeHitboxSnapshot, createMoreHitboxesAdapter } = require('./pack-morehitboxes')

function geometry (name, x, y, z, width, height, ref, attack, anchor) {
  const nums = Buffer.alloc(32)
  const position = [x, y, z]
  position.forEach((value, index) => nums.writeDoubleBE(value, index * 8))
  nums.writeFloatBE(width, 24)
  nums.writeFloatBE(height, 28)
  return Buffer.concat([str(name), nums, str(ref), Buffer.of(attack, anchor)])
}

const body = geometry('body', 0, 1.25, -2, 1.5, 2, '', 0, 0)
const anchor = geometry('rider', 0, 2, 0, 0, 0, 'seat', 0, 1)
const attack = geometry('claw', 0.25, 0.5, 2, 0.5, 0.75, 'arm', 1, 0)
const snapshot = (...records) => Buffer.concat([Buffer.of(0), integer(records.length),
  ...records.flatMap(([id, list]) => [str(id), integer(list.length), ...list])])

test('receives entire hitbox snapshots including anchors and attack annotations without outbound traffic', () => {
  const adapter = createMoreHitboxesAdapter()
  const events = []
  const client = { write: () => assert.fail('Unexpected outbound action') }
  const play = data => adapter.handler.play(data, client, (...fields) => events.push(fields))
  play(snapshot(['fossil:allosaurus', [body, anchor, attack]], ['fossil:stegosaurus', [body]]))
  const state = adapter.state()
  assert.equal(state.boxes, 4)
  const [base, rider, claw] = state.definitions.get('fossil:allosaurus')
  assert.deepEqual(base, { name: 'body', position: { x: 0, y: 1.25, z: -2 },
    width: 1.5, height: 2, ref: '', isAttackBox: false, isAnchor: false })
  assert.equal(rider.isAnchor, true)
  assert.equal(claw.isAttackBox, true)
  assert.deepEqual(events[0], ['morehitboxes_definitions_synced', { entityTypes: 2, boxes: 4, updates: 1 }])
  state.definitions.clear()
  assert.equal(adapter.state().definitions.size, 2)
  play(snapshot())
  assert.equal(adapter.state().definitions.size, 0)
  assert.equal(adapter.state().updates, 2)
})

test('malformed MoreHitboxes updates do not publish partial state', () => {
  const adapter = createMoreHitboxesAdapter()
  const data = snapshot(['fossil:allosaurus', [body]])
  adapter.handler.play(data)
  const invalid = geometry('broken', 0, -2, Infinity, 1, 1, '', 0, 0)
  for (const bytes of [Buffer.of(1, 0), data.subarray(0, -1), Buffer.concat([data, Buffer.of(0)]),
    snapshot(['fossil:allosaurus', [body]], ['fossil:allosaurus', []]),
    snapshot(['fossil:allosaurus', [invalid]]), Buffer.concat([Buffer.of(0), integer(2049)])]) {
    assert.throws(() => adapter.handler.play(bytes))
  }
  assert.equal(adapter.state().updates, 1)
  assert.equal(adapter.state().boxes, 1)
})

const golden = process.env.OMNI_MOREHITBOXES_JAVA_PAYLOAD
test('exact Java writer reproduces Fossils multipart hitboxes', { skip: !golden }, () => {
  const state = decodeHitboxSnapshot(readFileSync(golden))
  assert.equal(state.definitions.size, 54)
  assert.equal(state.boxes, 196)
  const records = [...state.definitions.values()].flat()
  assert.equal(records.filter(hitbox => hitbox.isAnchor).length, 53)
  assert.equal(records.filter(hitbox => hitbox.isAttackBox).length, 1)
  const allosaurus = state.definitions.get('fossil:allosaurus')
  assert.equal(allosaurus.length, 4)
  assert.equal(allosaurus[0].name, 'body')
  assert.equal(allosaurus[3].name, 'rider_pos')
  assert.equal(allosaurus[3].isAnchor, true)
})
