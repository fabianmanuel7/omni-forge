'use strict'

const { datapackRegistries } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const names = new Set(datapackRegistries.filter(key => key.startsWith('naturalist:') && key.endsWith('_variant')))
const fields = new Set(['texture', 'baby_texture', 'biomes', 'weight', 'priority', 'tooltip', 'item_model'])
const resourcePattern = /^[a-z0-9_.-]+:[a-z0-9/_.-]+$/
const bad = () => { throw new Error('Unsupported PW2 Naturalist variant registry shape') }

function typed (tag, kind) {
  if (tag?.type !== kind) bad()
  return tag.value
}
function object (value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) bad()
  return value
}
function exact (value, fields) {
  object(value)
  if (Object.keys(value).length !== fields.length || fields.some(key => !Object.hasOwn(value, key))) bad()
  return value
}
function boundedInt (tag, min) {
  const n = typed(tag, 'int')
  if (!Number.isInteger(n) || n < min || n > 0x7fffffff) bad()
  return n
}
function id (value) {
  if (typeof value !== 'string' || value.length > 256 || !resourcePattern.test(value) || /\s/.test(value)) bad()
  return value
}
const resource = tag => id(typed(tag, 'string'))

function decodeTooltip (tag) {
  const tooltip = exact(typed(tag, 'compound'), ['translate'])
  const key = typed(tooltip.translate, 'string')
  if (!['tooltip.naturalist.bass_small', 'tooltip.naturalist.bass_medium', 'tooltip.naturalist.bass_large'].includes(key)) bad()
  return key
}

// Candidate decoder only, not registered as a live Forge or Naturalist handler.
function decodePw2NaturalistRegistries (codec) {
  const root = object(typed(codec, 'compound'))
  if (names.size !== 48 || Object.keys(root).some(key => key.startsWith('naturalist:') && !names.has(key))) bad()
  const result = new Map()
  let biomeBudget = 512 // Original stock capture: 190 total, 24 in the largest list.
  for (const key of names) {
    if (!Object.hasOwn(root, key)) bad()
    const reg = exact(typed(root[key], 'compound'), ['type', 'value'])
    if (typed(reg.type, 'string') !== key) bad()
    const list = typed(reg.value, 'list')
    if (list?.type !== 'compound' || !Array.isArray(list.value) || list.value.length < 1 || list.value.length > 8) bad()
    const byId = new Map()
    const seenNames = new Set()
    for (const raw of list.value) {
      const entry = exact(raw, ['id', 'name', 'element'])
      const wireId = boundedInt(entry.id, 0)
      const name = resource(entry.name)
      if (byId.has(wireId) || seenNames.has(name)) bad()
      const source = object(typed(entry.element, 'compound'))
      if (!Object.hasOwn(source, 'texture') || Object.keys(source).some(field => !fields.has(field))) bad()
      const has = field => Object.hasOwn(source, field)
      const variant = {
        id: wireId,
        name,
        texture: resource(source.texture),
        weight: has('weight') ? boundedInt(source.weight, 0) : 1,
        priority: has('priority') ? boundedInt(source.priority, -0x80000000) : 0
      }
      if (has('baby_texture')) variant.babyTexture = resource(source.baby_texture)
      if (has('item_model')) variant.itemModel = resource(source.item_model)
      if (has('tooltip')) variant.tooltipKey = decodeTooltip(source.tooltip)
      if (has('biomes')) {
        const biomes = typed(source.biomes, 'list')
        if (!Array.isArray(biomes?.value) || biomes.value.length > 64 ||
            (biomes.type !== 'string' && !(biomes.type === 'end' && biomes.value.length === 0))) bad()
        biomeBudget -= biomes.value.length
        if (biomeBudget < 0) bad()
        const parsed = biomes.value.map(id)
        if (new Set(parsed).size !== parsed.length) bad()
        variant.biomes = Object.freeze(parsed)
      }
      byId.set(wireId, Object.freeze(variant))
      seenNames.add(name)
    }
    result.set(key, byId)
  }
  return result
}

module.exports = { decodePw2NaturalistRegistries }
