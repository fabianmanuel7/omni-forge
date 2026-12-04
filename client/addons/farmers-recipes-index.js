#!/usr/bin/env node
'use strict'

// Verification of exact Java-indexed offline entries. An index may establish
// a body boundary only in the fixture; a live mixed decoder does not have one.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { Reader, RESOURCE } = require('../codecs')
const { TYPES, farmersRecipeReaders } = require('./farmers-recipes')
const { readMixedRecipes } = require('./mixed-forge-recipes')

const [packetFile, indexFile] = process.argv.slice(2)
if (!packetFile || !indexFile || fs.statSync(packetFile).size > 16 * 1024 * 1024 ||
    fs.statSync(indexFile).size > 4 * 1024 * 1024) {
  throw new Error('Usage: node farmers-recipes-index.js BOUNDED_JAVA_PACKET.match BOUNDED_JAVA_INDEX.tsv')
}
const packet = fs.readFileSync(packetFile)
const index = fs.readFileSync(indexFile, 'utf8')
const rows = index.trim().split('\n')
const prefix = new Reader(packet.subarray(0, 5))
const count = prefix.count(20000)
assert.equal(rows.length, count)
let previous = prefix.pos
const extensions = farmersRecipeReaders()
const verified = Object.fromEntries(TYPES.map(type => [type, 0]))
for (const row of rows) {
  const fields = row.split('\t')
  const [startText, endText, type, id] = fields
  const start = Number(startText)
  const end = Number(endText)
  if (fields.length !== 4 || !/^\d+$/.test(startText) || !/^\d+$/.test(endText) ||
      start !== previous || !Number.isSafeInteger(end) || end <= start || end > packet.length ||
      !RESOURCE.test(type) || !RESOURCE.test(id)) throw new Error('Invalid Java-indexed recipe entry')
  previous = end
  if (!extensions.has(type)) continue
  const entry = packet.subarray(start, end)
  const header = new Reader(entry)
  assert.equal(header.resource(), type)
  assert.equal(header.resource(), id)
  const decoded = readMixedRecipes(Buffer.concat([Buffer.from([1]), entry]), extensions)
  assert.ok(decoded.recipes.has(id))
  assert.equal(decoded.recipes.get(id).type, type)
  verified[type]++
}
assert.equal(previous, packet.length)
console.log(JSON.stringify({
  event: 'farmers_recipe_index_verified', entriesInIndex: count, verified,
  verifiedTotal: Object.values(verified).reduce((a, b) => a + b, 0),
  packetSHA256: createHash('sha256').update(packet).digest('hex'),
  indexSHA256: createHash('sha256').update(index).digest('hex')
}))
