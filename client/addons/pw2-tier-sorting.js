'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE } = require('../codecs')

const CHANNEL = 'forge:tier_sorting'
const VERSION = '1.0'
const HEADER = 'channel\tversion\tid\tdirection\tcount\tbytes\tsha256'
const authorities = new WeakSet()
const MAX_TIERS = 256
const MAX_BYTES = 65536

function digest (packet) { return createHash('sha256').update(packet).digest('hex') }

function readOrder (packet) {
  if (!Buffer.isBuffer(packet) || packet.length > MAX_BYTES) throw new Error('Invalid PW2 tier packet size')
  const r = new Reader(packet)
  if (r.byte() !== 0) throw new Error('Unexpected PW2 tier discriminator')
  const count = r.count(MAX_TIERS)
  if (count < 6) throw new Error('Missing PW2 tiers')
  const order = new Array(count)
  const seen = new Set()
  for (let i = 0; i < count; i++) {
    const id = r.bytes(256)
    // Avoid UTF-8 aliases and replacement decoding. Native names are 7-bit ASCII.
    if (id.some(c => c < 33 || c > 126)) throw new Error('Invalid tier name bytes')
    const name = id.toString('ascii')
    if (!RESOURCE.test(name) || seen.has(name)) throw new Error('Invalid or duplicate PW2 tier')
    seen.add(name)
    order[i] = name
  }
  r.finish()
  return order
}

// Membership belongs to the exact pack; order belongs to this connection.
// Do not use historical numeric ranks or mutate a global mining/tool table.
const liveNames = new Set(require('../../evidence/fixtures/pw2-tier-order-native.json').order)
function decodePw2LiveTierOrder (packet) {
  if (!Buffer.isBuffer(packet) || packet.length !== 543) throw new Error('Unexpected PW2 tier frame length')
  const order = readOrder(packet)
  if (order.length !== 24 || liveNames.size !== 24 || order.some(name => !liveNames.has(name))) {
    throw new Error('Unexpected PW2 registered tier set')
  }
  return Object.freeze(order)
}

// Evidence must come from the caller's trusted, matching disposable server
// boot. A hash does not establish a remote server's identity.
function verifyPw2TierSortingCapture (manifest, packet) {
  if (!Buffer.isBuffer(manifest) || manifest.length > MAX_BYTES + 512 ||
      manifest.some(c => c !== 9 && c !== 10 && (c < 32 || c > 126))) throw new Error('Invalid tier manifest')
  const order = readOrder(packet)
  const sha256 = digest(packet)
  const row = [CHANNEL, VERSION, 0, 'PLAY_TO_CLIENT', order.length, packet.length, sha256].join('\t')
  if (manifest.toString('ascii') !== [HEADER, row, ...order, ''].join('\n')) throw new Error('PW2 tier manifest mismatch')
  const result = Object.freeze({ sha256, bytes: packet.length, tiers: Object.freeze(order) })
  authorities.add(result)
  return result
}

// Passive projection only. No network replies, mutations of global tier state,
// capability declaration or transport installation.
function createPw2TierSortingSession (proof) {
  if (!authorities.has(proof)) throw new Error('PW2 tier proof required')
  let projected = null
  return Object.freeze({
    receive (packet) {
      const names = readOrder(packet)
      if (packet.length !== proof.bytes || names.length !== proof.tiers.length ||
          names.some((name, i) => name !== proof.tiers[i]) || digest(packet) !== proof.sha256) {
        throw new Error('PW2 tier order differs from local capture')
      }
      projected = proof.tiers
      return undefined
    },
    snapshot () { return projected },
    reset () { projected = null }
  })
}

module.exports = { CHANNEL, VERSION, decodePw2LiveTierOrder, verifyPw2TierSortingCapture, createPw2TierSortingSession }
