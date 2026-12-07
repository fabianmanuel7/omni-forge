'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'wither_spawn_animation:wither_spawn_animation'
const VERSION = '1'
const MOD_SHA256 = '151d1ff58ad02fa4361877d764f3fd5cccb037c60ef51db33d715548fb1e33ac'
const SPAWN_FIX = Buffer.from('spawn_fix', 'ascii')

// PW2's Wither Spawn Animation 1.6.2 has exactly one SimpleChannel message.
// Both writer shapes are fixed. Decode only the wire schema it actually emits;
// no generic NBT tree, entity state, clientbound reply, or payload retention.
function decodePw2WitherSync (packet) {
  if (!Buffer.isBuffer(packet) || (packet.length !== 9 && packet.length !== 22)) {
    throw new Error('Unexpected PW2 Wither Spawn Animation packet length')
  }
  const r = new Reader(packet)
  if (r.byte() !== 0) throw new Error('Unexpected PW2 Wither Spawn Animation message ID')
  const scope = r.take(4).readInt32BE()
  if (scope !== 0 && scope !== 1) throw new Error('Unknown PW2 Wither Spawn Animation scope')
  if (r.byte() !== 10 || r.take(2).readUInt16BE() !== 0) throw new Error('Invalid NBT root compound')
  if (scope === 1) {
    if (r.byte() !== 0) throw new Error('Expected an empty world compound')
    r.finish()
    return { scope: 'world' }
  }
  if (r.byte() !== 1 || r.take(2).readUInt16BE() !== SPAWN_FIX.length ||
      !r.take(SPAWN_FIX.length).equals(SPAWN_FIX)) {
    throw new Error('Expected the spawn_fix NBT byte')
  }
  const spawnFix = r.bool()
  if (r.byte() !== 0) throw new Error('Expected the end of the map compound')
  r.finish()
  return { scope: 'map', spawnFix }
}

const witherSyncObserver = Object.freeze({
  version: VERSION,
  play (packet, _client, report) {
    report('pw2_wither_sync_observed', decodePw2WitherSync(packet))
  }
})

module.exports = { CHANNEL, VERSION, MOD_SHA256, decodePw2WitherSync, witherSyncObserver }
