'use strict'

const { Reader, MAX_PACKET } = require('../codecs')
const { readForgeIngredient, readForgeSlot } = require('./create-recipes')

const JAR_SHA256 = Object.freeze({
  core: 'b9262af063edc20459262d3e99890f0a3ea68c86eeddebe63c806ce386079a96',
  backpacks: '1e241870bc8aab7b709847e447156e12abc44d727ed7954b1c618da74347aa3b'
})
const SHAPED = new Set([
  'sophisticatedcore:upgrade_next_tier',
  'sophisticatedbackpacks:backpack_upgrade',
  'sophisticatedbackpacks:basic_backpack'
])
const SMITHING = 'sophisticatedbackpacks:smithing_backpack_upgrade'
const SPECIAL = new Set(['sophisticatedcore:upgrade_clear', 'sophisticatedbackpacks:backpack_dye'])
const TYPES = Object.freeze([...SHAPED, SMITHING, ...SPECIAL])

function readSophisticatedRecipe (type, packet, offset = 0) {
  if (!Buffer.isBuffer(packet) || !Number.isSafeInteger(offset) || offset < 0 || offset > packet.length) {
    throw new Error('Invalid Sophisticated recipe buffer/offset')
  }
  const r = new Reader(packet.subarray(offset, offset + MAX_PACKET))
  const observe = decode => {
    const result = decode(r.buffer, r.pos)
    r.take(result.size)
    return result.value
  }
  const ingredient = () => observe(readForgeIngredient)
  const slot = () => observe(readForgeSlot)
  const category = () => r.count(3)
  let value

  // RecipeWrapperSerializer delegates directly to the composed serializer.
  // The outer serializer kind is already supplied by ClientboundUpdateRecipesPacket.
  if (SHAPED.has(type)) {
    const width = r.count(64)
    const height = r.count(64)
    if (!width || !height || width * height > 256) throw new Error('Invalid Sophisticated shaped dimensions')
    const group = r.string(32767 * 3)
    if (group.length > 32767) throw new Error('Oversized Sophisticated recipe group')
    value = {
      width,
      height,
      group,
      category: category(),
      ingredients: Array.from({ length: width * height }, ingredient),
      result: slot(),
      showNotification: r.bool()
    }
  } else if (type === SMITHING) {
    value = { template: ingredient(), base: ingredient(), addition: ingredient(), result: slot() }
  } else if (SPECIAL.has(type)) {
    value = { category: category() }
  } else {
    throw new Error('Unsupported Sophisticated recipe serializer ' + type)
  }
  return { value, size: r.pos }
}

function sophisticatedRecipeReaders () {
  return new Map(TYPES.map(type => [type, (packet, offset) => readSophisticatedRecipe(type, packet, offset)]))
}

module.exports = { JAR_SHA256, TYPES, readSophisticatedRecipe, sophisticatedRecipeReaders }
