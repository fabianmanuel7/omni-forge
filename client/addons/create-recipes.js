'use strict'

const { Reader, RESOURCE } = require('../codecs')

const CREATE_JAR_SHA256 = '6fbb910c367dbce8e4fc7e5bf64b6edd4de980906ed00af8e47e4af843c0d9b0'
const TYPES = Object.freeze([
  'conversion', 'crushing', 'cutting', 'milling', 'basin', 'mixing', 'compacting',
  'pressing', 'sandpaper_polishing', 'splashing', 'haunting', 'deploying',
  'filling', 'emptying', 'item_application'
].map(name => 'create:' + name))
const KEEP_ITEM = new Set(['create:deploying', 'create:item_application'])
const SPECIAL_TYPES = Object.freeze([
  'create:mechanical_crafting', 'create:sequenced_assembly', 'create:item_copying', 'create:toolbox_dyeing'
])
const HEAT = Object.freeze(['none', 'heated', 'superheated'])
const MAX_RECIPE_BYTES = 1024 * 1024
const MAX_LIST = 1024
const MAX_DEPTH = 48

function signedVarInt (r) {
  let value = 0
  for (let i = 0; i < 5; i++) {
    const byte = r.byte()
    if (i === 4 && byte > 15) throw new Error('Invalid signed VarInt')
    value += (byte & 127) * (2 ** (7 * i))
    if (!(byte & 128)) {
      if (i && byte === 0) throw new Error('Non-canonical signed VarInt')
      return value | 0
    }
  }
  throw new Error('Invalid signed VarInt')
}

function nbt (r) {
  const start = r.pos
  const type = r.byte()
  if (!type) return null
  if (type !== 10) throw new Error('Expected compound network NBT')
  let nodes = 0
  const string = () => r.take(r.take(2).readUInt16BE())
  const arrayCount = () => {
    const count = r.take(4).readInt32BE()
    if (count < 0 || count > MAX_RECIPE_BYTES) throw new Error('Oversized NBT array')
    return count
  }
  const walk = (tag, depth) => {
    if (++nodes > 32768 || depth > MAX_DEPTH) throw new Error('Oversized NBT tree')
    switch (tag) {
      case 1: r.take(1); break
      case 2: r.take(2); break
      case 3: case 5: r.take(4); break
      case 4: case 6: r.take(8); break
      case 7: r.take(arrayCount()); break
      case 8: string(); break
      case 9: {
        const type = r.byte()
        const count = arrayCount()
        if (type > 12 || (type === 0 && count !== 0) || count > 32768) throw new Error('Invalid NBT list')
        for (let i = 0; i < count; i++) walk(type, depth + 1)
        break
      }
      case 10: {
        let child
        while ((child = r.byte()) !== 0) {
          string()
          walk(child, depth + 1)
        }
        break
      }
      case 11: r.take(arrayCount() * 4); break
      case 12: r.take(arrayCount() * 8); break
      default: throw new Error('Invalid NBT tag kind')
    }
  }
  string() // 1.20.1 root name, preserved as encoded modified UTF.
  walk(type, 0)
  return Buffer.from(r.buffer.subarray(start, r.pos))
}

function slot (r) {
  if (!r.bool()) return null
  const itemId = r.count(0x7fffffff)
  const count = r.take(1).readInt8()
  if (count < 1) throw new Error('Invalid present item count')
  return { itemId, count, nbt: nbt(r) }
}

function tetraScroll (r) {
  const stack = slot(r)
  if (!stack?.nbt) throw new Error('Tetra scroll ingredient requires a present stack and compound NBT')
  const { parseUncompressed } = require('prismarine-nbt')
  // nbt() already checked the wire size, nested arrays and depth.
  const root = parseUncompressed(stack.nbt, 'big')
  const entity = root?.value?.BlockEntityTag
  const data = entity?.type === 'compound' && entity.value?.data
  if (data?.type !== 'list' || data.value?.type !== 'compound' || data.value.value?.length !== 1) {
    throw new Error('Tetra scroll ingredient requires one canonical ScrollData entry')
  }
  const v = data.value.value[0]
  function text (key, optional = false) {
    const tag = v[key]
    if (optional && tag === undefined) return undefined
    if (tag?.type !== 'string' || typeof tag.value !== 'string' || tag.value.length > 4096) {
      throw new Error('Invalid Tetra scroll field ' + key)
    }
    return tag.value
  }
  function list (key, elementType, validate) {
    const tag = v[key]
    if (tag === undefined) return []
    const value = tag.value
    if (tag.type !== 'list' || !Array.isArray(value?.value) || value.value.length > MAX_LIST ||
        (value.value.length && value.type !== elementType) || !value.value.every(validate)) {
      throw new Error('Invalid Tetra scroll list ' + key)
    }
    return value.value.slice()
  }
  const key = text('key')
  const ribbon = text('ribbon')
  const intricate = v.intricate
  const material = v.material
  if (intricate?.type !== 'byte' || ![0, 1].includes(intricate.value) ||
      material?.type !== 'int' || !Number.isInteger(material.value) || !/^[a-fA-F0-9]{1,8}$/.test(ribbon)) {
    throw new Error('Invalid Tetra scroll attributes')
  }
  const resource = value => typeof value === 'string' && (RESOURCE.test(value) || value === 'minecraft:')
  return { stack, scroll: { key, details: text('details', true), intricate: intricate.value === 1,
      material: material.value, ribbon: Number.parseInt(ribbon, 16) | 0,
      glyphs: list('glyphs', 'int', Number.isInteger), schematics: list('schematics', 'string', resource),
      effects: list('effects', 'string', resource) } }
}

function ingredient (r, depth = 0, budget = { nodes: 8192 }) {
  if (--budget.nodes < 0 || depth > 24) throw new Error('Forge ingredient nesting limit')
  const size = signedVarInt(r)
  if (size >= 0 && size <= MAX_LIST) {
    return { type: 'vanilla', stacks: Array.from({ length: size }, () => slot(r)) }
  }
  if (size !== -1) throw new Error('Invalid Forge ingredient size')
  const type = r.resource()
  const child = () => ingredient(r, depth + 1, budget)
  switch (type) {
    case 'forge:compound':
    case 'forge:intersection':
      return { type, children: r.list(child, MAX_LIST) }
    case 'forge:difference':
      return { type, base: child(), subtracted: child() }
    case 'forge:nbt':
      return { type, stack: slot(r) }
    case 'tetra:scroll':
      return { type, ...tetraScroll(r) }
    case 'forge:partial_nbt': {
      const itemIds = r.list(reader => reader.count(0x7fffffff), MAX_LIST)
      const tag = nbt(r)
      if (tag === null) throw new Error('Partial NBT ingredient requires compound')
      return { type, itemIds, nbt: tag }
    }
    case 'create:block_tag_ingredient':
      return { type, tag: r.resource() }
    case 'moonlight:block_type_swap': {
      // Exact Moonlight 2.16.34 Forge codec. The pack's captured records all
      // use wood_type. Preserve the substitution as an intent, not a match
      // against unreplicated Java block-type tables.
      const blockType = r.string(64)
      if (blockType !== 'wood_type') throw new Error('Unsupported Moonlight block type: ' + blockType)
      const from = r.resource()
      const to = r.resource()
      return { type, blockType, from, to, inner: child() }
    }
    default:
      throw new Error('Unsupported Forge ingredient type: ' + type)
  }
}
function fluidIdentity (r) {
  const registry = r.resource()
  if (registry !== 'minecraft:fluid') throw new Error('Wrong Forge registry for fluid: ' + registry)
  return { registry, fluidId: r.count(0x7fffffff) }
}
function fluidStack (r) {
  return { ...fluidIdentity(r), amount: r.count(0x7fffffff), nbt: nbt(r) }
}
function fluidIngredient (r) {
  const tagged = r.bool()
  const amountRequired = r.count(0x7fffffff)
  return tagged
    ? { mode: 'resolved_tag', amountRequired, matchingStacks: r.list(r => r.bool() ? fluidStack(r) : null, MAX_LIST) }
    : { mode: 'exact_fluid', amountRequired, ...fluidIdentity(r), nbt: nbt(r) }
}
function output (r) {
  const stack = slot(r)
  const chance = r.take(4).readFloatBE()
  if (!Number.isFinite(chance) || chance < 0) throw new Error('Invalid Create processing chance')
  return { stack, chance }
}

function boundedReader (packet, offset) {
  if (!Buffer.isBuffer(packet) || !Number.isSafeInteger(offset) || offset < 0 || offset > packet.length) {
    throw new Error('Invalid recipe buffer/offset')
  }
  return new Reader(packet.subarray(offset, offset + MAX_RECIPE_BYTES))
}

function readForgeIngredient (packet, offset = 0) {
  const r = boundedReader(packet, offset)
  return { value: ingredient(r), size: r.pos }
}

// For an independently compiled read-only ProtoDef used by a mixed recipe
// dispatcher. Do not add this to NMP's shared/default packet protocol.
function forgeIngredientNativeRead (packet, offset = 0) {
  const { value, size } = readForgeIngredient(packet, offset)
  if (value.type !== 'vanilla') return { value, size }
  const { parseUncompressed } = require('prismarine-nbt')
  const stacks = value.stacks.map(entry => entry
    ? { present: true, itemId: entry.itemId, itemCount: entry.count,
        nbtData: entry.nbt === null ? undefined : parseUncompressed(entry.nbt, 'big') }
    : { present: false })
  return { value: stacks, size }
}

function readForgeSlot (packet, offset = 0) {
  const r = boundedReader(packet, offset)
  return { value: slot(r), size: r.pos }
}

// This is a reader for one recipe serializer body, not the declare_recipes
// packet itself. It returns a relative byte count for a mixed dispatcher that
// invokes it only for the audited IDs.
function processingRecipe (r, type, budget) {
  if (!TYPES.includes(type)) throw new Error('Unsupported Create processing recipe serializer: ' + type)
  const value = {
    itemInputs: r.list(r => ingredient(r, 0, budget), MAX_LIST),
    fluidInputs: r.list(fluidIngredient, MAX_LIST),
    itemOutputs: r.list(output, MAX_LIST),
    fluidOutputs: r.list(fluidStack, MAX_LIST),
    durationTicks: r.count(0x7fffffff),
    heat: HEAT[r.count(HEAT.length - 1)]
  }
  if (KEEP_ITEM.has(type)) value.keepHeldItem = r.bool()
  return value
}

function readCreateProcessingRecipe (type, packet, offset = 0) {
  const r = boundedReader(packet, offset)
  return { value: processingRecipe(r, type, { nodes: 8192 }), size: r.pos }
}

function mechanicalCrafting (r, budget) {
  const width = r.count(32)
  const height = r.count(32)
  if (!width || !height || width * height > MAX_LIST) throw new Error('Invalid mechanical crafting dimensions')
  const group = r.string(98301)
  if (group.length > 32767) throw new Error('Oversized mechanical crafting group')
  const category = r.count(3)
  const ingredients = Array.from({ length: width * height }, () => ingredient(r, 0, budget))
  const result = slot(r)
  const showNotification = r.bool()
  const isMechanical = r.bool()
  const acceptsMirrored = isMechanical && r.bool()
  return { width, height, group, category, ingredients, result, showNotification, isMechanical, acceptsMirrored }
}

function sequencedAssembly (r, budget) {
  const input = ingredient(r, 0, budget)
  const sequence = r.list(reader => {
    const serializer = reader.resource()
    const id = reader.resource()
    return { serializer, id, recipe: processingRecipe(reader, serializer, budget) }
  }, 128)
  const resultPool = r.list(output, MAX_LIST)
  const transitionalItem = output(r)
  const loops = r.take(4).readInt32BE()
  if (loops < 1 || !sequence.length || !resultPool.length) throw new Error('Invalid sequenced assembly shape')
  return { input, sequence, resultPool, transitionalItem, loops }
}

function readCreateSpecialRecipe (type, packet, offset = 0) {
  const r = boundedReader(packet, offset)
  const budget = { nodes: 8192 }
  let value
  switch (type) {
    case 'create:mechanical_crafting': value = mechanicalCrafting(r, budget); break
    case 'create:sequenced_assembly': value = sequencedAssembly(r, budget); break
    // Both are constructed with vanilla SimpleCraftingRecipeSerializer, for
    // which the wire body is only the CraftingBookCategory ordinal.
    case 'create:item_copying': case 'create:toolbox_dyeing': value = { category: r.count(3) }; break
    default: throw new Error('Unsupported special Create recipe serializer: ' + type)
  }
  return { value, size: r.pos }
}
function decodeCreateProcessingRecipe (type, packet) {
  if (!Buffer.isBuffer(packet) || packet.length > MAX_RECIPE_BYTES) throw new Error('Invalid recipe payload')
  const result = readCreateProcessingRecipe(type, packet)
  if (result.size !== packet.length) throw new Error('Unexpected trailing Create recipe data')
  return result.value
}

module.exports = {
  CREATE_JAR_SHA256, TYPES, SPECIAL_TYPES, readCreateProcessingRecipe, decodeCreateProcessingRecipe, readCreateSpecialRecipe,
  readForgeIngredient, readForgeSlot, forgeIngredientNativeRead
}
