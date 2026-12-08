'use strict'

// Detached projection; never installs a handler, sends anything, or retains the wire body.
const { errorMonitor } = require('node:events')
const { Reader } = require('./codecs')
const { readPw2PhysicalPlayLogin } = require('./session')
const { startPw2WorldEntityWitness } = require('./pw2-live-world-entities')
const { CART } = require('./pw2-live-world-entities-authority')
const { CHANNEL: LOOTR, decodeLootrClientbound } = require('./addons/lootr')
const { CHANNEL: AETHER, readPw2LostAether } = require('./addons/pw2-lost-aether')

const packetIds = new Map(Object.entries({ bundle_delimiter: 0, spawn_entity: 1,
  spawn_entity_experience_orb: 2, named_entity_spawn: 3, custom_payload: 0x17,
  unload_chunk: 0x1e, keep_alive: 0x23, login: 0x28, player_remove: 0x39,
  player_info: 0x3a, entity_destroy: 0x3e, respawn: 0x41, collect: 0x67 }))
const claimedSockets = new WeakSet()
const MAX_BODY = 65536 + 160
const unknown = () => { throw new Error('Unproven shared PW2 observation') }

// The factory must be the same FML connection's one-shot takePw2PlayEntityOwner;
// its *physical* expected socket is supplied only after the PLAY login is accepted.
// Test callers use a real separately branded single-session authority at this seam.
function attachPw2SharedWorldWitness (client, acceptLogin, takeOwner) {
  const socket = client?.socket
  if (!socket || typeof socket !== 'object' || socket.destroyed || client.ended ||
      client.isServer !== false || client.version !== '1.20.1' || client.state !== 'play' ||
      client._hasBundlePacket !== true || client._mcBundle?.length !== 0 ||
      typeof acceptLogin !== 'function' || typeof takeOwner !== 'function' || claimedSockets.has(socket)) unknown()
  claimedSockets.add(socket)
  let world, localId, stopped, busy = false, inBundle = false, children = 0
  // A single world owns all ID/UUID/registry indexes. Per-mod values only live as
  // long as the original spawn fact. Missing evidence is never treated as absence.
  let opened = new WeakMap(), wings = new WeakMap(), players = new WeakMap()
  let dirty = null // most recent requested section only; no renderer or dirty world cache.
  function close (reason = 'closed') {
    if (stopped) return
    stopped = reason; world?.close(); world = null; dirty = null
    opened = new WeakMap(); wings = new WeakMap(); players = new WeakMap()
    client.removeListener('packet', packet); client.removeListener('end', end)
    client.removeListener('state', changed); client.removeListener(errorMonitor, failed)
  }
  function end () { close('end') }
  function changed () { close('phase-changed') }
  function failed () { close('parser-or-transport-error') }
  function current () {
    return !stopped && client.socket === socket && client.state === 'play' &&
      !client.ended && !socket.destroyed && client._hasBundlePacket === true
  }
  function local () {
    const f = world.getById(localId)
    if (f.kind !== 'local' || f.level !== world.level) unknown()
    return f
  }
  function cartFact (f) {
    return f?.positive && f.kind === 'lootr-cart-spawn' && f.typeName === CART &&
      f.extraBytes === 0 && f.uuid && f.level === world.level
  }
  function lootr (b) {
    if (b.length > 9) unknown()
    const msg = decodeLootrClientbound(b)
    if (msg.kind === 'model') {
      const f = local()
      const { x, y, z } = msg.pos
      dirty = Object.freeze({ local: f, section: Object.freeze({ x: x >> 4, y: y >> 4, z: z >> 4 }) })
      return
    }
    const f = world.getById(msg.entityId)
    if (cartFact(f)) opened.set(f, msg.kind === 'open')
    else if (!['local','remote-player','experience-orb',
      'lost-aether-wing-holder','lost-aether-animal-without-wing-holder'].includes(f.kind)) unknown()
  }
  function aether (b) {
    const msg = readPw2LostAether(b)
    if (msg.kind === 'player') { players.set(local(), msg); return }
    const f = world.getById(msg.entityId)
    if (f.kind === 'lost-aether-wing-holder' && f.level === world.level && f.uuid) {
      wings.set(f, msg.wingType)
    } else if (!['local','remote-player','experience-orb','lootr-cart-spawn',
      'lost-aether-animal-without-wing-holder'].includes(f.kind)) unknown()
  }
  function packet (p, m, raw, full) {
    if (stopped) return
    if (busy) { close('reentrant-stream'); return }
    busy = true
    try {
      if (!current() || m?.state !== 'play' || !Buffer.isBuffer(raw) || !Buffer.isBuffer(full) ||
          raw.length !== m.size || full.length !== raw.length || full.buffer !== raw.buffer ||
          full.byteOffset !== raw.byteOffset) return close('incomplete-or-unowned-stream')
      const name = m.name
      if (!packetIds.has(name)) return close('unsupported-packet')
      if (raw[0] !== packetIds.get(name)) return close('packet-id-mismatch')
      if (!world) {
        if (name !== 'login') return close('missing-physical-login')
        const login = Object.freeze({ entityId: p.entityId, worldName: p.worldName })
        const physical = readPw2PhysicalPlayLogin(p, { meta: m, raw, full })
        if (acceptLogin(p, physical) !== true || !current()) return close('login-not-confirmed')
        const owner = takeOwner(socket)
        if (!owner?.session || !owner.entityTypes || !current()) return close('unowned-stream')
        world = startPw2WorldEntityWitness(login, { session: owner.session, entityTypes: owner.entityTypes, lostAetherAnimals: true })
        localId = login.entityId
        return
      }
      if (name === 'login' || raw.length > MAX_BODY) return close('unsupported-order-or-size')
      if (name === 'bundle_delimiter') {
        if (raw.length !== 1) return close('invalid-delimiter')
        inBundle = !inBundle; children = 0; return
      }
      if (inBundle && ++children > 31) return close('unsupported-bundle-size')
      if (name === 'keep_alive') {
        if (raw.length !== 9) return close('invalid-keepalive')
        return // No receiver applied; no keepalive reply claimed.
      }
      if (name === 'custom_payload') {
        const r = new Reader(raw); r.byte()
        const channel = r.resource(); const data = r.rest()
        if (channel !== p.channel || !Buffer.isBuffer(p.data) || !p.data.equals(data)) return close('custom-frame-mismatch')
        if (channel === LOOTR) return lootr(data)
        if (channel === AETHER) return aether(data)
        if (channel !== 'minecraft:brand' && !(channel === 'fml:play' && data[0] === 0)) return close('unsupported-channel')
        p = { channel, data }
      } else if (name === 'entity_destroy') {
        const r = new Reader(raw); r.byte()
        const n = r.count(4096)
        if (p.entityIds?.length !== n) return close('removal-mismatch')
        for (let i = 0; i < n; i++) if (r.count(0x7fffffff) !== p.entityIds[i]) return close('removal-mismatch')
        r.finish()
      }
      world.observe(name, p)
      if (dirty && dirty.local !== world.packetFact(localId)) dirty = null
    } catch { close('invalid-or-unproven') } finally { busy = false }
  }
  function readable () {
    if (!current()) { close('socket-or-phase-changed'); unknown() }
    if (!world || inBundle || busy) unknown()
  }
  client.prependListener('packet', packet); client.on('end', end)
  client.on('state', changed); client.on(errorMonitor, failed)
  return Object.freeze({
    close: () => close(),
    get status () { return stopped ?? (inBundle ? 'pending-bundle' : world ? 'observing' : 'awaiting-login') },
    cart (id) { readable(); const f = world.packetFact(id); return cartFact(f) ? Object.freeze({ id, uuid: f.uuid, level: f.level, opened: opened.get(f) ?? false }) : undefined },
    wing (id) { readable(); const f = world.packetFact(id); return f && wings.has(f) ? Object.freeze({ id, uuid: f.uuid, level: f.level, typeName: f.typeName, wingType: wings.get(f) }) : undefined },
    player () { readable(); return players.get(local()) },
    sectionRequest () { readable(); return dirty?.section }
  })
}
module.exports = { attachPw2SharedWorldWitness }
