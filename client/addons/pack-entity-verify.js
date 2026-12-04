#!/usr/bin/env node
'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const { Reader } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { CART_TYPE } = require('./lootr-spawn')
const { CARRIAGE, buildPackEntityAtlas, readPackEntityAtlasTsv,
  decodePackForgeSpawn, decodePackEntityMetadata } = require('./pack-entity')

const [tsv, dir] = process.argv.slice(2)
if (!tsv || !dir || fs.statSync(tsv).size > 16 * 1024 * 1024) throw new Error('Expected bounded Java atlas TSV + sample directory')
const bytes = fs.readFileSync(tsv)
const target = readPackEntityAtlasTsv(bytes.toString('utf8'))
assert.equal(target.entityCount, 386)
assert.equal(target.forgeSerializerCount, 1)
assert.equal(target.entityId(CART_TYPE), 352)
assert.equal(target.forgeSerializerId(CARRIAGE), 256)
assert.equal(target.entityName(124), 'tetra:thrown_modular_item')
const sample = name => fs.readFileSync(path.join(dir, name + '.bin'))
const registry = name => readSnapshot(new Reader(sample(name)))
const goldenAtlas = buildPackEntityAtlas(registry('entity-types'), registry('entity-serializers'))
const spawn = decodePackForgeSpawn(sample('forge-spawn'), goldenAtlas)
assert.equal(spawn.type, CART_TYPE)
assert.equal(spawn.typeId, goldenAtlas.entityId(CART_TYPE))
assert.equal(spawn.entityId, 733)
assert.deepEqual(spawn.pos, { x: 1.25, y: 64.5, z: -7.75 })
assert.deepEqual(spawn.velocity, { x: 1000, y: -2000, z: 4000 })
assert.deepEqual(spawn.uuid, '00112233-4455-6677-8899-aabbccddeeff')
assert.equal(spawn.additional, null)
assert.throws(() => decodePackForgeSpawn(sample('forge-spawn'), target), /Unimplemented/)

const carriageId = 256
assert.equal(goldenAtlas.forgeSerializerId(CARRIAGE), carriageId)
const checkMetadata = (file, entityId) => {
  const packet = sample(file)
  const metadata = decodePackEntityMetadata(packet, goldenAtlas)
  assert.equal(metadata.entityId, entityId)
  assert.equal(metadata.entries[0].serializerId, carriageId)
  assert.equal(metadata.entries[0].type, CARRIAGE)
  const [marker, block, optId, location] = metadata.entries.slice(1)
  assert.equal(marker.value, -12)
  assert.ok(block.value > 0)
  assert.equal(optId.value, 9000)
  assert.deepEqual(location.value, { dimension: 'minecraft:overworld', position: { x: -77, y: -20, z: 849 } })
  assert.deepEqual(decodePackEntityMetadata(packet, target), metadata)
  console.log(JSON.stringify({ event: 'pack_entity_java_metadata_verified', file, hex: packet.toString('hex'), metadata }))
  return metadata.entries[0].value
}
assert.deepEqual(checkMetadata('metadata-fallback', 731), {
  leadingCarriage: true, mode: 'fallback', positions: [{ x: 1.25, y: -6, z: 2 },
    { x: 4, y: 5.75, z: 6 }, { x: 7, y: 8, z: -9.5 }]
})
assert.deepEqual(checkMetadata('metadata-wheels', 732), {
  leadingCarriage: false, mode: 'wheels', wheelLocations: [{ first: 391, second: -470, offset: 0.125 },
    { first: 112, second: 311, offset: 2.5 }], distanceToDestination: -9.75
})
const four = checkMetadata('metadata-four-wheels', 733)
assert.equal(four.wheelLocations.length, 4)
assert.equal(four.distanceToDestination, 42.25)
console.log(JSON.stringify({ event: 'pack_entity_atlas_verified',
  entities: target.entityCount, forgeSerializers: target.forgeSerializerCount, targetCartTypeId: target.entityId(CART_TYPE),
  realGoldenCartTypeId: spawn.typeId, exactJavaAtlasSHA256: crypto.createHash('sha256').update(bytes).digest('hex')
}))
