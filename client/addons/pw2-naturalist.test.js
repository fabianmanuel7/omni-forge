'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { datapackRegistries } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const { decodePw2NaturalistRegistries } = require('./pw2-naturalist')

const expected = datapackRegistries.filter(name => name.startsWith('naturalist:'))
const BIRD = 'naturalist:bird_variant'
const FISH = 'naturalist:bass_variant'
const texture = 'naturalist:entity/bird/american_robin'
const tag = (type, value) => ({ type, value })
const strings = values => tag('list', { type: 'string', value: values })
const row = (id = 0, name = 'naturalist:one', fields = {}) => ({
  id: tag('int', id),
  name: tag('string', name),
  element: tag('compound', { texture: tag('string', texture), ...fields })
})
const registry = (name, rows = [row()]) => tag('compound', {
  type: tag('string', name),
  value: tag('list', { type: 'compound', value: rows })
})
const root = () => tag('compound', Object.fromEntries(expected.map(name => [name, registry(name)])))
const rows = (packet, name = BIRD) => packet.value[name].value.value.value.value
const fields = (packet, name = BIRD) => rows(packet, name)[0].element.value

test('Naturalist decodes the complete observed registry set and keeps the exact runtime ID per registry', () => {
  assert.equal(expected.length, 48)
  assert.equal(new Set(expected).size, 48)
  const packet = root()
  packet.value['minecraft:dimension_type'] = registry('minecraft:dimension_type', [])
  rows(packet, BIRD)[0] = row(0x7fffffff, 'naturalist:american_robin')
  rows(packet, FISH)[0] = row(0x7fffffff, 'naturalist:bass')
  const result = decodePw2NaturalistRegistries(packet)
  assert.ok(result instanceof Map)
  assert.deepEqual([...result.keys()].sort(), [...expected].sort())
  assert.ok(result.get(BIRD) instanceof Map)
  assert.deepEqual(result.get(BIRD).get(0x7fffffff), {
    id: 0x7fffffff, name: 'naturalist:american_robin', texture, weight: 1, priority: 0
  })
  assert.equal(result.get(FISH).get(0x7fffffff).name, 'naturalist:bass')
  assert.equal(result.get(BIRD).has(0), false)
  assert.equal(result.get(expected.find(name => name !== BIRD && name !== FISH)).get(0).id, 0)
})

test('Naturalist preserves explicit zero weight, signed priority, concrete biomes and optional resource paths', () => {
  const packet = root()
  const biomes = ['minecraft:forest', 'minecraft:flower_forest']
  const babyTexture = 'naturalist:entity/bird/baby_american_robin'
  const itemModel = 'naturalist:item/variant/american_robin'
  rows(packet, BIRD)[0] = row(7, 'naturalist:american_robin', {
    baby_texture: tag('string', babyTexture),
    biomes: strings(biomes),
    weight: tag('int', 0),
    priority: tag('int', -2147483648),
    item_model: tag('string', itemModel)
  })
  const variant = decodePw2NaturalistRegistries(packet).get(BIRD).get(7)
  assert.deepEqual(variant, {
    id: 7, name: 'naturalist:american_robin', texture, babyTexture,
    biomes: ['minecraft:forest', 'minecraft:flower_forest'], weight: 0, priority: -2147483648, itemModel
  })
  assert.ok(Object.isFrozen(variant))
  biomes[0] = 'minecraft:plains'
  fields(packet, BIRD).texture.value = 'naturalist:entity/bird/other'
  assert.deepEqual(variant.biomes, ['minecraft:forest', 'minecraft:flower_forest'])
  assert.equal(variant.texture, texture)
})

test('Naturalist refuses missing or unexpected Naturalist variant registries and malformed typed registry structure', () => {
  const changes = [
    ['wrong root type', p => { p.type = 'list' }],
    ['missing registry', p => { delete p.value[BIRD] }],
    ['unexpected Naturalist registry', p => {
      const name = 'naturalist:unexpected_variant'
      p.value[name] = registry(name)
    }],
    ['different inner key', p => { p.value[BIRD].value.type.value = FISH }],
    ['wrong registry tag', p => { p.value[BIRD].type = 'string' }],
    ['wrong registry list element type', p => { p.value[BIRD].value.value.value.type = 'string' }],
    ['non-array rows', p => { p.value[BIRD].value.value.value.value = {} }],
    ['malformed row', p => { rows(p)[0] = [] }],
    ['missing element', p => { delete rows(p)[0].element }],
    ['unexpected row field', p => { rows(p)[0].extra = tag('int', 0) }]
  ]
  for (const [description, change] of changes) {
    const packet = root()
    change(packet)
    assert.throws(() => decodePw2NaturalistRegistries(packet), undefined, description)
  }
})

test('Naturalist rejects duplicate IDs or names within one registry and bounds registry row counts', () => {
  const packet = root()
  const eight = Array.from({ length: 8 }, (_, i) => row(i * 11, 'naturalist:bird_' + i))
  rows(packet).splice(0, 1, ...eight)
  assert.equal(decodePw2NaturalistRegistries(packet).get(BIRD).size, 8)
  rows(packet).push(row(200, 'naturalist:bird_nine'))
  assert.throws(() => decodePw2NaturalistRegistries(packet))
  rows(packet).pop()
  rows(packet)[7] = row(0, 'naturalist:another_bird')
  assert.throws(() => decodePw2NaturalistRegistries(packet))
  rows(packet)[7] = row(200, 'naturalist:bird_0')
  assert.throws(() => decodePw2NaturalistRegistries(packet))
})

test('Naturalist rejects wrong NBT scalar types, out-of-range numbers, and noncanonical resource locations', () => {
  const cases = [
    ['negative runtime ID', p => { rows(p)[0].id = tag('int', -1) }],
    ['oversized runtime ID', p => { rows(p)[0].id = tag('int', 0x80000000) }],
    ['fractional runtime ID', p => { rows(p)[0].id = tag('int', 1.5) }],
    ['runtime ID type', p => { rows(p)[0].id = tag('long', 1) }],
    ['missing texture', p => { delete fields(p).texture }],
    ['non-string texture', p => { fields(p).texture = tag('int', 1) }],
    ['uppercase resource path', p => { fields(p).texture = tag('string', 'naturalist:Texture') }],
    ['missing namespace', p => { rows(p)[0].name = tag('string', 'bird') }],
    ['UTF-8 BOM resource prefix', p => { fields(p).item_model = tag('string', '\ufeffnaturalist:item/bird') }],
    ['noncanonical baby namespace', p => { fields(p).baby_texture = tag('string', 'naturalist::bird') }],
    ['noncanonical biome tag', p => { fields(p).biomes = strings(['#minecraft:is_forest']) }],
    ['wrong biome list type', p => { fields(p).biomes = tag('list', { type: 'int', value: [1] }) }],
    ['more than 64 biome IDs', p => { fields(p).biomes = strings(Array.from({ length: 65 }, (_, i) => 'minecraft:test_' + i)) }],
    ['negative weight', p => { fields(p).weight = tag('int', -1) }],
    ['non-integer weight type', p => { fields(p).weight = tag('double', 1) }],
    ['oversized signed priority', p => { fields(p).priority = tag('int', 0x80000000) }],
    ['extra element key', p => { fields(p).synthetic_extra = tag('string', 'not_schema') }]
  ]
  for (const [description, change] of cases) {
    const packet = root()
    change(packet)
    assert.throws(() => decodePw2NaturalistRegistries(packet), undefined, description)
  }
})

test('Naturalist distinguishes an absent biome constraint from a present empty network list', () => {
  const packet = root()
  fields(packet, BIRD).biomes = tag('list', { type: 'end', value: [] })
  const result = decodePw2NaturalistRegistries(packet)
  assert.deepEqual(result.get(BIRD).get(0).biomes, [])
  assert.equal(Object.hasOwn(result.get(FISH).get(0), 'biomes'), false)
  fields(packet, BIRD).biomes = tag('list', { type: 'end', value: ['minecraft:forest'] })
  assert.throws(() => decodePw2NaturalistRegistries(packet))
  fields(packet, BIRD).biomes = strings(['minecraft:forest', 'minecraft:forest'])
  assert.throws(() => decodePw2NaturalistRegistries(packet), undefined, 'duplicate biome IDs')
})

test('Naturalist projects the stock bass translatable tooltip shape emitted by Java NbtOps', () => {
  const packet = root()
  const name = 'naturalist:bass'
  const translation = 'tooltip.naturalist.bass_small'
  rows(packet, FISH)[0] = row(4, name, {
    texture: tag('string', 'naturalist:entity/bass/bass'),
    weight: tag('int', 10),
    tooltip: tag('compound', { translate: tag('string', translation) })
  })
  const variant = decodePw2NaturalistRegistries(packet).get(FISH).get(4)
  assert.equal(variant.tooltipKey, translation)
  assert.equal(variant.weight, 10)
  for (const tooltip of [
    tag('string', JSON.stringify({ translate: translation })),
    tag('compound', { text: tag('string', 'Bass') }),
    tag('compound', { translate: tag('string', 'tooltip.other') }),
    tag('compound', { translate: tag('string', translation), bold: tag('byte', 1) })
  ]) {
    fields(packet, FISH).tooltip = tooltip
    assert.throws(() => decodePw2NaturalistRegistries(packet))
  }
})

test('Naturalist bounds aggregate biome IDs across all variant registries', () => {
  const packet = root()
  const values = Array.from({ length: 64 }, (_, i) => 'minecraft:biome_' + i)
  for (const name of expected.slice(0, 8)) fields(packet, name).biomes = strings(values)
  assert.equal(decodePw2NaturalistRegistries(packet).size, 48)
  fields(packet, expected[8]).biomes = strings(['minecraft:plains'])
  assert.throws(() => decodePw2NaturalistRegistries(packet))
})
