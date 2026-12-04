'use strict'

// Standalone read-only adapters for four exact Fossil Forge recipe bodies.
// This module does not modify minecraft-protocol's shared/default schemas.
const { Reader, MAX_PACKET } = require('../codecs')
const { readForgeIngredient, readForgeSlot } = require('./create-recipes')

const JAR_SHA256 = 'e880ec182c1609ee85d56fc90df8017c75d095c4e2befab6581290a22f62ca03'
const FUEL_TYPES = Object.freeze(['fossil:culture_vat', 'fossil:worktable'])
const WEIGHTED_TYPES = Object.freeze(['fossil:analyzer', 'fossil:sifter'])
const TYPES = Object.freeze([...FUEL_TYPES, ...WEIGHTED_TYPES])
const MAX_OUTPUTS = 2048

function readFossilRecipe (type, packet, offset = 0) {
  if (!TYPES.includes(type)) throw new Error('Unsupported Fossil recipe serializer: ' + type)
  if (!Buffer.isBuffer(packet) || !Number.isSafeInteger(offset) || offset < 0 || offset > packet.length) {
    throw new Error('Invalid Fossil recipe buffer/offset')
  }
  const r = new Reader(packet.subarray(offset, offset + MAX_PACKET))
  function readNested (decode) {
    const result = decode(r.buffer, r.pos)
    if (!Number.isSafeInteger(result?.size) || result.size < 1) throw new Error('Invalid nested Fossil recipe field size')
    r.take(result.size)
    return result.value
  }
  const input = readNested(readForgeIngredient)
  if (FUEL_TYPES.includes(type)) {
    const fuel = readNested(readForgeIngredient)
    const result = readNested(readForgeSlot)
    const durationTicks = r.take(4).readInt32BE(0)
    const fuelDurationTicks = r.take(4).readInt32BE(0)
    return { value: { input, fuel, result, durationTicks, fuelDurationTicks }, size: r.pos }
  }
  const count = r.count(MAX_OUTPUTS)
  const weightedOutputs = []
  let previous = -Infinity
  for (let i = 0; i < count; i++) {
    // The Java writer serializes sorted NavigableMap keys (cumulative
    // thresholds), not standalone per-item probabilities. Keep exact f64s.
    const threshold = r.take(8).readDoubleBE(0)
    if (!Number.isFinite(threshold) || threshold < 0 || threshold <= previous) {
      throw new Error('Invalid Fossil weighted output threshold')
    }
    previous = threshold
    weightedOutputs.push({ threshold, stack: readNested(readForgeSlot) })
  }
  return { value: { input, weightedOutputs }, size: r.pos }
}

function createFossilRecipeReaders () {
  return new Map(TYPES.map(type => [type, (packet, offset) => readFossilRecipe(type, packet, offset)]))
}

module.exports = { JAR_SHA256, TYPES, FUEL_TYPES, WEIGHTED_TYPES, readFossilRecipe, createFossilRecipeReaders }
