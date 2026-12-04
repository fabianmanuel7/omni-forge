'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { integer, str } = require('../codecs')
const { CHANNEL, VERSION, decodeCorgilibStructure, createCorgilibAdapter } = require('./pack-corgilib')

const fixtures = [
  // Java writer populated both JSON fields using the same upstream getter;
  // constructor arguments were (true,false), (false,true), (false,false).
  ['01c102347b22696e73696465537472756374757265223a747275652c22696e736964655374727563747572655069656365223a747275657d',
    { entityId: 321, insideStructure: true, insideStructurePiece: true }],
  ['0111367b22696e73696465537472756374757265223a66616c73652c22696e736964655374727563747572655069656365223a66616c73657d',
    { entityId: 17, insideStructure: false, insideStructurePiece: false }],
  ['0100367b22696e73696465537472756374757265223a66616c73652c22696e736964655374727563747572655069656365223a66616c73657d',
    { entityId: 0, insideStructure: false, insideStructurePiece: false }]
]
const frame = json => Buffer.concat([Buffer.from([1]), integer(5), str(json)])

test('decodes original Java IndexedMessageCodec goldens', () => {
  assert.equal(CHANNEL, 'corgilib:network')
  assert.equal(VERSION, '1')
  for (const [hex, expected] of fixtures) {
    assert.deepEqual(decodeCorgilibStructure(Buffer.from(hex, 'hex')), expected)
  }
  assert.deepEqual(decodeCorgilibStructure(frame('{ "insideStructurePiece": true, "insideStructure": false }')),
    { entityId: 5, insideStructurePiece: true, insideStructure: false })
})

test('refuses serverbound, unaudited, oversized, ambiguous or truncated input', () => {
  assert.throws(() => decodeCorgilibStructure(Buffer.from([0])), /serverbound/)
  assert.throws(() => decodeCorgilibStructure(Buffer.from([2])), /Unknown/)
  assert.throws(() => decodeCorgilibStructure(Buffer.from([1, 0xff, 0xff, 0xff, 0xff, 0x0f])), /VarInt/)
  for (const bad of [
    '{}', '{"insideStructure":true}', '{"insideStructure":true,"insideStructure":false}',
    '{"insideStructure":1,"insideStructurePiece":false}', '{"insideStructure":true,"insideStructurePiece":"true"}',
    '{"insideStructure":true,"insideStructurePiece":true,"unexpected":false}'
  ]) {
    assert.throws(() => decodeCorgilibStructure(frame(bad)), /Invalid CorgiLib/)
  }
  assert.throws(() => decodeCorgilibStructure(frame(' '.repeat(161))), /VarInt/)
  const wire = Buffer.from(fixtures[0][0], 'hex')
  assert.throws(() => decodeCorgilibStructure(wire.subarray(0, -1)), /Unexpected end/)
  assert.throws(() => decodeCorgilibStructure(Buffer.concat([wire, Buffer.from([0])])), /trailing/)
})

test('updates bounded headless state without sending packets or updating game structures', () => {
  const { handler, state } = createCorgilibAdapter()
  const events = []
  const client = { write: () => assert.fail('CorgiLib tracker requires no client reply') }
  assert.equal(handler.version, '1')
  for (const [hex] of fixtures) handler.play(Buffer.from(hex, 'hex'), client, (...e) => events.push(e))
  assert.throws(() => handler.play(Buffer.from([0]), client), /serverbound/)
  assert.deepEqual(state(), { last: fixtures.at(-1)[1], observed: 3 })
  assert.equal(Object.isFrozen(state().last), true)
  assert.deepEqual(events[0], ['corgilib_structure_tracker_update', { ...fixtures[0][1], observed: 1 }])
})
