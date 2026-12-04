'use strict'

// These Forge snapshots carry ID↔name metadata only. This is not a promise to
// simulate villagers/fluids or to process arbitrary custom mod channels.
const { RESOURCE } = require('../client/codecs')
const SCOPES = Object.freeze([
  'minecraft:fluid', 'minecraft:painting_variant', 'minecraft:villager_profession',
  'minecraft:stat_type', 'forge:fluid_type', 'forge:display_contexts', 'minecraft:menu'
])

function passiveRegistryInstallers (pinnedTsv) {
  const catalog = new Map()
  let currentMenu = null
  const expected = new Map(SCOPES.map(key => [key, new Map()]))
  for (const row of pinnedTsv.split(/\r?\n/)) {
    const [key, number, name] = row.split('\t')
    if (!expected.has(key)) continue
    const id = Number(number)
    if (!/^[0-9]+$/.test(number) || !Number.isSafeInteger(id) || !RESOURCE.test(name) || expected.get(key).has(id)) {
      throw new Error('Invalid pinned passive registry ' + key)
    }
    expected.get(key).set(id, name)
  }
  const installers = Object.fromEntries(SCOPES.map(key => [key, (snapshot, client) => {
    const known = expected.get(key)
    if (!snapshot || !known.size || snapshot.entries.size !== known.size ||
        snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) throw new Error('Unexpected passive registry: ' + key)
    const ids = new Map(); const identifiers = new Map()
    for (const [name, id] of snapshot.entries) {
      if (known.get(id) !== name || ids.has(id)) throw new Error('Passive registry mapping mismatch: ' + key + ' ' + name)
      ids.set(id, name); identifiers.set(name, id)
    }
    catalog.set(key, ids)
    if (key === 'minecraft:menu') {
      client.on('open_window', packet => {
        try {
          if (!Number.isInteger(packet.windowId) || packet.windowId < 0 ||
              !ids.has(packet.inventoryType) || typeof packet.windowTitle !== 'string' ||
              packet.windowTitle.length > 32767) throw new Error('Invalid ordinary open_window packet')
          currentMenu = Object.freeze({ windowId: packet.windowId, name: ids.get(packet.inventoryType), title: packet.windowTitle })
        } catch (error) { client.emit('error', error) }
      })
      client.on('close_window', packet => { if (currentMenu?.windowId === packet.windowId) currentMenu = null })
      client.on('respawn', () => { currentMenu = null })
    }
    return { ids, identifiers }
  }]))
  return { catalog, installers, currentMenu: () => currentMenu }
}
module.exports = { SCOPES, passiveRegistryInstallers }
