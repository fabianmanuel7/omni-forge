'use strict'
const { RESOURCE } = require('../codecs')
const { readMixedRecipes } = require('./mixed-forge-recipes')

const REGISTRY = 'minecraft:recipe_serializer'

function createMixedRecipeObserver ({ extensions = new Map(), report = () => {} } = {}) {
  let recipes = new Map()
  let published = 0
  let installed = false
  function install (snapshot, client) {
    if (installed || client.version !== '1.20.1' || !snapshot ||
        snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
      throw new Error('Unsupported mixed Forge recipe registry')
    }
    const ids = new Map(); const identifiers = new Map()
    for (const [key, id] of snapshot.entries) {
      if (!RESOURCE.test(key) || !Number.isInteger(id) || id < 0 || ids.has(id)) {
        throw new Error('Invalid mixed recipe registry key')
      }
      ids.set(id, key); identifiers.set(key, id)
    }
    // Register the numeric inventory exactly as received, not as evidence
    // of knowing a type. Every actual body is decoded below, fail closed.
    const major = '1.20'
    const existing = client.customPackets?.[major] ?? {}
    if (existing.play?.toClient?.types?.packet_declare_recipes) {
      throw new Error('Conflicting mixed recipe reader')
    }
    client.customPackets = {
      ...client.customPackets, [major]: {
        ...existing, play: { ...existing.play, toClient: { ...existing.play?.toClient,
          types: { ...existing.play?.toClient?.types,
            packet_declare_recipes: ['container', [{ name: 'body', type: 'restBuffer' }]]
          } } }
      }
    }
    installed = true
    client.on('declare_recipes', ({ body }) => {
      try {
        const staged = readMixedRecipes(body, extensions)
        for (const entry of staged.recipes.values()) {
          if (!identifiers.has(entry.type)) throw new Error('Recipe not in negotiated Forge registry: ' + entry.type)
        }
        recipes = staged.recipes
        published++
        report('forge_recipe_packet_validated', { recipes: recipes.size, updates: published })
      } catch (error) {
        client.emit('error', error)
      }
    })
    return { ids, identifiers }
  }
  return { install, state: () => ({ count: recipes.size, updates: published }) }
}
module.exports = { REGISTRY, createMixedRecipeObserver }
