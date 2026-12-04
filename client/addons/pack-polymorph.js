'use strict'

const { Reader, RESOURCE, str } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const CHANNEL = 'polymorph:main'
const VERSION = '1'
const MOD_VERSION = '0.49.10+1.20.1'
const JAR_SHA256 = 'cbe63a0a1cb6ae8dbc0e29bb96d149a137cd4e714b295fa49d230994091d157f'
const CLIENTBOUND = Object.freeze(['recipe_list', 'highlight', 'player_sync', 'block_entity_sync'])
const SERVERBOUND = Object.freeze(['player_selection', 'persistent_selection', 'stack_selection', 'block_entity_listener'])
const MAX_RECIPES = 1024
const MAX_BLOCK_SELECTIONS = 512

function position (r) {
  const word = r.take(8).readBigUInt64BE()
  return {
    x: Number(BigInt.asIntN(26, word >> 38n)),
    y: Number(BigInt.asIntN(12, word)),
    z: Number(BigInt.asIntN(26, word >> 12n))
  }
}

function readList (r) {
  // Both Java encoders omit the entire body for an empty list. Selected is
  // optional and indicated by remaining bytes, not a boolean or a sentinel.
  if (r.pos === r.buffer.length) return { recipes: [], selected: null }
  const count = r.take(4).readInt32BE()
  if (count < 1 || count > MAX_RECIPES) throw new Error('Invalid Polymorph recipe count')
  const recipes = Array.from({ length: count }, () => {
    const recipe = r.resource()
    const output = readForgeSlot(r.buffer, r.pos)
    r.take(output.size)
    return { recipe, output: output.value }
  })
  const selected = r.pos === r.buffer.length ? null : r.resource()
  return { recipes, selected }
}

function decodePolymorphClientbound (packet) {
  const r = new Reader(packet)
  // Forge IndexedMessageCodec writes a single byte, not a VarInt.
  const id = r.byte()
  const kind = CLIENTBOUND[id]
  if (kind === undefined) throw new Error('Unsupported Polymorph clientbound discriminator ' + id)
  let observed
  if (id === 0 || id === 2) observed = readList(r)
  else if (id === 1) observed = { recipe: r.resource() }
  else observed = { position: position(r), selected: r.resource() }
  r.finish()
  return { kind, ...observed }
}

// Pure request encoder. No menu is invented, no packet is written and no
// inbound message can trigger one. Higher layers must own user/menu intent.
function encodePolymorphRequest (kind, value) {
  const index = SERVERBOUND.indexOf(kind)
  if (index < 0) throw new Error('Unsupported Polymorph serverbound request ' + kind)
  if (index === 3) {
    if (typeof value !== 'boolean') throw new Error('Polymorph listener request requires a boolean')
    return Buffer.from([index + CLIENTBOUND.length, value ? 1 : 0])
  }
  if (typeof value !== 'string' || value.length > 512 || !RESOURCE.test(value)) throw new Error('Invalid Polymorph recipe identifier')
  return Buffer.concat([Buffer.from([index + CLIENTBOUND.length]), str(value)])
}

function copyList (latest) {
  return latest && {
    selected: latest.selected,
    recipes: latest.recipes.map(({ recipe, output }) => ({
      recipe,
      output: output && { ...output, nbt: output.nbt && Buffer.from(output.nbt) }
    }))
  }
}

function createPolymorphObserver () {
  let observed = 0
  let recipeList = null
  let highlighted = null
  let playerSync = null
  const blocks = new Map()

  function observe (packet, report = () => {}) {
    const event = decodePolymorphClientbound(packet)
    if (event.kind === 'recipe_list') {
      recipeList = event
      highlighted = null
    } else if (event.kind === 'highlight') {
      highlighted = event.recipe
    } else if (event.kind === 'player_sync') {
      playerSync = event
    } else {
      const { x, y, z } = event.position
      const key = x + ',' + y + ',' + z
      blocks.delete(key)
      blocks.set(key, event)
      if (blocks.size > MAX_BLOCK_SELECTIONS) blocks.delete(blocks.keys().next().value)
    }
    observed++
    report('polymorph_observed', { kind: event.kind, observed, recipeCount: event.recipes?.length })
  }

  return Object.freeze({
    observe,
    resetBlockSelections: () => blocks.clear(),
    state: () => ({
      observed, recipeList: copyList(recipeList), highlighted, playerSync: copyList(playerSync),
      blocks: Array.from(blocks.values(), ({ position, selected }) => ({ position: { ...position }, selected }))
    })
  })
}

module.exports = {
  CHANNEL, VERSION, MOD_VERSION, JAR_SHA256, CLIENTBOUND, SERVERBOUND, decodePolymorphClientbound,
  encodePolymorphRequest, createPolymorphObserver
}
