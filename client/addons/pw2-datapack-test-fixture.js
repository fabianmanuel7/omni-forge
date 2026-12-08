'use strict'

// Synthetic test data only; never used by the network client.
const { datapackRegistries: advertised } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const tag = (type, value) => ({ type, value })
const compound = value => tag('compound', value)
const str = value => tag('string', value)
const int = value => tag('int', value)
const list = (type, value) => tag('list', { type, value })
const row = (id, name, element) => ({ id: int(id), name: str(name), element: compound(element) })
const register = (key, rows) => compound({ type: str(key), value: list('compound', rows) })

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

module.exports = { syntheticCodec, compound, str }
