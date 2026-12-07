'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer } = require('./codecs')
const { loadPw2BlockNameAtlas } = require('./addons/pw2-block-name-atlas')
const {
  PW2_BLOCK_CATALOG_COUNT: COUNT,
  PW2_BLOCK_CATALOG_STATE_COUNT: STATE_COUNT,
  PW2_BLOCK_CATALOG_REGISTRY: REGISTRY,
  PW2_BLOCK_CATALOG_AUTHORITY_MAX: AUTH_MAX,
  PW2_BLOCK_CATALOG_STATE_MAP_MAX: STATE_MAX,
  PW2_BLOCK_CATALOG_SAMPLES_MAX: MANIFEST_MAX,
  PW2_BLOCK_CATALOG_BODY_MAX: BODY_MAX,
  PW2_BLOCK_CATALOG_SAMPLE_FILES: FILES,
  makePw2BlockCatalogWitness: witness,
  isPw2BlockCatalogWitness: isWitness
} = require('./pw2-block-catalog')

const SOURCE = process.env.OMNI_PW2_BLOCK_CATALOG_DIR
const ALIAS = 'farmersdelight:basket'; const BASKET = 'farmersdelight:bamboo_basket'
const SYNTHETIC = [
  ['minecraft:oak_stairs', 2885],
  ['create:item_vault', 848308],
  ['create:item_vault', 848309],
  [BASKET, 733016]
]
const RUN_SHA = '5414cf0fdda5132a06be8fa04910560514ead28a6c83229ce4574b12775f4df3'
const POSITION = Buffer.from('fffffb8000015040', 'hex')
const atlas = loadPw2BlockNameAtlas()
const names = [...atlas.values()].map(row => row.name)
const lengths = new Map()
let first = 0
for (const name of names) {
  let lo = first + 1; let hi = atlas.size
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (atlas.get(mid).name === name) lo = mid + 1
    else hi = mid
  }
  lengths.set(name, lo - first)
  first = lo
}
const stateMapFrom = (rows, hash = createHash('sha256').update(rows.join('\n') + '\n', 'ascii').digest('hex')) =>
  Buffer.from('stateCount\trunCount\torderedNameRunSha256\n' +
    STATE_COUNT + '\t' + COUNT + '\t' + hash + '\n' + rows.join('\n') + '\n')
function layout (orderedNames) {
  const starts = new Map()
  let start = 0
  const rows = orderedNames.map(name => {
    const line = start + '\t' + name
    starts.set(name, start)
    start += lengths.get(name)
    return line
  })
  return { orderedNames, starts, rows }
}
const baseline = layout(names)
const sourceStateMap = stateMapFrom(baseline.rows)
const makeAuthority = entries => Buffer.from([...entries].map(([k, id]) => id + '\t' + k + '\n').join(''))

function evidence (change = (i, b) => b, order = baseline) {
  const entries = new Map(order.orderedNames.map((name, id) => [name, id]))
  const snapshot = { entries, aliases: new Map([[ALIAS, BASKET]]), overrides: new Map(), blocked: [] }
  const bodies = {}
  const lines = ['file\tblockName\tblockId\tstateId\tx\ty\tz\tbodyBytes']
  for (const [i, [name, oldStateId]] of SYNTHETIC.entries()) {
    const stateId = order.starts.get(name) + oldStateId - baseline.starts.get(name)
    const file = FILES[i]
    const [body, used = stateId] = change(i, [Buffer.concat([POSITION, integer(stateId)]), stateId])
    bodies[file] = body
    lines.push([file, name, entries.get(name), used, -18, 64, 21, body.length].join('\t'))
  }
  return { snapshot, authority: makeAuthority(entries), stateMap: stateMapFrom(order.rows),
    manifest: Buffer.from(lines.join('\n') + '\n'), bodies }
}
const prove = e => witness(e.snapshot, e.authority, e.stateMap, e.manifest, e.bodies)

test('detached block catalog exactly binds canonical IDs, legacy alias and named state runs', () => {
  const e = evidence()
  const view = prove(e)
  assert.ok(Object.isFrozen(view) && isWitness(view) && !isWitness({ ...view }))
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, COUNT)
  assert.equal(view.stateCount, STATE_COUNT)
  assert.equal(view.stateNameRunSha256, RUN_SHA)
  assert.equal(view.behaviorApplied, false)
  assert.equal(view.getByName(ALIAS), undefined)
  assert.deepEqual(view.getById(0), { id: 0, name: 'minecraft:air' })
  assert.deepEqual(view.resolveName(ALIAS), view.getByName(BASKET))
  assert.deepEqual(view.getById(view.alias.canonicalId), view.getByName(BASKET))
  assert.equal(view.getById(String(view.alias.canonicalId)), undefined)
  assert.equal(view.getBlockByStateId(-1), undefined)
  assert.equal(view.getBlockByStateId(STATE_COUNT), undefined)
  assert.equal(view.getBlockByStateId(String(0)), undefined)
  assert.ok(Object.isFrozen(view.observations))
  for (const [i, [name, stateId]] of SYNTHETIC.entries()) {
    const obs = view.observations[i]
    assert.equal(obs.file, FILES[i])
    assert.equal(obs.stateId, stateId)
    assert.equal(obs.type.name, name)
    assert.notEqual(obs.stateId, obs.type.id)
    assert.deepEqual(obs.type, view.getBlockByStateId(stateId))
    assert.deepEqual(obs.position, { x: -18, y: 64, z: 21 })
    assert.ok(Object.isFrozen(obs) && Object.isFrozen(obs.position) && Object.isFrozen(obs.type))
  }
  e.snapshot.entries.clear(); e.authority.fill(0); e.stateMap.fill(0); e.manifest.fill(0); e.bodies[FILES[0]].fill(0)
  assert.equal(view.getByName('create:item_vault').name, 'create:item_vault')
})

test('authority, pinned atlas metadata, and the stock alias all fail closed independently', () => {
  const e = evidence()
  for (const authority of [
    Buffer.alloc(AUTH_MAX + 1),
    e.authority.subarray(0, -1),
    Buffer.from(e.authority.toString().replace('0\tminecraft:air', '00\tminecraft:air')),
    Buffer.from(e.authority.toString().replace('minecraft:oak_stairs\n', 'minecraft:spruce_stairs\n'))
  ]) assert.throws(() => prove({ ...e, authority }), /PW2 block catalog/)
  const impostor = new Map([...e.snapshot.entries].map(([n, id]) => [n === 'minecraft:oak_stairs' ? 'testmod:made_up' : n, id]))
  assert.throws(() => prove({ ...e, authority: makeAuthority(impostor), snapshot: { ...e.snapshot, entries: impostor } }),
    /name-set fingerprint/)
  for (const patch of [
    { aliases: new Map() },
    { aliases: new Map([[ALIAS, 'minecraft:stone']]) },
    { overrides: new Map([[BASKET, 'farmersdelight']]) },
    { blocked: [1] }
  ]) assert.throws(() => prove({ ...e, snapshot: { ...e.snapshot, ...patch } }), /PW2/)
  for (const stateMap of [
    Buffer.alloc(STATE_MAX + 1),
    sourceStateMap.subarray(0, sourceStateMap.indexOf('\n', sourceStateMap.indexOf('\n') + 1) + 1),
    sourceStateMap.subarray(0, -1),
    Buffer.from(sourceStateMap.toString().replace(RUN_SHA, 'a'.repeat(64))),
    Buffer.from(sourceStateMap.toString().replace(String(STATE_COUNT), String(STATE_COUNT - 1)))
  ]) assert.throws(() => prove({ ...e, stateMap }), /native state/)
})

test('direct mapper starts follow the same boot after Forge registration order changes', () => {
  const reordered = [...names]
  const first = reordered.indexOf('minecraft:diamond_block')
  const second = reordered.indexOf('minecraft:oak_stairs')
  reordered[first] = names[second]
  reordered[second] = names[first]
  const order = layout(reordered)
  const original = evidence()
  const next = evidence(undefined, order)
  const view = prove(next)
  const newStairs = view.observations[0].stateId
  assert.notEqual(view.stateNameRunSha256, RUN_SHA)
  assert.equal(newStairs, order.starts.get('minecraft:oak_stairs'))
  assert.notEqual(newStairs, SYNTHETIC[0][1])
  assert.equal(view.getBlockByStateId(newStairs).name, 'minecraft:oak_stairs')
  assert.notEqual(view.getBlockByStateId(SYNTHETIC[0][1]).name, 'minecraft:oak_stairs')
  assert.equal(view.getBlockByStateId(newStairs + lengths.get('minecraft:oak_stairs') - 1).name, 'minecraft:oak_stairs')
  assert.notEqual(view.getBlockByStateId(newStairs + lengths.get('minecraft:oak_stairs')).name, 'minecraft:oak_stairs')
  for (const [e, borrowed] of [[original, next], [next, original]]) {
    assert.throws(() => prove({ ...e, stateMap: borrowed.stateMap }), /native state run order/)
    assert.throws(() => prove({ ...e, manifest: borrowed.manifest, bodies: borrowed.bodies }), /state\/block identity/)
  }
})

test('recomputed hashes do not excuse wrong run boundaries, lengths, or duplicate names', () => {
  const e = evidence()
  const bad = mutate => {
    const rows = [...baseline.rows]
    mutate(rows)
    return stateMapFrom(rows)
  }
  for (const stateMap of [
    bad(rows => { rows[0] = '1\tminecraft:air' }),
    bad(rows => { rows[1] = '2\t' + names[1] }),
    bad(rows => { rows[1] = '01\t' + names[1] }),
    bad(rows => { rows[1] = '0\t' + names[1] }),
    bad(rows => { rows[1] = '1\tminecraft:air' }),
    bad(rows => { rows[rows.length - 1] = STATE_COUNT + '\t' + names[names.length - 1] }),
    bad(rows => { rows.pop() })
  ]) assert.throws(() => prove({ ...e, stateMap }), /native state run/)
})

test('block update specimens reject state/block conflation, variant substitution, bad position and malformed writes', () => {
  const e = evidence()
  const reject = (idx, mutate, pattern) =>
    assert.throws(() => prove(evidence((i, x) => i === idx ? mutate(x) : x)), pattern)
  reject(0, ([b, state]) => [Buffer.concat([b, Buffer.of(0)]), state], /trailing/)
  reject(0, ([b, state]) => [b.subarray(0, -1), state], /end of packet/)
  reject(0, () => [Buffer.alloc(BODY_MAX + 1), 2885], /size/)
  reject(0, ([b, state]) => [Buffer.concat([Buffer.alloc(8), b.subarray(8)]), state], /wire semantics/)
  reject(0, () => [Buffer.concat([POSITION, integer(0)]), 0], /state\/block identity/)
  reject(0, () => [Buffer.concat([POSITION, integer(STATE_COUNT)]), STATE_COUNT], /state ID/)
  reject(2, () => [Buffer.concat([POSITION, integer(848308)]), 848308], /variant ordinal/)
  const manifest = Buffer.from(e.manifest.toString().replace('\t' + e.snapshot.entries.get(BASKET) + '\t733016',
    '\t733016\t733016'))
  assert.throws(() => prove({ ...e, manifest }), /block ID/)
  assert.throws(() => prove({ ...e, manifest: Buffer.alloc(MANIFEST_MAX + 1) }), /samples size/)
  assert.throws(() => prove({ ...e, bodies: { ...e.bodies, unrelated: Buffer.of(0) } }), /specimen set/)
})

test('same-boot Forge block identity table, original state mapper and four native BlockUpdate packets', { skip: !SOURCE }, () => {
  const read = (file, max) => {
    const path = join(SOURCE, file)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, file)
    const body = readFileSync(path)
    assert.equal(body.length, stat.size)
    return body
  }
  const { readSnapshot } = require('./fml3')
  const r = new Reader(read('forge-registry-22.bin', AUTH_MAX))
  assert.equal(r.count(255), 3)
  assert.equal(r.resource(), REGISTRY)
  assert.equal(r.bool(), true)
  const snapshot = readSnapshot(r)
  r.finish()
  const stateMap = read('block-catalog-state-map.tsv', STATE_MAX)
  const got = witness(snapshot, read('block-catalog-authority.tsv', AUTH_MAX),
    stateMap, read('block-catalog-samples.tsv', MANIFEST_MAX),
    Object.fromEntries(FILES.map(file => [file, read(file, BODY_MAX)])))
  assert.equal(got.count, COUNT)
  assert.equal(got.stateCount, STATE_COUNT)
  assert.deepEqual(got.observations.map(row => row.type.name), SYNTHETIC.map(([name]) => name))
  const [start] = stateMap.toString('ascii').split('\n').find(row => row.endsWith('\tcreate:item_vault')).split('\t')
  assert.deepEqual(got.observations.slice(1, 3).map(row => row.stateId), [Number(start), Number(start) + 1])
  assert.equal(got.resolveName(ALIAS).name, BASKET)
})
