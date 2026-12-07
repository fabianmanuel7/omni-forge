'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { Reader, integer, str } = require('./codecs')
const { makePw2ItemInventoryInstaller } = require('./addons/pw2-item-inventory')
const {
  PW2_RECIPE_SERIALIZER_COUNT: COUNT,
  PW2_RECIPE_SERIALIZER_REGISTRY: REGISTRY,
  PW2_RECIPE_AUTHORITY_MAX: AUTH_MAX,
  PW2_RECIPE_SAMPLES_MAX: SAMPLE_MAX,
  PW2_RECIPE_BODY_MAX: BODY_MAX,
  PW2_RECIPE_SAMPLE_FILES: FILES,
  makePw2RecipeSerializerWitness: witness,
  isPw2RecipeSerializerWitness: isWitness
} = require('./pw2-recipe-serializer')

const SYNTHETIC = [
  ['minecraft:crafting_special_repairitem', 'minecraft:repair_item', 'misc'],
  ['minecraft:crafting_special_bookcloning', 'minecraft:book_cloning', 'misc'],
  ['sophisticatedbackpacks:backpack_dye', 'sophisticatedbackpacks:backpack_dye', 'misc'],
  ['minecraft:stonecutting', 'minecraft:stone_slab_from_stone_stonecutting', '-']
]
const STONE = 'minecraft:stone'; const SLAB = 'minecraft:stone_slab'
const source = process.env.OMNI_PW2_RECIPE_SERIALIZER_DIR ?? process.env.OMNI_PW2_AERS_SESSION_DIR
const clean = entries => ({ entries, aliases: new Map(), overrides: new Map(), blocked: [] })
const authority = entries => Buffer.from([...entries].map(([key, id]) => id + '\t' + key + '\n').join(''))

function items (stone = 1002, slab = 5041) {
  const canonical = 'farmersdelight:bamboo_basket'
  const shell = 'minecraft:shulker_shell'
  const entries = new Map([['minecraft:air', 0], [STONE, stone], [SLAB, slab], [canonical, 0x7ffffffe], [shell, 250]])
  for (let i = entries.size; i < 17064; i++) entries.set('testmod:item_' + i, 100000 + i)
  return makePw2ItemInventoryInstaller(Buffer.from('name\tid\n' +
    [...entries].map(([key, id]) => key + '\t' + id + '\n').join('')))({
    entries, aliases: new Map([['farmersdelight:basket', canonical]]),
    overrides: new Map([[shell, 'supplementaries']]), blocked: []
  })
}
const itemView = items()
const slot = (id, count) => Buffer.concat([Buffer.of(1), integer(id), Buffer.of(count, 0)])
const stonecutting = () => Buffer.concat([str(''), integer(1), slot(1002, 1), slot(5041, 2)])
function evidence (mutate = (i, body) => body) {
  const entries = new Map([
    ...SYNTHETIC.map(([key], i) => [key, i * 10]),
    ...Array.from({ length: COUNT - SYNTHETIC.length }, (_, i) => ['testmod:s_' + i, i + 4000])
  ])
  const bodies = {}
  const lines = ['file\tserializer\trecipe\tcategory\tbodyBytes']
  for (const [i, [key, recipe, category]] of SYNTHETIC.entries()) {
    const file = FILES[i]
    bodies[file] = mutate(i, Buffer.concat([integer(1), str(key), str(recipe), category === '-' ? stonecutting() : integer(3)]))
    lines.push([file, key, recipe, category, bodies[file].length].join('\t'))
  }
  return { snapshot: clean(entries), tsv: authority(entries), manifest: Buffer.from(lines.join('\n') + '\n'), bodies }
}
const install = (e, view = itemView) => witness(e.snapshot, e.tsv, e.manifest, e.bodies, view)

test('detached recipe witness immutable and restricted to four stock packet specimens', () => {
  const e = evidence()
  const view = install(e)
  assert.ok(isWitness(view) && !isWitness({ ...view }) && Object.isFrozen(view))
  assert.equal(view.registry, REGISTRY)
  assert.equal(view.count, COUNT)
  assert.equal(view.behaviorApplied, false)
  assert.ok(Object.isFrozen(view.observations) && view.observations.every(Object.isFrozen))
  for (const [i, [serializer, key, category]] of SYNTHETIC.entries()) {
    const observed = view.observations[i]
    assert.equal(observed.type, view.getByName(serializer))
    assert.equal(observed.type, view.getById(i * 10))
    assert.equal(observed.recipe, key)
    assert.equal(observed.category, category === '-' ? null : category)
    assert.match(observed.sha256, /^[0-9a-f]{64}$/)
    assert.equal(observed.byteLength, e.bodies[FILES[i]].length)
  }
  assert.equal(view.getById('0'), undefined)
  assert.equal(view.getByName('minecraft:unknown'), undefined)
  const body = view.observations[3]
  e.snapshot.entries.clear(); e.tsv.fill(0); e.manifest.fill(0); e.bodies[FILES[3]].fill(0)
  assert.equal(body.group, '')
  assert.deepEqual(body.ingredient, { id: 1002, name: STONE, count: 1 })
  assert.deepEqual(body.result, { id: 5041, name: SLAB, count: 2 })
  assert.ok(Object.isFrozen(body.ingredient) && Object.isFrozen(body.result))
})

test('recipe witness rejects bad identity tables, remaps and inconsistent received snapshots', () => {
  const e = evidence()
  const invalidTables = [
    e.tsv.subarray(0, -1), Buffer.alloc(AUTH_MAX + 1),
    Buffer.from(e.tsv.toString().replace('0\tminecraft', '00\tminecraft')),
    Buffer.from(e.tsv.toString().replace('4000\t', '30\t')),
    Buffer.from(e.tsv.toString().replace('testmod:s_0', 'testmod:s_1')),
    Buffer.from(e.tsv.toString().replace('testmod:s_0', 'testmod:Upper')),
    Buffer.from(e.tsv.toString().replace(/\n/g, '\r\n'))
  ]
  for (const tsv of invalidTables) assert.throws(() => install({ ...e, tsv }), /PW2 recipe serializer/)
  for (const change of [
    { aliases: new Map([['testmod:old', SYNTHETIC[0][0]]]) },
    { overrides: new Map([[SYNTHETIC[0][0], 'testmod']]) },
    { blocked: [0] },
    { entries: new Map([...e.snapshot.entries].map(([n, id]) => [n, id + 1])) }
  ]) assert.throws(() => install({ ...e, snapshot: { ...e.snapshot, ...change } }), /PW2 recipe serializer/)
  assert.throws(() => install(e, { ...itemView }), /item view/)
  assert.throws(() => install(e, items(1020, 6041)), /stonecutting item identity/)
})

test('recipe packet evidence refuses malformed, wrong-category and unsupported bodies', () => {
  const e = evidence()
  const mutate = (index, change, pattern) => {
    assert.throws(() => install(evidence((i, b) => i === index ? change(b) : b)), pattern)
  }
  mutate(0, b => Buffer.concat([Buffer.of(0), b.subarray(1)]), /census/)
  mutate(0, b => Buffer.concat([Buffer.of(0x81, 0), b.subarray(1)]), /VarInt/)
  mutate(0, b => Buffer.concat([b.subarray(0, -1), Buffer.of(2)]), /category/)
  mutate(1, b => Buffer.concat([b, Buffer.of(0)]), /trailing/)
  mutate(2, b => Buffer.concat([integer(1), str(SYNTHETIC[1][0]), str(SYNTHETIC[1][1]), Buffer.of(3)]), /identity/)
  mutate(3, b => Buffer.concat([b.subarray(0, -1), Buffer.of(10)]), /share tag/)
  mutate(3, b => Buffer.concat([b.subarray(0, -2), Buffer.of(1, 0)]), /identity or count/)
  mutate(3, b => Buffer.concat([b.subarray(0, b.length - stonecutting().length), Buffer.of(1, 0), stonecutting().subarray(1)]), /VarInt/)
  mutate(3, b => b.subarray(0, -1), /Unexpected end/)
  mutate(3, b => Buffer.alloc(BODY_MAX + 1), /body size/)
  assert.throws(() => install({ ...e, manifest: Buffer.alloc(SAMPLE_MAX + 1) }), /samples size/)
  assert.throws(() => install({ ...e, manifest: Buffer.from(e.manifest.toString().replace('\tmisc\t', '\tredstone\t')) }), /specimen identity/)
  assert.throws(() => install({ ...e, manifest: Buffer.from(e.manifest.toString().replace(/\t\d+\n/, '\t100\n')) }), /size mismatch/)
  const missing = { ...e.bodies }; delete missing[FILES[0]]
  assert.throws(() => install({ ...e, bodies: missing }), /specimen set/)
})

test('same-boot native Forge/BuiltIn recipe identities and four actual RecipeManager specimens', { skip: !source }, () => {
  const { readSnapshot } = require('./fml3')
  const read = (file, max) => {
    const path = join(source, file)
    const stat = statSync(path)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max, file)
    const body = readFileSync(path)
    assert.equal(body.length, stat.size)
    return body
  }
  function original (ordinal, registry, max) {
    const r = new Reader(read('forge-registry-' + ordinal + '.bin', max))
    assert.equal(r.count(255), 3)
    assert.equal(r.resource(), registry)
    assert.equal(r.bool(), true)
    const snapshot = readSnapshot(r)
    r.finish()
    return snapshot
  }
  const itemStock = original(4, 'minecraft:item', 1024 * 1024)
  const i = makePw2ItemInventoryInstaller(read('item-authority.tsv', 2 * 1024 * 1024))(itemStock)
  const got = witness(original(16, REGISTRY, AUTH_MAX), read('recipe-serializer-authority.tsv', AUTH_MAX),
    read('recipe-serializer-samples.tsv', SAMPLE_MAX),
    Object.fromEntries(FILES.map(file => [file, read(file, BODY_MAX)])), i)
  assert.equal(got.count, COUNT)
  assert.deepEqual(got.observations.map(row => [row.type.name, row.recipe, row.category ?? '-']), SYNTHETIC)
  assert.deepEqual(got.observations.map(({ ingredient, result }) => [ingredient?.name, result?.name]).at(-1), [STONE, SLAB])
})
