'use strict'

const { Reader } = require('../codecs')
const { readPackForgeSpawnEnvelope, assertPackEntityAtlasMatch } = require('./pack-entity')

const MOD_VERSION = '4.0-462'
const MOD_SHA256 = 'c90b96f049d92825c4a103721988c80d72e5ad380d17be46a0f53e114874c478'
const QUARK_FORGE_ZERO_DATA = Object.freeze({
  357: 'quark:forgotten',
  358: 'quark:foxhound',
  360: 'quark:gravisand',
  362: 'quark:pickarang',
  363: 'quark:flamerang',
  364: 'quark:shiba',
  365: 'quark:skull_pike',
  366: 'quark:stoneling',
  367: 'quark:stool',
  370: 'quark:totem',
  372: 'quark:soul_bead'
})
const QUARK_FORGE_TYPES = Object.freeze({ ...QUARK_FORGE_ZERO_DATA, 355: 'quark:crab', 359: 'quark:glass_frame' })
const DIRECTIONS = ['down', 'up', 'north', 'south', 'west', 'east']

function readQuarkZeroSpawnData (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== 0) throw new Error('Unexpected nonempty audited Quark Forge spawn data')
  return Object.freeze({ value: null, size: 0 })
}

function readCrab (bytes) {
  const r = new Reader(bytes)
  const sizeModifier = r.take(4).readFloatBE()
  if (!Number.isFinite(sizeModifier)) throw new Error('Non-finite Quark crab size modifier')
  r.finish()
  return Object.freeze({ value: Object.freeze({ sizeModifier }), size: r.pos })
}

function readGlassFrame (bytes) {
  const r = new Reader(bytes)
  const packed = r.take(8).readBigUInt64BE()
  const anchor = Object.freeze({ x: Number(BigInt.asIntN(26, packed >> 38n)),
    y: Number(BigInt.asIntN(12, packed)), z: Number(BigInt.asIntN(26, packed >> 12n)) })
  const direction = DIRECTIONS[r.count(DIRECTIONS.length - 1)]
  r.finish()
  return Object.freeze({ value: Object.freeze({ anchor, direction }), size: r.pos })
}

function readerFor (type) {
  if (type === 'quark:crab') return readCrab
  if (type === 'quark:glass_frame') return readGlassFrame
  return readQuarkZeroSpawnData
}

function createQuarkForgeSpawnReaders (atlas) {
  assertPackEntityAtlasMatch(atlas, atlas)
  for (const [id, name] of Object.entries(QUARK_FORGE_TYPES)) {
    if (atlas.entityName(Number(id)) !== name) throw new Error('Quark Forge spawn atlas mismatch at entity type ID ' + id)
  }
  return new Map(Object.values(QUARK_FORGE_TYPES).map(name => [name, readerFor(name)]))
}

function decodeQuarkForgeSpawn (packet, atlas) {
  const { spawnData, ...identity } = readPackForgeSpawnEnvelope(packet, atlas)
  if (QUARK_FORGE_TYPES[identity.typeId] !== identity.type) throw new Error('Unaudited Quark Forge spawn type: ' + identity.type)
  const additional = readerFor(identity.type)(spawnData).value
  return Object.freeze({ ...identity, kind: 'passive_forge_spawn', additional })
}

module.exports = { MOD_VERSION, MOD_SHA256, QUARK_FORGE_TYPES, QUARK_FORGE_ZERO_DATA, readQuarkZeroSpawnData,
  createQuarkForgeSpawnReaders, decodeQuarkForgeSpawn }
