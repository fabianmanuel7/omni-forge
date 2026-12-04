'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { decodeProjectileRegistry, REGISTRY } = require('./create-projectile-registry')
const s = value => ({ type: 'string', value })
const i = value => ({ type: 'int', value })
const c = value => ({ type: 'compound', value })
function codec (rows) {
  return c({ [REGISTRY]: c({ type: s(REGISTRY), value: { type: 'list', value: { type: 'compound', value: rows } } }) })
}
const fallback = { name: s('create:fallback'), id: i(1), element: c({ damage: i(0) }) }
const potato = { name: s('create:potato'), id: i(7),
  element: c({ items: s('minecraft:potato'), damage: i(5), render_mode: c({ type: s('create:tumble') }) }) }
test('projectile records retain names and original numeric ids and read known semantics', () => {
  const reg = decodeProjectileRegistry(codec([fallback, potato]))
  assert.deepEqual(reg.byId.get(7).definition.items.ids, ['minecraft:potato'])
  assert.equal(reg.byName.get('create:fallback').definition.damage, 0)
  assert.equal(reg.byName.get('create:potato').definition.gravity_multiplier, 1)
})
test('projectile snapshots fail closed for missing fallback, duplicate ID and unknown action', () => {
  assert.throws(() => decodeProjectileRegistry(codec([potato])), /fallback/)
  assert.throws(() => decodeProjectileRegistry(codec([fallback, { ...potato, id: i(1) }])), /duplicate/)
  const bad = { ...potato, element: c({ pre_entity_hit: c({ type: s('unimplemented:example') }) }) }
  assert.throws(() => decodeProjectileRegistry(codec([fallback, bad])), /unknown action/)
})
