'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')

const CHANNEL = 'wither_spawn_animation:wither_spawn_animation'
const VERSION = '1'
const MOD_SHA256 = '151d1ff58ad02fa4361877d764f3fd5cccb037c60ef51db33d715548fb1e33ac'
const SPAWN_FIX = Buffer.from('spawn_fix', 'ascii')
const MANIFEST_MAX = 4096
const WRITER_ROWS = Object.freeze([
  Object.freeze(['wither-map-false.bin', 'map', 'false', 22]),
  Object.freeze(['wither-map-true.bin', 'map', 'true', 22]),
  Object.freeze(['wither-world.bin', 'world', '-', 9])
])
const NATIVE_FILES = Object.freeze(WRITER_ROWS.map(([file]) => file))
const MANIFEST_HEADER = 'channel\tversion\tid\tregisteredDirection\tplayDirection\tfile\tscope\tspawnFix\tbytes\tsha256'
const nativeProofs = new WeakSet()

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

// Recheck assertions from the original stock Forge registration and writer
// fixture. Only a receipt is retained; neither object keeps the raw captures.
function verifyPw2WitherNativeCapture (manifest, packets) {
  if (!Buffer.isBuffer(manifest) || manifest.length > MANIFEST_MAX ||
      manifest.some(byte => byte > 0x7f || (byte < 0x20 && byte !== 9 && byte !== 10))) {
    throw new Error('Invalid PW2 Wither native manifest encoding or size')
  }
  const lines = manifest.toString('ascii').split('\n')
  if (lines.shift() !== MANIFEST_HEADER || lines.pop() !== '' || lines.length !== WRITER_ROWS.length ||
      !packets || typeof packets !== 'object' || Reflect.ownKeys(packets).length !== WRITER_ROWS.length) {
    throw new Error('Invalid PW2 Wither native manifest or specimen census')
  }
  const observations = WRITER_ROWS.map(([file, scope, flag, bytes], i) => {
    const fields = lines[i].split('\t')
    const expected = [CHANNEL, VERSION, '0', 'unspecified', 'PLAY_TO_CLIENT', file, scope, flag, String(bytes)]
    if (fields.length !== 10 || expected.some((value, j) => fields[j] !== value) || !/^[a-f0-9]{64}$/.test(fields[9])) {
      throw new Error('Unexpected PW2 Wither native registration or specimen row')
    }
    const packet = Object.getOwnPropertyDescriptor(packets, file)?.value
    if (!Buffer.isBuffer(packet) || packet.length !== bytes || createHash('sha256').update(packet).digest('hex') !== fields[9]) {
      throw new Error('PW2 Wither native specimen length or hash mismatch')
    }
    const decoded = decodePw2WitherSync(packet)
    if (decoded.scope !== scope || (scope === 'map' && String(decoded.spawnFix) !== flag)) {
      throw new Error('PW2 Wither native specimen disagrees with the original reader')
    }
    return Object.freeze({ file, ...decoded, bytes, sha256: fields[9] })
  })
  const proof = Object.freeze({
    channel: CHANNEL, version: VERSION, registeredIds: Object.freeze([0]),
    registeredDirection: 'unspecified', observedDirection: 'PLAY_TO_CLIENT',
    responses: 0, observations: Object.freeze(observations)
  })
  nativeProofs.add(proof)
  return proof
}

const MAP_DEFAULT = Object.freeze({ spawnFix: false })
const MAP_ON = Object.freeze({ spawnFix: true })
const EMPTY_WORLD = Object.freeze({})

// Headless projection of the original handler's map/world replacement. Never
// applied to gameplay; a new instance starts from native defaults. The wire
// has no dimension identifier, so no indexed dimension state is inferred.
function createPw2WitherSyncSession (proof) {
  if (!nativeProofs.has(proof)) throw new Error('Expected verified PW2 Wither stock writer and reader evidence')
  const { version, play, getState } = createPw2LiveWitherHandler()
  return Object.freeze({ handler: Object.freeze({ version, play }), getState })
}

// The exact-stock candidate creates a new receiver for every connection.
// It is not a native fixture receipt or authority for entities/animation.
function createPw2LiveWitherHandler () {
  let closed = false
  let map = MAP_DEFAULT
  let mapReceived = false
  let worldReceived = false
  return Object.freeze({
    version: VERSION,
    play (payload, _client, report) {
      if (closed) throw new Error('PW2 Wither session is closed')
      const received = decodePw2WitherSync(payload)
      if (received.scope === 'map') {
        map = received.spawnFix ? MAP_ON : MAP_DEFAULT
        mapReceived = true
      } else worldReceived = true
      report('pw2_wither_sync_observed', received)
    },
    disconnect () {
      closed = true
      map = MAP_DEFAULT
      mapReceived = false
      worldReceived = false
    },
    getState: () => Object.freeze({ map, mapReceived, world: EMPTY_WORLD, worldReceived })
  })
}

module.exports = { CHANNEL, VERSION, MOD_SHA256, MANIFEST_MAX, NATIVE_FILES, decodePw2WitherSync, witherSyncObserver,
  verifyPw2WitherNativeCapture, createPw2WitherSyncSession, createPw2LiveWitherHandler }
