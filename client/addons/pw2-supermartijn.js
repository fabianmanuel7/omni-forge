'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')

const CHANNEL = 'supermartijn642configlib:sync_configs'
const VERSION = '1.1.8'
const CONFIG = 'betterarcheology-common.toml'
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const MAX_PACKET = 2048
const MAX_KEY_BYTES = 96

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
const schema = new Map(specs.map(([key, length, min, max], index) => [key, { length, min, max, mask: 1 << index }]))

function decodePw2ConfigLib (packet) {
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
    if (len === 1) r.bool()
    else {
      const bytes = r.take(len)
      const value = len === 4 ? bytes.readInt32BE() : bytes.readDoubleBE()
      if (!Number.isFinite(value) || value < field.min || value > field.max) {
        throw new Error('PW2 ConfigLib setting outside its validated range')
      }
    }
  }
  r.finish()
  return Object.freeze({ config: CONFIG, entries: count, bytes: packet.length, sha256: createHash('sha256').update(packet).digest('hex') })
}

function makePw2ConfigLibObserver () {
  return Object.freeze({
    version: VERSION,
    play (buffer, _client, report) {
      report('pw2_configlib_sync_observed', decodePw2ConfigLib(buffer))
    }
  })
}

module.exports = { CHANNEL, VERSION, decodePw2ConfigLib, makePw2ConfigLibObserver }
