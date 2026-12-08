'use strict'

// Opt-in detached observer. No connection creation, session policy change or send.
const { errorMonitor } = require('node:events')
const { Reader } = require('./codecs')
const { startPw2LootrProjection } = require('./pw2-lootr-projection')
const { readPw2PhysicalPlayLogin } = require('./session')
const { CHANNEL } = require('./addons/lootr')

const ids = new Map(Object.entries({
  bundle_delimiter: 0x00, spawn_entity: 0x01, spawn_entity_experience_orb: 0x02,
  named_entity_spawn: 0x03, custom_payload: 0x17, unload_chunk: 0x1e, keep_alive: 0x23,
  login: 0x28, player_remove: 0x39, player_info: 0x3a, entity_destroy: 0x3e, respawn: 0x41, collect: 0x67
}))
const bound = new WeakSet()
const MAX_BODY = 65536 + 160
const MAX_BUNDLE_CHILDREN = 31 // Pinned minecraft-protocol releases >31 children before receiving the closing delimiter.

function attachPw2LootrPlayRouter (client, typesOrTakeOwner, acceptLogin, onReceipt = () => {}) {
  const socket = client?.socket
  if (!socket || typeof socket !== 'object' || socket.destroyed || client.ended || client.version !== '1.20.1' ||
      client.isServer !== false || client.state !== 'play' || client._hasBundlePacket !== true ||
      client._mcBundle?.length !== 0 || bound.has(socket) ||
      typeof acceptLogin !== 'function' || typeof onReceipt !== 'function') {
    throw new Error('Expected new PW2 PLAY connection before its login packet')
  }
  bound.add(socket)
  let world, stopped, bundle, bundleCount = 0
  function close (reason = 'closed') {
    if (stopped) return
    stopped = reason; world?.close(); world = null; bundle = null
    client.removeListener('packet', packet)
    client.removeListener('end', ended)
    client.removeListener('state', changed)
    client.removeListener(errorMonitor, failed)
  }
  function ended () { close('end') }
  function failed () { close('parser-or-transport-error') }
  function changed () { close('phase-changed') }
  function packet (p, m, raw, full) {
    if (stopped) return
    try {
      if (client.socket !== socket || client.state !== 'play' || client.ended || socket.destroyed ||
          !client._hasBundlePacket || m?.state !== 'play' || !Buffer.isBuffer(raw) || !Buffer.isBuffer(full) ||
          raw.length !== m.size || raw.length !== full.length || raw.byteOffset !== full.byteOffset ||
          raw.buffer !== full.buffer) return close('incomplete-or-unowned-stream')
      const name = m.name
      if (!ids.has(name)) return close('unsupported-packet')
      if (raw[0] !== ids.get(name)) return close('packet-id-mismatch')
      if (!world) {
        if (name !== 'login') return close('missing-physical-login')
        const login = Object.freeze({ entityId: p.entityId, worldName: p.worldName })
        const field = readPw2PhysicalPlayLogin(p, { meta: m, raw, full })
        if (acceptLogin(p, field) !== true || stopped || client.socket !== socket || client.state !== 'play' || client.ended) {
          return close('login-not-confirmed')
        }
        // Production owner form: the real FML gate itself checks the expected
        // socket against the socket it pinned at ModList and issues only once.
        // Direct (test) form: the type authority must itself belong to socket.
        const owner = typeof typesOrTakeOwner === 'function'
          ? typesOrTakeOwner(socket)
          : { session: socket, entityTypes: typesOrTakeOwner }
        if (stopped || !owner || client.socket !== socket || client.state !== 'play' || client.ended || socket.destroyed) {
          return close('unowned-stream')
        }
        world = startPw2LootrProjection(login, owner)
        return
      }
      if (name === 'login' || raw.length > MAX_BODY) return close('unsupported-order-or-size')
      if (name === 'bundle_delimiter') {
        if (raw.length !== 1) return close('invalid-delimiter')
        if (bundle) {
          const ready = bundle
          bundle = null
          for (const receipt of ready) { if (!stopped) onReceipt(receipt) }
        } else { bundle = []; bundleCount = 0 }
        return
      }
      if (bundle && ++bundleCount > MAX_BUNDLE_CHILDREN) return close('unsupported-bundle-size')
      if (name === 'keep_alive') {
        if (raw.length !== 9) return close('invalid-keepalive')
        return // No reply, no proof of an exchanged keepalive.
      }
      if (name === 'custom_payload') {
        const r = new Reader(raw)
        r.byte()
        const channel = r.resource()
        const data = r.rest()
        if (p.channel !== channel || !Buffer.isBuffer(p.data) || !p.data.equals(data)) return close('custom-frame-mismatch')
        if (channel !== CHANNEL && channel !== 'minecraft:brand' && !(channel === 'fml:play' && data[0] === 0)) {
          return close('unsupported-channel')
        }
        p = { channel, data }
      } else if (name === 'entity_destroy') {
        const r = new Reader(raw); r.byte()
        const n = r.count(4096)
        if (!Array.isArray(p.entityIds) || p.entityIds.length !== n) return close('removal-mismatch')
        for (let i = 0; i < n; i++) { if (p.entityIds[i] !== r.count(0x7fffffff)) return close('removal-mismatch') }
        r.finish()
      }
      const receipt = world.observe(name, p)
      if (receipt) {
        if (bundle) bundle.push(receipt)
        else onReceipt(receipt)
      }
    } catch { close('invalid-or-unproven') }
  }
  // Register before named channel decoders, which may replace p.data with an object.
  client.prependListener('packet', packet)
  client.on('end', ended)
  client.on('state', changed)
  client.on(errorMonitor, failed) // Does not swallow the owner's error.
  return Object.freeze({
    close: () => close(),
    get status () { return stopped ?? (bundle ? 'bundle-pending' : world ? 'observing' : 'awaiting-login') },
    cart (id) {
      if (stopped || !world || bundle) throw new Error('No complete current Lootr observation')
      return world.cart(id)
    }
  })
}
module.exports = { attachPw2LootrPlayRouter }
