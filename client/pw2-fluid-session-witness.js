'use strict'

const { createHash } = require('node:crypto')
const {
  FLUID, FLUID_TYPE, STOCK_COUNTS, projectPw2FluidRegistry, decodePw2FluidRegistries
} = require('./addons/pw2-fluid-registries')

const AUTHORITY_MAX_BYTES = 8192
const STOCK_RELATIONS_BYTES = 2558
// The original getFluidType() name-to-name table was identical in both
// audited stock PW2 9.3.0 boots. Pin its semantics, not either boot's IDs.
const STOCK_RELATIONS_HASH = '961ad40d6dc29eb9290aeb6430f33784940a5ee675e7fed68fbe66a7b94308bc'
const NATIVE_ID = /^(?:0|[1-9][0-9]{0,9})$/
const witnesses = new WeakSet()

function invalid (what) {
  throw new Error('Invalid PW2 fluid witness ' + what)
}

function verifyAuthority (bytes, fluids, types) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > AUTHORITY_MAX_BYTES) invalid('authority size')
  const rows = bytes.toString('latin1').split('\n')
  if (rows.shift() !== 'registry\tname\tid' || rows.pop() !== '' || rows.length !== fluids.count + types.count) {
    invalid('authority header or census')
  }
  const fluidRows = []
  let offset = 0
  for (const registry of [fluids, types]) {
    let last = ''
    for (let i = 0; i < registry.count; i++) {
      const row = rows[offset++].split('\t')
      if (row.length !== 3 || row[0] !== registry.registry || row[1] <= last || !NATIVE_ID.test(row[2])) {
        invalid('authority order or row')
      }
      const [, name, textId] = row
      const id = Number(textId)
      const found = registry.getByName(name)
      if (!found || found.id !== id || registry.getById(id) !== found) invalid('authority identity or native ID')
      if (registry.registry === FLUID) fluidRows.push(found)
      last = name
    }
  }
  return fluidRows
}

// Use only original writers from one approved loopback boot. The later
// forge:fluid_type frame is used here as detached relation evidence, not
// registered or acknowledged as a live session's fluid type registry.
function makePw2FluidSessionWitness (fluidFrame, fluidTypeFrame, relationsTsv, authorityTsv) {
  if (!Buffer.isBuffer(relationsTsv) || relationsTsv.length !== STOCK_RELATIONS_BYTES ||
      createHash('sha256').update(relationsTsv).digest('hex') !== STOCK_RELATIONS_HASH) {
    invalid('stock relation evidence')
  }
  const evidence = decodePw2FluidRegistries(fluidFrame, fluidTypeFrame, relationsTsv)
  const { fluids, fluidTypes, relationCount, typeForFluid } = evidence
  if (relationCount !== STOCK_COUNTS[FLUID] || fluidTypes.registry !== FLUID_TYPE) invalid('relation census')
  const rows = verifyAuthority(authorityTsv, fluids, fluidTypes)
  const installed = Object.freeze({
    registry: fluids.registry,
    count: fluids.count,
    getById: fluids.getById,
    getByName: fluids.getByName,
    relationCount,
    typeForFluid
  })
  const preview = Object.freeze({
    registry: fluids.registry,
    count: fluids.count,
    getById: fluids.getById,
    getByName: fluids.getByName,
    install (snapshot) {
      const incoming = projectPw2FluidRegistry(FLUID, snapshot)
      for (const row of rows) {
        const match = incoming.getByName(row.name)
        if (!match || match.id !== row.id || incoming.getById(row.id) !== match) invalid('snapshot identity or native ID')
      }
      return installed
    }
  })
  witnesses.add(preview)
  return preview
}

function isPw2FluidSessionWitness (value) {
  return witnesses.has(value)
}

module.exports = {
  PW2_FLUID_AUTHORITY_MAX_BYTES: AUTHORITY_MAX_BYTES,
  makePw2FluidSessionWitness,
  isPw2FluidSessionWitness
}
