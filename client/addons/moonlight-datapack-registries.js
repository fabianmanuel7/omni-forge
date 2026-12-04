'use strict'

// Typed, read-only maps for Moonlight records emitted by the audited pack.
// Mod gameplay channels are independent and are not registered by this file.
const SOFT = 'moonlight:soft_fluids'
const MARKERS = 'moonlight:map_markers'
const RES = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/
function type (tag, expected) {
  if (tag?.type !== expected) throw new Error('Moonlight: expected ' + expected)
  return tag.value
}
function text (tag) {
  const value = type(tag, 'string')
  if (typeof value !== 'string' || value.length > 4096) throw new Error('Moonlight: invalid string')
  return value
}
function id (tag) {
  const name = text(tag)
  if (!RES.test(name)) throw new Error('Moonlight: invalid resource ' + name)
  return name
}
function fluidReference (tag) {
  const name = text(tag)
  if (name.startsWith('#') && RES.test(name.slice(1))) return { tag: name.slice(1) }
  return { id: id(tag) }
}
function int (tag) {
  const value = type(tag, 'int')
  if (!Number.isInteger(value)) throw new Error('Moonlight: invalid integer')
  return value
}
function bool (tag) {
  const value = type(tag, 'byte')
  if (value !== 0 && value !== 1) throw new Error('Moonlight: invalid Boolean')
  return Boolean(value)
}
function fields (tag, schema, required = []) {
  const source = type(tag, 'compound')
  for (const name of required) if (!Object.hasOwn(source, name)) throw new Error('Moonlight: missing ' + name)
  return Object.fromEntries(Object.entries(source).map(([key, value]) => {
    if (!Object.hasOwn(schema, key)) throw new Error('Moonlight: unknown field ' + key)
    return [key, schema[key](value)]
  }))
}
function rows (tag, kind, decode) {
  const x = type(tag, 'list')
  if (!Array.isArray(x?.value) || x.value.length > 4096 || x.type !== kind) throw new Error('Moonlight: invalid list')
  return x.value.map(value => decode({ type: kind, value }))
}
function color (tag) {
  const value = text(tag)
  if (!/^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value)) throw new Error('Moonlight: invalid color')
  return value
}
function container (tag) {
  return fields(tag, { empty: id, filled: x => rows(x, 'string', id), capacity: int,
    empty_sound: id, fill_sound: id }, ['empty', 'filled', 'capacity'])
}
function decodeSoft (tag, name) {
  const texture = tagged => name === 'moonlight:empty' && text(tagged) === 'minecraft:' ? null : id(tagged)
  return fields(tag, {
    flowing_texture: texture, still_texture: texture, use_texture_from: id, color,
    translation_key: t => fields(t, { text, translate: text }),
    tint_method: t => {
      const val = text(t)
      if (!['flowing', 'no_tint', 'still', 'both'].includes(val)) throw new Error('Moonlight: unknown tint mode')
      return val
    },
    emissivity: int, luminosity: int, containers: x => rows(x, 'compound', container),
    food: t => fields(t, { item: id, divider: int }, ['item']),
    equivalent_fluids: t => rows(t, 'string', fluidReference),
    preserved_tags_from_item: t => rows(t, 'string', text)
  })
}
function decodeMarker (tag) {
  return fields(tag, { enabled: bool, map_color: color, custom_type: id, target_block: t => {
    const v = fields(t, { predicate_type: id, block: id }, ['predicate_type', 'block'])
    if (v.predicate_type !== 'minecraft:block_match') throw new Error('Moonlight: unknown target predicate')
    return v
  } })
}
function decodeMoonlightRegistry (codec, key) {
  if (key !== SOFT && key !== MARKERS) throw new Error('Moonlight: unexpected registry key')
  const found = type(codec, 'compound')[key]
  const registry = fields(found, { type: id, value: t => rows(t, 'compound', e => {
    const name = id(type(e, 'compound').name)
    return fields(e, {
      id: int, name: id, element: key === SOFT ? tag => decodeSoft(tag, name) : decodeMarker
    }, ['id', 'name', 'element'])
  }) }, ['type', 'value'])
  if (registry.type !== key) throw new Error('Moonlight: wrong registry identifier')
  const byId = new Map(); const byName = new Map()
  for (const entry of registry.value) {
    if (entry.id < 0 || byId.has(entry.id) || byName.has(entry.name)) throw new Error('Moonlight: duplicate or invalid entry')
    byId.set(entry.id, entry); byName.set(entry.name, entry)
  }
  return { byId, byName }
}
module.exports = { SOFT, MARKERS, decodeMoonlightRegistry }
