'use strict'

const { readPackForgeSpawnEnvelope, assertPackEntityAtlasMatch } = require('./pack-entity')

const ALEXS_MOBS_JAR_SHA256 = '16bc5bcc19db9029c24f951346ec71098e6f5b0afef96e61894a2e9407aad37c'
// From the exact pack Forge registry export and the resolved spawn method
// and interface inheritance of each registered factory class.
const ALEXS_MOBS_FORGE_ZERO_DATA = Object.freeze({
  129: 'alexsmobs:bone_serpent_part',
  138: 'alexsmobs:mosquito_spit',
  142: 'alexsmobs:shark_tooth_arrow',
  146: 'alexsmobs:tossed_item',
  157: 'alexsmobs:cockroach_egg',
  168: 'alexsmobs:sand_shot',
  169: 'alexsmobs:gust',
  171: 'alexsmobs:hemolymph',
  174: 'alexsmobs:straddleboard',
  176: 'alexsmobs:emu_egg',
  182: 'alexsmobs:cachalot_echo',
  185: 'alexsmobs:enderiophage_rocket',
  190: 'alexsmobs:void_worm_part',
  191: 'alexsmobs:void_worm_shot',
  192: 'alexsmobs:void_portal',
  197: 'alexsmobs:ice_shard',
  205: 'alexsmobs:vine_lasso',
  209: 'alexsmobs:pollen_ball',
  218: 'alexsmobs:squid_grapple',
  227: 'alexsmobs:mud_ball',
  235: 'alexsmobs:tendon_segment',
  237: 'alexsmobs:fart'
})

function assertPassiveAtlas (atlas) {
  // Also checks that this object is a validated atlas, not an arbitrary
  // entityName-like callback. The caller still owns full pack atlas matching.
  assertPackEntityAtlasMatch(atlas, atlas)
  for (const [id, type] of Object.entries(ALEXS_MOBS_FORGE_ZERO_DATA)) {
    if (atlas.entityName(Number(id)) !== type) throw new Error('Passive Forge spawn atlas mismatch at entity type ID ' + id)
  }
}

function verifyNoData (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== 0) throw new Error('Unexpected nonempty passive Forge spawn data')
  return { value: null, size: 0 }
}

// Optional integration with pack-entity's generic spawn adapter. Tests each
// exact atlas entry before creating a new, independently editable Map.
function createPassiveForgeSpawnReaders (atlas) {
  assertPassiveAtlas(atlas)
  return new Map(Object.values(ALEXS_MOBS_FORGE_ZERO_DATA).map(type => [type, verifyNoData]))
}

function decodePassiveForgeSpawn (packet, atlas) {
  const envelope = readPackForgeSpawnEnvelope(packet, atlas)
  if (ALEXS_MOBS_FORGE_ZERO_DATA[envelope.typeId] !== envelope.type) {
    throw new Error('Unaudited passive Forge spawn type: ' + envelope.type)
  }
  verifyNoData(envelope.spawnData)
  const { spawnData, ...wireIdentity } = envelope
  return Object.freeze({ ...wireIdentity, kind: 'passive_forge_spawn', additional: null })
}

function createPassiveForgeSpawnProjection (atlas, { maxEntries = 512 } = {}) {
  assertPassiveAtlas(atlas)
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 1 || maxEntries > 4096) {
    throw new Error('Invalid passive Forge spawn observation limit')
  }
  const latest = new Map()
  return Object.freeze({
    observe (packet) {
      const identity = decodePassiveForgeSpawn(packet, atlas)
      latest.delete(identity.entityId)
      latest.set(identity.entityId, identity)
      if (latest.size > maxEntries) latest.delete(latest.keys().next().value)
      return identity
    },
    forgetEntity: entityId => latest.delete(entityId),
    resetWorld: () => latest.clear(),
    state: () => new Map(latest)
  })
}

module.exports = {
  ALEXS_MOBS_JAR_SHA256, ALEXS_MOBS_FORGE_ZERO_DATA, createPassiveForgeSpawnReaders,
  decodePassiveForgeSpawn, createPassiveForgeSpawnProjection
}
