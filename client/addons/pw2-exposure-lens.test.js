'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { REGISTRY, decodePw2ExposureLensRegistry } = require('./pw2-exposure-lens')

const tag = (type, value) => ({ type, value })
const root = id => tag('compound', { [REGISTRY]: tag('compound', {
  type: tag('string', REGISTRY),
  value: tag('list', { type: 'compound', value: [{
    id: tag('int', id), name: tag('string', 'exposure:spyglass'),
    element: tag('compound', {
      predicate: tag('compound', { items: tag('list', { type: 'string', value: ['minecraft:spyglass'] }) }),
      focal_range: tag('compound', { min: tag('int', 55), max: tag('int', 200) })
    })
  }] })
}) })
const record = data => data.value[REGISTRY].value.value.value.value[0]

test('Exposure lens projection uses runtime ID and retains only one typed record', () => {
  const data = root(17)
  const { byId, byName } = decodePw2ExposureLensRegistry(data)
  const actual = byId.get(17)
  assert.equal(byName.get('exposure:spyglass'), actual)
  assert.deepEqual(actual.definition, { minFocalLength: 55, maxFocalLength: 200, item: 'minecraft:spyglass' })
  record(data).element.value.focal_range.value.min.value = 60
  assert.equal(actual.definition.minFocalLength, 55)
})

test('Exposure rejects unexpected registries, lens predicates, shapes, ID or malformed ranges', () => {
  for (const change of [
    d => { d.value[REGISTRY].value.type.value = 'exposure:filter' },
    d => { record(d).name.value = 'exposure:other' },
    d => { record(d).id.value = -1 },
    d => { record(d).element.value.predicate.value.nbt = tag('string', '{foo:1}') },
    d => { record(d).element.value.focal_range.value.min.value = 201 },
    d => { record(d).element.value.focal_range.value.max.value = 301 },
    d => { record(d).element.value.predicate.value.items.value.value.push('minecraft:stick') }
  ]) {
    const data = root(0)
    change(data)
    assert.throws(() => decodePw2ExposureLensRegistry(data), /Unsupported/)
  }
})
