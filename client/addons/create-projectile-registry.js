'use strict'

// Read-only typed subset of the exact Create 6.0.8 projectile codec. This
// module never registers create:main or changes a handshake.
const REGISTRY = 'create:potato_projectile/type'
const RES = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/
const numericTags = new Set(['byte', 'short', 'int', 'float', 'double'])
const floats = { knockback: 1, drag: 0.99, velocity_multiplier: 1, gravity_multiplier: 1, sound_pitch: 1 }
const integers = { reload_ticks: 10, damage: 1, split: 1 }
function invalid (detail) { throw new Error('Create projectile registry: ' + detail) }
function typed (tag, kind) { if (!tag || tag.type !== kind) invalid('expected ' + kind); return tag.value }
function compound (tag) {
  const v = typed(tag, 'compound')
  if (!v || typeof v !== 'object' || Array.isArray(v)) invalid('expected compound data')
  return v
}
function string (tag) { const v = typed(tag, 'string'); if (typeof v !== 'string' || v.length > 32767) invalid('string'); return v }
function identifier (tag) { const s = string(tag); if (!RES.test(s)) invalid('resource ' + s); return s }
function number (tag) {
  if (!tag || !numericTags.has(tag.type) || !Number.isFinite(tag.value)) invalid('invalid numeric field')
  return tag.value
}
function integer (tag) {
  const v = number(tag)
  if (!Number.isInteger(v) || v < -0x80000000 || v > 0x7fffffff) invalid('invalid integer')
  return v
}
function boolean (tag) {
  const v = typed(tag, 'byte')
  if (v !== 0 && v !== 1) invalid('invalid boolean')
  return Boolean(v)
}
function list (tag, elementType, limit = 2048) {
  const value = typed(tag, 'list')
  if (value?.type !== elementType || !Array.isArray(value.value) || value.value.length > limit) invalid('invalid list')
  return value.value.map(v => ({ type: elementType, value: v }))
}
function checkKeys (obj, allowed) {
  if (Object.keys(obj).some(k => !allowed.includes(k))) invalid('unexpected field ' + Object.keys(obj).find(k => !allowed.includes(k)))
}
function holderSet (tag) {
  if (!tag) return { ids: [] }
  if (tag.type === 'string') {
    const text = string(tag)
    if (text.startsWith('#') && RES.test(text.slice(1))) return { tag: text.slice(1) }
    return { ids: [identifier(tag)] }
  }
  if (tag.type === 'list' && tag.value?.type === 'end' && tag.value?.value?.length === 0) return { ids: [] }
  return { ids: list(tag, 'string').map(identifier) }
}
function fields (obj, spec) {
  checkKeys(obj, ['type', ...Object.keys(spec)])
  return Object.fromEntries(Object.entries(spec).filter(([key]) => Object.hasOwn(obj, key))
    .map(([key, fn]) => [key, fn(obj[key])]))
}
function render (tag) {
  if (!tag) return { type: 'create:billboard' }
  const x = compound(tag)
  const type = identifier(x.type)
  if (type === 'create:billboard' || type === 'create:tumble') return { type, ...fields(x, {}) }
  if (type === 'create:toward_motion') return { type, ...fields(x, { spin: number, sprite_angle_offset: integer }) }
  invalid('unknown render mode ' + type)
}
function foods (tag) {
  const x = compound(tag)
  return fields(x, { nutrition: integer, saturation_modifier: number, can_always_eat: boolean,
    effects: value => list(value, 'compound', 64).map(entry => {
      const effect = compound(entry)
      checkKeys(effect, ['effect', 'probability'])
      const v = compound(effect.effect)
      return { effect: fields(v, { effect: identifier, amplifier: integer, duration: integer }),
        probability: number(effect.probability) }
    }) })
}
const entity = {
  'create:set_on_fire': { ticks: integer },
  'create:chorus_teleport': { teleport_diameter: number },
  'create:cure_zombie_villager': {},
  'create:suspicious_stew': {},
  'create:potion_effect': { effect: identifier, level: integer, ticks: integer, recoverable: boolean },
  'create:food_effects': { food_property: foods, recoverable: boolean }
}
const block = {
  'create:plant_crop': { block: identifier },
  'create:place_block_on_ground': { block: identifier },
  'railways:paint': {}
}
function action (tag, kinds) {
  const record = compound(tag)
  const type = identifier(record.type)
  if (!Object.hasOwn(kinds, type)) invalid('unknown action type ' + type)
  return { type, ...fields(record, kinds[type]) }
}
function drop (tag) {
  const value = compound(tag)
  checkKeys(value, ['id', 'Count'])
  return { id: identifier(value.id), count: integer(value.Count) }
}
function record (tag) {
  const x = compound(tag)
  checkKeys(x, [...Object.keys(floats), ...Object.keys(integers), 'items', 'sticky', 'drop_stack',
    'render_mode', 'pre_entity_hit', 'on_entity_hit', 'on_block_hit'])
  const out = { items: holderSet(x.items), sticky: x.sticky === undefined ? false : boolean(x.sticky),
    render_mode: render(x.render_mode) }
  for (const [key, d] of Object.entries(floats)) out[key] = x[key] === undefined ? d : number(x[key])
  for (const [key, d] of Object.entries(integers)) out[key] = x[key] === undefined ? d : integer(x[key])
  if (x.drop_stack) out.drop_stack = drop(x.drop_stack)
  if (x.pre_entity_hit) out.pre_entity_hit = action(x.pre_entity_hit, entity)
  if (x.on_entity_hit) out.on_entity_hit = action(x.on_entity_hit, entity)
  if (x.on_block_hit) out.on_block_hit = action(x.on_block_hit, block)
  return out
}
function decodeProjectileRegistry (codec) {
  const net = compound(compound(codec)[REGISTRY])
  checkKeys(net, ['type', 'value'])
  if (identifier(net.type) !== REGISTRY) invalid('type mismatch')
  const byId = new Map(); const byName = new Map()
  for (const row of list(net.value, 'compound', 4096)) {
    const val = compound(row)
    checkKeys(val, ['id', 'name', 'element'])
    const id = typed(val.id, 'int')
    const name = identifier(val.name)
    if (!Number.isSafeInteger(id) || id < 0 || byId.has(id) || byName.has(name)) invalid('duplicate or invalid registry entry')
    const item = { id, name, definition: record(val.element) }
    byId.set(id, item); byName.set(name, item)
  }
  if (!byName.has('create:fallback')) invalid('missing fallback entry')
  return { byId, byName }
}
module.exports = { REGISTRY, decodeProjectileRegistry }
