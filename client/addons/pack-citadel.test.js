'use strict'

const { readFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { decodePackCitadelPlay: decode } = require('./pack-citadel')
const fixture = readFileSync(process.env.OMNI_CITADEL_WRITERS ?? __dirname + '/pack-citadel-writers.hex', 'utf8')
  .trim().split(/\r?\n/).map(hex => {
    assert.match(hex, /^(?:[0-9a-f]{2})+$/)
    return Buffer.from(hex, 'hex')
  })

test('exact Java properties writer carries compound state and Java modified UTF', () => {
  assert.deepEqual(decode(fixture[0]), { kind: 'properties', entityId: 1009, property: 'CitadelTagUpdate',
    tag: new Map([['Example', 'a\0🐈']]), appliesToLiving: true })
  assert.deepEqual(decode(fixture[7]), { kind: 'properties', entityId: 1009, property: 'unknown',
    tag: null, appliesToLiving: false })
})

test('exact Java animation and dance writers preserve reset and signed positions', () => {
  assert.deepEqual(decode(fixture[1]), { kind: 'animation', entityId: 1009, index: null, tick: 0 })
  const active = Buffer.from(fixture[1]); active.writeInt32BE(3, 5)
  assert.equal(decode(active).index, 3)
  assert.deepEqual(decode(fixture[3]), { kind: 'dance_jukebox', entityId: 1009,
    dancing: true, jukebox: { x: 65, y: -41, z: -24 } })
})

test('Java tick snapshots distinguish all modifier scopes and empty replacement', () => {
  const { kind, modifiers } = decode(fixture[2])
  assert.equal(kind, 'tick_rate_snapshot')
  assert.deepEqual(modifiers, [
    { type: 'global', maxDuration: 45, duration: 0, multiplier: 0.5 },
    { type: 'celestial', maxDuration: 37, duration: 0, multiplier: 1.5 },
    { type: 'local_position', maxDuration: 72, duration: 0, multiplier: 2,
      encodedDimension: 'minecraft:the_nether', range: 12.5, center: { x: 0.5, y: -9, z: 16.25 } },
    { type: 'local_entity', maxDuration: 60, duration: 0, multiplier: 0.75,
      encodedDimension: 'minecraft:the_nether', range: 4, entityId: 1009, entityType: 'minecraft:cat' }
  ])
  assert.deepEqual(decode(fixture[6]), { kind: 'tick_rate_snapshot', modifiers: [] })
})

test('exact Java writers distinguish path debug groups, reached state and parent links', () => {
  const a = { x: -7, y: 126, z: 11 }, b = { x: 65, y: -41, z: -24 }
  assert.deepEqual(decode(fixture[4]), { kind: 'path_debug_snapshot',
    visited: [{ pos: a, parent: null, cost: 0, heuristic: 12, score: 12, reached: false }],
    notVisited: [], path: [{ pos: b, parent: a, cost: 4.25, heuristic: 8, score: 12.25, reached: true }] })
  assert.deepEqual(decode(fixture[5]), { kind: 'path_debug_reached', reached: [b] })
})

test('rejects unknown discriminators, malformed or truncated messages and oversized collections', () => {
  for (const packet of fixture) {
    assert.throws(() => decode(packet.subarray(0, -1)))
    assert.throws(() => decode(Buffer.concat([packet, Buffer.from([99])])), /trailing/)
  }
  for (const hex of ['06', '8000', '05ffffffff', '0500002001', '0200', '020a000009000161007fffffff',
    '00808001', '0300000001020000000000000000']) {
    assert.throws(() => decode(Buffer.from(hex, 'hex')), Error, hex)
  }
  const unknownType = Buffer.from(fixture[2])
  unknownType.writeInt32BE(7, unknownType.indexOf('TickRateType') + 'TickRateType'.length)
  assert.throws(() => decode(unknownType), /Unknown Citadel tick-rate modifier/)
})
