'use strict'
const { createHash } = require('node:crypto')
const { Reader, MAX_PACKET } = require('../codecs')
const { readForgeIngredient, readForgeSlot } = require('./create-recipes')
const MOD_SHA256 = '6bf5887393268e88ec76dff95af4742277bf955d5130464d4ccf792aed9ab6e8'
const MIRROR = ['all', 'diagonal', 'horizontal', 'none', 'vertical']
const TYPES = ['crafttweaker:script', 'crafttweaker:shaped', 'crafttweaker:shapeless']

function readCraftTweakerRecipe (type, buffer, offset = 0) {
  if (!Buffer.isBuffer(buffer) || !Number.isInteger(offset) || offset < 0 || offset > buffer.length) throw new Error('Invalid CraftTweaker buffer')
  const r = new Reader(buffer.subarray(offset, Math.min(buffer.length, offset + MAX_PACKET)))
  function next (read) {
    const res = read(r.buffer, r.pos)
    r.take(res.size)
    return res.value
  }
  if (type === TYPES[0]) {
    const fileName = r.string(32767 * 3)
    if (fileName.length > 32767) throw new Error('CraftTweaker file name limit')
    const count = r.count(256)
    const hasher = createHash('sha256')
    let characters = 0
    for (let i = 0; i < count; i++) {
      const chunk = r.string(4095 * 3)
      if (chunk.length > 4095) throw new Error('CraftTweaker script chunk exceeds Java limit')
      hasher.update(chunk)
      characters += chunk.length
    }
    // Keep metadata only. These bytes are never evaluated, printed or saved.
    return { value: { fileName, chunks: count, characters, sha256: hasher.digest('hex') }, size: r.pos }
  }
  if (type === TYPES[1] || type === TYPES[2]) {
    let width; let height; let mirror
    let count
    if (type === TYPES[1]) {
      height = r.count(64)
      width = r.count(64)
      count = height * width
    } else count = r.count(256)
    if (!count || count > 256) throw new Error('CraftTweaker recipe dimensions exceed limit')
    const ingredients = Array.from({ length: count }, () => next(readForgeIngredient))
    if (type === TYPES[1]) mirror = MIRROR[r.count(MIRROR.length - 1)]
    const result = next(readForgeSlot)
    return { value: { width, height, ingredients, mirror, result }, size: r.pos }
  }
  throw new Error('Unsupported CraftTweaker serializer: ' + type)
}
module.exports = { TYPES, MOD_SHA256, readCraftTweakerRecipe }
