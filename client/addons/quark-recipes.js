'use strict'
const { Reader, MAX_PACKET } = require('../codecs')
const { readForgeIngredient } = require('./create-recipes')
const TYPES = Object.freeze(['quark:smithing_rune', 'quark:exclusion', 'quark:mixed_exclusion'])
const COLORS = new Set('white orange magenta light_blue yellow lime pink gray light_gray cyan purple blue brown green red black rainbow blank'.split(' '))

function readQuarkRecipe (type, packet, offset = 0, readNested) {
  if (!Buffer.isBuffer(packet) || !Number.isInteger(offset) || offset < 0 || offset > packet.length) throw new Error('Invalid Quark buffer')
  const r = new Reader(packet.subarray(offset, Math.min(packet.length, offset + MAX_PACKET)))
  let value
  const ingredient = () => {
    const parsed = readForgeIngredient(r.buffer, r.pos)
    r.take(parsed.size); return parsed.value
  }
  if (type === TYPES[0]) {
    const template = ingredient()
    // Java writes true if and only if the addition ingredient is absent.
    const addition = r.bool() ? null : ingredient()
    const color = r.string(64)
    if (!COLORS.has(color)) throw new Error('Unknown Quark rune color')
    value = { template, addition, color }
  } else if (type === TYPES[1]) {
    const excluded = r.list(p => p.resource(), 1024)
    const inner = r.resource()
    if (!['minecraft:crafting_shaped', 'minecraft:crafting_shapeless'].includes(inner) || typeof readNested !== 'function') {
      throw new Error('Unimplemented Quark inner crafting serializer ' + inner)
    }
    const nested = readNested(inner, r.buffer, r.pos)
    r.take(nested.size)
    value = { excluded, serializer: inner, recipe: nested.value }
  } else if (type === TYPES[2]) {
    const kind = r.string(64)
    if (!['chest', 'chest4', 'furnace'].includes(kind)) throw new Error('Unknown Quark mixed exclusion family')
    value = { kind }
  } else throw new Error('Unimplemented Quark recipe serializer ' + type)
  return { value, size: r.pos }
}
module.exports = { TYPES, readQuarkRecipe }
