'use strict'

// Stock Exposure 1.9.24 datapack projections only. These don't implement or
// advertise the Exposure PLAY channel and never load shaders or textures.
const FILTER = 'exposure:filter'
const COLOR_PALETTE = 'exposure:color_palette'
const MOD_SHA256 = '0cdead21f9a70517ada89eb4cdcdd25d96ce7666afadf45b84e8180109a556a3'
const ORIG_PALETTE_NAMES = new Set(['exposure:map_colors', 'exposure:map_colors_plus'])
const DEFAULT_ATTACHMENT_TEXTURE = 'exposure:textures/gui/filter/stained_glass.png'
const WHITE = 0xffffffff
const TRANSPARENT = 0
const COLORS_PER_PALETTE = 256
const COLOR_HEX = /^[0-9A-F]{8}$/

const paneTints = Object.freeze({
  black: '001E1B1B',
  blue: '00253192',
  brown: '0051301A',
  cyan: '00287697',
  gray: '00434343',
  green: '003B511A',
  light_blue: '006689D3',
  light_gray: '00ABABAB',
  lime: '0041CD34',
  magenta: '00C354CD',
  orange: '00EB8844',
  pink: '00D88198',
  purple: '007B2FBE',
  red: '00B3312C',
  white: 'FFFFFFFF',
  yellow: '00DECF2A'
})

const FILTERS = new Map(Object.entries(paneTints).map(([name, tint]) => [
  'exposure:' + name + '_pane',
  Object.freeze({
    item: 'minecraft:' + name + '_stained_glass_pane',
    shader: 'exposure:shaders/post/' + name + (['red', 'green', 'blue'].includes(name) ? '_filter' : '_tint') + '.json',
    attachmentTexture: DEFAULT_ATTACHMENT_TEXTURE,
    attachmentTint: Number.parseInt(tint, 16)
  })
]))
for (const [name, item, shader, texture] of [
  ['glass_pane', 'minecraft:glass_pane', 'crisp', 'glass'],
  ['broken_interplanar_projector', 'exposure:broken_interplanar_projector', 'bsod', 'broken_interplanar_projector'],
  ['interplanar_projector', 'exposure:interplanar_projector', 'invert', 'interplanar_projector']
]) {
  FILTERS.set('exposure:' + name, Object.freeze({
    item,
    shader: 'exposure:shaders/post/' + shader + '.json',
    attachmentTexture: 'exposure:textures/gui/filter/' + texture + '.png',
    attachmentTint: WHITE
  }))
}
const FILTER_ELEMENT_FIELDS = new Set(['predicate', 'shader', 'attachment_texture', 'attachment_tint'])

const invalid = () => { throw new Error('Unsupported PW2 Exposure filter or color palette registry shape') }

function typed (tag, kind) {
  if (tag?.type !== kind) invalid()
  return tag.value
}

function object (value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value
}

function exactFields (value, expected) {
  object(value)
  if (Object.keys(value).length !== expected.length ||
      expected.some(field => !Object.hasOwn(value, field))) invalid()
  return value
}

function color (value) {
  // Color.HEX_STRING_CODEC writes Java's uppercase %08X; no prefix.
  if (typeof value !== 'string' || value.length !== 8 || !COLOR_HEX.test(value)) invalid()
  return Number.parseInt(value, 16)
}

function decodeStockRegistry (codec, registryName, names, decode) {
  const root = object(typed(codec, 'compound'))
  if (!Object.hasOwn(root, registryName)) invalid()
  const registry = exactFields(typed(root[registryName], 'compound'), ['type', 'value'])
  if (typed(registry.type, 'string') !== registryName) invalid()
  const entries = typed(registry.value, 'list')
  if (entries?.type !== 'compound' || !Array.isArray(entries.value) || entries.value.length !== names.size) invalid()
  const byId = new Map()
  const byName = new Map()
  for (const raw of entries.value) {
    const row = exactFields(raw, ['id', 'name', 'element'])
    const id = typed(row.id, 'int')
    const name = typed(row.name, 'string')
    if (typeof name !== 'string' || !names.has(name) || byName.has(name) ||
        !Number.isInteger(id) || id < 0 || id > 0x7fffffff || byId.has(id)) invalid()
    const definition = decode(name, typed(row.element, 'compound'))
    const entry = Object.freeze({ id, name, definition })
    byId.set(id, entry)
    byName.set(name, entry)
  }
  return { byId, byName }
}

function decodeFilter (name, element) {
  object(element)
  if (!Object.hasOwn(element, 'predicate') || !Object.hasOwn(element, 'shader') ||
      Object.keys(element).some(field => !FILTER_ELEMENT_FIELDS.has(field))) invalid()
  const predicate = exactFields(typed(element.predicate, 'compound'), ['items'])
  const items = typed(predicate.items, 'list')
  if (items?.type !== 'string' || !Array.isArray(items.value) || items.value.length !== 1) invalid()
  const expected = FILTERS.get(name)
  const shader = typed(element.shader, 'string')
  const texture = Object.hasOwn(element, 'attachment_texture')
    ? typed(element.attachment_texture, 'string')
    : DEFAULT_ATTACHMENT_TEXTURE
  const tint = Object.hasOwn(element, 'attachment_tint')
    ? color(typed(element.attachment_tint, 'string'))
    : WHITE
  if (items.value[0] !== expected.item || shader !== expected.shader ||
      texture !== expected.attachmentTexture || tint !== expected.attachmentTint) invalid()
  return expected
}

function decodePalette (_name, element) {
  exactFields(element, ['colors'])
  const colors = typed(element.colors, 'list')
  if (colors?.type !== 'string' || !Array.isArray(colors.value) || colors.value.length !== COLORS_PER_PALETTE) invalid()
  // Keep only a compact private 1 KiB ARGB lookup table per palette.
  // No mutable Buffer, raw NBT or string array escapes the projection.
  const argb = new Uint32Array(COLORS_PER_PALETTE)
  for (let i = 0; i < argb.length; i++) argb[i] = color(colors.value[i])
  if (argb[255] !== TRANSPARENT) invalid()
  return Object.freeze({
    size: COLORS_PER_PALETTE,
    colorAt (index) {
      return Number.isInteger(index) && index >= 0 && index < argb.length ? argb[index] : undefined
    }
  })
}

function decodePw2ExposureFilterRegistry (codec) {
  return decodeStockRegistry(codec, FILTER, FILTERS, decodeFilter)
}
function decodePw2ExposureColorPaletteRegistry (codec) {
  return decodeStockRegistry(codec, COLOR_PALETTE, ORIG_PALETTE_NAMES, decodePalette)
}

module.exports = {
  FILTER,
  COLOR_PALETTE,
  MOD_SHA256,
  decodePw2ExposureFilterRegistry,
  decodePw2ExposureColorPaletteRegistry
}
