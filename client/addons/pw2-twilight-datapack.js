'use strict'

// Exact stock Twilight Forest 4.3.2508 registry projections; no PLAY,
// progression, rendering, packet response, or live policy activation.
const PAINTINGS = 'twilight:magic_paintings'
const RESTRICTIONS = 'twilight:restrictions'
const JAR_SHA256 = '0bdc89263616d1b35c32ef82c5e9c14cbd20368e2fe8b468c72a28320be7a778'
const FLOAT_MAX = 3.4028234663852886e38
const resourcePattern = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/
const pathPattern = /^[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*$/
const enumParallax = new Set(['view_angle', 'linear_time', 'sine_time'])
const enumOpacity = new Set(['distance', 'weather', 'lightning', 'day_time', 'day_time_sharp', 'sine_time'])
const stock = names => new Set(names.map(name => 'twilightforest:' + name))
const paintingNames = stock(['darkness', 'lucid_lands'])
const restrictionNames = stock(['dark_forest', 'dark_forest_center', 'final_plateau', 'fire_swamp', 'glacier',
  'highlands', 'snowy_forest', 'swamp', 'thornlands'])
const enforcements = stock(['darkness', 'hunger', 'fire', 'frost', 'acid_rain'])

function invalid (field) {
  throw new Error('Unsupported PW2 Twilight registry ' + field)
}
function typed (tag, type, field) {
  if (tag?.type !== type) invalid(field)
  return tag.value
}
function object (value, field) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(field)
  return value
}
function fields (value, required, optional, field) {
  object(value, field)
  if (required.some(k => !Object.hasOwn(value, k)) ||
      Object.keys(value).some(k => !required.includes(k) && !optional.includes(k))) invalid(field)
  return value
}
function compound (tag, required, optional, field) {
  return fields(typed(tag, 'compound', field), required, optional, field)
}
function str (value, pattern, max, field) {
  if (typeof value !== 'string' || !value.length || value.length > max ||
      /\s/.test(value) || !pattern.test(value)) invalid(field)
  return value
}
function resource (tag, field) {
  return str(typed(tag, 'string', field), resourcePattern, 200, field)
}
function int (tag, min, max, field) {
  const value = typed(tag, 'int', field)
  if (!Number.isInteger(value) || value < min || value > max) invalid(field)
  return value
}
function f32 (tag, min, field) {
  const value = typed(tag, 'float', field)
  if (!Number.isFinite(value) || value < min || value > FLOAT_MAX) invalid(field)
  return value
}
function bool (tag, field) {
  const value = typed(tag, 'byte', field)
  if (value !== 0 && value !== 1) invalid(field)
  return value === 1
}
function enumName (tag, values, field) {
  const value = typed(tag, 'string', field)
  if (!values.has(value)) invalid(field)
  return value
}
function list (tag, type, min, max, field) {
  const value = typed(tag, 'list', field)
  if (value?.type !== type || !Array.isArray(value.value) || value.value.length < min || value.value.length > max) invalid(field)
  return value.value
}
function decodeLayer (raw) {
  const row = fields(raw, ['path', 'fullbright'], ['parallax', 'opacity_modifier'], 'painting layer')
  const path = str(typed(row.path, 'string', 'painting layer path'), pathPattern, 128, 'painting layer path')
  if (path.split('/').some(part => part === '.' || part === '..')) invalid('painting layer path')
  const result = { path, fullbright: bool(row.fullbright, 'painting fullbright') }
  if (Object.hasOwn(row, 'parallax')) {
    const p = compound(row.parallax, ['type', 'multiplier', 'width', 'height'], [], 'painting parallax')
    result.parallax = Object.freeze({
      type: enumName(p.type, enumParallax, 'parallax type'),
      multiplier: f32(p.multiplier, -FLOAT_MAX, 'parallax multiplier'),
      width: int(p.width, 1, 4096, 'parallax width'),
      height: int(p.height, 1, 4096, 'parallax height')
    })
  }
  if (Object.hasOwn(row, 'opacity_modifier')) {
    const o = compound(row.opacity_modifier, ['type', 'multiplier', 'invert'], [], 'painting opacity')
    result.opacityModifier = Object.freeze({
      type: enumName(o.type, enumOpacity, 'opacity type'),
      multiplier: f32(o.multiplier, 0, 'opacity multiplier'),
      invert: bool(o.invert, 'opacity invert')
    })
  }
  return Object.freeze(result)
}
function decodePainting (tag) {
  const row = compound(tag, ['width', 'height', 'layers'], [], 'painting')
  return Object.freeze({
    width: int(row.width, 1, 4096, 'painting width'),
    height: int(row.height, 1, 4096, 'painting height'),
    // Layer order and repeated texture paths intentionally matter.
    layers: Object.freeze(list(row.layers, 'compound', 1, 16, 'painting layers').map(decodeLayer))
  })
}
function decodeToast (tag) {
  const raw = compound(tag, ['id', 'Count'], ['tag'], 'restriction toast')
  const result = { item: resource(raw.id, 'toast item'), count: int(raw.Count, 1, 64, 'toast count') }
  if (Object.hasOwn(raw, 'tag')) {
    // These stock frames have only optional Damage in the item display projection.
    const damage = compound(raw.tag, ['Damage'], [], 'toast item tag')
    result.damage = int(damage.Damage, 0, 0x7fffffff, 'toast damage')
  }
  return Object.freeze(result)
}
function decodeRestriction (tag) {
  const row = compound(tag, ['enforcement', 'multiplier', 'advancements'], ['structure_key', 'locked_biome_toast'], 'restriction')
  const enforcement = resource(row.enforcement, 'restriction enforcement')
  if (!enforcements.has(enforcement)) invalid('restriction enforcement')
  const advancements = list(row.advancements, 'string', 1, 16, 'restriction advancements')
    .map(value => str(value, resourcePattern, 200, 'restriction advancement'))
  const result = {
    enforcement,
    multiplier: f32(row.multiplier, -FLOAT_MAX, 'restriction multiplier'),
    advancements: Object.freeze(advancements)
  }
  if (Object.hasOwn(row, 'structure_key')) result.structure = resource(row.structure_key, 'restriction structure')
  if (Object.hasOwn(row, 'locked_biome_toast')) result.toast = decodeToast(row.locked_biome_toast)
  return Object.freeze(result)
}

function decodePw2TwilightDatapackRegistry (codec, key) {
  const root = object(typed(codec, 'compound', 'root'), 'root')
  let allowed, decode
  if (key === PAINTINGS) { allowed = paintingNames; decode = decodePainting }
  else if (key === RESTRICTIONS) { allowed = restrictionNames; decode = decodeRestriction }
  else invalid('key')
  if (!Object.hasOwn(root, key)) invalid(key)
  const registry = compound(root[key], ['type', 'value'], [], key)
  if (typed(registry.type, 'string', key + ' type') !== key) invalid(key + ' type')
  const rows = list(registry.value, 'compound', allowed.size, allowed.size, key + ' rows')
  const byId = new Map()
  const byName = new Map()
  for (const record of rows) {
    const entry = fields(record, ['id', 'name', 'element'], [], key + ' entry')
    const id = int(entry.id, 0, 0x7fffffff, key + ' wire ID')
    const name = resource(entry.name, key + ' name')
    if (!allowed.has(name) || byId.has(id) || byName.has(name)) invalid(key + ' entry identity')
    const row = Object.freeze({ id, name, definition: decode(entry.element) })
    byId.set(id, row)
    byName.set(name, row)
  }
  return { byId, byName }
}
function decodePw2TwilightDatapackRegistries (codec) {
  return new Map([PAINTINGS, RESTRICTIONS].map(key => [key, decodePw2TwilightDatapackRegistry(codec, key)]))
}

module.exports = { PAINTINGS, RESTRICTIONS, JAR_SHA256, decodePw2TwilightDatapackRegistry, decodePw2TwilightDatapackRegistries }
