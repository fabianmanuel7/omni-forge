'use strict'
const { RESOURCE } = require('../codecs')
const REGISTRY = 'minecraft:sound_event'
const CATEGORIES = ['master', 'music', 'record', 'weather', 'block', 'hostile', 'neutral', 'player', 'ambient', 'voice']

function createObserverSounds () {
  let table = new Map()
  let seen = 0
  let last = null
  let installed = false
  const checkID = id => {
    if (typeof id !== 'string' || !RESOURCE.test(id)) throw new Error('Invalid Forge sound identifier')
    return id
  }
  const lookup = id => {
    if (!Number.isInteger(id) || id < 0 || !table.has(id)) throw new Error('No mapped Forge sound id ' + id)
    return table.get(id)
  }
  function remember (value) {
    seen++
    last = Object.freeze(value)
  }
  function validateParams (packet) {
    if (!CATEGORIES.includes(packet.soundCategory) || ![packet.volume, packet.pitch].every(Number.isFinite)) {
      throw new Error('Invalid sound event parameters')
    }
  }
  function install (snapshot, client) {
    if (installed || !snapshot || snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length ||
      snapshot.entries.size > 50000) throw new Error('Unsupported Forge sound mapping')
    const byName = new Map(); const byId = new Map()
    for (const [name, id] of snapshot.entries) {
      if (!Number.isSafeInteger(id) || id < 0 || byId.has(id)) throw new Error('Duplicate or invalid sound id')
      byId.set(id, checkID(name)); byName.set(name, id)
    }
    installed = true
    table = byId
    function guarded (fn) { return packet => { try { fn(packet) } catch (error) { client.emit('error', error) } } }
    client.on('sound_effect', guarded(packet => {
      validateParams(packet)
      if (![packet.x, packet.y, packet.z].every(Number.isInteger)) throw new Error('Invalid sound position')
      // ItemSoundHolder is already normalized by NMP to a zero-based ID.
      const name = packet.sound?.soundId === undefined ? checkID(packet.sound?.data?.soundName) : lookup(packet.sound.soundId)
      remember({ kind: 'position', name, category: packet.soundCategory, volume: packet.volume,
        pitch: packet.pitch, x: packet.x / 8, y: packet.y / 8, z: packet.z / 8 })
    }))
    client.on('entity_sound_effect', guarded(packet => {
      validateParams(packet)
      if (!Number.isInteger(packet.entityId)) throw new Error('Invalid sound entity')
      // The entity sound packet declares the raw holder VarInt, unlike sound_effect.
      const name = packet.soundId === 0 ? checkID(packet.soundEvent?.resource) : lookup(packet.soundId - 1)
      remember({ kind: 'entity', name, category: packet.soundCategory, volume: packet.volume,
        pitch: packet.pitch, entityId: packet.entityId })
    }))
    client.on('stop_sound', guarded(packet => {
      if (!Number.isInteger(packet.flags) || packet.flags < 0 || packet.flags > 3) throw new Error('Unknown stop_sound flags')
      const category = packet.flags & 1 ? CATEGORIES[packet.source] : null
      if ((packet.flags & 1) && category === undefined) throw new Error('Unknown stop_sound source')
      remember({ kind: 'stop', category, name: packet.flags & 2 ? checkID(packet.sound) : null })
    }))
    return { ids: byId, identifiers: byName }
  }
  return { install, state: () => ({ mapped: table.size, count: seen, last }) }
}
module.exports = { REGISTRY, createObserverSounds }
