'use strict'

const { REGISTRY: PARTICLES, createPackParticles } = require('../client/addons/pack-particles')
const { ENTITY_TYPES, ENTITY_SERIALIZERS, buildPackEntityAtlas, assertPackEntityAtlasMatch,
  decodePackEntityMetadata } = require('../client/addons/pack-entity')
const { RESOURCE } = require('../client/codecs')

function addRawObserver (client, packetName, observer) {
  const major = '1.20'
  const old = client.customPackets?.[major] ?? {}
  const key = 'packet_' + packetName
  const existing = old.play?.toClient?.types ?? {}
  if (Object.hasOwn(existing, key)) throw new Error('Conflicting raw observer ' + packetName)
  client.customPackets = {
    ...client.customPackets,
    [major]: {
      ...old, play: { ...old.play, toClient: { ...old.play?.toClient,
        types: { ...existing, [key]: ['container', [{ name: 'body', type: 'restBuffer' }]] }
      } }
    }
  }
  client.on(packetName, packet => {
    try { observer(packet.body) } catch (err) { client.emit('error', err) }
  })
}
function numericMap (snapshot, expectedLength) {
  if (!snapshot || snapshot.aliases.size || snapshot.overrides.size ||
      snapshot.blocked.length || snapshot.entries.size !== expectedLength) throw new Error('Unexpected local Forge snapshot')
  const ids = new Map()
  const identifiers = new Map()
  for (const [name, id] of snapshot.entries) {
    if (!RESOURCE.test(name) || !Number.isSafeInteger(id) || id < 0 || ids.has(id)) throw new Error('Invalid registry entry')
    ids.set(id, name); identifiers.set(name, id)
  }
  return { ids, identifiers }
}
function makePackObservers (expectedAtlas, passiveCatalog = new Map()) {
  let particles
  let particleSnapshot
  let entities
  let serializer
  let atlas
  let lastParticle
  let lastMetadata
  function resolveAtlas () {
    if (entities && serializer) {
      const result = buildPackEntityAtlas(entities, serializer)
      atlas = expectedAtlas ? assertPackEntityAtlasMatch(result, expectedAtlas) : result
    }
  }
  const installs = {
    [PARTICLES] (snapshot, client) {
      particles = createPackParticles(snapshot)
      particleSnapshot = snapshot
      addRawObserver(client, 'world_particles', body => { lastParticle = particles.decodeWorldParticle(body) })
      return numericMap(snapshot, 217)
    },
    [ENTITY_TYPES] (snapshot, client) {
      entities = snapshot
      const atlasResult = numericMap(snapshot, 386)
      resolveAtlas()
      addRawObserver(client, 'entity_metadata', body => {
        if (!atlas) throw new Error('Missing Forge entity metadata atlas')
        const packet = decodePackEntityMetadata(body, atlas, { readParticle: particles?.readParticle })
        const entries = packet.entries.map(entry => {
          if (entry.type === 'painting_variant') {
            return { ...entry, variant: passiveCatalog.get('minecraft:painting_variant')?.get(entry.value) }
          }
          if (entry.type === 'villager_data') {
            return { ...entry, profession: passiveCatalog.get('minecraft:villager_profession')?.get(entry.value.profession) }
          }
          return entry
        })
        lastMetadata = { ...packet, entries }
      })
      return atlasResult
    },
    [ENTITY_SERIALIZERS] (snapshot) {
      serializer = snapshot
      const atlasResult = numericMap(snapshot, 1)
      if (atlasResult.ids.get(256) !== 'create:carriage_data') throw new Error('Unexpected Forge entity serializer')
      resolveAtlas()
      return atlasResult
    }
  }
  return { installs, getParticleSnapshot: () => particleSnapshot, getEntitySnapshot: () => entities, getEntityAtlas: () => atlas,
    state: () => ({ lastParticle, lastMetadata }) }
}
module.exports = { addRawObserver, makePackObservers }
