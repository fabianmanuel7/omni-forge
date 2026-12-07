'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { buildPolicy } = require('../policy')
const {
  FILTER, COLOR_PALETTE, decodePw2ExposureFilterRegistry, decodePw2ExposureColorPaletteRegistry
} = require('./pw2-exposure-datapack')

const tag = (type, value) => ({ type, value })
const strings = value => tag('list', { type: 'string', value })
const paneData = [
  ['black', '001E1B1B'], ['blue', '00253192'], ['brown', '0051301A'], ['cyan', '00287697'],
  ['gray', '00434343'], ['green', '003B511A'], ['light_blue', '006689D3'], ['light_gray', '00ABABAB'],
  ['lime', '0041CD34'], ['magenta', '00C354CD'], ['orange', '00EB8844'], ['pink', '00D88198'],
  ['purple', '007B2FBE'], ['red', '00B3312C'], ['white'], ['yellow', '00DECF2A']
]

const row = (id, name, element) => ({
  id: tag('int', id),
  name: tag('string', 'exposure:' + name),
  element: tag('compound', element)
})
const register = (key, rows) => tag('compound', {
  type: tag('string', key),
  value: tag('list', { type: 'compound', value: rows })
})
const filter = (id, name, item, shader, tint, attachment) => row(id, name, {
  predicate: tag('compound', { items: strings([item]) }),
  shader: tag('string', 'exposure:shaders/post/' + shader + '.json'),
  ...(tint !== undefined ? { attachment_tint: tag('string', tint) } : {}),
  ...(attachment !== undefined ? { attachment_texture: tag('string', 'exposure:textures/gui/filter/' + attachment + '.png') } : {})
})

function root () {
  const filters = paneData.map(([color, tint], index) => filter(
    40 + index * 2, color + '_pane', 'minecraft:' + color + '_stained_glass_pane',
    color + (['red', 'green', 'blue'].includes(color) ? '_filter' : '_tint'), tint
  ))
  filters.unshift(filter(4, 'glass_pane', 'minecraft:glass_pane', 'crisp', undefined, 'glass'))
  filters.push(filter(8, 'broken_interplanar_projector', 'exposure:broken_interplanar_projector', 'bsod', undefined, 'broken_interplanar_projector'))
  filters.push(filter(9, 'interplanar_projector', 'exposure:interplanar_projector', 'invert', undefined, 'interplanar_projector'))

  const colors = Array.from({ length: 256 }, (_, i) => i === 255 ? '00000000' : 'FF000000')
  const plus = [...colors]
  plus[0] = 'FF123456'
  plus[254] = 'FFABCDEF'
  const palettes = [
    row(3, 'map_colors', { colors: strings(colors) }),
    row(0x7fffffff, 'map_colors_plus', { colors: strings(plus) })
  ]
  return tag('compound', {
    [FILTER]: register(FILTER, filters),
    [COLOR_PALETTE]: register(COLOR_PALETTE, palettes),
    'minecraft:dimension_type': register('minecraft:dimension_type', [])
  })
}

const registry = (p, key) => p.value[key].value
const rows = (p, key) => registry(p, key).value.value.value
const element = (p, key, name) => rows(p, key).find(r => r.name.value === 'exposure:' + name).element.value

test('Exposure projects the 19 exact stock filter definitions, preserves wire IDs, and applies Java defaults', () => {
  const packet = root()
  const { byId, byName } = decodePw2ExposureFilterRegistry(packet)
  assert.equal(byId.size, 19)
  assert.equal(byName.size, 19)
  assert.equal(byId.get(9), byName.get('exposure:interplanar_projector'))
  const blue = byName.get('exposure:blue_pane')
  assert.deepEqual(blue.definition, {
    item: 'minecraft:blue_stained_glass_pane',
    shader: 'exposure:shaders/post/blue_filter.json',
    attachmentTexture: 'exposure:textures/gui/filter/stained_glass.png',
    attachmentTint: 0x00253192
  })
  assert.equal(byName.get('exposure:white_pane').definition.attachmentTint, 0xffffffff)
  assert.equal(byName.get('exposure:interplanar_projector').definition.attachmentTexture,
    'exposure:textures/gui/filter/interplanar_projector.png')
  assert.ok(Object.isFrozen(blue) && Object.isFrozen(blue.definition))
  element(packet, FILTER, 'blue_pane').shader.value = 'exposure:other'
  assert.equal(blue.definition.shader, 'exposure:shaders/post/blue_filter.json')
})

test('Exposure projects both private ARGB tables without keeping or exposing mutable NBT entries', () => {
  const packet = root()
  const { byId, byName } = decodePw2ExposureColorPaletteRegistry(packet)
  assert.equal(byId.size, 2)
  const plus = byName.get('exposure:map_colors_plus')
  assert.equal(byId.get(0x7fffffff), plus)
  assert.ok(Object.isFrozen(plus) && Object.isFrozen(plus.definition))
  const palette = plus.definition
  assert.equal(palette.size, 256)
  assert.equal(palette.colorAt(0), 0xff123456)
  assert.equal(palette.colorAt(254), 0xffabcdef)
  assert.equal(palette.colorAt(255), 0)
  assert.equal(byId.get(3).definition.colorAt(0), 0xff000000) // duplicate colors are valid.
  for (const key of [-1, NaN, 256, 0.5, '0']) assert.equal(palette.colorAt(key), undefined)
  element(packet, COLOR_PALETTE, 'map_colors_plus').colors.value.value[0] = '00000000'
  assert.equal(palette.colorAt(0), 0xff123456)
  assert.equal(Object.hasOwn(palette, 'colors'), false)
})

test('Exposure rejects missing, foreign, duplicate, and malformed registry entries', () => {
  for (const [key, decode] of [
    [FILTER, decodePw2ExposureFilterRegistry],
    [COLOR_PALETTE, decodePw2ExposureColorPaletteRegistry]
  ]) {
    for (const change of [
      p => { delete p.value[key] },
      p => { p.value[key].type = 'string' },
      p => { registry(p, key).type.value = 'exposure:lens' },
      p => { registry(p, key).value.value.type = 'string' },
      p => { rows(p, key).pop() },
      p => { rows(p, key).push(rows(p, key)[0]) },
      p => { rows(p, key)[0].element = tag('list', []) },
      p => { rows(p, key)[0].name.value = 'exposure:foreign' },
      p => { rows(p, key)[0].id.value = -1 },
      p => { rows(p, key)[0].id.value = 0x80000000 },
      p => { rows(p, key)[0].id = tag('long', 1) },
      p => { rows(p, key)[0].id.value = rows(p, key)[1].id.value },
      p => { rows(p, key)[0].name.value = rows(p, key)[1].name.value }
    ]) {
      const packet = root()
      change(packet)
      assert.throws(() => decode(packet), /Unsupported/)
    }
  }
})

test('Exposure refuses unsupported author predicates, custom shader or attachment drift, and malformed colors', () => {
  const filterMutations = [
    e => { e.predicate.value.nbt = tag('string', '{}') },
    e => { e.predicate.value.items.value.value = ['minecraft:blue_stained_glass_pane', 'minecraft:air'] },
    e => { e.predicate.value.items.value.type = 'compound' },
    e => { e.predicate.value.items.value.value[0] = 'minecraft:white_stained_glass_pane' },
    e => { e.shader.value = 'exposure:shaders/post/something_else.json' },
    e => { e.attachment_texture = tag('string', 'exposure:textures/gui/filter/glass.png') },
    e => { delete e.attachment_tint },
    e => { e.attachment_tint.value = 'abcdef02' },
    e => { e.attachment_tint.value = '00253192\n' },
    e => { e.extra = tag('int', 1) }
  ]
  for (const change of filterMutations) {
    const packet = root()
    change(element(packet, FILTER, 'blue_pane'))
    assert.throws(() => decodePw2ExposureFilterRegistry(packet), /Unsupported/)
  }
  const paletteMutations = [
    e => { e.colors.value.type = 'int' },
    e => { e.colors.value.value.pop() },
    e => { e.colors.value.value.push('00000000') },
    e => { delete e.colors.value.value[42] },
    e => { e.colors.value.value[42] = '#FF123456' },
    e => { e.colors.value.value[42] = 'ff123456' },
    e => { e.colors.value.value[42] = 'GG123456' },
    e => { e.colors.value.value[255] = '00FFFFFF' },
    e => { e.extra = tag('int', 1) }
  ]
  for (const change of paletteMutations) {
    const packet = root()
    change(element(packet, COLOR_PALETTE, 'map_colors_plus'))
    assert.throws(() => decodePw2ExposureColorPaletteRegistry(packet), /Unsupported/)
  }
})

test('Exposure candidates do not satisfy a PLAY declaration', () => {
  assert.throws(() => buildPolicy({ channels: { 'exposure:packets': '1' } }, {
    channels: { 'exposure:packets': { version: '1', decode: decodePw2ExposureFilterRegistry } }
  }), { code: 'HANDLER_MISSING' })
})
