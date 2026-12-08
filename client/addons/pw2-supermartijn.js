'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')

const CHANNEL = 'supermartijn642configlib:sync_configs'
const VERSION = '1.1.8'
const CONFIG = 'betterarcheology-common.toml'
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const MAX_PACKET = 2048
const MAX_KEY_BYTES = 96
const MANIFEST_MAX = 2048
const NATIVE_FILE = 'configlib-native-betterarcheology.bin'
const MANIFEST_HEADER = 'channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tconfig\tentries\tbooleans\tintegers\tdoubles\tbytes\tsha256\tstateSha256'
const nativeProofs = new WeakSet()

function i32 (n) {
  const raw = Buffer.allocUnsafe(4)
  raw.writeInt32BE(n)
  return raw
}

// BetterArcheologyConfig 1.2.1 (PW2 9.3.0), not arbitrary ConfigLib schemas.
// Entries are length, lower bound, upper bound; paths are not file paths.
const specs = [
  ['Artifacts.artifactEnchantmentsEnabled', 1],
  ['Artifacts.PenetratingStrike.penetratingStrikeEnabled', 1],
  ['Artifacts.PenetratingStrike.penetratingStrikeProtectionIgnorance', 8, 0, 1],
  ['Artifacts.Tunneling.tunnelingEnabled', 1],
  ['Artifacts.Tunneling.tunnelingAxeEnabled', 1],
  ['Artifacts.SoaringWinds.soaringWindsEnabled', 1],
  ['Artifacts.SoaringWinds.soaringWindsBoost', 8, 0.1, 3],
  ['Totems.totemsEnabled', 1],
  ['Totems.Radiance.radianceTotemEnabled', 1],
  ['Totems.Radiance.radianceTotemDamageEnabled', 1],
  ['Totems.Radiance.radianceTotemDamage', 4, 1, 40],
  ['Totems.Radiance.radianceTotemDamageTickAverage', 4, 1, 60],
  ['Totems.Radiance.radianceTotemRadius', 4, 1, 90],
  ['Totems.Torrent.torrentTotemEnabled', 1],
  ['Totems.Torrent.torrentTotemBoost', 8, 0.1, 3],
  ['Totems.Torrent.torrentTotemUpwardsBoost', 1],
  ['Totems.Growth.growthTotemEnabled', 1],
  ['Totems.Growth.growthTotemGrowRadius', 4, 1, 50],
  ['Totems.Growth.growthTotemGrowChance', 4, 1, 100],
  ['Fossils.fossilEffectsEnabled', 1],
  ['Fossils.fossilFleeRange', 4, 10, 50],
  ['Fossils.chickenFossilEffectsEnabled', 1],
  ['Fossils.ocelotFossilEffectsEnabled', 1],
  ['Fossils.wolfFossilEffectsEnabled', 1],
  ['Fossils.guardianFossilEffectsEnabled', 1]
]
const schema = new Map(specs.map(([key, length, min, max], index) => [key, { length, min, max, index, mask: 1 << index }]))
// Java and JavaScript both sort these ASCII keys by code unit, not by locale.
const stateFields = [...specs].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  .map(([key, length]) => {
    const bytes = Buffer.from(key, 'ascii')
    return { index: schema.get(key).index, header: Buffer.concat([i32(bytes.length), bytes, i32(length)]) }
  })

function validatePw2ConfigLib (packet, valueOffsets, values) {
  if (!Buffer.isBuffer(packet) || packet.length > MAX_PACKET) throw new Error('Invalid PW2 ConfigLib packet length')
  const r = new Reader(packet)
  if (r.byte() !== 0) throw new Error('Unexpected PW2 ConfigLib message ID')
  if (UTF8.decode(r.bytes(64)) !== CONFIG) throw new Error('Unsupported PW2 ConfigLib identifier')
  const count = r.take(4).readInt32BE()
  if (count !== schema.size) throw new Error('Unexpected PW2 ConfigLib setting count')
  let seen = 0
  for (let i = 0; i < count; i++) {
    const n = r.take(4).readInt32BE()
    if (n < 1 || n > MAX_KEY_BYTES) throw new Error('Invalid PW2 ConfigLib key length')
    const field = schema.get(UTF8.decode(r.take(n)))
    if (!field || (seen & field.mask)) throw new Error('Unknown or repeated PW2 ConfigLib key')
    seen |= field.mask
    const len = r.take(4).readInt32BE()
    if (len !== field.length) throw new Error('Unexpected PW2 ConfigLib setting length')
    if (valueOffsets) valueOffsets[field.index] = r.pos
    let value
    if (len === 1) value = r.bool()
    else {
      const bytes = r.take(len)
      value = len === 4 ? bytes.readInt32BE() : bytes.readDoubleBE()
      if (!Number.isFinite(value) || value < field.min || value > field.max) {
        throw new Error('PW2 ConfigLib setting outside its validated range')
      }
    }
    if (values) values[specs[field.index][0]] = value
  }
  r.finish()
  return count
}

function metadata (packet, entries) {
  return Object.freeze({ config: CONFIG, entries, bytes: packet.length, sha256: createHash('sha256').update(packet).digest('hex') })
}

function decodePw2ConfigLib (packet) {
  return metadata(packet, validatePw2ConfigLib(packet))
}

// Capped transient offsets and a digest of the original scalar writer bytes.
// Reordering a complete config has no semantic effect; no raw values escape.
function project (packet) {
  const offsets = new Uint16Array(schema.size)
  const entries = validatePw2ConfigLib(packet, offsets)
  const digest = createHash('sha256')
  for (const { index, header } of stateFields) {
    const offset = offsets[index]
    digest.update(header).update(packet.subarray(offset, offset + specs[index][1]))
  }
  return { entries, stateSha256: digest.digest('hex') }
}

function decodePw2ConfigLibStateDigest (packet) {
  return project(packet).stateSha256
}

function makePw2ConfigLibObserver () {
  return Object.freeze({
    version: VERSION,
    play (buffer, _client, report) {
      report('pw2_configlib_sync_observed', decodePw2ConfigLib(buffer))
    }
  })
}

// Runtime code must explicitly opt in with same-boot evidence. A receipt is
// local verification of a capture's consistency, not network authentication.
function verifyPw2ConfigLibNativeCapture (manifest, packet) {
  if (!Buffer.isBuffer(manifest) || manifest.length > MANIFEST_MAX ||
      manifest.some(byte => byte > 0x7f || (byte < 0x20 && byte !== 9 && byte !== 10))) {
    throw new Error('Invalid PW2 ConfigLib native manifest encoding or size')
  }
  const lines = manifest.toString('ascii').split('\n')
  if (lines.length !== 3 || lines[0] !== MANIFEST_HEADER || lines[2] !== '') {
    throw new Error('Invalid PW2 ConfigLib native manifest or specimen census')
  }
  const fields = lines[1].split('\t')
  const expected = [CHANNEL, VERSION, '0', 'unspecified', 'PLAY_TO_CLIENT', NATIVE_FILE, CONFIG, '25', '16', '6', '3']
  if (fields.length !== 14 || expected.some((value, i) => fields[i] !== value) ||
      !/^[1-9][0-9]{0,3}$/.test(fields[11]) || !/^[a-f0-9]{64}$/.test(fields[12]) || !/^[a-f0-9]{64}$/.test(fields[13])) {
    throw new Error('Unexpected PW2 ConfigLib native registration or specimen row')
  }
  if (!Buffer.isBuffer(packet) || packet.length > MAX_PACKET || String(packet.length) !== fields[11] ||
      createHash('sha256').update(packet).digest('hex') !== fields[12]) {
    throw new Error('PW2 ConfigLib native specimen length or hash mismatch')
  }
  const projected = project(packet)
  if (projected.stateSha256 !== fields[13]) throw new Error('PW2 ConfigLib native scalar reader state mismatch')
  const proof = Object.freeze({
    channel: CHANNEL, version: VERSION, registeredIds: Object.freeze([0]),
    registeredDirection: 'unspecified', observedDirection: 'PLAY_TO_CLIENT', responses: 0,
    observation: Object.freeze({ file: NATIVE_FILE, config: CONFIG, entries: projected.entries, bytes: packet.length,
      sha256: fields[12], stateSha256: projected.stateSha256 })
  })
  nativeProofs.add(proof)
  return proof
}

// Replacement is transactional: malformed input leaves the last digest
// untouched. This records only headless observations, not client config.
function createPw2ConfigLibSyncSession (proof) {
  if (!nativeProofs.has(proof)) throw new Error('Expected verified PW2 ConfigLib stock writer and scalar reader evidence')
  let state = Object.freeze({ config: CONFIG, received: false, entries: 0, stateSha256: null })
  const handler = Object.freeze({
    version: VERSION,
    play (packet, _client, report) {
      const projected = project(packet)
      const received = metadata(packet, projected.entries)
      state = Object.freeze({ config: CONFIG, received: true, ...projected })
      report('pw2_configlib_sync_observed', received)
    }
  })
  return Object.freeze({ handler, getState: () => state })
}

// The exact stock pack has a single synchronized configuration. Similar to
// ConfigLib's syncedValue, keep a connection-local overlay, not a rewritten
// file or a shared config. No state becomes visible until the entire packet
// has been checked. Unknown keys cannot be written to the lookup object.
function createPw2LiveConfigLibHandler () {
  let values = null
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (packet, _client, report) {
      if (closed) throw new Error('PW2 ConfigLib session is closed')
      const next = Object.create(null)
      const entries = validatePw2ConfigLib(packet, undefined, next)
      const summary = metadata(packet, entries)
      values = Object.freeze(next)
      report('pw2_configlib_sync_applied', summary)
    },
    getConfig: () => values,
    disconnect () { closed = true; values = null }
  })
}

module.exports = {
  CHANNEL, VERSION, MANIFEST_MAX, NATIVE_FILE, decodePw2ConfigLib, decodePw2ConfigLibStateDigest, makePw2ConfigLibObserver,
  verifyPw2ConfigLibNativeCapture, createPw2ConfigLibSyncSession, createPw2LiveConfigLibHandler
}
