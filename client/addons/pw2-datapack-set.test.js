'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { datapackRegistries: advertised } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const { decodePw2DatapackSet } = require('./pw2-datapack-set')

const bird = 'naturalist:bird_variant'
const tag = (type, value) => ({ type, value })
const compound = value => tag('compound', value)
const str = value => tag('string', value)
const int = value => tag('int', value)
const list = (type, value) => tag('list', { type, value })
const row = (id, name, element) => ({ id: int(id), name: str(name), element: compound(element) })
const register = (key, rows) => compound({ type: str(key), value: list('compound', rows) })
const entries = (codec, key) => codec.value[key].value.value.value.value

function syntheticCodec () {
  const registries = {}
  for (const key of [
    'minecraft:worldgen/biome', 'minecraft:chat_type', 'minecraft:trim_pattern',
    'minecraft:trim_material', 'minecraft:dimension_type', 'minecraft:damage_type'
  ]) registries[key] = compound({})
  const add = (key, rows) => { registries[key] = register(key, rows) }
  for (const key of advertised.filter(key => key.startsWith('naturalist:'))) {
    add(key, [row(9, 'naturalist:synthetic', {
      texture: str('naturalist:entity/synthetic'),
      biomes: list('string', ['minecraft:plains'])
    })])
  }
  add('create:potato_projectile/type', [row(7, 'create:fallback', {})])
  add('moonlight:soft_fluids', [row(1, 'moonlight:empty', {})])
  add('moonlight:map_markers', [row(6, 'moonlight:marker', {})])
  const predicate = item => compound({ items: list('string', [item]) })
  add('exposure:lens', [row(240, 'exposure:spyglass', {
    predicate: predicate('minecraft:spyglass'), focal_range: compound({ min: int(55), max: int(200) })
  })])
  const panes = {
    black: '001E1B1B', blue: '00253192', brown: '0051301A', cyan: '00287697', gray: '00434343',
    green: '003B511A', light_blue: '006689D3', light_gray: '00ABABAB', lime: '0041CD34', magenta: '00C354CD',
    orange: '00EB8844', pink: '00D88198', purple: '007B2FBE', red: '00B3312C', white: 'FFFFFFFF', yellow: '00DECF2A'
  }
  const filters = Object.entries(panes).map(([color, tint], i) => row(i, 'exposure:' + color + '_pane', {
    predicate: predicate('minecraft:' + color + '_stained_glass_pane'),
    shader: str('exposure:shaders/post/' + color + (['red', 'green', 'blue'].includes(color) ? '_filter' : '_tint') + '.json'),
    attachment_tint: str(tint)
  }))
  for (const [name, item, shader, texture] of [
    ['glass_pane', 'minecraft:glass_pane', 'crisp', 'glass'],
    ['interplanar_projector', 'exposure:interplanar_projector', 'invert', 'interplanar_projector'],
    ['broken_interplanar_projector', 'exposure:broken_interplanar_projector', 'bsod', 'broken_interplanar_projector']
  ]) {
    filters.push(row(filters.length, 'exposure:' + name, {
      predicate: predicate(item), shader: str('exposure:shaders/post/' + shader + '.json'),
      attachment_texture: str('exposure:textures/gui/filter/' + texture + '.png')
    }))
  }
  add('exposure:filter', filters)
  add('exposure:color_palette', ['map_colors', 'map_colors_plus'].map((name, i) =>
    row(i, 'exposure:' + name, { colors: list('string', [...Array(255).fill('FF000000'), '00000000']) })))
  add('twilight:magic_paintings', ['darkness', 'lucid_lands'].map((name, i) =>
    row(i, 'twilightforest:' + name, { width: int(32), height: int(32),
      layers: list('compound', [{ path: str('synthetic'), fullbright: tag('byte', 0) }]) })))
  add('twilight:restrictions', [
    'dark_forest', 'dark_forest_center', 'final_plateau', 'fire_swamp', 'glacier',
    'highlands', 'snowy_forest', 'swamp', 'thornlands'
  ].map((name, i) => row(i, 'twilightforest:' + name, {
    enforcement: str('twilightforest:acid_rain'), multiplier: tag('float', 1),
    advancements: list('string', ['twilightforest:synthetic'])
  })))
  return compound(registries)
}

test('one synthetic full root feeds exactly 56 mod projections; Naturalist is read once', () => {
  const codec = syntheticCodec()
  const input = entries(codec, bird)[0].element.value
  let reads = 0
  const texture = input.texture
  Object.defineProperty(input, 'texture', { get () { reads++; return texture } })
  const decoded = decodePw2DatapackSet(codec, [...advertised].reverse())
  assert.equal(reads, 1)
  assert.deepEqual(new Set(decoded.keys()), new Set(advertised))
  for (const { byId, byName } of decoded.values()) {
    assert.ok(byId instanceof Map && byName instanceof Map)
    assert.equal(byId.size, byName.size)
    for (const [id, projected] of byId) {
      assert.equal(id, projected.id)
      assert.equal(byName.get(projected.name), projected)
    }
  }
  texture.value = 'naturalist:other'
  input.biomes.value.value[0] = 'minecraft:desert'
  const birdRow = decoded.get(bird).byId.get(9)
  assert.equal(birdRow.texture, 'naturalist:entity/synthetic')
  assert.deepEqual(birdRow.biomes, ['minecraft:plains'])
  const palette = decoded.get('exposure:color_palette').byId.get(0).definition
  entries(codec, 'exposure:color_palette')[0].element.value.colors.value.value[0] = 'FFABCDEF'
  assert.equal(palette.colorAt(0), 0xff000000)
})

test('refuses a missing, duplicate, foreign or non-array advertised ModList key set', () => {
  const codec = syntheticCodec()
  for (const candidate of [
    undefined, new Set(advertised), advertised.slice(0, -1),
    [...advertised.slice(1), advertised[1]], [...advertised.slice(1), 'example:other']
  ]) assert.throws(() => decodePw2DatapackSet(codec, candidate), /advertised/)
})

test('refuses missing or unrecognized root keys, inherited keys, and bad vanilla envelopes', () => {
  for (const damage of [
    codec => { delete codec.value[bird] },
    codec => { codec.value['example:unadvertised'] = compound({}) },
    codec => { codec.value['minecraft:unrecognized'] = compound({}) },
    codec => { const saved = codec.value[bird]; delete codec.value[bird]; Object.setPrototypeOf(codec.value, { [bird]: saved }) },
    codec => { codec.value['minecraft:damage_type'] = str('wrong tag') },
    codec => { codec.type = 'list' }
  ]) {
    const codec = syntheticCodec()
    damage(codec)
    assert.throws(() => decodePw2DatapackSet(codec, advertised), /PW2 datapack set/)
  }
})

test('late malformed or repeated wire rows fail without retaining state between calls', () => {
  const codec = syntheticCodec()
  const rows = entries(codec, 'twilight:restrictions')
  rows[8].id.value = 0
  assert.throws(() => decodePw2DatapackSet(codec, advertised), /Twilight/)
  rows[8].id.value = 88
  const first = decodePw2DatapackSet(codec, advertised)
  rows[8].id.value = 99
  const second = decodePw2DatapackSet(codec, advertised)
  assert.equal(first.get('twilight:restrictions').byId.get(88).name, 'twilightforest:thornlands')
  assert.equal(second.get('twilight:restrictions').byId.get(99).name, 'twilightforest:thornlands')
  assert.equal(first.get('twilight:restrictions').byId.has(99), false)
})
