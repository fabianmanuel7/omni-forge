'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { gunzipSync } = require('node:zlib')
const { test } = require('node:test')
const { join } = require('node:path')
const mc = require('minecraft-protocol')
const {
  TYPE_COUNT, PACKET_IDS, LIMITS, packBlockEntityTypes, createPackBlockEntityObserver
} = require('./pack-block-entities')

const node = (type, value) => ({ type, value })
const tag = fields => ({ name: '', type: 'compound', value: fields })
const empty = tag({})
const entity = (type, nbtData, x = 6, y = -55, z = 14) => ({ type, nbtData, x, y, z })
const chunk = (x, z, blockEntities) => ({ x, z, blockEntities })
const tile = (action, nbtData, x, y, z) => ({ location: { x, y, z }, action, nbtData })

function protocol () {
  const options = { state: 'play', version: '1.20.1' }
  return {
    wire: mc.createSerializer({ ...options, isServer: true }),
    client: mc.createDeserializer({ ...options, isServer: false })
  }
}

test('exact block entity type map contains all 321 Forge IDs once and is fresh', () => {
  const types = packBlockEntityTypes()
  assert.equal(types.size, TYPE_COUNT)
  assert.equal(new Set(types.values()).size, TYPE_COUNT)
  assert.deepEqual([...types.keys()], [...Array(321).keys()])
  assert.equal(types.get(1), 'minecraft:chest')
  assert.equal(types.get(82), 'waystones:waystone')
  assert.equal(types.get(320), 'supplementaries:tater_in_a_jar')
  types.clear()
  assert.equal(packBlockEntityTypes().size, TYPE_COUNT)
})

test('retains immutable typed tag updates; handles negative chunks, absent NBT and replacements', () => {
  const observer = createPackBlockEntityObserver()
  const original = tag({ Inventory: node('list', { type: 'compound', value: [{ id: node('string', 'minecraft:apple') }] }),
    Time: node('long', [0x7fffffff, -1]), Color: node('short', -123) })
  observer.observe('map_chunk', chunk(-3, -4, [entity(82, original), entity(1, undefined, 5)]))
  original.value.Inventory.value.value[0].id.value = 'changed'
  const saved = observer.get(-42, -55, -50)
  assert.equal(saved.type, 'waystones:waystone')
  assert.equal(saved.source, 'map_chunk')
  assert.equal(saved.tag.value.Inventory.value.value[0].id.value, 'minecraft:apple')
  assert.deepEqual(saved.tag.value.Time.value, [0x7fffffff, -1])
  assert.equal(observer.get(-43, -55, -50).tag, null)
  assert.throws(() => { saved.tag.value.Color.value = 99 }, TypeError)
  observer.observe('tile_entity_data', tile(83, tag({ Updated: node('int', 42) }), -42, -55, -50))
  assert.equal(observer.get(-42, -55, -50).type, 'waystones:sharestone')
  assert.equal(observer.get(-42, -55, -50).tag.value.Inventory, undefined)
  assert.equal(observer.get(-42, -55, -50).tag.value.Updated.value, 42)
  observer.observe('map_chunk', chunk(-3, -4, []))
  assert.equal(observer.get(-42, -55, -50), undefined)
  assert.equal(observer.stats().chunks, 0)
})

test('rejects unmapped IDs, malformed tags and over-limit state without mutating valid snapshots', () => {
  const observer = createPackBlockEntityObserver()
  observer.observe('map_chunk', chunk(0, 0, [entity(1, empty)]))
  assert.throws(() => observer.observe('map_chunk', chunk(0, 0, [entity(1, empty), entity(82, empty)])), /Duplicate/)
  assert.throws(() => observer.observe('map_chunk', chunk(0, 0, [entity(321, empty)])), /Unknown block entity type ID/)
  assert.throws(() => observer.observe('tile_entity_data', tile(82, tag({ bad: node('end', null) }), 6, -55, 14)), /Unknown .*NBT/)
  assert.throws(() => observer.observe('tile_entity_data', tile(82, tag({ huge: node('string', 'x'.repeat(65535)) }), 6, -55, 14)), /byte limit/)
  assert.throws(() => observer.observe('map_chunk', chunk(0, 0, Array(LIMITS.chunkEntries + 1))), /chunk count/)
  let fields = {}
  for (let i = 0; i < LIMITS.tagDepth + 2; i++) fields = { inner: node('compound', fields) }
  assert.throws(() => observer.observe('tile_entity_data', tile(82, tag(fields), 6, -55, 14)), /nesting/)
  assert.equal(observer.get(6, -55, 14).type, 'minecraft:chest')
  assert.equal(observer.observe('custom_payload', {}), false)
  assert.equal(observer.stats().entries, 1)
})

test('observation cache evicts old chunks and clears on unload or respawn', () => {
  const observer = createPackBlockEntityObserver()
  for (let x = 0; x < LIMITS.retainedChunks + 5; x++) {
    observer.observe('map_chunk', chunk(x, 0, [entity(1, empty)]))
  }
  assert.equal(observer.stats().chunks, LIMITS.retainedChunks)
  assert.equal(observer.get(6, -55, 14), undefined)
  assert.equal(observer.get(16 * 5 + 6, -55, 14).type, 'minecraft:chest')
  observer.observe('unload_chunk', { chunkX: 5, chunkZ: 0 })
  assert.equal(observer.get(16 * 5 + 6, -55, 14), undefined)
  observer.observe('respawn', {})
  assert.deepEqual(observer.stats(), { chunks: 0, entries: 0, estimatedBytes: 0 })
})

test('Minecraft 1.20.1 compiled wire schema uses the audited IDs and observer fields', () => {
  const { wire, client } = protocol()
  const samples = {
    tile_entity_data: tile(82, tag({ Label: node('string', 'Example') }), -36, -50, 45),
    map_chunk: {
      ...chunk(-3, 2, [entity(82, empty)]),
      heightmaps: empty, chunkData: Buffer.alloc(0),
      skyLightMask: [], blockLightMask: [], emptySkyLightMask: [], emptyBlockLightMask: [], skyLight: [], blockLight: []
    },
    unload_chunk: { chunkX: -3, chunkZ: 2 }
  }
  const observer = createPackBlockEntityObserver()
  for (const [name, params] of Object.entries(samples)) {
    const buffer = wire.createPacketBuffer({ name, params })
    assert.equal(buffer[0], PACKET_IDS[name])
    const parsed = client.parsePacketBuffer(buffer)
    assert.equal(parsed.metadata.size, buffer.length)
    assert.equal(parsed.data.name, name)
    observer.observe(name, parsed.data.params)
    if (name === 'tile_entity_data') assert.equal(observer.get(-36, -50, 45).tag.value.Label.value, 'Example')
    if (name === 'map_chunk') assert.equal(observer.get(-42, -55, 46).type, 'waystones:waystone')
  }
  assert.equal(observer.stats().chunks, 0)
})

const fixture = process.env.OMNI_BLOCK_ENTITY_REGISTRY_TSV
test('all 321 resource keys and IDs equal the full exact local Forge registry export', { skip: !fixture }, () => {
  const bytes = readFileSync(fixture)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), '4f631757a4364302c76acae83fcc777359d78a306a9be215c65553d680c8c099')
  const rows = bytes.toString('utf8').trimEnd().split('\n').map(r => r.split('\t'))
  const expected = new Map(rows.filter(([registry]) => registry === 'minecraft:block_entity_type').map(([, id, type]) => [Number(id), type]))
  assert.deepEqual(packBlockEntityTypes(), expected)
})

test('original Java encoders produce an authentic Waystone chunk and both update tag forms', () => {
  const { client } = protocol()
  const supplied = process.env.OMNI_BLOCK_ENTITY_JAVA_GOLDEN
  const bytes = readFileSync(supplied || join(__dirname, 'pack-block-entities-golden.txt'))
  if (!supplied) {
    assert.equal(createHash('sha256').update(bytes).digest('hex'), 'efb49c8caea66885999f5d62c079458b7ebdb59c6cc4e2e5fc2f18d8d4f282cf')
  }
  // This isolated registry contains only vanilla, Balm and Waystones. Its
  // Waystone runtime ID differs from 82 in the exact full pack TSV.
  const observer = createPackBlockEntityObserver({ types: new Map([[1, 'minecraft:chest'], [41, 'waystones:waystone']]) })
  const rows = bytes.toString('utf8').trimEnd().split('\n').map(line => line.split(' '))
  assert.deepEqual(rows.map(r => r[1]), ['waystone_update', 'chest_empty_update', 'chunk'])
  const samples = new Map()
  for (const [prefix, label, gzip] of rows) {
    assert.equal(prefix, 'OMNI_BLOCK_ENTITY')
    const buffer = gunzipSync(Buffer.from(gzip, 'base64'), { maxOutputLength: 20000 })
    const packet = client.parsePacketBuffer(buffer)
    assert.equal(packet.metadata.size, buffer.length)
    assert.equal(buffer[0], PACKET_IDS[packet.data.name])
    samples.set(label, packet.data)
  }

  observer.observe('map_chunk', samples.get('chunk').params)
  const waystone = observer.get(-20, -53, 38)
  assert.equal(waystone.type, 'waystones:waystone')
  assert.equal(waystone.source, 'map_chunk')
  const details = waystone.tag.value.Waystone.value
  assert.equal(details.Type.value, 'waystones:waystone')
  assert.equal(details.World.value, 'minecraft:overworld')
  assert.equal(details.BlockPos.value.X.value, -20)
  assert.equal(details.WaystoneUid.value.length, 4)
  assert.equal(observer.get(-19, -53, 39).tag, null)

  observer.observe('tile_entity_data', samples.get('waystone_update').params)
  assert.deepEqual(observer.get(-20, -53, 38).tag.value.Negative, node('long', [-1, -42]))
  assert.equal(observer.get(-20, -53, 38).tag.value.Fixture.value, 'Local Forge block entity')
  observer.observe('tile_entity_data', samples.get('chest_empty_update').params)
  assert.equal(observer.get(-19, -53, 39).source, 'tile_entity_data')
  assert.equal(observer.get(-19, -53, 39).tag, null)
})
