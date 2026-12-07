'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer } = require('./codecs')
const {
  PW2_MOB_EFFECT_REGISTRY: REGISTRY, PW2_MOB_EFFECT_COUNT: COUNT,
  PW2_MOB_EFFECT_MAX_AUTHORITY: MAX_AUTHORITY, PW2_MOB_EFFECT_MAX_MANIFEST: MAX_MANIFEST,
  PW2_MOB_EFFECT_MAX_BODY: MAX_BODY, PW2_MOB_EFFECT_MAX_BODIES: MAX_BODIES,
  PW2_MOB_EFFECT_SPECIMENS: SPECIMENS, makePw2MobEffectInstaller: installer
} = require('./pw2-mob-effect')

const cases = [
  ['speed', 'minecraft:speed', 101, 0, 85, 6],
  ['sugar-rush', 'alexscaves:sugar_rush', 310, 2, 300, 5],
  ['buffeted', 'yungscavebiomes:buffeted', 24, 7, 640, 0]
]
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const rawIds = () => new Map([
  ...Array.from({ length: COUNT - cases.length }, (_, i) => ['fixture:effect_' + String(i).padStart(3, '0'), 150 + i * 3]),
  ['minecraft:speed', 1], ['alexscaves:sugar_rush', 133], ['yungscavebiomes:buffeted', 0]
].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
const authority = (ids = rawIds()) => Buffer.from('name\tid\n' + [...ids].map(row => row.join('\t')).join('\n') + '\n')
const snapshot = (entries = rawIds()) => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const bodyOf = (t, id, a, d, f, factor = 0) => Buffer.concat([integer(t), integer(id), Buffer.of(a), integer(d), Buffer.of(f, factor)])
const replace = (bytes, find, by) => Buffer.from(bytes.toString('latin1').replace(find, by), 'latin1')

function evidence (ids = rawIds(), mutate, edit) {
  let offset = 0
  const bodies = []
  const rows = cases.map(([specimen, name, token, amplifier, duration, flags], i) => {
    const effect = ids.get(name)
    const args = [token, effect, amplifier, duration, flags]
    const original = bodyOf(...args)
    const body = mutate ? (mutate(original, args, i) ?? original) : original
    const row = [specimen, name, effect, token, amplifier, duration, flags, offset, body.length, digest(body)]
    if (edit) edit(row, i)
    bodies.push(body)
    offset += body.length
    return row.join('\t')
  })
  return [authority(ids), Buffer.from('specimen\tname\tid\ttoken\tamplifier\tduration\tflags\toffset\tbytes\tsha256\n' +
    rows.join('\n') + '\n'), Buffer.concat(bodies)]
}

function verifyObservations (view, ids) {
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.observations))
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, 149)
  assert.deepEqual(view.observations.map(row => row.specimen), SPECIMENS)
  let offset = 0
  for (const [i, [specimen, name, token, amplifier, duration, flags]] of cases.entries()) {
    const id = ids.get(name)
    const original = bodyOf(token, id, amplifier, duration, flags)
    const row = view.observations[i]
    const effect = view.getByName(name)
    assert.ok(Object.isFrozen(row) && Object.isFrozen(effect))
    assert.deepEqual(effect, { id, name })
    assert.equal(view.getById(id), effect)
    assert.deepEqual(row, { specimen, effect, token, amplifier, duration, flags,
      ambient: Boolean(flags & 1), particles: Boolean(flags & 2), icon: Boolean(flags & 4), factor: null,
      byteOffset: offset, byteLength: original.length, sha256: digest(original) })
    offset += original.length
  }
}

test('exact effects keep case-specific native fields and bind all 149 ID/name pairs immutably', () => {
  const inputs = evidence()
  const raw = snapshot()
  const view = installer(...inputs)(raw)
  verifyObservations(view, rawIds())
  for (const [name, id] of raw.entries) assert.equal(view.getById(id), view.getByName(name), name)
  inputs.forEach(buffer => buffer.fill(0))
  raw.entries.clear()
  verifyObservations(view, rawIds())
  assert.equal(view.getByName('minecraft:unknown'), undefined)
  assert.equal(view.getById('0'), undefined)
  const shifted = new Map([...rawIds()].map(([name, id]) => [name, id + 253]))
  verifyObservations(installer(...evidence(shifted))(snapshot(shifted)), shifted)
})

test('reject short, malformed, duplicated, stale and remapped effect authorities', () => {
  const [native, manifest, bodies] = evidence()
  for (const bad of [
    native.subarray(0, -1), Buffer.alloc(MAX_AUTHORITY + 1),
    replace(native, 'minecraft:speed\t1\n', 'minecraft:speed\t01\n'),
    replace(native, 'minecraft:speed\t1\n', 'minecraft:speed\t1\r\n'),
    replace(native, 'minecraft:speed\t1\n', 'minecraft:speed\t2147483648\n'),
    replace(native, 'minecraft:speed\t1\n', 'minecraft:speed\t0\n'),
    replace(native, 'fixture:effect_004\t', 'fixture:effect_003\t'),
    replace(native, 'fixture:effect_004\t', 'fixture:effect_004 \t')
  ]) assert.throws(() => installer(bad, manifest, bodies), /mob effect proof/)

  const install = installer(native, manifest, bodies)
  const stale = snapshot()
  stale.entries.set('minecraft:speed', 133)
  stale.entries.set('alexscaves:sugar_rush', 1)
  assert.throws(() => install(stale), /snapshot differs/)
  stale.entries.delete('fixture:effect_004')
  assert.throws(() => install(stale), /full snapshot/)
  stale.entries.set('fixture:changed', 162)
  assert.throws(() => install(stale), /snapshot differs/)
  assert.throws(() => install(null), /full snapshot/)
  for (const remaps of [
    { aliases: new Map([['minecraft:old_speed', 'minecraft:speed']]) },
    { overrides: new Map([['minecraft:speed', 'minecraft:other']]) }, { blocked: [1] }, { blocked: null }
  ]) assert.throws(() => install({ ...snapshot(), ...remaps }), /without remaps/)
})

test('effects reject digest rebinding, unexpected factor, noncanonical wire and stale specimens', () => {
  const [native, manifest, bodies] = evidence()
  assert.throws(() => installer(native, Buffer.alloc(MAX_MANIFEST + 1), bodies), /writer size/)
  assert.throws(() => installer(native, manifest, Buffer.alloc(MAX_BODIES + 1)), /aggregate size/)
  assert.throws(() => installer(native, manifest, Buffer.concat([bodies, Buffer.of(0)])), /trailing native bodies/)
  assert.throws(() => installer(native, manifest, Buffer.alloc(bodies.length)), /digest/)
  const mutated = fn => installer(...evidence(rawIds(), (orig, args, i) => i === 0 ? fn(orig, args) : orig))
  for (const [field, wrong] of [[0, 100], [1, 133], [2, 6], [3, 0], [4, 7]]) {
    assert.throws(() => mutated((orig, args) => { args[field] = wrong; return bodyOf(...args) }), /fields disagree/)
  }
  assert.throws(() => mutated((orig, args) => bodyOf(...args, 1)), /unsupported factor/)
  assert.throws(() => mutated((orig, args) => bodyOf(...args, 2)), /unsupported factor/)
  assert.throws(() => mutated(orig => Buffer.concat([Buffer.of(229, 0), orig.subarray(1)])), /VarInt/)
  assert.throws(() => mutated(orig => orig.subarray(0, -1)), /end of packet/)
  assert.throws(() => mutated(orig => Buffer.concat([orig, Buffer.of(0)])), /trailing packet/)
  assert.throws(() => mutated(() => Buffer.alloc(MAX_BODY + 1)), /body length/)
  for (const [field, wrong] of [[0, 'buffeted'], [1, 'minecraft:other'], [2, 43], [3, '0101'], [4, -1],
    [5, -1], [6, 8], [7, 1], [8, 0], [9, 'bad']]) {
    assert.throws(() => installer(...evidence(rawIds(), null, (row, i) => { if (i === 0) row[field] = wrong })),
      /native writer|native body/)
  }
})

const source = process.env.OMNI_PW2_MOB_EFFECT_DIR
test('stock Forge frame #24 and three detached original ClientboundUpdateMobEffectPacket bodies', { skip: !source }, () => {
  const { readSnapshot } = require('./fml3')
  const read = (name, max) => {
    const file = join(source, name)
    const stat = statSync(file)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
    const body = readFileSync(file)
    assert.equal(body.length, stat.size)
    return body
  }
  const reader = new Reader(read('forge-registry-24.bin', 16 * 1024))
  assert.equal(reader.count(3), 3)
  assert.equal(reader.resource(), REGISTRY)
  assert.equal(reader.bool(), true)
  const incoming = readSnapshot(reader)
  const view = installer(read('pw2-mob-effect-authority.tsv', MAX_AUTHORITY),
    read('pw2-mob-effect-samples.tsv', MAX_MANIFEST), read('pw2-mob-effect-data.bin', MAX_BODIES))(incoming)
  verifyObservations(view, incoming.entries)
})
