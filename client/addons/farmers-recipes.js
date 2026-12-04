'use strict'

const { Reader, MAX_PACKET } = require('../codecs')
const { readForgeIngredient, readForgeSlot, readCreateProcessingRecipe } = require('./create-recipes')

const FARMERS_DELIGHT_SHA256 = '34f03eb671ea1ca579b00c98e4541404cb96d1a292014aed9cc5eb45ad8afbce'
const SLICE_AND_DICE_SHA256 = 'bafdcbeda044603b59eb16059829a6698c1a58d1ce865b8658e598f2718d315a'
const CUTTING = 'farmersdelight:cutting'
const COOKING = 'farmersdelight:cooking'
const SLICING = 'sliceanddice:cutting'
const SIMPLE = new Set(['farmersdelight:food_serving', 'farmersdelight:dough'])
const TYPES = Object.freeze([CUTTING, COOKING, SLICING, ...SIMPLE])
const TOOL_ACTION = 'farmersdelight:tool_action'
const NESTED = new Set(['forge:compound', 'forge:intersection', 'forge:difference'])
const MARKER = Buffer.from([0xff, 0xff, 0xff, 0xff, 0x0f])
const TABS = new Set(['meals', 'drinks', 'misc'])

function utf (r) {
  const s = r.string(32767 * 3)
  if (s.length > 32767) throw new Error('Oversized Farmer’s Delight string')
  return s
}

function consume (r, decode) {
  const observed = decode(r.buffer, r.pos)
  r.take(observed.size)
  return observed.value
}

function ingredient (r, depth = 0, budget = { nodes: 8192 }) {
  if (--budget.nodes < 0 || depth > 24) throw new Error('Farmer’s Delight ingredient nesting limit')
  const start = r.pos
  // Forge invokes custom ingredient serializers after canonical signed -1.
  // Leave all other wire types to the shared, bounded ingredient codec.
  if (!r.buffer.subarray(start, start + MARKER.length).equals(MARKER)) return consume(r, readForgeIngredient)
  r.take(MARKER.length)
  const type = r.resource()
  if (type === TOOL_ACTION) {
    const action = utf(r)
    if (!action) throw new Error('Empty Farmer’s Delight tool action')
    return { type, action }
  }
  if (!NESTED.has(type)) {
    r.pos = start
    return consume(r, readForgeIngredient)
  }
  const child = () => ingredient(r, depth + 1, budget)
  if (type === 'forge:difference') return { type, base: child(), subtracted: child() }
  return { type, children: r.list(child, 1024) }
}

function readFarmersIngredient (packet, offset = 0) {
  const r = bounded(packet, offset)
  return { value: ingredient(r), size: r.pos }
}

function bounded (packet, offset) {
  if (!Buffer.isBuffer(packet) || !Number.isSafeInteger(offset) || offset < 0 || offset > packet.length) {
    throw new Error('Invalid Farmer’s Delight recipe buffer/offset')
  }
  return new Reader(packet.subarray(offset, offset + MAX_PACKET))
}

function float (r, field) {
  const x = r.take(4).readFloatBE()
  if (!Number.isFinite(x)) throw new Error('Invalid Farmer’s Delight ' + field)
  return x
}

function readFarmersRecipe (type, packet, offset = 0) {
  const r = bounded(packet, offset)
  const budget = { nodes: 8192 }
  const nextIngredient = () => ingredient(r, 0, budget)
  const nextSlot = () => consume(r, readForgeSlot)
  let value
  if (type === CUTTING) {
    value = {
      group: utf(r), input: nextIngredient(), tool: nextIngredient(),
      results: r.list(() => ({ stack: nextSlot(), chance: float(r, 'cutting output chance') }), 4),
      sound: utf(r)
    }
  } else if (type === COOKING) {
    const group = utf(r)
    const rawTab = utf(r)
    value = {
      group, tab: TABS.has(rawTab) ? rawTab : null, rawTab,
      ingredients: r.list(nextIngredient, 1024), result: nextSlot(), container: nextSlot(),
      experience: float(r, 'cooking experience'), cookTicks: r.count(0x7fffffff)
    }
  } else if (type === SLICING) {
    // Its serializer delegates to Create ProcessingRecipeSerializer without
    // a keep-item field. The exact fromNetwork then reads one Ingredient.
    const processing = consume(r, (buf, pos) => readCreateProcessingRecipe('create:basin', buf, pos))
    value = { ...processing, tool: nextIngredient() }
  } else if (SIMPLE.has(type)) {
    value = { category: r.count(3) }
  } else throw new Error('Unsupported Farmer’s Delight/Slice & Dice recipe serializer ' + type)
  return { value, size: r.pos }
}

const farmersRecipeReaders = () => new Map(TYPES.map(type => [type, (packet, offset) => readFarmersRecipe(type, packet, offset)]))
module.exports = { FARMERS_DELIGHT_SHA256, SLICE_AND_DICE_SHA256, TYPES, readFarmersIngredient, readFarmersRecipe, farmersRecipeReaders }
