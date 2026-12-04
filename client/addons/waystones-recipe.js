'use strict'

const RECIPE = 'waystones:warp_plate'

// This serializer has an output slot FIRST, then one ingredient and a
// VarInt-counted list of secondary ingredients. It is not a crafting recipe.
function waystonesRecipeTypes () {
  return new Map([[RECIPE, ['container', [
    { name: 'result', type: 'slot' },
    { name: 'primary', type: 'ingredient' },
    { name: 'secondary', type: ['array', { countType: 'varint', type: 'ingredient' }] }
  ]]]])
}

function validateWaystonesRecipe (fields) {
  if (!fields || !fields.result?.present || !Array.isArray(fields.primary) || !fields.primary.length ||
      fields.primary.length > 4096 || !Array.isArray(fields.secondary) || fields.secondary.length < 1 ||
      fields.secondary.length > 4 || fields.secondary.some(row => !Array.isArray(row) || !row.length || row.length > 4096)) {
    throw new Error('Invalid Waystones warp plate recipe fields')
  }
  return fields
}

module.exports = { RECIPE, waystonesRecipeTypes, validateWaystonesRecipe }
