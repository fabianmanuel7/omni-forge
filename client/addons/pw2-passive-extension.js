'use strict'

const { Reader } = require('../codecs')
const { decodePw2TaczTweaksConfig, MAX_CONFIG_FRAME_BYTES } = require('./pw2-tacz-tweaks')

// Configuration snapshots only. No game actions, sounds or packet writes.
function readExtension (channel, frame) {
  if (!Buffer.isBuffer(frame) || !frame.length) throw new Error('Invalid PW2 extension frame')
  const id = frame[0]
  if (channel === 'taczaddon:sync_data' && id === 3) {
    // ServerEvent: login, respawn, changed dimension. The stock decoder limits
    // the VarInt to 1..64; the following two fields must be booleans.
    const r = new Reader(frame)
    r.byte()
    const batchCraftMax = r.count(64)
    if (!batchCraftMax) throw new Error('Invalid PW2 addon batch limit')
    const enableShootWhileReloading = r.bool()
    const enableFastSwapGun = r.bool()
    r.finish()
    return Object.freeze({ type: 'taczaddon-config', id, batchCraftMax, enableShootWhileReloading, enableFastSwapGun })
  }
  if (channel === 'tacztweaks:channel' && id === 4) {
    // NetworkHandler.register: the SAME ServerMessageSyncConfig STREAM_CODEC
    // is installed for PLAY #4 and LOGIN #0. Adapt the discriminator only in
    // a private, bounded copy for the shared parser; never enter LOGIN here.
    if (frame.length > MAX_CONFIG_FRAME_BYTES) throw new Error('Oversized PW2 Tweaks config')
    const local = Buffer.from(frame)
    local[0] = 0
    return Object.freeze({ type: 'tacztweaks-config', id, settings: decodePw2TaczTweaksConfig(local) })
  }
  throw new Error('Unsupported PW2 extension configuration frame')
}

module.exports = { readExtension }
