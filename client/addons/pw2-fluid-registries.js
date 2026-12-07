'use strict'

const { Reader } = require('../codecs')

const FLUID = 'minecraft:fluid'
const FLUID_TYPE = 'forge:fluid_type'
const STOCK_COUNTS = Object.freeze({ [FLUID]: 52, [FLUID_TYPE]: 25 })
const MAX_FRAME_BYTES = 4096
const MAX_RELATIONS_BYTES = 32 * 1024
const MAX_ID = 0x7fffffff
const RESOURCE = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/

function invalid (field) {
  throw new Error('Unsupported PW2 fluid registry ' + field)
}

function nameOf (value, field) {
  if (typeof value !== 'string' || value.length > 256 || /\s/.test(value) || !RESOURCE.test(value)) invalid(field)
  return value
}

function resource (reader) {
  // Names are ASCII resource identifiers. Avoid Unicode/BOM normalization.
  return nameOf(reader.bytes(256).toString('latin1'), 'resource name')
}

function expectedCount (registry) {
  if (!Object.hasOwn(STOCK_COUNTS, registry)) invalid('key')
  return STOCK_COUNTS[registry]
}

function projectPw2FluidRegistry (registry, snapshot) {
  const count = expectedCount(registry)
  if (!snapshot || !(snapshot.entries instanceof Map) || snapshot.entries.size !== count ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size !== 0 ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size !== 0 ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length !== 0) invalid('snapshot shape or remapping')
  const names = new Map()
  const ids = new Map()
  for (const [name, id] of snapshot.entries) {
    nameOf(name, 'entry name')
    if (!Number.isInteger(id) || id < 0 || id > MAX_ID || ids.has(id) || names.has(name)) invalid('entry ID or duplicate')
    const row = Object.freeze({ id, name })
    ids.set(id, row)
    names.set(name, row)
  }
  return Object.freeze({
    registry,
    count,
    getById: id => ids.get(id),
    getByName: name => names.get(name)
  })
}

// Exact inner FML3 ID-3 Forge registry frame, without the outer login wrapper.
function decodePw2FluidRegistryFrame (bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_FRAME_BYTES) invalid('frame length')
  const reader = new Reader(bytes)
  if (reader.byte() !== 3) invalid('frame discriminator')
  const registry = resource(reader)
  const count = expectedCount(registry)
  if (!reader.bool() || reader.count(count) !== count) invalid('missing snapshot or stock count')
  const entries = new Map()
  for (let i = 0; i < count; i++) {
    const name = resource(reader)
    if (entries.has(name)) invalid('duplicate name')
    entries.set(name, reader.count(MAX_ID))
  }
  if (reader.count(1) || reader.count(1) || reader.count(1)) invalid('unsupported remapping')
  reader.finish()
  return projectPw2FluidRegistry(registry, { entries, aliases: new Map(), overrides: new Map(), blocked: [] })
}

function observedTypes (bytes, fluids, types) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_RELATIONS_BYTES) invalid('relations length')
  // This projection must come from the same stock boot as the two frames.
  // It is a separately supplied native object relation, not part of either packet.
  const lines = bytes.toString('latin1').split('\n')
  if (lines.at(-1) === '') lines.pop()
  if (lines.length !== fluids.count + 1 || lines[0] !== 'fluid\ttype') invalid('relations census or header')
  const byFluidId = new Map()
  let previous = ''
  for (let i = 1; i < lines.length; i++) {
    const columns = lines[i].split('\t')
    if (columns.length !== 2) invalid('relations row')
    const [fluid, type] = columns
    nameOf(fluid, 'relation fluid')
    nameOf(type, 'relation fluid type')
    if (fluid <= previous) invalid('unordered or duplicate relations')
    previous = fluid
    const registered = fluids.getByName(fluid)
    const kind = types.getByName(type)
    if (!registered || !kind || byFluidId.has(registered.id)) invalid('relations target')
    byFluidId.set(registered.id, kind)
  }
  return byFluidId
}

function decodePw2FluidRegistries (fluidFrame, fluidTypeFrame, relationsTsv) {
  const fluids = decodePw2FluidRegistryFrame(fluidFrame)
  const fluidTypes = decodePw2FluidRegistryFrame(fluidTypeFrame)
  if (fluids.registry !== FLUID || fluidTypes.registry !== FLUID_TYPE) invalid('pair order')
  const relations = relationsTsv === undefined ? undefined : observedTypes(relationsTsv, fluids, fluidTypes)
  return Object.freeze({
    fluids,
    fluidTypes,
    relationCount: relations?.size ?? 0,
    typeForFluid (nameOrId) {
      const from = typeof nameOrId === 'number' ? fluids.getById(nameOrId) : fluids.getByName(nameOrId)
      // Equal names or equal numeric IDs in distinct registry namespaces do
      // not establish a relationship. Even a shared FluidType is not isSame.
      return from === undefined ? undefined : relations?.get(from.id)
    }
  })
}

module.exports = {
  FLUID, FLUID_TYPE, STOCK_COUNTS, MAX_FRAME_BYTES, MAX_RELATIONS_BYTES,
  projectPw2FluidRegistry, decodePw2FluidRegistryFrame, decodePw2FluidRegistries
}
