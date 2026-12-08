'use strict'

const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const test = require('node:test')
const { str, integer, Reader } = require('../codecs')
const { CHANNEL, VERSION, createPw2LiveJeArchaeologyHandler, decodePw2JeArchaeology } = require('./pw2-jearchaeology')

const DAMAGE = Buffer.from('0a000003000644616d6167650000001100', 'hex')
const named = { a: 'minecraft:torchflower_seeds', b: 'minecraft:pitcher_pod', p: 'minecraft:diamond_pickaxe', s: 'minecraft:suspicious_sand' }
const ids = { a: 14650, b: 560, p: 823, s: 199 }
const view = (entries = Object.keys(ids).map(k => [ids[k], named[k]])) => {
  const rows = entries.map(([id, name]) => ({ id, name }))
  const byId = new Map(rows.map(row => [row.id, row]))
  const byName = new Map(rows.map(row => [row.name, row]))
  return Object.freeze({ registry: 'minecraft:item', getById: id => byId.get(id), getByName: name => byName.get(name) })
}
const items = view()
const stack = (id, count = 1, tag = Buffer.of(0), present = 1) => Buffer.concat([Buffer.of(present), integer(id), Buffer.of(count), tag])
const ingredient = (...stacks) => Buffer.concat([integer(stacks.length), ...stacks])
const i32 = value => { const b = Buffer.alloc(4); b.writeInt32BE(value); return b }
const recipe = (id, loot, chance = 1, block) => {
  const f = Buffer.alloc(8); f.writeDoubleBE(chance)
  return Buffer.concat([str(id), loot, f, block ?? Buffer.alloc(0)])
}
const frame = (id, ...recipes) => Buffer.concat([Buffer.of(id), i32(recipes.length), ...recipes])
const sniff = frame(1, recipe('jearchaeology:sniffing', ingredient(stack(ids.a), stack(ids.p, 1, DAMAGE))))
const sand = ingredient(stack(ids.s))
const brushes = frame(2,
  recipe('jearchaeology:trails', ingredient(stack(ids.b, 2)), 1, sand),
  recipe('jearchaeology:trails', ingredient(stack(ids.a)), 1, sand))

test('exact stock roster requires the version and contains precisely two explicitly clientbound indices', () => {
  const base = join(__dirname, '../../evidence/fixtures')
  const read = name => readFileSync(join(base, name), 'ascii').trimEnd().split('\n').map(line => line.split('\t'))
  const channels = read('pw2-native-channels.tsv')
  const packets = [0, 1, 2, 3].flatMap(i => read('pw2-native-packets-' + i + '.tsv'))
  assert.deepEqual(channels.filter(row => row[0] === CHANNEL), [[CHANNEL, VERSION, 'rejected', 'simple', '2']])
  assert.deepEqual(packets.filter(row => row[0] === CHANNEL).sort((a, b) => a[1] - b[1]),
    ['SnifferDataMessage', 'BrushingDataMessage'].map((klass, i) => [CHANNEL, String(i + 1), String(i + 1),
      'cy.jdkdigital.jearchaeology.network.packets.Messages$' + klass, 'PLAY_TO_CLIENT', 'true', 'true']))
})

test('reads both original formats, preserving duplicate recipes, item names, counts and immutable share tags', () => {
  assert.deepEqual([CHANNEL, VERSION], ['jearchaeology:jea', '1'])
  const a = decodePw2JeArchaeology(sniff, items)
  assert.equal(a.category, 'sniffing')
  assert.equal(a.stacks, 2)
  assert.deepEqual(a.recipes, [{
    recipeId: 'jearchaeology:sniffing',
    ingredients: [{ itemId: ids.a, name: named.a, count: 1, shareTagBase64: null },
      { itemId: ids.p, name: named.p, count: 1, shareTagBase64: DAMAGE.toString('base64') }],
    chance: 1,
    brushableBlocks: null
  }])
  const b = decodePw2JeArchaeology(brushes, items)
  assert.equal(b.category, 'brushing')
  assert.equal(b.stacks, 4)
  assert.deepEqual(b.recipes.map(r => r.recipeId), ['jearchaeology:trails', 'jearchaeology:trails'])
  assert.deepEqual(b.recipes.map(r => r.ingredients[0].count), [2, 1])
  assert.deepEqual(b.recipes.map(r => r.brushableBlocks[0].name), [named.s, named.s])
  for (const value of [a, a.recipes, a.recipes[0], a.recipes[0].ingredients, a.recipes[0].ingredients[0], b.recipes[0].brushableBlocks]) {
    assert.ok(Object.isFrozen(value))
  }
  const original = Buffer.from(sniff)
  const result = decodePw2JeArchaeology(original, items)
  original.fill(0)
  assert.equal(result.recipes[0].ingredients[1].shareTagBase64, DAMAGE.toString('base64'))
})

test('does not apply unbound, truncated, extra, invalid variant, item, tag or oversized content', () => {
  const name = 'jearchaeology:sniffing'
  const malformed = [
    '0050', [1, 0, 0, 0, 0], Buffer.alloc(512 * 1024 + 1), frame(0), frame(3),
    Buffer.concat([Buffer.of(1), i32(-1)]), Buffer.concat([Buffer.of(1), i32(513)]),
    Buffer.concat([sniff, Buffer.of(0)]), frame(2, recipe(name, ingredient())), frame(1, recipe('minecraft:wrong', ingredient())),
    frame(1, recipe(name, Buffer.from('ffffffff0f', 'hex'))),
    frame(1, recipe(name, Buffer.from('8000', 'hex'))), frame(1, recipe(name, integer(1025))),
    frame(1, recipe(name, Buffer.of(1, 0))), frame(1, recipe(name, ingredient(stack(30000)))),
    frame(1, recipe(name, ingredient(stack(ids.a, 0)))), frame(1, recipe(name, ingredient(stack(ids.a, 1, Buffer.of(0), 2)))),
    frame(1, recipe(name, ingredient(stack(ids.a, 1, Buffer.of(10, 0, 1, 120, 0))))),
    frame(1, recipe(name, ingredient(stack(ids.a, 1, Buffer.of(2))))),
    ...[-1, NaN, Infinity, 1.001].map(chance => frame(1, recipe(name, ingredient(), chance))),
    ...Array.from({ length: sniff.length }, (_, i) => sniff.subarray(0, i))
  ]
  for (const data of malformed) assert.throws(() => decodePw2JeArchaeology(data, items))
  for (const other of [null, {}, { ...items }, view([[ids.a, 'minecraft:air']]), view([[ids.a, named.a], [6, named.a]])]) {
    assert.throws(() => decodePw2JeArchaeology(sniff, other), /item/)
  }
  const options = ingredient(...Array.from({ length: 1024 }, () => stack(ids.a)))
  const many = frame(1, ...Array.from({ length: 5 }, () => recipe(name, options)))
  assert.throws(() => decodePw2JeArchaeology(many, items), /stacks/)
})

test('one item authority, category-local atomic updates, no write, disconnect and clean reconnect', () => {
  const handler = createPw2LiveJeArchaeologyHandler()
  let authority
  const reports = []
  const report = (...args) => reports.push(args)
  const noWrite = Object.freeze({ write () { assert.fail('receive-only handler must not send') } })
  const bind = { getItemRegistry: () => authority }
  assert.throws(() => handler.play(sniff, noWrite, report), /binding/)
  handler.bind(bind)
  assert.throws(() => handler.bind(bind), /binding/)
  assert.throws(() => handler.play(frame(1), noWrite, report), /item registry/)
  authority = items
  assert.equal(handler.play(sniff, noWrite, report), undefined)
  const first = handler.snapshot()
  assert.equal(first.sniffing.length, 1)
  handler.play(brushes, noWrite, report)
  const complete = handler.snapshot()
  assert.equal(complete.brushing.length, 2)
  assert.strictEqual(complete.sniffing, first.sniffing)
  assert.throws(() => handler.play(brushes.subarray(0, -1), noWrite, report))
  assert.strictEqual(handler.snapshot(), complete)
  authority = view()
  assert.throws(() => handler.play(frame(2), noWrite, report), /changed/)
  authority = items
  handler.play(frame(2), noWrite, report)
  assert.equal(handler.snapshot().brushing.length, 0)
  assert.strictEqual(handler.snapshot().sniffing, first.sniffing)
  assert.deepEqual(reports, [
    ['pw2_jearchaeology_catalog', { category: 'sniffing', recipes: 1, stacks: 2 }],
    ['pw2_jearchaeology_catalog', { category: 'brushing', recipes: 2, stacks: 4 }],
    ['pw2_jearchaeology_catalog', { category: 'brushing', recipes: 0, stacks: 0 }]
  ])
  handler.disconnect()
  assert.deepEqual(handler.snapshot(), { sniffing: [], brushing: [] })
  assert.throws(() => handler.bind(bind), /binding/)
  assert.throws(() => handler.play(sniff), /binding/)
  const second = createPw2LiveJeArchaeologyHandler()
  second.bind(bind)
  assert.deepEqual(second.snapshot(), { sniffing: [], brushing: [] })
})

const fixture = process.env.OMNI_PW2_JEA_SAMPLE_DIR
test('cross-reads both original indexed packet round trips, current item registry and both actual stock catalogs',
  { skip: !fixture }, () => {
    const manifest = readFileSync(join(fixture, 'requirements.tsv'), 'ascii').trimEnd().split('\n').map(line => line.split('\t'))
    assert.deepEqual(manifest[0], ['kind', 'name', 'value', 'aux'])
    const registryFrames = manifest.filter(row => row[0] === 'registry-frame')
    assert.equal(registryFrames.length, 28)
    const itemFrame = readFileSync(join(fixture, 'forge-registry-4.bin'))
    assert.deepEqual(registryFrames[3], ['registry-frame', 'minecraft:item', String(itemFrame.length), '17064'])
    const r = new Reader(itemFrame)
    assert.equal(r.count(255), 3)
    assert.equal(r.resource(), 'minecraft:item')
    assert.equal(r.bool(), true)
    const { readSnapshot } = require('../fml3')
    const { installPw2LiveItems } = require('./pw2-item-inventory')
    const nativeRegistry = installPw2LiveItems(readSnapshot(r))
    assert.equal(nativeRegistry.count, 17064)

    const entries = new Map()
    const names = new Set()
    const frames = new Map()
    const raw = readFileSync(join(fixture, 'jearchaeology-native.txt'), 'ascii')
    assert.ok(raw.length > 0 && raw.length <= 2 * 1024 * 1024)
    for (const line of raw.trimEnd().split('\n')) {
      const [prefix, type, key, data, surplus] = line.split(' ')
      assert.equal(prefix, 'OMNI_PW2_JEA')
      assert.equal(surplus, undefined)
      if (type === 'item') {
        assert.match(key, /^(0|[1-9][0-9]{0,9})$/)
        const id = Number(key)
        assert.ok(!entries.has(id) && !names.has(data))
        assert.equal(nativeRegistry.getById(id)?.name, data)
        assert.equal(nativeRegistry.getByName(data)?.id, id)
        entries.set(id, data)
        names.add(data)
      } else {
        assert.equal(type, 'frame')
        assert.match(data, /^(?:[0-9a-f]{2})+$/)
        assert.ok(!frames.has(key))
        frames.set(key, Buffer.from(data, 'hex'))
      }
    }
    assert.deepEqual([...names].slice(0, 4), [named.a, named.b, named.p, named.s])
    assert.deepEqual([...frames.keys()], ['sniff-empty', 'brush-empty', 'sniff-mixed', 'brush-duplicate', 'sniff-stock', 'brush-stock'])
    const used = new Set()
    function read (key, category) {
      const before = frames.get(key)
      const result = decodePw2JeArchaeology(before, nativeRegistry)
      assert.equal(result.category, category)
      let total = 0
      for (const recipe of result.recipes) {
        assert.equal(recipe.chance, 1)
        for (const stack of [...recipe.ingredients, ...(recipe.brushableBlocks ?? [])]) {
          assert.equal(entries.get(stack.itemId), stack.name)
          used.add(stack.itemId)
          total++
        }
      }
      assert.equal(total, result.stacks)
      assert.throws(() => decodePw2JeArchaeology(before.subarray(0, -1), nativeRegistry))
      return result
    }
    assert.equal(read('sniff-empty', 'sniffing').recipes.length, 0)
    assert.equal(read('brush-empty', 'brushing').recipes.length, 0)
    const mixed = read('sniff-mixed', 'sniffing')
    assert.equal(mixed.recipes.length, 1)
    assert.equal(mixed.recipes[0].recipeId, 'jearchaeology:sniffing')
    const options = new Map(mixed.recipes[0].ingredients.map(i => [i.name, i]))
    assert.equal(options.get(named.b).count, 2)
    assert.equal(options.get(named.p).shareTagBase64, DAMAGE.toString('base64'))
    assert.equal(options.get(named.a).shareTagBase64, null)
    const split = read('brush-duplicate', 'brushing')
    assert.deepEqual(split.recipes.map(r => r.recipeId), ['jearchaeology:duplicate_brush', 'jearchaeology:duplicate_brush'])
    assert.deepEqual(split.recipes.map(r => r.ingredients[0].name), [named.p, named.b])
    assert.deepEqual(split.recipes.map(r => r.brushableBlocks[0].name), [named.s, named.s])
    const sniffer = read('sniff-stock', 'sniffing')
    assert.deepEqual(sniffer.recipes.map(r => [r.recipeId, r.brushableBlocks]), [['jearchaeology:sniffing', null]])
    assert.ok(sniffer.stacks > 0)
    const brush = read('brush-stock', 'brushing')
    assert.ok(brush.recipes.length >= 4 && brush.recipes.every(r => r.brushableBlocks.length > 0))
    assert.ok(brush.recipes.some(r => r.ingredients.length > 0))
    assert.deepEqual(used, new Set(entries.keys()))
  })
