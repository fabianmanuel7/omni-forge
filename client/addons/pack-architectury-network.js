'use strict'

const { Reader, RESOURCE, str } = require('../codecs')
const { createHash } = require('node:crypto')

const MOD_ID = 'architectury'
const MOD_VERSION = '9.2.14'
const CHANNEL = 'architectury:network'
const VERSION = '1'
const SYNC_ID = 'architectury:sync_ids'
const MAX_RECEIVERS = 2048

function packetIdentifier (packet) {
  const reader = new Reader(packet)
  const id = reader.resource()
  return { id, bodyBytes: reader.buffer.length - reader.pos }
}

function decodeReceiverIds (r) {
  const length = r.take(4).readInt32BE()
  if (length < 0 || length > MAX_RECEIVERS) throw new Error('Architectury receiver count exceeds bound')
  const ids = new Set()
  for (let index = 0; index < length; index++) {
    const id = r.resource()
    if (ids.has(id)) throw new Error('Duplicate Architectury receiver identifier')
    ids.add(id)
  }
  r.finish()
  return ids
}

function encodeLocalReceiverIds () {
  // ClientNetworkingManager writes its own C2S map, not the received
  // server list and not its local S2C packet handlers. The only registered
  // C2S receiver in this passive client is the real sync protocol itself.
  const count = Buffer.alloc(4)
  count.writeInt32BE(1)
  return Buffer.concat([str(SYNC_ID), count, str(SYNC_ID)])
}

function createPackArchitecturyAdapter ({ inbound = new Map(), opaque = [] } = {}) {
  if (!(inbound instanceof Map) || inbound.size > MAX_RECEIVERS) throw new Error('Invalid Architectury receiver table')
  const local = new Map(inbound)
  for (const [id, receive] of local) {
    if (typeof id !== 'string' || id.length > 512 || !RESOURCE.test(id) || id === SYNC_ID || typeof receive !== 'function') {
      throw new Error('Invalid Architectury receiver registration')
    }
  }
  // Explicit, documented prefixes for clientbound messages that this passive
  // client consumes without interpreting. Everything else still fails closed.
  const opaquePrefixes = opaque.map(prefix => {
    if (typeof prefix !== 'string' || !RESOURCE.test(prefix + 'x') || prefix.length > 256) {
      throw new Error('Invalid opaque Architectury prefix')
    }
    return prefix
  })
  let remote = new Set()
  let updates = 0
  const observed = new Map()
  const handler = Object.freeze({
    version: VERSION,
    play (packet, _client, report = () => {}) {
      const r = new Reader(packet)
      const id = r.resource()
      if (id === SYNC_ID) {
        const offered = decodeReceiverIds(r)
        if (!offered.has(SYNC_ID)) throw new Error('Architectury sync lacks the native server receiver')
        remote = offered
        updates++
        report('architectury_receiver_ids_synced', { serverReceivers: remote.size, localReceivers: 1, updates })
        return encodeLocalReceiverIds()
      }
      const receive = local.get(id)
      if (!receive) {
        const prefix = opaquePrefixes.find(candidate => id.startsWith(candidate))
        if (!prefix) throw new Error('Unsupported Architectury clientbound identifier: ' + id)
        const body = r.take(r.buffer.length - r.pos)
        r.finish()
        const digest = createHash('sha256').update(body).digest('hex')
        observed.set(id, { kind: 'opaque', bytes: body.length })
        report('architectury_opaque_payload', { identifier: id, prefix, bytes: body.length, sha256: digest })
        return undefined
      }
      // An added handler must decode real body semantics and consume all data.
      const event = receive(r)
      r.finish()
      observed.set(id, event)
      report('architectury_mod_payload_observed', { identifier: id })
    }
  })
  return { handler, state: () => ({ serverReceivers: new Set(remote), updates, observed: new Map(observed) }) }
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, SYNC_ID, packetIdentifier, createPackArchitecturyAdapter }
