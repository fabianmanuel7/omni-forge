'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { test } = require('node:test')
const { integer } = require('../codecs')
const { readPackEntityAtlasTsv, decodePackForgeSpawn } = require('./pack-entity')
const {
  ALEXS_MOBS_FORGE_ZERO_DATA, createPassiveForgeSpawnReaders, decodePassiveForgeSpawn,
  createPassiveForgeSpawnProjection
} = require('./pack-forge-spawn-passive')

const rows = Object.entries(ALEXS_MOBS_FORGE_ZERO_DATA).map(([id, type]) => ['minecraft:entity_type', id, type].join('\t'))
const atlas = readPackEntityAtlasTsv([...rows, 'minecraft:entity_type\t126\talexsmobs:grizzly_bear'].join('\n'))
// Forge 47.4.10's Java Lootr envelope supplies real fixed fields. The type,
// entity ID, and additional payload are varied synthetically for Alex cases.
const envelopeFields = Buffer.from('00112233445566778899aabbccddeeff3ff40000000000004050200000000000c01f00000000000000000003e8f8300fa0', 'hex')
function shape (type, { id = 733, data = Buffer.alloc(0), discriminator = 0 } = {}) {
  const eid = Buffer.alloc(4)
  eid.writeInt32BE(id)
  return Buffer.concat([integer(discriminator), integer(type), eid, envelopeFields, integer(data.length), data])
}

test('all 22 approved exact IDs project fixed identity and only empty additional bodies', () => {
  const readers = createPassiveForgeSpawnReaders(atlas)
  assert.equal(readers.size, 22)
  for (const [id, type] of Object.entries(ALEXS_MOBS_FORGE_ZERO_DATA)) {
    const bytes = shape(Number(id))
    const identity = decodePassiveForgeSpawn(bytes, atlas)
    assert.deepEqual(identity, {
      kind: 'passive_forge_spawn', typeId: Number(id), type, entityId: 733,
      uuid: '00112233-4455-6677-8899-aabbccddeeff', additional: null,
      pos: { x: 1.25, y: 64.5, z: -7.75 }, angles: { pitch: 0, yaw: 0, headYaw: 0 },
      velocity: { x: 1000, y: -2000, z: 4000 }
    })
    assert.equal(decodePackForgeSpawn(bytes, atlas, readers).type, type)
    const nonempty = shape(Number(id), { data: Buffer.from([0]) })
    assert.throws(() => decodePassiveForgeSpawn(nonempty, atlas), /nonempty/)
    assert.throws(() => decodePackForgeSpawn(nonempty, atlas, readers), /nonempty/)
  }
  readers.clear()
  assert.equal(createPassiveForgeSpawnReaders(atlas).size, 22)
})

test('wrong channels, vanilla animal IDs, altered atlases and malformed envelopes fail closed', () => {
  assert.throws(() => decodePassiveForgeSpawn(shape(126), atlas), /Unaudited/)
  assert.throws(() => decodePassiveForgeSpawn(shape(1139), atlas), /Unknown/)
  assert.throws(() => decodePassiveForgeSpawn(shape(129, { discriminator: 1 }), atlas), /Only Forge/)
  assert.throws(() => decodePassiveForgeSpawn(shape(129).subarray(0, -1), atlas), /end of packet/)
  assert.throws(() => decodePassiveForgeSpawn(Buffer.concat([shape(129), Buffer.from([0])]), atlas), /trailing/)
  assert.throws(() => createPassiveForgeSpawnReaders({ entityName: () => 'alexsmobs:bone_serpent_part' }), /validated/)
  const altered = readPackEntityAtlasTsv(rows.join('\n').replace('129\talexsmobs:', '628\talexsmobs:'))
  assert.throws(() => createPassiveForgeSpawnProjection(altered), /atlas mismatch/)
  assert.throws(() => decodePassiveForgeSpawn(shape(628), altered), /Unaudited/)
})

test('projection remains fault-atomic, bounded and cleans up independently by world', () => {
  const state = createPassiveForgeSpawnProjection(atlas, { maxEntries: 2 })
  state.observe(shape(129, { id: 901 }))
  state.observe(shape(138, { id: 902 }))
  assert.throws(() => state.observe(shape(142, { id: 901, data: Buffer.from([0]) })), /nonempty/)
  assert.equal(state.state().get(901).type, 'alexsmobs:bone_serpent_part')
  state.observe(shape(142, { id: 903 }))
  assert.deepEqual([...state.state().keys()], [902, 903])
  state.forgetEntity(902)
  state.state().clear()
  assert.equal(state.state().size, 1)
  state.resetWorld()
  assert.equal(state.state().size, 0)
})

const exactTsv = process.env.OMNI_PASSIVE_FORGE_SPAWN_TSV
test('exact captured pack TSV confirms each ID and no Naturalist/Born in Chaos entity registrations', { skip: !exactTsv }, () => {
  const bytes = readFileSync(exactTsv)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '4f631757a4364302c76acae83fcc777359d78a306a9be215c65553d680c8c099')
  const tsv = bytes.toString('utf8')
  const exactAtlas = readPackEntityAtlasTsv(tsv)
  assert.equal(createPassiveForgeSpawnReaders(exactAtlas).size, 22)
  const entities = tsv.split('\n').filter(row => row.startsWith('minecraft:entity_type\t'))
  assert.equal(entities.filter(row => row.includes('\talexsmobs:')).length, 116)
  assert.equal(entities.filter(row => /\t(naturalist|born_in_chaos|borninchaos|born_in_chaos_v1):/.test(row)).length, 0)
})
