'use strict'

// Stock Exposure 1.9.24 lens registry only, not the Exposure PLAY channel.
const REGISTRY = 'exposure:lens'
const STOCK_LENS = 'exposure:spyglass'
const SPYGLASS = 'minecraft:spyglass'
const bad = () => { throw new Error('Unsupported PW2 Exposure lens registry shape') }
function typed (tag, expected) {
  if (tag?.type !== expected) bad()
  return tag.value
}
function row (data, expected) {
  if (!data || typeof data !== 'object' || Array.isArray(data) ||
      Object.keys(data).length !== expected.length ||
      expected.some(key => !Object.hasOwn(data, key))) bad()
  return data
}
const compound = (tag, keys) => row(typed(tag, 'compound'), keys)

function decodePw2ExposureLensRegistry (codec) {
  const root = typed(codec, 'compound')
  if (!root || !Object.hasOwn(root, REGISTRY)) bad()
  const reg = compound(root[REGISTRY], ['type', 'value'])
  if (typed(reg.type, 'string') !== REGISTRY) bad()
  const rows = typed(reg.value, 'list')
  if (rows?.type !== 'compound' || !Array.isArray(rows.value) || rows.value.length !== 1) bad()
  const record = row(rows.value[0], ['id', 'name', 'element'])
  const id = typed(record.id, 'int')
  if (!Number.isInteger(id) || id < 0 || id > 0x7fffffff ||
      typed(record.name, 'string') !== STOCK_LENS) bad()

  const element = compound(record.element, ['predicate', 'focal_range'])
  const pred = compound(element.predicate, ['items'])
  const items = typed(pred.items, 'list')
  if (items?.type !== 'string' || !Array.isArray(items.value) ||
      items.value.length !== 1 || items.value[0] !== SPYGLASS) bad()
  const range = compound(element.focal_range, ['min', 'max'])
  const min = typed(range.min, 'int')
  const max = typed(range.max, 'int')
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 10 || min > max || max > 300) bad()

  const definition = Object.freeze({ minFocalLength: min, maxFocalLength: max, item: SPYGLASS })
  const lens = Object.freeze({ id, name: STOCK_LENS, definition })
  return { byId: new Map([[id, lens]]), byName: new Map([[STOCK_LENS, lens]]) }
}

module.exports = { REGISTRY, decodePw2ExposureLensRegistry }
