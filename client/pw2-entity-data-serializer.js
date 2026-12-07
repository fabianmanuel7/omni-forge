'use strict'

const { createHash } = require('node:crypto')
const { integer, str } = require('./codecs')
const { PW2_PAINTING_VARIANT_COUNT, PW2_PAINTING_VARIANT_REGISTRY } = require('./pw2-painting-variant')

const PW2_ENTITY_DATA_SERIALIZER_REGISTRY = 'forge:entity_data_serializers'
const PW2_ENTITY_DATA_SERIALIZER_COUNT = 22
const PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY = 4096
const PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST = 4096
const PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES = 1280
const AUTHORITY_HEADER = 'name\tid\twireId'
const MANIFEST_HEADER = 'specimen\tserializer\tscope\taccessorId\twireId\tvalue\toffset\tbytes\tsha256'
const MAX_ID = 0x7fffffff
const MAX_SPECIMEN = 128
const DIRECTION = 'block_factorys_bosses:optional_direction'
const VEC3 = 'block_factorys_bosses:vec3'
const KEBAB = 'minecraft:kebab'
const STOCK_NAMES = Object.freeze([
  'alexscaves:gummy_color', 'alexscaves:optional_vec_3', 'blastfromthepast:frostomper_idle_state',
  'blastfromthepast:speartooth_state', 'blastfromthepast:speartooth_texture', 'blastfromthepast:transitioning_state',
  DIRECTION, 'block_factorys_bosses:tentacle_type', VEC3, 'corpse:item_list', 'create:carriage_data',
  'minecraft:armadillo_state', 'minecraft:copper_golem_state', 'minecraft:dye_color', 'minecraft:weathering_copper_state',
  'mowziesmobs:optional_trade', 'securitycraft:item_stack_list', 'securitycraft:module_states', 'securitycraft:owner',
  'the_bumblezone:cosmic_crystal_state', 'the_bumblezone:queen_pose', 'the_bumblezone:rootmin_pose'
])
const DIRS = Object.freeze(['down', 'up', 'north', 'south', 'west', 'east'])
const VEC = Object.freeze({ x: 1.25, y: -2.5, z: 3.75 })
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function bounded (value, bound, label) {
  if (!Buffer.isBuffer(value) || !value.length || value.length > bound) {
    throw new Error('Missing or oversized PW2 entity data serializer ' + label)
  }
  return value
}

function table (input, cap, header, count) {
  const rows = UTF8.decode(bounded(input, cap, 'table')).split('\n')
  if (rows.pop() !== '' || rows.shift() !== header || rows.length !== count) {
    throw new Error('Invalid PW2 entity data serializer table size or header')
  }
  return rows
}

function canonicalNumber (raw, min, max, label) {
  const value = Number(raw)
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(raw) || value < min || value > max) {
    throw new Error('Invalid PW2 entity data serializer ' + label)
  }
  return value
}

function catalog (authority) {
  const byId = new Map()
  const byName = new Map()
  const names = table(authority, PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY, AUTHORITY_HEADER, PW2_ENTITY_DATA_SERIALIZER_COUNT)
  for (const [i, line] of names.entries()) {
    const fields = line.split('\t')
    const [name, rawId, rawWire] = fields
    if (fields.length !== 3 || name !== STOCK_NAMES[i] || rawId !== rawWire) {
      throw new Error('PW2 Forge entity data authority differs from stock names/wire IDs')
    }
    const id = canonicalNumber(rawId, 256, MAX_ID, 'Forge ID')
    if (byId.has(id)) throw new Error('Duplicate PW2 Forge entity data serializer ID')
    const row = Object.freeze({ name, id, wireId: id, detachedValuesWitnessed: name === DIRECTION || name === VEC3 })
    byId.set(id, row)
    byName.set(name, row)
  }
  return { byName, byId }
}

function pack (accessor, wireId, body) {
  return Buffer.concat([Buffer.of(accessor), integer(wireId), body])
}

function paintingAnchor (view) {
  if (view?.registry !== PW2_PAINTING_VARIANT_REGISTRY || view.count !== PW2_PAINTING_VARIANT_COUNT ||
      typeof view.getByName !== 'function' || typeof view.getById !== 'function' ||
      typeof view.decodeDataValue !== 'function') {
    throw new Error('Expected an already verified PW2 painting registry')
  }
  const row = view.getByName(KEBAB)
  if (row?.name !== KEBAB || row.width !== 16 || row.height !== 16 || view.getById(row.id) !== row) {
    throw new Error('Missing original PW2 painting anchor')
  }
  const body = pack(13, 24, integer(row.id))
  if (view.decodeDataValue(body) !== row) throw new Error('Detached PW2 painting holder differs from installed authority')
  return { row, body }
}

function exactSpecimens (byName, paintingView) {
  const directionId = byName.get(DIRECTION).id
  const vecId = byName.get(VEC3).id
  const { row, body } = paintingAnchor(paintingView)
  const xyz = Buffer.alloc(24)
  xyz.writeDoubleBE(VEC.x, 0)
  xyz.writeDoubleBE(VEC.y, 8)
  xyz.writeDoubleBE(VEC.z, 16)
  return [
    ['string', 'vanilla:string', 'vanilla', 12, 4, 'PW2 niño', 'PW2 niño', pack(12, 4, str('PW2 niño'))],
    ['painting', 'vanilla:painting', 'vanilla', 13, 24, KEBAB, row, body],
    ['direction-empty', DIRECTION, 'forge', 17, directionId, '-', null, pack(17, directionId, Buffer.of(0))],
    ...DIRS.map((name, index) => ['direction-' + name, DIRECTION, 'forge', 17, directionId, name + ':' + index,
      name, pack(17, directionId, Buffer.concat([Buffer.of(1), integer(index)]))]),
    ['vec3', VEC3, 'forge', 18, vecId, '1.25,-2.5,3.75', VEC, pack(18, vecId, xyz)]
  ]
}

// Names in the Forge frame (even minecraft-namespaced backports) are not
// the vanilla wire serializers. Keep the authorities separate and verify
// only the detached values below; there is no metadata dispatcher here.
function makePw2EntityDataSerializerInstaller (authority, manifest, bodies) {
  const { byName, byId } = catalog(authority)
  const rows = table(manifest, PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST, MANIFEST_HEADER, 10)
  const bytes = Buffer.from(bounded(bodies, PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES, 'specimens'))
  return (snapshot, paintingView) => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_ENTITY_DATA_SERIALIZER_COUNT ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
      throw new Error('Unsupported PW2 Forge entity data serializer layout or remapping')
    }
    for (const [name, id] of snapshot.entries) {
      if (!byName.has(name) || byName.get(name).id !== id) throw new Error('PW2 Forge entity data snapshot differs from native authority')
    }
    let offset = 0
    const observations = exactSpecimens(byName, paintingView).map((spec, i) => {
      const [specimen, serializer, scope, accessorId, wireId, display, value, body] = spec
      const fields = rows[i].split('\t')
      const expected = [specimen, serializer, scope, String(accessorId), String(wireId), display, String(offset)]
      if (fields.length !== 9 || expected.some((v, j) => fields[j] !== v) || !/^[0-9a-f]{64}$/.test(fields[8])) {
        throw new Error('Unexpected PW2 entity data serializer specimen manifest: ' + specimen)
      }
      const length = canonicalNumber(fields[7], 3, MAX_SPECIMEN, 'specimen bytes')
      if (length !== body.length || offset + length > bytes.length) throw new Error('Wrong PW2 entity data serializer specimen length')
      const actual = bytes.subarray(offset, offset + length)
      if (!actual.equals(body) || createHash('sha256').update(actual).digest('hex') !== fields[8]) {
        throw new Error('PW2 entity data serializer specimen does not reproduce stock wire bytes: ' + specimen)
      }
      offset += length
      return Object.freeze({ specimen, serializer, scope, accessorId, wireId, value })
    })
    if (offset !== bytes.length) throw new Error('Unexpected PW2 entity data serializer trailing bytes')
    return Object.freeze({
      registry: PW2_ENTITY_DATA_SERIALIZER_REGISTRY,
      count: PW2_ENTITY_DATA_SERIALIZER_COUNT,
      getByName: name => byName.get(name),
      getById: id => byId.get(id),
      observations: Object.freeze(observations),
      behaviorApplied: false
    })
  }
}

module.exports = { PW2_ENTITY_DATA_SERIALIZER_REGISTRY, PW2_ENTITY_DATA_SERIALIZER_COUNT,
  PW2_ENTITY_DATA_SERIALIZER_MAX_AUTHORITY, PW2_ENTITY_DATA_SERIALIZER_MAX_MANIFEST,
  PW2_ENTITY_DATA_SERIALIZER_MAX_BODIES, makePw2EntityDataSerializerInstaller }
