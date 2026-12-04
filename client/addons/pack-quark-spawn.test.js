'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { integer } = require('../codecs')
const { readPackEntityAtlasTsv, decodePackForgeSpawn } = require('./pack-entity')
const { QUARK_FORGE_TYPES, QUARK_FORGE_ZERO_DATA, createQuarkForgeSpawnReaders, decodeQuarkForgeSpawn } = require('./pack-quark-spawn')

const rows = Object.entries(QUARK_FORGE_TYPES).map(([id, name]) => ['minecraft:entity_type', id, name].join('\t'))
const atlas = readPackEntityAtlasTsv([...rows, 'minecraft:entity_type\t369\tquark:toretoise'].join('\n'))
// Real Forge 47.4.10 Lootr envelope's unchanged UUID, coordinates, angles and
// velocity. The type ID and additional bytes use the independent Quark audit.
const fields = Buffer.from('00112233445566778899aabbccddeeff3ff40000000000004050200000000000c01f00000000000000000003e8f8300fa0', 'hex')
const forge = (typeId, extra) => Buffer.concat([integer(0), integer(typeId), Buffer.from('000002dd', 'hex'), fields, integer(extra.length), extra])

test('Stoneling and 10 companion Forge classes carry zero additional spawn data', () => {
  const readers = createQuarkForgeSpawnReaders(atlas)
  assert.equal(readers.size, 13)
  for (const [id, type] of Object.entries(QUARK_FORGE_ZERO_DATA)) {
    const frame = forge(Number(id), Buffer.alloc(0))
    assert.equal(decodeQuarkForgeSpawn(frame, atlas).type, type)
    assert.equal(decodePackForgeSpawn(frame, atlas, readers).additional, null)
    assert.throws(() => decodeQuarkForgeSpawn(forge(Number(id), Buffer.of(0)), atlas), /nonempty/)
  }
  assert.deepEqual(decodeQuarkForgeSpawn(forge(366, Buffer.alloc(0)), atlas), {
    kind: 'passive_forge_spawn', typeId: 366, type: 'quark:stoneling', entityId: 733, uuid: '00112233-4455-6677-8899-aabbccddeeff',
    pos: { x: 1.25, y: 64.5, z: -7.75 }, angles: { pitch: 0, yaw: 0, headYaw: 0 }, velocity: { x: 1000, y: -2000, z: 4000 }, additional: null
  })
  assert.throws(() => decodeQuarkForgeSpawn(forge(369, Buffer.alloc(0)), atlas), /Unaudited/)
  assert.throws(() => createQuarkForgeSpawnReaders({ entityName: () => 'quark:stoneling' }), /validated/)
})

test('Crab modifier and glass frame anchor/direction use exact checked layouts', () => {
  const readers = createQuarkForgeSpawnReaders(atlas)
  const crab = forge(355, Buffer.from('3f900000', 'hex'))
  const glass = forge(359, Buffer.from('fffffac00001104003', 'hex'))
  assert.deepEqual(decodePackForgeSpawn(crab, atlas, readers).additional, { sizeModifier: 1.125 })
  assert.deepEqual(decodeQuarkForgeSpawn(glass, atlas).additional, { anchor: { x: -21, y: 64, z: 17 }, direction: 'south' })
  assert.throws(() => decodeQuarkForgeSpawn(forge(355, Buffer.from('7fc00000', 'hex')), atlas), /Non-finite/)
  assert.throws(() => decodeQuarkForgeSpawn(forge(355, Buffer.alloc(5)), atlas), /trailing/)
  assert.throws(() => decodeQuarkForgeSpawn(forge(359, Buffer.from('fffffac00001104006', 'hex')), atlas), /Invalid VarInt/)
  assert.throws(() => decodeQuarkForgeSpawn(glass.subarray(0, -1), atlas), /end of packet/)
})

const exactTsv = process.env.OMNI_QUARK_SPAWN_TSV
test('the independently captured exact pack atlas matches every Quark reader ID', { skip: !exactTsv }, () => {
  const real = readPackEntityAtlasTsv(readFileSync(exactTsv, 'utf8'))
  assert.equal(createQuarkForgeSpawnReaders(real).size, Object.keys(QUARK_FORGE_TYPES).length)
})
