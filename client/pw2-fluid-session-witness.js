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
const NATIVE_ID = /^(?:0|[1-9][0-9]{0,9})(?![\s\S])/
const witnesses = new WeakMap()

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
  const typeRows = []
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
      else typeRows.push(found)
      last = name
    }
  }
  return { fluidRows, typeRows }
}

function verifySnapshot (registry, snapshot, rows) {
  const incoming = projectPw2FluidRegistry(registry, snapshot)
  for (const row of rows) {
    const match = incoming.getByName(row.name)
    if (!match || match.id !== row.id || incoming.getById(row.id) !== match) invalid('snapshot identity or native ID')
  }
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
  const { fluidRows, typeRows } = verifyAuthority(authorityTsv, fluids, fluidTypes)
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
      verifySnapshot(FLUID, snapshot, fluidRows)
      return installed
    }
  })
  witnesses.set(preview, (snapshot, priorFluidView) => {
    if (priorFluidView !== installed) invalid('requires exact prior installed fluid view')
    verifySnapshot(FLUID_TYPE, snapshot, typeRows)
    const byType = new Map()
    // This inverts the 52 witnessed native IForgeFluid#getFluidType()
    // relationships, not matching names/IDs or inferring that fluids merge.
    for (const row of fluidRows) {
      const type = typeForFluid(row.id)
      if (!type || fluidTypes.getByName(type.name) !== type || fluidTypes.getById(type.id) !== type) {
        invalid('reverse relation identity')
      }
      if (!byType.has(type)) byType.set(type, [])
      byType.get(type).push(row)
    }
    if (byType.size !== typeRows.length || typeRows.some(row => !byType.has(row))) invalid('reverse relation census')
    for (const grouped of byType.values()) Object.freeze(grouped)
    return Object.freeze({
      registry: FLUID_TYPE,
      count: fluidTypes.count,
      relationCount,
      getById: fluidTypes.getById,
      getByName: fluidTypes.getByName,
      fluidsForType (nameOrId) {
        const type = typeof nameOrId === 'number' ? fluidTypes.getById(nameOrId) : fluidTypes.getByName(nameOrId)
        return byType.get(type)
      }
    })
  })
  return preview
}

function isPw2FluidSessionWitness (value) {
  return witnesses.has(value)
}

// Separate #21 opt-in. Neither the evidence preview nor the installed
// #14 fluid view exposes the type registry before the #21 snapshot arrives.
function installPw2FluidTypeView (snapshot, witness, installedFluidView) {
  const install = witnesses.get(witness)
  if (!install) invalid('requires branded witness')
  return install(snapshot, installedFluidView)
}

module.exports = {
  PW2_FLUID_AUTHORITY_MAX_BYTES: AUTHORITY_MAX_BYTES,
  makePw2FluidSessionWitness,
  isPw2FluidSessionWitness,
  installPw2FluidTypeView
}
