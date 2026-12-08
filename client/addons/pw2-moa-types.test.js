'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, str } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { MOA_TYPE, makePw2MoaTypeInstaller, installPw2LiveMoaTypes } = require('./pw2-moa-types')

const HEADER = 'name\tid\tegg\tmaxJumps\tspeedBits\tspawnChance\tmoaTexture\tsaddleTexture\tfile'
const SADDLE = 'aether:textures/entity/mobs/moa/moa_saddle.png'
// Synthetic IDs, including a sparse maximum ID: never used as stock evidence.
const SPEC = [
  ['aether:white', 2147483647, 'aether:white_moa_egg', 4, 1042200658, 50, 'aether:textures/entity/mobs/moa/white_moa.png', SADDLE],
  ['aether:black', 12345, 'aether:black_moa_egg', 8, 1042200658, 25, 'aether:textures/entity/mobs/moa/black_moa.png', 'aether:textures/entity/mobs/moa/black_moa_saddle.png'],
  ['aether:blue', 3, 'aether:blue_moa_egg', 3, 1042200658, 100, 'aether:textures/entity/mobs/moa/blue_moa.png', SADDLE],
  ['lost_aether_content:brown', 5, 'lost_aether_content:brown_moa_egg', 3, 1045220557, 0, 'lost_aether_content:textures/entity/moa/brown_moa.png', SADDLE],
  ['lost_aether_content:orange', 0, 'lost_aether_content:orange_moa_egg', 2, 1050253722, 30, 'lost_aether_content:textures/entity/moa/orange_moa.png', SADDLE]
]
const table = (rows = SPEC) => [HEADER, ...rows.map(row => [...row, 'moa-type-' + row[1] + '.bin'].join('\t')), ''].join('\n')
const snap = (rows = SPEC) => ({ entries: new Map(rows.map(row => row.slice(0, 2))), aliases: new Map(), overrides: new Map(), blocked: [] })

test('live moa sync uses each original connection ID, never infers names or remaps', () => {
  const original = installPw2LiveMoaTypes(snap())
  const renumbered = SPEC.map(([name], id) => [name, id + 300])
  const fresh = installPw2LiveMoaTypes(snap(renumbered))
  const blue = fresh.getByName('aether:blue')
  assert.equal(original.getByName(blue.name).id, 3)
  assert.equal(fresh.getById(302), blue)
  assert.equal(fresh.resolveEntityType(str(blue.name)).egg, 'aether:blue_moa_egg')
  assert.equal(fresh.getById(3), undefined)
  assert.throws(() => installPw2LiveMoaTypes(snap(renumbered.map(([name]) => [name, 1]))), /name or ID/)
  assert.throws(() => installPw2LiveMoaTypes(snap(renumbered.map(([name, id]) => [id === 302 ? 'aether:unknown' : name, id]))), /name or ID/)
  const remapped = snap()
  remapped.aliases.set('aether:missing', 'aether:blue')
  assert.throws(() => installPw2LiveMoaTypes(remapped), /remapping/)
})

test('moa: immutable snapshot-local mapping and exact float/saddle/egg resolved by entity type name', () => {
  const bytes = Buffer.from(table())
  const install = makePw2MoaTypeInstaller(bytes)
  bytes.fill(0)
  const snapshot = snap()
  const view = install(snapshot)
  snapshot.entries.clear()
  assert.equal(view.registry, MOA_TYPE)
  assert.equal(view.count, 5)
  assert.equal(view.behaviorApplied, false)
  assert.ok(Object.isFrozen(view))
  for (const [name, id, egg, jumps, bits, chance, texture, saddle] of SPEC) {
    const ref = view.getByName(name)
    assert.ok(Object.isFrozen(ref))
    assert.equal(view.getById(id), ref)
    assert.equal(view.resolveEntityType(str(name)), ref)
    const f = Buffer.alloc(4); f.writeUInt32BE(bits)
    assert.deepEqual(ref, { name, id, egg, maxJumps: jumps, speedBits: bits, speed: f.readFloatBE(), spawnChance: chance, moaTexture: texture, saddleTexture: saddle })
    assert.deepEqual(view.encodeEntityType(ref), str(name))
    assert.throws(() => view.encodeEntityType({ ...ref }), /member/)
  }
  assert.equal(view.getByName('aether:unknown'), undefined)
  assert.equal(view.getById('0'), undefined)
})

test('moa: reject stale native mappings but accept matching same-boot renumbering without ordinal assumptions', () => {
  const install = makePw2MoaTypeInstaller(table())
  const shuffled = SPEC.map((r, i) => [r[0], (i + 1) * 128 + 7, ...r.slice(2)]).reverse()
  assert.throws(() => install(snap(shuffled)), /IDs differ/)
  for (const bad of [snap(SPEC.slice(1)), { ...snap(), blocked: [3] }, { ...snap(), aliases: new Map([['a','b']]) },
    { ...snap(), overrides: new Map([['a','b']]) }, { ...snap(), entries: null }]) assert.throws(() => install(bad))
  const duplicate = snap(); duplicate.entries.set('aether:white', 0)
  assert.throws(() => install(duplicate), /IDs differ/)
  const unknown = snap(); unknown.entries.delete('aether:white'); unknown.entries.set('aether:green', 2147483647)
  assert.throws(() => install(unknown), /IDs differ/)
  assert.equal(makePw2MoaTypeInstaller(table(shuffled))(snap(shuffled)).getById(135).name, 'aether:white')
})

test('moa: native descriptors reject unknown object data, duplicate IDs/names, malformed columns and oversized tables', () => {
  const good = table()
  for (const bad of [
    good.replace('1042200658', '1042200659'), good.replace('aether:white_moa_egg', 'aether:black_moa_egg'),
    good.replace('2147483647', '12345'), good.replace('2147483647', '-1'),
    good.replace('2147483647', '01'), good.replace('aether:white', 'aether:black'),
    good.replace('moa-type-3.bin', '../else.bin'), good.replace('moa_saddle.png', 'other.png'),
    good.replace('spawnChance', 'SpawnChance'), good.slice(0,-1), good + '\n', table(SPEC.slice(1)),
    Buffer.alloc(4097), null, Uint8Array.of(1)
  ]) assert.throws(() => makePw2MoaTypeInstaller(bad))
})

test('moa: a synced assigned type is a complete vanilla UTF string, not an ordinal or arbitrary payload', () => {
  const view = makePw2MoaTypeInstaller(table())(snap())
  const good = str('aether:white')
  for (const bad of [good.subarray(0,-1), Buffer.concat([good, Buffer.from([0])]), Buffer.alloc(65),
    Buffer.from([0]), Buffer.from([3]), str('aether:green'), str('aether:white\n'),
    Buffer.concat([Buffer.from([good[0] | 128, 0]), good.subarray(1)]),
    Buffer.concat([Buffer.from([good[0] + 3, 239, 187, 191]), good.subarray(1)])
  ]) assert.throws(() => view.resolveEntityType(bad))
})

const dir = process.env.OMNI_PW2_MOB_TYPES_DIR
test('moa: original registry frame and all five native entity accessor bodies round-trip exactly', { skip: !dir }, () => {
  const install = makePw2MoaTypeInstaller(readFileSync(join(dir, 'moa-types.tsv')))
  let result
  for (let i = 1; i <= 28; i++) {
    const file = join(dir, 'forge-registry-' + i + '.bin')
    assert.ok(statSync(file).size <= 1048576)
    const r = new Reader(readFileSync(file))
    assert.equal(r.byte(), 3)
    if (r.resource() !== MOA_TYPE) continue
    assert.equal(result, undefined)
    assert.equal(r.bool(), true)
    result = install(readSnapshot(r))
  }
  assert.equal(result?.count, 5)
  for (const [name] of SPEC) {
    const row = result.getByName(name)
    const body = readFileSync(join(dir, 'moa-type-' + row.id + '.bin'))
    assert.equal(result.resolveEntityType(body), row)
    assert.deepEqual(result.encodeEntityType(row), body)
  }
})

test('moa: checked-in stock bodies and native object manifest for a single reference boot', () => {
  const golden = require('./pw2-moa-golden.json')
  const table = readFileSync(join(__dirname, '../../evidence/fixtures/pw2-native-moa-types.tsv'))
  const r = new Reader(Buffer.from(golden.registryHex, 'hex'))
  assert.equal(r.byte(), 3)
  assert.equal(r.resource(), MOA_TYPE)
  assert.equal(r.bool(), true)
  const view = makePw2MoaTypeInstaller(table)(readSnapshot(r))
  assert.deepEqual(Object.keys(golden.entityBodyHex).sort(), SPEC.map(r => r[0]).sort())
  for (const [name, hex] of Object.entries(golden.entityBodyHex)) {
    const bytes = Buffer.from(hex, 'hex')
    assert.equal(view.resolveEntityType(bytes), view.getByName(name))
    assert.deepEqual(view.encodeEntityType(view.getByName(name)), bytes)
  }
})
