'use strict'
// Inspect an OFFLINE index emitted by the Java fixture, not live wire traffic.
// A Java index permits independent entry tests; a live client has no index
// and must fail the whole packet on an unknown payload layout.
const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { Reader, RESOURCE } = require('../client/codecs')
const { readMixedRecipes } = require('../client/addons/mixed-forge-recipes')
const [packetFile, indexFile] = process.argv.slice(2)
if (!packetFile || !indexFile || statSync(packetFile).size > 16 * 1024 * 1024 || statSync(indexFile).size > 4 * 1024 * 1024) {
  throw new Error('Expected bounded local recipe packet and matching Java index')
}
const packet = readFileSync(packetFile)
const rows = readFileSync(indexFile, 'utf8').trim().split('\n')
const prefix = new Reader(packet.subarray(0, 5))
const count = prefix.count(20000)
assert.equal(rows.length, count)
let previous = prefix.pos
const counts = new Map()
for (const row of rows) {
  const [startRaw, endRaw, serializer, id] = row.split('\t')
  const start = Number(startRaw); const end = Number(endRaw)
  if (start !== previous || !Number.isSafeInteger(end) || end <= start || end > packet.length ||
      !RESOURCE.test(serializer) || !RESOURCE.test(id)) throw new Error('Invalid Java recipe index entry')
  previous = end
  const type = counts.get(serializer) ?? { total: 0, verified: 0, notImplemented: 0, rejected: 0, firstError: null }
  type.total++
  const entry = packet.subarray(start, end)
  const idFields = new Reader(entry)
  assert.equal(idFields.resource(), serializer)
  assert.equal(idFields.resource(), id)
  try {
    const decoded = readMixedRecipes(Buffer.concat([Buffer.from([1]), entry]))
    assert.equal(decoded.recipes.get(id).type, serializer)
    type.verified++
  } catch (error) {
    if (/Unimplemented Forge recipe serializer/.test(error.message)) type.notImplemented++
    else type.rejected++
    if (!type.firstError) type.firstError = error.cause?.message ?? error.message
  }
  counts.set(serializer, type)
}
assert.equal(previous, packet.length)
const totals = { entries: count, serializersSeen: counts.size, verified: 0, notImplemented: 0, rejected: 0 }
for (const t of counts.values()) {
  totals.verified += t.verified
  totals.notImplemented += t.notImplemented
  totals.rejected += t.rejected
}
console.log(JSON.stringify({
  event: 'java_indexed_recipe_coverage', totals,
  packetSha256: createHash('sha256').update(packet).digest('hex'),
  bySerializer: Object.fromEntries([...counts].sort(([a], [b]) => a.localeCompare(b, 'en')))
}))
