'use strict'

// Lab only. A stock declaration with no indexed packets is not an installed
// PLAY handler. These four markers cannot be passed to buildPolicy as one.
const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')
const { parseInventory } = require('../../tools/pw2-channel-inventory')
const { nativeChannelsSha256, nativePacketsSha256 } = require('../../evidence/pw2-channel-inventory-recheck.json')
const { inventory } = require('../../evidence/prehistoric-world-2-9.3.0.json')
const expected = require('../../evidence/fixtures/pw2-stock-login-requirements.json')

const CHANNELS = Object.freeze([
  'deep_aether:deep_aether',
  'farmers_structures:farmers_structures',
  'feur_extension_fossil:feur_extension_fossil',
  'underwater_village:underwater_village'
])
const catalogs = new WeakSet()
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const sameKeys = (actual, keys) => actual.size === keys.length && keys.every(k => actual.has(k))

function verifyMarkerCatalog (channels, packets) {
  for (const [bytes, digest] of [[channels, nativeChannelsSha256], [packets, nativePacketsSha256]]) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 512 * 1024 || hash(bytes) !== digest) {
      throw new Error('Stock PW2 channel or packet catalog changed')
    }
  }
  const catalog = parseInventory(channels, packets)
  const only = [...catalog].filter(([, c]) => c.absence === 'rejected' &&
    c.observation === 'simple-channel' && !c.messages.length).map(([name]) => name)
  if (!sameKeys(new Set(only), CHANNELS) || CHANNELS.some(name => catalog.get(name).nativeVersion !== '1')) {
    throw new Error('Unexpected stock PW2 declaration-only channels')
  }
  const proof = Object.freeze({ kind: 'pw2-server-marker-catalog', channels: CHANNELS })
  catalogs.add(proof)
  return proof
}

function rejectPayload () {
  throw new Error('Unexpected payload on PW2 declaration-only channel')
}

// The original server's ModList contains 3 more internal channels than
// STATUS and the one local capture mod. Verify the full data, not just four
// well-known strings. No server bytes, credentials, game state or native
// registry tables are retained in the result.
function verifyMarkerDeclarations (catalog, modList) {
  if (!catalogs.has(catalog)) throw new Error('Original PW2 marker catalog proof required')
  if (!Buffer.isBuffer(modList) || !modList.length || modList.length > 65536) throw new Error('Invalid stock ModList size')
  const r = new Reader(modList)
  if (r.byte() !== 1) throw new Error('Expected original FML server ModList')
  const { parseModList } = require('../fml3')
  const got = parseModList(r)
  const versions = inventory.channels.map(([name, ver]) => [name, ver]).concat([
    ['fml:handshake', 'FML3'], ['fml:loginwrapper', 'FML3'], ['fml:play', 'FML3']
  ])
  if (got.channels.size !== versions.length || versions.some(([k, v]) => got.channels.get(k) !== v) ||
      !sameKeys(new Set(got.mods), inventory.mods.map(([m]) => m).concat('omni_pw2_post_login_probe')) ||
      !sameKeys(new Set(got.registries), expected.registries.map(x => x.name)) ||
      !sameKeys(new Set(got.dataRegistries), expected.datapackRegistries)) throw new Error('Inconsistent stock PW2 ModList')

  return Object.freeze(CHANNELS.map(name => Object.freeze({
    name, version: '1', kind: 'server-declared-zero-indexed', rejectPayload
  })))
}

module.exports = { CHANNELS, verifyMarkerCatalog, verifyMarkerDeclarations }
