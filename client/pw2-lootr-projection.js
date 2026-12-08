'use strict'

const { CHANNEL, decodeLootrClientbound } = require('./addons/lootr')
const { CART } = require('./pw2-live-world-entities-authority')
const { startPw2WorldEntityWitness } = require('./pw2-live-world-entities')

// Detached, ordered observations. This is NOT a channel handler or a generic
// PLAY dispatcher. The owner has to supply validated, single-socket events.
function startPw2LootrProjection (login, owner) {
  if (!owner?.session || !owner.entityTypes) throw new Error('Missing live Lootr entity type authority')
  const world = startPw2WorldEntityWitness(login, owner)
  const localId = login.entityId
  let states = new WeakMap() // keys are distinct spawn facts, not network IDs or reusable UUIDs
  let live = true
  function active () { if (!live || !world.level) throw new Error('Lootr projection closed') }
  function close () { live = false; states = new WeakMap(); world.close() }
  function isCart (f) {
    return f.kind === 'lootr-cart-spawn' && f.typeName === CART && f.extraBytes === 0 &&
      f.positive && typeof f.uuid === 'string' && f.level === world.level
  }
  function observe (name, packet) {
    active()
    try {
      if (name !== 'custom_payload' || packet?.channel !== CHANNEL) {
        world.observe(name, packet)
        return // no receipt of support for other custom channels
      }
      if (!Buffer.isBuffer(packet.data) || packet.data.length > 9) throw new Error('Invalid Lootr frame')
      const m = decodeLootrClientbound(packet.data)
      const level = world.level
      if (m.kind === 'model') {
        const local = world.getById(localId)
        if (local.kind !== 'local' || local.level !== level) throw new Error('Lootr current local player unproven')
        // The original requires a level + local player, *not* a loaded
        // block/chunk. It calls LevelRenderer once with SectionPos.of(pos).
        // Return only the request: no renderer, rendering claim or dirty cache.
        const { x, y, z } = m.pos
        const section = Object.freeze({ x: x >> 4, y: y >> 4, z: z >> 4 })
        return Object.freeze({ kind: 'section-dirty-request', level, pos: m.pos, section })
      }
      const entity = world.getById(m.entityId) // absence and unknown are NOT equivalent
      if (entity.level !== level) throw new Error('Lootr entity level mismatch')
      if (!isCart(entity)) {
        // These checked positives are demonstrably not LootrChestMinecartEntity.
        if (!['local', 'remote-player', 'experience-orb'].includes(entity.kind)) throw new Error('Unproven Lootr target type')
        return Object.freeze({ kind: 'known-noncart', level, entityId: entity.id, targetKind: entity.kind })
      }
      const opened = m.kind === 'open'
      states.set(entity, opened)
      return Object.freeze({ kind: 'cart-opened-state', level, entityId: entity.id, uuid: entity.uuid, opened })
    } catch (e) { close(); throw e }
  }
  function cart (id) {
    active()
    const f = world.packetFact(id)
    if (!f || !isCart(f)) return undefined // not an absence assertion
    return Object.freeze({ level: f.level, entityId: id, uuid: f.uuid, opened: states.get(f) ?? false })
  }
  return Object.freeze({ observe, cart, close, get level () { return world.level } })
}

module.exports = { startPw2LootrProjection }
