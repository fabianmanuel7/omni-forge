'use strict'

const { Reader, RESOURCE, integer } = require('../codecs')

const VILLAGER_PROFESSION = 'minecraft:villager_profession'
const VILLAGER_TYPE = 'minecraft:villager_type'
const PROFESSION_ROWS = 18
const TYPE_ROWS = 7
const MAX_TABLE_BYTES = 16 * 1024
const MAX_ID = 0x7fffffff
const EXACT_TYPES = Object.freeze(['desert', 'jungle', 'plains', 'savanna', 'snow', 'swamp', 'taiga']
  .map(name => 'minecraft:' + name))
const STOCK_PROFESSIONS = Object.freeze([
  'none', 'armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher',
  'leatherworker', 'librarian', 'mason', 'nitwit', 'shepherd', 'toolsmith', 'weaponsmith'
].map(name => 'minecraft:' + name).concat(
  'ae2:fluix_researcher', 'betterarcheology:archeologist', 'wan_ancient_beasts:paleontologist'
))

const evidenceTables = new WeakMap()
const boundViews = new WeakSet()

function parseTable (body, rows, requiredNames) {
  if (!Buffer.isBuffer(body) || body.length === 0 || body.length > MAX_TABLE_BYTES || body.some(byte => byte > 0x7f)) {
    throw new Error('Invalid PW2 native villager table encoding')
  }
  const lines = body.toString('ascii').split('\n')
  if (lines.shift() !== 'name\tid' || lines.length !== rows + 1 || lines.pop() !== '') {
    throw new Error('Unexpected PW2 native villager table shape')
  }
  const byName = new Map()
  const byId = new Map()
  for (const line of lines) {
    const fields = line.split('\t')
    const [name, decimalId] = fields
    const id = Number(decimalId)
    if (fields.length !== 2 || name.length > 256 || !RESOURCE.test(name) || /\s/.test(name) ||
        !/^(0|[1-9][0-9]{0,9})$/.test(decimalId) || !Number.isInteger(id) || id > MAX_ID ||
        byName.has(name) || byId.has(id)) {
      throw new Error('Invalid or duplicate PW2 native villager row')
    }
    const row = Object.freeze({ id, name })
    byName.set(name, row)
    byId.set(id, row)
  }
  if (requiredNames.some(name => !byName.has(name))) throw new Error('Missing stock PW2 native villager entry')
  return { byName, byId }
}

// Lab-only evidence from the original BuiltInRegistries maps for the same
// stock boot as the Forge profession snapshot. No type IDs or modded
// profession IDs are taken from data files for another pack/version.
function createPw2VillagerRegistryEvidence (typeTsv, professionTsv) {
  const types = parseTable(typeTsv, TYPE_ROWS, EXACT_TYPES)
  const professions = parseTable(professionTsv, PROFESSION_ROWS, STOCK_PROFESSIONS)
  const evidence = Object.freeze({ typeCount: types.byName.size, professionCount: professions.byName.size })
  evidenceTables.set(evidence, { types, professions })
  return evidence
}

function checkProfessionSnapshot (snapshot) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== PROFESSION_ROWS ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size !== 0 ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size !== 0 ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length !== 0) {
    throw new Error('Unsupported PW2 villager profession snapshot or remapping')
  }
}

// The Forge profession snapshot provides the connection's numeric IDs.
// It does not contain minecraft:villager_type. This projection resolves
// only profession identities, not VillagerData, work/POI behavior or trades.
function installPw2LiveVillagerProfessions (snapshot) {
  checkProfessionSnapshot(snapshot)
  const byName = new Map()
  const byId = new Map()
  for (const name of STOCK_PROFESSIONS) {
    const id = snapshot.entries.get(name)
    if (!Number.isSafeInteger(id) || id < 0 || id > MAX_ID || byId.has(id)) {
      throw new Error('Invalid or missing stock PW2 villager profession entry: ' + name)
    }
    const row = Object.freeze({ id, name })
    byName.set(name, row)
    byId.set(id, row)
  }
  return Object.freeze({
    registry: VILLAGER_PROFESSION, count: byName.size,
    getProfessionById: id => byId.get(id),
    getProfessionByName: name => byName.get(name)
  })
}

function projectPw2VillagerData (snapshot, evidence) {
  const tables = evidenceTables.get(evidence)
  if (!tables) throw new Error('Expected same-boot PW2 villager registry evidence')
  checkProfessionSnapshot(snapshot)
  const { types, professions } = tables
  for (const [name, row] of professions.byName) {
    if (snapshot.entries.get(name) !== row.id) throw new Error('PW2 profession IDs disagree with same-boot native writer table')
  }
  const view = Object.freeze({
    registry: VILLAGER_PROFESSION,
    typeRegistry: VILLAGER_TYPE,
    count: professions.byName.size,
    typeCount: types.byName.size,
    getProfessionById: id => professions.byId.get(id),
    getProfessionByName: name => professions.byName.get(name),
    getTypeById: id => types.byId.get(id),
    getTypeByName: name => types.byName.get(name)
  })
  boundViews.add(view)
  return view
}

function makePw2VillagerProfessionInstaller (typeTsv, professionTsv) {
  const evidence = createPw2VillagerRegistryEvidence(typeTsv, professionTsv)
  return snapshot => projectPw2VillagerData(snapshot, evidence)
}

// Raw EntityDataSerializers.VILLAGER_DATA value body only: no enclosing
// entity id, metadata index, serializer discriminator or update terminator.
// This is typed metadata observation, not AI, trades, or a network handler.
function decodePw2VillagerData (body, view) {
  if (!boundViews.has(view)) throw new Error('Expected a bound PW2 villager data view')
  if (!Buffer.isBuffer(body) || body.length > 15) throw new Error('Invalid PW2 VillagerData body size')
  const reader = new Reader(body)
  const typeId = reader.count(MAX_ID)
  const professionId = reader.count(MAX_ID)
  const level = reader.count(MAX_ID)
  reader.finish()
  const type = view.getTypeById(typeId)
  const profession = view.getProfessionById(professionId)
  if (!type || !profession) throw new Error('Unknown PW2 VillagerData registry ID')
  if (level === 0) throw new Error('Invalid PW2 VillagerData level')
  return Object.freeze({ type, profession, level })
}

function encodePw2VillagerData (value, view) {
  if (!boundViews.has(view)) throw new Error('Expected a bound PW2 villager data view')
  const type = view.getTypeByName(value?.type?.name)
  const profession = view.getProfessionByName(value?.profession?.name)
  if (!type || !profession || value.type.id !== type.id || value.profession.id !== profession.id) {
    throw new Error('Unbound PW2 VillagerData registry entries')
  }
  if (!Number.isSafeInteger(value.level) || value.level < 1 || value.level > MAX_ID) {
    throw new Error('Invalid PW2 VillagerData level')
  }
  return Buffer.concat([integer(type.id), integer(profession.id), integer(value.level)])
}

module.exports = {
  VILLAGER_PROFESSION, VILLAGER_TYPE, createPw2VillagerRegistryEvidence, projectPw2VillagerData,
  makePw2VillagerProfessionInstaller, installPw2LiveVillagerProfessions, decodePw2VillagerData, encodePw2VillagerData
}
