'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const CHANNEL = 'jearchaeology:jea'
const VERSION = '1'
const ITEM_REGISTRY = 'minecraft:item'
const MAX_FRAME = 512 * 1024
const MAX_RECIPES = 512
const MAX_INGREDIENT = 1024
const MAX_STACKS = 4096
const MAX_TAG = 16 * 1024
const MAX_TAGS = 128 * 1024
const EMPTY = Object.freeze([])

// Only the exact Forge 1.20.1 vanilla element representation. The two
// original generators wrap concrete loot stacks with Ingredient.of;
// named ingredient types, predicates and arbitrary tag selectors aren't sent.
function decodePw2JeArchaeology (data, items) {
  if (!Buffer.isBuffer(data) || data.length < 5 || data.length > MAX_FRAME) throw new Error('Invalid JEArchaeology frame')
  if (items?.registry !== ITEM_REGISTRY || !Object.isFrozen(items) ||
      typeof items.getById !== 'function' || typeof items.getByName !== 'function') {
    throw new Error('JEArchaeology requires the current PW2 item registry')
  }
  const r = new Reader(data)
  const id = r.byte()
  if (id !== 1 && id !== 2) throw new Error('Unknown JEArchaeology discriminator')
  const category = id === 1 ? 'sniffing' : 'brushing'
  const count = r.take(4).readInt32BE()
  if (count < 0 || count > MAX_RECIPES) throw new Error('Invalid JEArchaeology recipe count')
  let stacks = 0
  let shareTags = 0
  function ingredient () {
    const size = r.count(MAX_INGREDIENT)
    stacks += size
    if (stacks > MAX_STACKS) throw new Error('Too many JEArchaeology ingredient stacks')
    return Object.freeze(Array.from({ length: size }, () => {
      const { size, value } = readForgeSlot(data, r.pos)
      r.take(size)
      if (!value) throw new Error('Unexpected empty JEArchaeology ingredient option')
      const { itemId, count, nbt } = value
      const row = items.getById(itemId)
      const name = row?.name
      if (row?.id !== itemId || typeof name !== 'string' || !RESOURCE.test(name) || /\s/.test(name) ||
          name.length > 256 || name === 'minecraft:air' || items.getByName(name)?.id !== itemId) {
        throw new Error('Unknown JEArchaeology item identity')
      }
      if (nbt) {
        shareTags += nbt.length
        if (nbt.length > MAX_TAG || shareTags > MAX_TAGS || nbt.readUInt16BE(1) !== 0) {
          throw new Error('Invalid JEArchaeology share tag')
        }
      }
      return Object.freeze({ itemId, name, count, shareTagBase64: nbt?.toString('base64') ?? null })
    }))
  }
  const recipes = Object.freeze(Array.from({ length: count }, () => {
    const recipeId = r.resource()
    if (!recipeId.startsWith('jearchaeology:') || /\s/.test(recipeId)) throw new Error('Invalid JEArchaeology recipe identity')
    const ingredients = ingredient()
    const chance = r.take(8).readDoubleBE()
    if (!Number.isFinite(chance) || chance < 0 || chance > 1) throw new Error('Invalid JEArchaeology recipe chance')
    const brushableBlocks = id === 2 ? ingredient() : null
    return Object.freeze({ recipeId, ingredients, chance, brushableBlocks })
  }))
  r.finish()
  return Object.freeze({ category, recipes, stacks })
}

function createPw2LiveJeArchaeologyHandler () {
  let getItemRegistry
  let authority
  let state = Object.freeze({ sniffing: EMPTY, brushing: EMPTY })
  let closed = false
  return Object.freeze({
    version: VERSION,
    bind (context) {
      if (closed || getItemRegistry || typeof context?.getItemRegistry !== 'function') {
        throw new Error('Invalid JEArchaeology item registry binding')
      }
      getItemRegistry = context.getItemRegistry
    },
    play (data, _client, report = () => {}) {
      if (closed || !getItemRegistry) throw new Error('JEArchaeology PLAY binding not available')
      const items = getItemRegistry()
      if (authority && items !== authority) throw new Error('JEArchaeology PLAY item registry changed')
      const { category, recipes, stacks } = decodePw2JeArchaeology(data, items)
      authority ??= items
      // Stock categories replace a List, not a map. Split brush entries can
      // share an ID and neither deduplication nor append would be correct.
      state = Object.freeze({ ...state, [category]: recipes })
      report('pw2_jearchaeology_catalog', Object.freeze({ category, recipes: recipes.length, stacks }))
    },
    snapshot: () => state,
    disconnect () {
      closed = true
      getItemRegistry = undefined
      authority = undefined
      state = Object.freeze({ sniffing: EMPTY, brushing: EMPTY })
    }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveJeArchaeologyHandler, decodePw2JeArchaeology }
