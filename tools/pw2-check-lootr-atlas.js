#!/usr/bin/env node
'use strict'

// Isolated compatibility check: use the exported Forge entity IDs to drive
// the existing passive Lootr projection, without a socket or FML registration.
const fs = require('node:fs')
const path = require('node:path')
const { integer } = require('../client/codecs')
const { CART_TYPE, ENTITY_REGISTRY, installLootrEntityRegistry, createLootrCartProjection } = require('../client/addons/lootr-spawn')
const { verifyDisk, verifyInstrumentedStatus } = require('./pw2-verify-registry-export')

function checkLootr (source) {
  const entries = new Map()
  const ids = new Map()
  for (const row of source.split('\n')) {
    const [registry, idRaw, name] = row.split('\t')
    if (registry !== ENTITY_REGISTRY) continue
    const id = Number(idRaw)
    if (!/^(0|[1-9][0-9]*)$/.test(idRaw) || !Number.isSafeInteger(id) ||
        ids.has(id) || entries.has(name)) throw new Error('Invalid PW2 entity atlas row')
    entries.set(name, id); ids.set(id, name)
  }
  if (!entries.has(CART_TYPE)) throw new Error('No Lootr cart in exported PW2 entity registry')
  const expectedAtlas = Object.freeze({ entityCount: ids.size, entityName: id => ids.get(id) })
  const snapshot = { entries, aliases: new Map(), overrides: new Map(), blocked: [] }
  const registry = installLootrEntityRegistry(snapshot, expectedAtlas)
  const projection = createLootrCartProjection(registry)
  const typeId = registry.typeIdFor(CART_TYPE)
  // A synthetic v47.4.20 spawn envelope with the observed cart type ID;
  // zero position/velocity plus no additional entity data.
  const payload = Buffer.concat([integer(0), integer(typeId), Buffer.alloc(54)])
  const result = projection.receiveForgeCartSpawn(payload)
  if (result.typeId !== typeId || result.type !== CART_TYPE || projection.state().known.size !== 1) {
    throw new Error('Lootr failed to project a cart from the exported registry')
  }
  projection.resetWorld()
  if (projection.state().known.size !== 0) throw new Error('Lootr retained an entity after world reset')
  return { entityTypes: ids.size, cartTypeId: typeId, projectionVerified: true, joinVerified: false }
}

async function main () {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/pw2-check-lootr-atlas.js RESULTS_SUBDIRECTORY')
  const dir = path.resolve(process.argv[2])
  verifyInstrumentedStatus(JSON.parse(fs.readFileSync(path.join(dir, 'inventory.json'), 'utf8')))
  const report = await verifyDisk(dir)
  const metadata = fs.readFileSync(path.join(dir, 'pw2-forge-registry-metadata.tsv'), 'utf8')
  if (metadata.split('\n').some(row => row.startsWith(ENTITY_REGISTRY + '\t'))) {
    throw new Error('PW2 entity registry contains remappings not supported by the Lootr adapter')
  }
  const result = checkLootr(fs.readFileSync(path.join(dir, 'pw2-forge-registries.tsv'), 'utf8'))
  if (report.registries[ENTITY_REGISTRY] !== result.entityTypes) throw new Error('Entity registry count changed')
  console.log(JSON.stringify(result, null, 2))
}

if (require.main === module) main().catch(err => {
  console.error(err.message)
  process.exitCode = 1
})

module.exports = { checkLootr }
