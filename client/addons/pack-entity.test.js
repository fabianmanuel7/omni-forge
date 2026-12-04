'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { integer } = require('../codecs')
const { CART_TYPE } = require('./lootr-spawn')
const { CARRIAGE, buildPackEntityAtlas, assertPackEntityAtlasMatch, readPackEntityAtlasTsv,
  readPackForgeSpawnEnvelope, decodePackForgeSpawn, decodePackEntityMetadata } = require('./pack-entity')

const registry = rows => ({ entries: new Map(rows), aliases: new Map(), overrides: new Map(), blocked: [] })
const fixture = hex => Buffer.from(hex, 'hex')
// Real samples produced by the Forge 47.4.10 and exact Create/Lootr Java code.
const SPAWN = fixture('007c000002dd00112233445566778899aabbccddeeff3ff40000000000004050200000000000c01f00000000000000000003e8f8300fa000')
const WHEELS = fixture('dc0513800200000000000187fffffe2a3e0000000000000070000001374020000001c11c00000300f4040f0e0513a946061701136d696e6563726166743a6f766572776f726c64ffffecc000351fecff')
const FALLBACK = fixture('db0513800201013ff4000000000000c0180000000000004000000000000000401000000000000040170000000000004018000000000000401c0000000000004020000000000000c0230000000000000300f4040f0e0513a946061701136d696e6563726166743a6f766572776f726c64ffffecc000351fecff')
const FOUR = fixture('dd0513800200000000000000000000003f0000000000000001ffffffff3fc000000000000002fffffffe402000000000000003fffffffd40600000422900000300f4040f0e0513a946061701136d696e6563726166743a6f766572776f726c64ffffecc000351fecff')
const atlas = () => buildPackEntityAtlas(registry([[CART_TYPE, 124], ['example:other', 125]]), registry([[CARRIAGE, 256]]))

test('captures both namespaces from actual-shaped Java TSV without requiring mod logic', () => {
  const a = readPackEntityAtlasTsv('minecraft:block\t1\tminecraft:stone\n' +
    'forge:entity_data_serializers\t256\tcreate:carriage_data\n' +
    'minecraft:entity_type\t124\ttetra:thrown_modular_item\n' +
    'minecraft:entity_type\t352\tlootr:lootr_minecart\n')
  assert.equal(a.entityId('lootr:lootr_minecart'), 352)
  assert.equal(a.forgeSerializerName(256), CARRIAGE)
  assert.equal(a.entityName(124), 'tetra:thrown_modular_item')
  assert.throws(() => decodePackForgeSpawn(SPAWN, a), /Unimplemented/)
  const raw = readPackForgeSpawnEnvelope(SPAWN, a)
  assert.equal(raw.kind, 'forge_spawn_envelope')
  assert.equal(raw.type, 'tetra:thrown_modular_item')
})

test('rejects ambiguous mapping, invalid Forge metadata range and mutable caller mappings', () => {
  const initial = registry([[CART_TYPE, 124]])
  const a = buildPackEntityAtlas(initial, registry([[CARRIAGE, 256]]))
  initial.entries.set(CART_TYPE, 999)
  assert.equal(a.entityId(CART_TYPE), 124)
  assert.throws(() => buildPackEntityAtlas(registry([[CART_TYPE, 124], ['x:b', 124]]), registry([])), /duplicated/)
  assert.throws(() => buildPackEntityAtlas(initial, registry([[CARRIAGE, 255]])), /mapping/)
  assert.throws(() => buildPackEntityAtlas({ ...initial, overrides: new Map([['x:a', 'z']]) }, registry([])), /snapshot/)
  assert.throws(() => readPackEntityAtlasTsv('minecraft:entity_type\t124\tx:y\nminecraft:entity_type\t125\tx:y'), /repeated/)
})

test('actual Java Lootr spawn is verified against its atlas and unknown messages fail closed', () => {
  const a = atlas()
  const result = decodePackForgeSpawn(SPAWN, a)
  assert.equal(result.type, CART_TYPE)
  assert.equal(result.entityId, 733)
  assert.deepEqual(result.pos, { x: 1.25, y: 64.5, z: -7.75 })
  assert.deepEqual(result.velocity, { x: 1000, y: -2000, z: 4000 })
  const unknown = Buffer.concat([SPAWN.subarray(0, 1), integer(200), SPAWN.subarray(2)])
  assert.throws(() => decodePackForgeSpawn(unknown, a), /Unknown/)
  assert.throws(() => decodePackForgeSpawn(Buffer.from([1]), a), /Only Forge/)
  assert.throws(() => decodePackForgeSpawn(SPAWN.subarray(0, -1), a), /end of packet/)
  const extra = Buffer.concat([SPAWN.subarray(0, -1), Buffer.from([1, 5])])
  assert.throws(() => decodePackForgeSpawn(extra, a), /extra/)
})

test('an opt-in spawn subtype reader must consume its exact validated byte range', () => {
  const p = Buffer.concat([SPAWN.subarray(0, 1), integer(125), SPAWN.subarray(2, -1), Buffer.from([1, 42])])
  assert.throws(() => decodePackForgeSpawn(p, atlas()), /Unimplemented/)
  assert.throws(() => decodePackForgeSpawn(p, atlas(), new Map([['example:other', () => ({ size: 0, value: null })]])), /unconsumed/)
  assert.equal(decodePackForgeSpawn(p, atlas(), new Map([['example:other', buf => ({ size: 1, value: buf[0] })]])).additional, 42)
})

test('Java metadata fallback, two-wheel and four-wheel payloads preserve boundaries and stock following fields', () => {
  const a = atlas()
  const fallback = decodePackEntityMetadata(FALLBACK, a)
  assert.equal(fallback.entityId, 731)
  assert.deepEqual(fallback.entries.map(x => x.serializerId), [256, 0, 15, 19, 23])
  assert.deepEqual(fallback.entries[0].value.positions[2], { x: 7, y: 8, z: -9.5 })
  assert.equal(fallback.entries[1].value, -12)
  assert.equal(fallback.entries[2].value, 14)
  assert.equal(fallback.entries[3].value, 9000)
  assert.deepEqual(fallback.entries[4].value, { dimension: 'minecraft:overworld', position: { x: -77, y: -20, z: 849 } })
  const wheels = decodePackEntityMetadata(WHEELS, a)
  assert.equal(wheels.entityId, 732)
  assert.deepEqual(wheels.entries[0].value.wheelLocations.map(x => x.second), [-470, 311])
  assert.equal(wheels.entries[0].value.distanceToDestination, -9.75)
  const four = decodePackEntityMetadata(FOUR, a)
  assert.equal(four.entries[0].value.wheelLocations.length, 4)
  assert.equal(four.entries[0].value.distanceToDestination, 42.25)
})

test('failed metadata decoding is explicit for unsupported serializers, duplicates and bad framing', () => {
  const a = atlas()
  assert.throws(() => decodePackEntityMetadata(fixture('000011ff'), a), /Unimplemented/)
  assert.throws(() => decodePackEntityMetadata(fixture('00008003ff'), a), /Unimplemented/)
  assert.throws(() => decodePackEntityMetadata(fixture('00000000000000ff'), a), /Repeated/)
  assert.throws(() => decodePackEntityMetadata(WHEELS.subarray(0, -1), a), /end of packet/)
  assert.throws(() => decodePackEntityMetadata(Buffer.concat([WHEELS, Buffer.from([0])]), a), /trailing/)
  const malformed = Buffer.from(FALLBACK)
  malformed[5] = 3
  assert.throws(() => decodePackEntityMetadata(malformed, a), /boolean/)
})


test('target snapshot pin rejects the same size with altered IDs or serializer names', () => {
  const expected = atlas()
  const valid = atlas()
  assert.equal(assertPackEntityAtlasMatch(valid, expected), valid)
  const mismatched = buildPackEntityAtlas(registry([[CART_TYPE, 125], ['example:other', 124]]), registry([[CARRIAGE, 256]]))
  assert.throws(() => assertPackEntityAtlasMatch(mismatched, expected), /entity_type at ID 124/)
  const changedSerializer = buildPackEntityAtlas(registry([[CART_TYPE, 124], ['example:other', 125]]), registry([['other:serializer', 256]]))
  assert.throws(() => assertPackEntityAtlasMatch(changedSerializer, expected), /entity_data_serializers at ID 256/)
  assert.throws(() => assertPackEntityAtlasMatch({}, expected), /validated/)
})


test('metadata delegates type 17 to a pinned particle registry and fails without it', () => {
  const { createPackParticles } = require('./pack-particles')
  const particles = createPackParticles(registry([['minecraft:flame', 155]]), { requireExact: false })
  const metadata = Buffer.concat([Buffer.from([4, 8, 17]), integer(155), Buffer.from([9, 0, 250, 255])])
  assert.throws(() => decodePackEntityMetadata(metadata, atlas()), /without audited/)
  assert.deepEqual(decodePackEntityMetadata(metadata, atlas(), { readParticle: particles.readParticle }).entries
    .map(entry => entry.value), [{ id: 155, name: 'minecraft:flame', data: null }, -6])
  assert.throws(() => decodePackEntityMetadata(metadata, atlas(), { readParticle: () => ({ size: 0 }) }), /size/)
})

test('metadata accepts bounded signed VarLong and named compound NBT without advancing the next field', () => {
  const longMin = '80808080808080808001'
  const tag = '0a0000030001780000002a00'
  const data = fixture('010002' + longMin + '0110' + tag + '020001ff')
  const { entries } = decodePackEntityMetadata(data, atlas())
  assert.equal(entries[0].value, -(2n ** 63n))
  assert.equal(entries[1].value.toString('hex'), tag)
  assert.equal(entries[2].value, 1)
  assert.throws(() => decodePackEntityMetadata(fixture('0101100a0000070001787fffffff00ff'), atlas()), /NBT length/)
  assert.throws(() => decodePackEntityMetadata(fixture('0100028000ff'), atlas()), /Noncanonical/)
})
