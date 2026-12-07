'use strict'

const { Reader } = require('./codecs')
const {
  PAINTINGS, RESTRICTIONS, decodePw2TwilightDatapackRegistries
} = require('./addons/pw2-twilight-datapack')
const { takePw2DimensionNbt } = require('./addons/pw2-login-frame-nbt')

const PW2_TF_ENFORCEMENT_REGISTRY = 'twilightforest:enforcement'
const PW2_TF_ENFORCEMENT_NAMES = Object.freeze([
  'acid_rain', 'darkness', 'fire', 'frost', 'hunger'
].map(path => 'twilightforest:' + path))

// Stock restriction names/references from the original Twilight Forest datapack.
// Numeric IDs are not pinned: they come from the supplied native same-boot tables.
const EXPECTED = Object.freeze({
  'twilightforest:dark_forest': 'twilightforest:darkness',
  'twilightforest:dark_forest_center': 'twilightforest:darkness',
  'twilightforest:final_plateau': 'twilightforest:acid_rain',
  'twilightforest:fire_swamp': 'twilightforest:fire',
  'twilightforest:glacier': 'twilightforest:frost',
  'twilightforest:highlands': 'twilightforest:acid_rain',
  'twilightforest:snowy_forest': 'twilightforest:frost',
  'twilightforest:swamp': 'twilightforest:hunger',
  'twilightforest:thornlands': 'twilightforest:acid_rain'
})
const PW2_TF_ENFORCEMENT_RESTRICTIONS = Object.freeze(Object.keys(EXPECTED))
const PW2_TF_ENFORCEMENT_MAX_AUTHORITY = 256
const PW2_TF_ENFORCEMENT_MAX_REFERENCES = 2048
const PW2_TF_ENFORCEMENT_MAX_NBT = 64 * 1024

function fail (detail) {
  throw new Error('Invalid PW2 Twilight enforcement proof: ' + detail)
}

function rows (buffer, header, names, length, max, source) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > max) fail(source + ' size')
  const lines = buffer.toString('latin1').split('\n')
  if (lines.pop() !== '' || lines.shift() !== header || lines.length !== names.length) fail(source + ' table')
  return lines.map((line, i) => {
    const parts = line.split('\t')
    if (parts.length !== length || parts[0] !== names[i]) fail(source + ' row name or order')
    return parts
  })
}

function id (text, source) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(text) || Number(text) > 0x7fffffff) fail(source + ' ID')
  return Number(text)
}

function readOriginalRestrictions (nbt) {
  if (!Buffer.isBuffer(nbt) || nbt.length < 4 || nbt.length > PW2_TF_ENFORCEMENT_MAX_NBT) fail('NBT size')
  // Reuse the exact, bounded 1.20.1 physical compound parser. An exact
  // decode/encode round-trip disallows duplicate fields normalized by NBT objects.
  const reader = new Reader(nbt)
  takePw2DimensionNbt(reader)
  reader.finish()
  const { proto } = require('prismarine-nbt')
  const parsed = proto.parsePacketBuffer('nbt', nbt)
  if (parsed.metadata.size !== nbt.length || !proto.createPacketBuffer('nbt', parsed.data).equals(nbt)) fail('NBT round-trip')
  const root = parsed.data?.value
  if (!root || Object.keys(root).length !== 2 || !Object.hasOwn(root, PAINTINGS) || !Object.hasOwn(root, RESTRICTIONS)) {
    fail('NBT twilight roots')
  }
  return decodePw2TwilightDatapackRegistries(parsed.data).get(RESTRICTIONS).byName
}

// Interpret only immutable detached ResourceKey references. This does
// not execute Enforcement consumers, apply progression or advertise a channel.
function makePw2TfEnforcementInstaller (authorityTsv, restrictionsTsv, twilightNbt) {
  const byName = new Map()
  const byId = new Map()
  for (const [name, rawId] of rows(authorityTsv, 'name\tid', PW2_TF_ENFORCEMENT_NAMES, 2,
    PW2_TF_ENFORCEMENT_MAX_AUTHORITY, 'native authority')) {
    const typeId = id(rawId, 'native enforcement')
    if (byId.has(typeId)) fail('duplicate enforcement ID')
    const type = Object.freeze({ name, id: typeId })
    byName.set(name, type)
    byId.set(typeId, type)
  }
  const references = rows(restrictionsTsv, 'restriction\tregistryId\tenforcement', PW2_TF_ENFORCEMENT_RESTRICTIONS, 3,
    PW2_TF_ENFORCEMENT_MAX_REFERENCES, 'native restrictions')
  const original = readOriginalRestrictions(twilightNbt)
  const restrictions = new Map()
  const seen = new Set()
  for (const [name, rawId, enforcement] of references) {
    const restrictionId = id(rawId, 'native restriction')
    const type = byName.get(enforcement)
    const record = original.get(name)
    if (!type || enforcement !== EXPECTED[name] || record?.id !== restrictionId || record.definition.enforcement !== enforcement) {
      fail('native and NBT restriction mismatch for ' + name)
    }
    restrictions.set(name, Object.freeze({ name, id: restrictionId, enforcement, type }))
    seen.add(type)
  }
  if (seen.size !== byName.size) fail('incomplete stock enforcement coverage')
  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== byName.size ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) fail('expected full snapshot with no remaps')
    for (const [name, type] of byName) {
      if (snapshot.entries.get(name) !== type.id) fail('snapshot differs from native authority')
    }
    return Object.freeze({
      registry: PW2_TF_ENFORCEMENT_REGISTRY,
      count: byName.size,
      restrictionCount: restrictions.size,
      getByName: name => byName.get(name),
      getById: key => byId.get(key),
      getRestriction: name => restrictions.get(name)
    })
  }
}

module.exports = {
  PW2_TF_ENFORCEMENT_REGISTRY,
  PW2_TF_ENFORCEMENT_NAMES,
  PW2_TF_ENFORCEMENT_RESTRICTIONS,
  PW2_TF_ENFORCEMENT_MAX_AUTHORITY,
  PW2_TF_ENFORCEMENT_MAX_REFERENCES,
  PW2_TF_ENFORCEMENT_MAX_NBT,
  makePw2TfEnforcementInstaller
}
