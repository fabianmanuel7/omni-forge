'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer } = require('./codecs')
const {
  BLOCK_ENTITY_TYPE, BLOCK_ENTITY_TYPE_COUNT, makePw2BlockEntityInstaller,
  decodePw2BlockEntitySpecimen: decode, encodePw2BlockEntitySpecimen: encode,
  verifyPw2NativeBlockEntities: verify
} = require('./pw2-block-entity-data')

const CHEST = 'minecraft:chest'
const VAULT = 'create:item_vault'
const NAMES = {
  'block-entity-chest-data': [CHEST, 'data'],
  'block-entity-chest-chunk': [CHEST, 'chunk'],
  'block-entity-vault-data': [VAULT, 'data'],
  'block-entity-vault-chunk': [VAULT, 'chunk']
}
const HEADER = 'specimen\tshape\tname\tx\ty\tz\tsize\tlength\tbyteLength\tsha256\n'
const entries = new Map([[CHEST, 4], [VAULT, 1720], ...Array.from({ length: BLOCK_ENTITY_TYPE_COUNT - 2 },
  (_, i) => ['test:block_' + i, 1000 + i])])
const snapshot = (items = entries) => ({ entries: new Map(items), aliases: new Map(), overrides: new Map(), blocked: [] })
const table = (items = entries) => Buffer.from('registryId\tname\tbuiltInId\n' + [...items]
  .map(([name, id]) => [id, name, id].join('\t') + '\n').join(''))
const tagField = (type, key, bytes) => Buffer.concat([Buffer.of(type, 0, key.length), Buffer.from(key), Buffer.from(bytes)])
const size = tagField(3, 'Size', [0, 0, 0, 1])
const length = tagField(3, 'Length', [0, 0, 0, 1])
const emptyForgeCaps = tagField(10, 'ForgeCaps', [0])
const tag = (...fields) => Buffer.concat([Buffer.of(10, 0, 0), ...fields, Buffer.of(0)])
// BlockPos(-19, -7, 42) and the one corresponding isolated chunk row.
const dataPos = Buffer.from('fffffb400002aff9', 'hex')
const chunkPos = Buffer.of(0xda, 0xff, 0xf9)
const chunk = Object.freeze({ x: -2, z: 2 })
const specimen = (name, shape, nbt, ids = entries) =>
  Buffer.concat([shape === 'data' ? dataPos : chunkPos, integer(ids.get(name)), nbt])
const samples = Object.fromEntries(Object.entries(NAMES).map(([label, [name, shape]]) =>
  [label, specimen(name, shape, name === CHEST ? Buffer.of(0) : tag(length, emptyForgeCaps, size))]))

function manifest (bodies, change = () => {}) {
  return Buffer.from(HEADER + Object.entries(NAMES).map(([label, [name, shape]]) => {
    const body = bodies[label]
    const size = name === CHEST ? '-' : 1
    const row = [label, shape, name, -19, -7, 42, size, size, body.length, createHash('sha256').update(body).digest('hex')]
    change(label, row)
    return row.join('\t') + '\n'
  }).join(''))
}

test('strict complete authority, no remaps, immutable stock identities with dynamic sparse IDs', () => {
  const install = makePw2BlockEntityInstaller(table())
  const input = snapshot()
  const view = install(input)
  assert.equal(view.count, BLOCK_ENTITY_TYPE_COUNT)
  assert.equal(view.registry, BLOCK_ENTITY_TYPE)
  assert.equal(view.getById(1720), view.getByName(VAULT))
  assert.deepEqual(view.getByName(VAULT), { id: 1720, name: VAULT })
  assert.ok(Object.isFrozen(view) && Object.isFrozen(view.getByName(VAULT)))
  assert.equal(view.getById(9), undefined)
  input.entries.clear()
  assert.deepEqual(view.getById(4), { id: 4, name: CHEST })
  const moved = new Map(entries).set(VAULT, 777)
  assert.throws(() => install(snapshot(moved)), /same-boot authority/)
  assert.equal(makePw2BlockEntityInstaller(table(moved))(snapshot(moved)).getByName(VAULT).id, 777)
  for (const wrong of [
    { ...snapshot(), aliases: new Map([['test:alias', CHEST]]) },
    { ...snapshot(), overrides: new Map([[CHEST, 'test']]) },
    { ...snapshot(), blocked: [4] },
    { ...snapshot(), entries: new Map([...entries].slice(1)) }
  ]) assert.throws(() => install(wrong), /snapshot or remappings/)
  for (const wrong of [
    table(new Map(entries).set(VAULT, 4)),
    Buffer.from(table().toString().replace('1720\tcreate:item_vault\t1720', '1720\tcreate:item_vault\t1721')),
    Buffer.from(table().toString().replace('1720\tcreate:item_vault\t1720', '01720\tcreate:item_vault\t1720')),
    Buffer.from(table().toString().replace('1720\tcreate:item_vault\t1720', '1720\tinvalid\t1720')),
    Buffer.from(table().toString().replace(VAULT, CHEST)),
    Buffer.from(table().toString().replace(VAULT, 'test:instead')),
    table(new Map([...entries].slice(1))),
    Buffer.alloc(150000)
  ]) assert.throws(() => makePw2BlockEntityInstaller(wrong), /block entity/)
})

test('detached data and isolated chunk entries round-trip exact signed positions, type IDs and primitive tag order', () => {
  const install = makePw2BlockEntityInstaller(table())
  const view = install(snapshot())
  const evidence = verify(manifest(samples), samples, view)
  assert.ok(Object.isFrozen(evidence))
  for (const [index, label] of Object.keys(NAMES).entries()) {
    const row = evidence[index]
    const [name, shape] = NAMES[label]
    assert.deepEqual([row.x, row.y, row.z], [-19, -7, 42])
    assert.equal(row.type, view.getByName(name))
    assert.deepEqual(row.tag, name === CHEST ? null : { size: 1, length: 1 })
    assert.deepEqual(row.position, shape === 'chunk' ? { localX: 13, localZ: 10 } : undefined)
    assert.ok(Object.isFrozen(row) && (row.tag === null || Object.isFrozen(row.tag)))
    assert.deepEqual(encode(row, view), samples[label])
    assert.throws(() => encode({ ...row }, view), /Unbound/)
    assert.throws(() => encode(row, install(snapshot())), /Unbound/)
  }
})

test('rejects wrong IDs, tampering with native observation, truncation and NBT beyond the observed shapes', () => {
  const view = makePw2BlockEntityInstaller(table())(snapshot())
  for (const wrong of [
    tag(size, emptyForgeCaps),
    tag(length, length, size),
    tag(size, length),
    tag(size, emptyForgeCaps, emptyForgeCaps, length),
    tag(size, tagField(10, 'ForgeCaps', [1, 0, 1, 88, 1, 0]), length),
    tag(size, tagField(1, 'ForgeCaps', [0]), length),
    tag(size, length, emptyForgeCaps, tagField(10, 'Inventory', [0])),
    tag(size, length, emptyForgeCaps, tagField(1, 'Uninitialized', [1])),
    tag(size, emptyForgeCaps, tagField(3, 'Length', [0, 0, 0, 0])),
    Buffer.of(0),
    Buffer.concat([tag(size, emptyForgeCaps, length), Buffer.of(0)])
  ]) assert.throws(() => decode(specimen(VAULT, 'data', wrong), 'data', view))
  assert.throws(() => decode(specimen(CHEST, 'data', tag()), 'data', view), /Unexpected NBT/)
  assert.throws(() => decode(specimen(CHEST, 'data', Buffer.of(0), new Map([[CHEST, 1000]])), 'data', view), /Unsupported/)
  assert.throws(() => decode(specimen(CHEST, 'data', Buffer.of(0), new Map([[CHEST, 2]])), 'data', view), /Unsupported/)
  assert.throws(() => decode(Buffer.concat([dataPos, Buffer.of(0x84, 0, 0)]), 'data', view), /VarInt/)
  assert.throws(() => decode(samples['block-entity-chest-data'], 'data', { ...view }), /installed/)
  assert.throws(() => decode(samples['block-entity-chest-data'], 'data', view, chunk), /Unexpected chunk context/)
  assert.throws(() => decode(samples['block-entity-chest-data'], 'full-chunk', view, chunk), /Unsupported/)
  assert.throws(() => decode(samples['block-entity-chest-chunk'], 'chunk', view), /range/)
  assert.throws(() => decode(samples['block-entity-chest-chunk'], 'chunk', view, { x: -0x200001, z: 2 }), /range/)
  assert.throws(() => decode(Buffer.alloc(257), 'data', view), /size/)
  for (const [label, [name, shape]] of Object.entries(NAMES)) {
    const body = samples[label]
    for (let len = 0; len < body.length; len++) assert.throws(() => decode(body.subarray(0, len), shape, view, shape === 'chunk' ? chunk : undefined))
    const key = 'block-entity-' + (name === CHEST ? 'vault' : 'chest') + '-' + shape
    const corrupted = { ...samples, [label]: samples[key] }
    assert.throws(() => verify(manifest(samples), corrupted, view), /digest mismatch/)
    assert.throws(() => verify(manifest(corrupted), corrupted, view), /native observation/)
  }
  assert.throws(() => verify(manifest(samples, (_, row) => { row[3] = -18 }), samples, view), /native observation/)
  assert.throws(() => verify(manifest(samples, (_, row) => { if (row[0] === 'block-entity-vault-data') row[6] = 2 }), samples, view), /native observation/)
  assert.throws(() => verify(manifest(samples, (_, row) => { row[0] = '../../bad' }), samples, view), /manifest row/)
  const separated = { ...samples, 'block-entity-vault-chunk': Buffer.from(samples['block-entity-vault-chunk']) }
  separated['block-entity-vault-chunk'][0] = 0xea
  const separatedManifest = manifest(separated, (label, row) => { if (label === 'block-entity-vault-chunk') row[3] = -18 })
  assert.throws(() => verify(separatedManifest, separated, view), /disagree/)
  const stale = new Map(entries).set(VAULT, 777)
  assert.throws(() => verify(manifest(samples), samples, makePw2BlockEntityInstaller(table(stale))(snapshot(stale))), /Unsupported/)
})

const nativeDir = process.env.OMNI_PW2_BLOCK_ENTITY_DIR
test('same-boot original 667-type Forge frame and native vanilla/Create block entity writers', { skip: !nativeDir }, () => {
  const { readSnapshot } = require('./fml3')
  const boundedRead = (name, max) => {
    const file = join(nativeDir, name)
    const stat = statSync(file)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, name)
    const value = readFileSync(file)
    assert.equal(value.length, stat.size)
    return value
  }
  let captured
  for (let i = 1; i <= 28; i++) {
    const reader = new Reader(boundedRead('forge-registry-' + i + '.bin', 1048576))
    assert.equal(reader.count(255), 3)
    if (reader.resource() !== BLOCK_ENTITY_TYPE) continue
    assert.equal(reader.bool(), true)
    captured = readSnapshot(reader)
    reader.finish()
    break
  }
  assert.ok(captured, 'original Forge block entity type frame')
  const view = makePw2BlockEntityInstaller(boundedRead('block-entity-type-authority.tsv', 131072))(captured)
  assert.equal(view.count, 667)
  const bodies = Object.fromEntries(Object.keys(NAMES).map(label => [label, boundedRead(label + '.bin', 256)]))
  const observed = verify(boundedRead('block-entity-writer-evidence.tsv', 8192), bodies, view)
  for (const row of observed) {
    assert.deepEqual([row.x, row.y, row.z], [-19, -7, 42])
    if (row.shape === 'chunk') assert.deepEqual(row.position, { localX: 13, localZ: 10 })
    assert.equal(row.type, view.getByName(row.type.name))
    if (row.type.name === CHEST) assert.equal(row.tag, null)
    else assert.deepEqual([row.tag.size, row.tag.length], [1, 1])
  }
})
