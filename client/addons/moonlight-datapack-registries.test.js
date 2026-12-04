'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { decodeMoonlightRegistry, SOFT, MARKERS } = require('./moonlight-datapack-registries')
const s = value => ({ type: 'string', value })
const i = value => ({ type: 'int', value })
const c = value => ({ type: 'compound', value })
const l = (type, value) => ({ type: 'list', value: { type, value } })
const fixtures = (name, ...rows) => c({ [name]: c({ type: s(name), value: l('compound', rows) }) })
test('Moonlight soft fluids retain numeric IDs, tagged fluid references and empty texture sentinel', () => {
  const honey = { name: s('moonlight:honey'), id: i(15), element: c({ equivalent_fluids: l('string', ['#forge:honey', 'minecraft:water']) }) }
  const empty = { name: s('moonlight:empty'), id: i(0), element: c({ flowing_texture: s('minecraft:'), still_texture: s('minecraft:') }) }
  const result = decodeMoonlightRegistry(fixtures(SOFT, honey, empty), SOFT)
  assert.deepEqual(result.byId.get(15).element.equivalent_fluids, [{ tag: 'forge:honey' }, { id: 'minecraft:water' }])
  assert.equal(result.byName.get('moonlight:empty').element.still_texture, null)
})
test('Moonlight markers reject unknown predicates, bad tags and duplicate IDs', () => {
  const marker = { name: s('supplementaries:fixture_marker'), id: i(8), element: c({ map_color: s('#000000') }) }
  assert.equal(decodeMoonlightRegistry(fixtures(MARKERS, marker), MARKERS).byId.get(8).element.map_color, '#000000')
  assert.throws(() => decodeMoonlightRegistry(fixtures(MARKERS, marker, marker), MARKERS), /duplicate/)
  assert.throws(() => decodeMoonlightRegistry(fixtures(MARKERS, { ...marker, element: c({
    target_block: c({ predicate_type: s('future:predicate'), block: s('minecraft:air') })
  }) }), MARKERS), /unknown target/)
})
