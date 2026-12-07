'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { PAINTINGS, RESTRICTIONS, decodePw2TwilightDatapackRegistry, decodePw2TwilightDatapackRegistries } = require('./pw2-twilight-datapack')

const tag = (type, value) => ({ type, value })
const compound = value => tag('compound', value)
const int = value => tag('int', value)
const string = value => tag('string', value)
const list = (type, value) => tag('list', { type, value })
const f32 = value => tag('float', Math.fround(value))
const byte = value => tag('byte', value)
const row = (id, name, element) => ({ id: int(id), name: string('twilightforest:' + name), element: compound(element) })
const registry = (type, records) => compound({ type: string(type), value: list('compound', records) })
const restrictionNames = ['dark_forest', 'dark_forest_center', 'final_plateau', 'fire_swamp', 'glacier',
  'highlands', 'snowy_forest', 'swamp', 'thornlands']

function example () {
  const painting = () => ({
    width: int(32),
    height: int(32),
    layers: list('compound', [{
      path: string('gems'), fullbright: byte(1), parallax: compound({
        type: string('view_angle'), width: int(64), height: int(48), multiplier: f32(-0.01)
      })
    }, {
      path: string('gems'), fullbright: byte(0), opacity_modifier: compound({
        type: string('day_time'), multiplier: f32(2), invert: byte(1)
      })
    }])
  })
  const restriction = () => ({
    enforcement: string('twilightforest:acid_rain'),
    multiplier: f32(0.5),
    advancements: list('string', ['twilightforest:progress_troll']),
    structure_key: string('twilightforest:final_castle'),
    locked_biome_toast: compound({
      id: string('twilightforest:lamp_of_cinders'), Count: int(1), tag: compound({ Damage: int(0) })
    })
  })
  return compound({
    [PAINTINGS]: registry(PAINTINGS, [row(14, 'darkness', painting()), row(3, 'lucid_lands', painting())]),
    [RESTRICTIONS]: registry(RESTRICTIONS, restrictionNames.map((name, i) => row(i + 3, name, restriction())))
  })
}
function entry (root, key, i = 0) { return root.value[key].value.value.value.value[i] }
function layer (root, i) { return entry(root, PAINTINGS).element.value.layers.value.value[i] }

test('Twilight reads both registries and preserves wire IDs and ordered repeated layer paths', () => {
  const result = decodePw2TwilightDatapackRegistries(example())
  assert.deepEqual([...result.keys()], [PAINTINGS, RESTRICTIONS])
  const painting = result.get(PAINTINGS).byName.get('twilightforest:darkness')
  assert.equal(result.get(PAINTINGS).byId.get(14), painting)
  assert.deepEqual(painting.definition.layers, [
    { path: 'gems', fullbright: true, parallax: { type: 'view_angle', width: 64, height: 48, multiplier: Math.fround(-0.01) } },
    { path: 'gems', fullbright: false, opacityModifier: { type: 'day_time', invert: true, multiplier: 2 } }
  ])
  assert.ok(Object.isFrozen(painting.definition.layers))
  assert.ok(Object.isFrozen(painting.definition.layers[0].parallax))
  const restriction = result.get(RESTRICTIONS).byName.get('twilightforest:final_plateau')
  assert.deepEqual(restriction.definition, { enforcement: 'twilightforest:acid_rain', multiplier: 0.5,
    advancements: ['twilightforest:progress_troll'], structure: 'twilightforest:final_castle',
    toast: { item: 'twilightforest:lamp_of_cinders', count: 1, damage: 0 } })
})

test('Twilight chooses a registry explicitly and retains absence of the optional Java fields', () => {
  const raw = example()
  const r = entry(raw, RESTRICTIONS).element.value
  delete r.structure_key
  delete r.locked_biome_toast
  delete raw.value[PAINTINGS]
  assert.deepEqual(decodePw2TwilightDatapackRegistry(raw, RESTRICTIONS).byName.get('twilightforest:dark_forest').definition,
    { enforcement: 'twilightforest:acid_rain', multiplier: 0.5, advancements: ['twilightforest:progress_troll'] })
  assert.throws(() => decodePw2TwilightDatapackRegistries(raw), /Unsupported/)
  assert.throws(() => decodePw2TwilightDatapackRegistry(raw, 'twilight:unknown'), /Unsupported/)
})

test('Twilight rejects bad NBT envelope, duplicate IDs or names, and rows outside exact stock', () => {
  for (const breakIt of [
    raw => { raw.value[PAINTINGS].value.type.value = RESTRICTIONS },
    raw => { entry(raw, PAINTINGS, 1).id.value = 14 },
    raw => { entry(raw, PAINTINGS, 1).name.value = 'twilightforest:darkness' },
    raw => { entry(raw, PAINTINGS, 1).name.value = 'twilightforest:custom' },
    raw => { entry(raw, PAINTINGS, 1).inspected = string('unknown field') },
    raw => { raw.value[RESTRICTIONS].value.value.value.value.pop() },
    raw => { entry(raw, PAINTINGS).id.value = -1 }
  ]) {
    const raw = example()
    breakIt(raw)
    assert.throws(() => decodePw2TwilightDatapackRegistries(raw), /Unsupported/)
  }
})

test('Twilight rejects fake bools, float/type drift, unexpected tags, incomplete layers and traversal-like paths', () => {
  for (const breakIt of [
    raw => { layer(raw, 0).fullbright.value = 2 },
    raw => { layer(raw, 0).path.value = 'layer/../other' },
    raw => { layer(raw, 0).parallax.value.type.value = 'distance' },
    raw => { layer(raw, 0).parallax.value.multiplier.value = Infinity },
    raw => { layer(raw, 1).opacity_modifier.value.multiplier = f32(-1) },
    raw => { delete layer(raw, 1).fullbright },
    raw => { entry(raw, PAINTINGS).element.value.width = int(0) },
    raw => { entry(raw, PAINTINGS).element.value.layers = list('compound', []) },
    raw => { entry(raw, RESTRICTIONS).element.value.locked_biome_toast.value.Count = byte(1) },
    raw => { entry(raw, RESTRICTIONS).element.value.locked_biome_toast.value.tag.value.Extra = byte(1) },
    raw => { entry(raw, RESTRICTIONS).element.value.advancements.value.value = ['#twilightforest:progress_troll'] },
    raw => { entry(raw, RESTRICTIONS).element.value.advancements.value.value = [] },
    raw => { entry(raw, RESTRICTIONS).element.value.enforcement = string('twilightforest:unknown') }
  ]) {
    const raw = example()
    breakIt(raw)
    assert.throws(() => decodePw2TwilightDatapackRegistries(raw), /Unsupported/)
  }
})
