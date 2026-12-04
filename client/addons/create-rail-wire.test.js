'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { integer, str } = require('../codecs')
const { decodeCreateRailGraph, createRailGraphState } = require('./create-rail-graph')
const { decodeCreateRailTrain, createRailTrainState } = require('./create-rail-train')
const { decodeCreateIdle, planGraphRepairs } = require('./create-network-idle')

const b = (...values) => Buffer.from(values)
const cat = (...values) => Buffer.concat(values.flat(Infinity))
const id = hex => Buffer.from(hex, 'hex')
const BE32 = n => { const out = Buffer.alloc(4); out.writeInt32BE(n); return out }
const short = n => { const out = Buffer.alloc(2); out.writeInt16BE(n); return out }
const double = n => { const out = Buffer.alloc(8); out.writeDoubleBE(n); return out }
const sVar = n => {
  const out = []
  n >>>= 0
  while (n > 127) { out.push((n & 127) | 128); n >>>= 7 }
  return b(...out, n)
}
const location = (x, y, z, offset = 0) => [sVar(x), short(y), sVar(z), sVar(offset), b(0)]
const vec = (x, y, z) => [double(x), double(y), double(z)]
const list = rows => [integer(rows.length), rows]

const graph = id('00112233445566778899aabbccddeeff')
const train = id('102132435465768798a9bacbdcedfe0f')
const other = id('20426486a8caec0e1032547698badcfe')
const graphHeader = (netId, deleted = false, wipe = false) => [b(85), graph, BE32(netId), b(Number(deleted), Number(wipe))]
const graphBody = (props = {}) => [
  BE32(1), str('minecraft:overworld'),
  list(props.remove ?? []), list(props.nodes ?? []), list(props.edges ?? []), list(props.points ?? []),
  list(props.removePoints ?? []), list(props.edgeChanges ?? []), list(props.splits ?? [])
]
const javaGraphDelete = id('5500112233445566778899aabbccddeeff000000110100')
const javaGraphWipe = id('5500112233445566778899aabbccddeeff00000011000100000001136d696e6563726166743a6f766572776f726c64000107efffffff0f004018ffffffff0f0000000000000000003ff000000000000000000000000000000000000000')
const javaTrainRemoval = id('5700102132435465768798a9bacbdcedfe0f')

test('decodes original Java graph goldens and applies checksum-relevant graph changes atomically', () => {
  const state = createRailGraphState()
  const first = state.observe(javaGraphWipe)
  assert.deepEqual(first.addedNodes, [{ id: 7, location: { x: -17, y: 64, z: 24, yOffsetPixels: -1, dimension: 'minecraft:overworld' }, normal: [0, 1, 0] }])
  assert.deepEqual(state.snapshot().graphs, new Map([[17, new Set([7])]]))
  const delta = cat(graphHeader(17), graphBody({ nodes: [
    [b(8), location(-18, 64, 24), vec(0, 1, 0)], [b(9), location(-22, 64, 24), vec(0, 1, 0)]
  ], edges: [[b(7, 8), str('create:andesite'), b(0)]] }))
  state.observe(delta)
  const badSplit = cat(graphHeader(17), graphBody({ splits: [[b(10), BE32(18), other]] }))
  assert.throws(() => state.observe(badSplit), /split/)
  assert.deepEqual(state.snapshot().graphs, new Map([[17, new Set([7, 8, 9])]]))
  state.observe(cat(graphHeader(17), graphBody({ splits: [[b(9), BE32(18), other]] })))
  assert.deepEqual(state.snapshot().graphs, new Map([[17, new Set([7, 8])], [18, new Set([9])]]))
  const rollCall = decodeCreateIdle(cat(b(95, 4), BE32(17), BE32(15), BE32(18), BE32(9)))
  assert.equal(planGraphRepairs(rollCall, state.snapshot()), null) // no transport completion proof
  assert.deepEqual(planGraphRepairs(rollCall, { ...state.snapshot(), complete: true }),
    { repairGraphNetIds: [], staleGraphNetIds: [] })
  assert.equal(decodeCreateRailGraph(javaGraphDelete).deleted, true)
  state.observe(javaGraphDelete)
  assert.deepEqual(state.snapshot().graphs, new Map([[18, new Set([9])]]))
})

test('tracks curved geometry and every exact pack edge-point layout from audited wire fixtures', () => {
  const a = location(0, 64, 0)
  const z = location(2, 64, 0)
  const p = (x, endpoint) => [str(x), endpoint, a, z, double(3)]
  const signal = [p('create:signal', graph), b(1), other, b(0), b(1), Buffer.alloc(8), b(1, 0)]
  const station = [p('create:station', other), str('Estación'), b(1, 1), Buffer.alloc(8), b(1)]
  const observer = [p('create:observer', train), b(1), Buffer.alloc(8)]
  const buffer = [p('railways:buffer', Buffer.alloc(16))]
  const coupler = [p('railways:coupler', Buffer.alloc(16, 1)), b(0)]
  const switchPoint = [p('railways:switch', Buffer.alloc(16, 2)), BE32(2), b(1, 0), a, b(1), z]
  const curvedEdge = [
    b(7, 8), str('railways:track_oak'), b(1),
    Buffer.alloc(16), vec(0, 64, 0), vec(2, 64, 0), vec(1, 0, 0), vec(-1, 0, 0),
    vec(0, 1, 0), vec(0, 1, 0), b(1, 0), str('railways:track_oak'), b(1), sVar(-3), b(4, 1), str('railways:brass_track_casing'), b(1)
  ]
  const full = cat(graphHeader(17, false, true), graphBody({
    nodes: [[b(7), a, vec(0, 1, 0)], [b(8), z, vec(0, 1, 0)]],
    edges: [curvedEdge], points: [signal, station, observer, buffer, coupler, switchPoint],
    edgeChanges: [[b(7, 8), sVar(-1), b(1), graph]]
  }))
  const { addedEdgePoints, addedEdges, updatedEdgeData } = decodeCreateRailGraph(full)
  assert.equal(addedEdgePoints.length, 6)
  assert.equal(addedEdgePoints[0].blockEntities[0][0].value, true)
  assert.equal(addedEdgePoints[1].name, 'Estación')
  assert.equal(addedEdgePoints[1].limitEnabled, true)
  assert.deepEqual(addedEdgePoints[2].blockEntityPos, { x: 0, y: 0, z: 0 })
  assert.equal(addedEdgePoints[4].blockEntityPos, null)
  assert.equal(addedEdgePoints[5].switchState, 'reverse_right')
  assert.deepEqual(addedEdges[0].curve.smoothing, [-3, 4])
  assert.deepEqual(addedEdges[0].curve.casing, { block: 'railways:brass_track_casing', alternate: true })
  assert.equal(updatedEdgeData[0].groupType, -1)
  assert.throws(() => decodeCreateRailGraph(full, { steamRails: false }))
  assert.throws(() => decodeCreateRailGraph(cat(graphHeader(17), graphBody({
    points: [[p('unknown:point', graph)]]
  }))), /Unimplemented/)
  assert.throws(() => decodeCreateRailGraph(full.subarray(0, -1)), /Unexpected end/)
})

test('train reader supports removal and audited optional owner, bogeys, chat and spacing', () => {
  const state = createRailTrainState()
  const compound = id('0a000003000178ffffffef00')
  const first = [str('create:small_bogey'), b(1), compound]
  const second = [str('railways:invisible_bogey'), b(0, 0)]
  const add = cat(b(87, 1), train, b(1), other,
    b(2), first, b(1), second, b(4), second, b(0, 5),
    b(1, 10, 1), str('{"text":"Prueba 🚃"}'), str('create:traditional'), sVar(-1), b(1))
  const result = state.observe(add)
  assert.equal(result.carriages[0].leading.nbtHex, compound.toString('hex'))
  assert.equal(result.carriages[0].trailing.block, 'railways:invisible_bogey')
  assert.equal(result.carriages[1].trailing, null)
  assert.equal(result.doubleEnded, true)
  assert.equal(result.name.text, 'Prueba 🚃')
  assert.equal(result.mapColorIndex, -1)
  assert.equal(result.isHandcar, true)
  assert.throws(() => decodeCreateRailTrain(add.subarray(0, -1)), /Unexpected end/)
  assert.equal(decodeCreateRailTrain(add.subarray(0, -1), { steamRails: false }).isHandcar, null)
  assert.equal(state.trains().size, 1)
  assert.throws(() => decodeCreateRailTrain(cat(add, b(0))), /trailing/)
  assert.equal(state.observe(javaTrainRemoval).add, false)
  assert.equal(state.trains().size, 0)
})
