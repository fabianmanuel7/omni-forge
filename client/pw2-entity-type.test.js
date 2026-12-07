'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer } = require('./codecs')
const {
  PW2_ENTITY_TYPE_REGISTRY: REGISTRY, PW2_ENTITY_TYPE_COUNT: COUNT,
  PW2_ENTITY_TYPE_MAX_AUTHORITY: MAX_AUTHORITY, PW2_ENTITY_TYPE_MAX_MANIFEST: MAX_MANIFEST,
  PW2_ENTITY_TYPE_MAX_BODY: MAX_BODY, PW2_ENTITY_TYPE_MAX_BODIES: MAX_BODIES,
  PW2_ENTITY_TYPE_SPECIMENS: SPECIMENS, makePw2EntityTypeInstaller: installer
} = require('./pw2-entity-type')

const cases = [
  ['bee', 'minecraft:bee', 27, '00000000-0000-4000-8000-000000000001', ['1.25', '64.0', '-3.5'], [32, -64, 0], 0, [1000, 0, -2000]],
  ['grottoceratops', 'alexscaves:grottoceratops', 310, '00000000-0000-4000-8000-000000000002',
    ['-8.75', '72.5', '10.25'], [-32, 96, -128], 0, [4000, -1000, 2000]]
]
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const rawIds = () => new Map([
  ...Array.from({ length: COUNT - cases.length }, (_, i) => ['fixture:entity_' + String(i).padStart(4, '0'), 1217 + i]),
  ['minecraft:bee', 6], ['alexscaves:grottoceratops', 1037]
].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
const authority = (ids = rawIds()) => Buffer.from('name\tid\n' + [...ids].map(row => row.join('\t')).join('\n') + '\n')
const snapshot = (entries = rawIds()) => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const replace = (bytes, find, by) => Buffer.from(bytes.toString('latin1').replace(find, by), 'latin1')

function written (id, token, uuid, position, angles, data, motion) {
  const pos = Buffer.alloc(24)
  for (const [i, value] of position.entries()) pos.writeDoubleBE(Number(value), i * 8)
  const angle = Buffer.alloc(3)
  for (const [i, value] of angles.entries()) angle.writeInt8(value, i)
  const velocity = Buffer.alloc(6)
  for (const [i, value] of motion.entries()) velocity.writeInt16BE(value, i * 2)
  return Buffer.concat([integer(token), Buffer.from(uuid.replaceAll('-', ''), 'hex'), integer(id), pos, angle, integer(data), velocity])
}

function evidence (ids = rawIds(), mutate, edit) {
  let offset = 0
  const bodies = []
  const rows = cases.map(([specimen, name, token, uuid, position, angles, data, motion], i) => {
    const id = ids.get(name)
    const args = [id, token, uuid, position.slice(), angles.slice(), data, motion.slice()]
    const original = written(...args)
    const body = mutate ? (mutate(original, args, i) ?? original) : original
    const row = [specimen, name, id, token, uuid, ...position, ...angles, data, ...motion, offset, body.length, digest(body)]
    if (edit) edit(row, i)
    bodies.push(body)
    offset += body.length
    return row.join('\t')
  })
  return [authority(ids), Buffer.from('specimen\tname\tid\ttoken\tuuid\tx\ty\tz\tpitch\tyaw\theadYaw\tdata\tmotionX\tmotionY\tmotionZ\toffset\tbytes\tsha256\n' +
    rows.join('\n') + '\n'), Buffer.concat(bodies)]
}

function verifyObservations (view, ids) {
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.observations))
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, 1216)
  assert.deepEqual(view.observations.map(row => row.specimen), SPECIMENS)
  let offset = 0
  for (const [i, [specimen, name, token, uuid, position, angles, data, motion]] of cases.entries()) {
    const id = ids.get(name)
    const original = written(id, token, uuid, position, angles, data, motion)
    const row = view.observations[i]
    const type = view.getByName(name)
    assert.ok(Object.isFrozen(row) && Object.isFrozen(type) && Object.isFrozen(row.position) &&
      Object.isFrozen(row.angles) && Object.isFrozen(row.motion))
    assert.deepEqual(type, { id, name })
    assert.equal(view.getById(id), type)
    assert.deepEqual(row, { specimen, type, token, uuid, position: position.map(Number), angles, data, motion,
      byteOffset: offset, byteLength: original.length, sha256: digest(original) })
    offset += original.length
  }
}

test('native AddEntity cases read exact quantized values and bind all 1216 ID/name pairs immutably', () => {
  const inputs = evidence()
  const raw = snapshot()
  const view = installer(...inputs)(raw)
  verifyObservations(view, rawIds())
  for (const [name, id] of raw.entries) assert.equal(view.getById(id), view.getByName(name), name)
  inputs.forEach(buffer => buffer.fill(0))
  raw.entries.clear()
  verifyObservations(view, rawIds())
  assert.equal(view.getByName('minecraft:unknown'), undefined)
  assert.equal(view.getById('6'), undefined)
  const shifted = new Map([...rawIds()].map(([name, id]) => [name, id + 257]))
  verifyObservations(installer(...evidence(shifted))(snapshot(shifted)), shifted)
})

test('entity atlas fails closed on malformed, duplicate, stale or remapped native IDs', () => {
  const [native, manifest, bodies] = evidence()
  for (const bad of [
    native.subarray(0, -1), Buffer.alloc(MAX_AUTHORITY + 1),
    replace(native, 'minecraft:bee\t6\n', 'minecraft:bee\t06\n'),
    replace(native, 'minecraft:bee\t6\n', 'minecraft:bee\t6\r\n'),
    replace(native, 'minecraft:bee\t6\n', 'minecraft:bee\t2147483648\n'),
    replace(native, 'minecraft:bee\t6\n', 'minecraft:bee\t1037\n'),
    replace(native, 'fixture:entity_0004\t', 'fixture:entity_0003\t'),
    replace(native, 'fixture:entity_0004\t', 'fixture:entity_0004 \t')
  ]) assert.throws(() => installer(bad, manifest, bodies), /entity type proof/)

  const install = installer(native, manifest, bodies)
  const stale = snapshot()
  stale.entries.set('minecraft:bee', 1037)
  stale.entries.set('alexscaves:grottoceratops', 6)
  assert.throws(() => install(stale), /snapshot differs/)
  stale.entries.delete('fixture:entity_0004')
  assert.throws(() => install(stale), /full snapshot/)
  stale.entries.set('fixture:changed', 1221)
  assert.throws(() => install(stale), /snapshot differs/)
  assert.throws(() => install(null), /full snapshot/)
  for (const remaps of [
    { aliases: new Map([['minecraft:old_bee', 'minecraft:bee']]) },
    { overrides: new Map([['minecraft:bee', 'minecraft:other']]) }, { blocked: [6] }, { blocked: null }
  ]) assert.throws(() => install({ ...snapshot(), ...remaps }), /without remaps/)
})

test('AddEntity hashes cannot rebind unknown or even known IDs, noncanonical fields or changed scalar values', () => {
  const [native, manifest, bodies] = evidence()
  assert.throws(() => installer(native, Buffer.alloc(MAX_MANIFEST + 1), bodies), /writer size/)
  assert.throws(() => installer(native, manifest, Buffer.alloc(MAX_BODIES + 1)), /aggregate size/)
  assert.throws(() => installer(native, manifest, Buffer.concat([bodies, Buffer.of(0)])), /trailing native bodies/)
  assert.throws(() => installer(native, manifest, Buffer.alloc(bodies.length)), /digest/)
  const mutated = change => installer(...evidence(rawIds(), (body, args, i) => i === 0 ? change(body, args) : body))
  const args = (index, value) => mutated((body, values) => { values[index] = value; return written(...values) })
  for (const [index, value] of [
    [0, 999], [0, 1037], [1, 25], [3, ['1.25', '64.00', '-3.25']], [3, [NaN, 64, -3.5]],
    [3, [Infinity, 64, -3.5]], [4, [32, -65, 0]], [5, 1], [6, [32000, 0, -2000]],
    [6, [1000, 0, -1999]]
  ]) assert.throws(() => args(index, value), /native AddEntity fields/)
  assert.throws(() => args(2, cases[1][3]), /UUID/)
  assert.throws(() => mutated(body => Buffer.concat([Buffer.of(155, 0), body.subarray(1)])), /VarInt/)
  assert.throws(() => mutated(body => body.subarray(0, -1)), /end of packet/)
  assert.throws(() => mutated(body => Buffer.concat([body, Buffer.of(0)])), /trailing packet/)
  assert.throws(() => mutated(() => Buffer.alloc(MAX_BODY + 1)), /body length/)
  for (const [index, value] of [[0, 'grottoceratops'], [1, 'minecraft:other'], [2, 9], [4, cases[1][3]],
    [6, '64'], [9, '192'], [10, 1], [15, 1], [16, 0], [17, 'oops']]) {
    assert.throws(() => installer(...evidence(rawIds(), null, (row, i) => { if (i === 0) row[index] = value })),
      /native writer|native body/)
  }
})

const source = process.env.OMNI_PW2_ENTITY_TYPE_DIR
test('stock Forge frame #28 and two detached original ClientboundAddEntityPacket bodies', { skip: !source }, () => {
  const { readSnapshot } = require('./fml3')
  const read = (name, max) => {
    const file = join(source, name)
    const stat = statSync(file)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
    const body = readFileSync(file)
    assert.equal(body.length, stat.size, name)
    return body
  }
  const reader = new Reader(read('forge-registry-28.bin', 64 * 1024))
  assert.equal(reader.count(3), 3)
  assert.equal(reader.resource(), REGISTRY)
  assert.equal(reader.bool(), true)
  const incoming = readSnapshot(reader)
  const view = installer(read('pw2-entity-type-authority.tsv', MAX_AUTHORITY),
    read('pw2-entity-type-samples.tsv', MAX_MANIFEST), read('pw2-entity-type-data.bin', MAX_BODIES))(incoming)
  verifyObservations(view, incoming.entries)
})
