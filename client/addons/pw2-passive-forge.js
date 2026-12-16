'use strict'

// Observe the two physical Forge 47.4.20 fml:play envelopes, not a new
// negotiated SimpleChannel. No entity factories, open-screen side effects,
// sender, or inference of gameplay state from mod-private additional data.
const { readFileSync } = require('node:fs')
const { isPw2CompactEntityCatalog } = require('../pw2-live-fluid-catalogs')
const { readPw2ForgeSpawnEnvelope } = require('../pw2-live-world-entities')
const { CART } = require('../pw2-live-world-entities-authority')
const { createPw2OpenContainerWitness } = require('../pw2-open-container-envelope')
const menuCount = require('../../evidence/fixtures/pw2-small-registry-name-sets.json')['minecraft:menu'].count
const used = new WeakSet()

function invalid (why) { throw new Error('Invalid PW2 fml:play ' + why) }

// The existing OpenContainer reader takes a snapshot. Rebuild it lazily from
// the accepted view, never from historical numeric IDs. Its installer checks
// the complete name digest and uniqueness before it interprets the first menu.
function openWitness (client, menus) {
  const entries = new Map()
  const names = readFileSync(require.resolve('../../evidence/fixtures/pw2-menu-names.txt'), 'ascii').trimEnd().split('\n')
  for (const name of names) {
    const row = menus.getByName(name)
    if (row?.name !== name || menus.getById(row.id) !== row) invalid('menu mapping')
    entries.set(name, row.id)
  }
  return createPw2OpenContainerWitness(client, { entries, aliases: new Map(), overrides: new Map(), blocked: [] })
}

function createForgeProjection () {
  let owner, socket, entities, menus, witness
  let closed = false
  function close () {
    closed = true
    witness?.close()
    owner = socket = entities = menus = witness = undefined
  }
  function read (frame, client, context) {
    try {
      if (closed || !client || client.state !== 'play' || client.version !== '1.20.1' ||
          client.omniLoopbackDiagnostic !== true || client.ended || client.socket?.destroyed ||
          (context?.ready !== undefined && !context.ready())) invalid('session')
      if (!Buffer.isBuffer(frame) || !frame.length || frame[0] > 1) invalid('discriminator')
      const e = context?.getEntities?.()
      const m = context?.getMenus?.()
      if (!owner) {
        if (!isPw2CompactEntityCatalog(e) || m?.registry !== 'minecraft:menu' || m.count !== menuCount ||
            !Object.isFrozen(m) || typeof m.getByName !== 'function' || typeof m.getById !== 'function') invalid('live registries')
        if (used.has(client) || used.has(e) || used.has(m)) invalid('reused connection or registry')
        used.add(client); used.add(e); used.add(m)
        owner = client; socket = client.socket; entities = e; menus = m
      } else if (client !== owner || client.socket !== socket || e !== entities || m !== menus) invalid('changed authority')

      if (frame[0] === 0) {
        // Fixed i32 entity ID, UUID, finite position, bounded speed, exact
        // length-prefixed payload (<=64 KiB). Never retain IDs, UUID or bytes.
        const { typeId, extraBytes } = readPw2ForgeSpawnEnvelope(frame)
        const row = entities.getById(typeId)
        if (row?.id !== typeId || entities.getByName(row.name)?.id !== typeId) invalid('entity type')
        if (row.name === CART && extraBytes !== 0) invalid('Lootr cart data')
        return Object.freeze({ kind: 'spawn', type: row.name, typeId, extraBytes })
      }
      witness ??= openWitness(owner, menus)
      const { menu, typeId, titleKind, extraBytes } = witness.observe(owner, frame)
      return Object.freeze({ kind: 'open', type: menu, typeId, titleKind, extraBytes })
    } catch (error) {
      close()
      throw error
    }
  }
  return Object.freeze({ read, close })
}

module.exports = { createForgeProjection }
