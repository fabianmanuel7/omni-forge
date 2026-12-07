'use strict'

const { Reader } = require('../codecs')

const CHANNEL = 'tacz:network'
const VERSION = '1.0.14'
const PART_BYTES = 256 * 1024
const TRANSFER_MAX = 64 * 1024 * 1024
const FRAME_MAX = 1 + 16 + 2 + 2 * 4 + 3 + PART_BYTES

function verifyChannel (channel, version) {
  if (channel !== CHANNEL || version !== VERSION) throw new Error('Unexpected PW2 TaCZ startup channel or version')
}

// Observe original opposite-direction shapes; never construct or send the reply.
function inspectPw2TaCzClockFrame (channel, version, direction, frame) {
  verifyChannel(channel, version)
  const id = direction === 'PLAY_TO_CLIENT' ? 31 : direction === 'PLAY_TO_SERVER' ? 32 : -1
  if (id < 0 || !Buffer.isBuffer(frame) || frame.length !== 1 || frame[0] !== id) {
    throw new Error('Unexpected PW2 TaCZ clock frame')
  }
  return Object.freeze({ type: id === 31 ? 'tacz-play-clock-notice' : 'tacz-play-clock-ack-observed' })
}

// Only the small transfer header is retained between calls. No output allocation
// from a claimed update size, decompression, cache application, or game dispatch.
function createPw2TaCzStartupTransferObserver () {
  let transfer = null
  const clear = () => { transfer = null }
  return Object.freeze({
    clear,
    observe (channel, version, direction, frame) {
      try {
        verifyChannel(channel, version)
        if (direction !== 'PLAY_TO_CLIENT' || !Buffer.isBuffer(frame) || frame.length > FRAME_MAX) {
          throw new Error('Invalid PW2 TaCZ asset part frame')
        }
        const r = new Reader(frame)
        if (r.byte() !== 23) throw new Error('Unexpected PW2 TaCZ asset discriminator')
        const uuid = r.take(16).toString('hex')
        const index = r.count((TRANSFER_MAX / PART_BYTES) - 1)
        const compressedSize = r.count(TRANSFER_MAX)
        const uncompressedSize = r.count(TRANSFER_MAX)
        const partBytes = r.count(PART_BYTES)
        const offset = index * PART_BYTES
        if (compressedSize <= offset || uncompressedSize === 0 ||
            partBytes !== Math.min(PART_BYTES, compressedSize - offset)) {
          throw new Error('Inconsistent PW2 TaCZ asset part dimensions')
        }
        r.take(partBytes)
        r.finish()
        if (index === 0) transfer = { uuid, compressedSize, uncompressedSize, nextIndex: 0 }
        if (transfer?.uuid !== uuid || transfer.nextIndex !== index ||
            transfer.compressedSize !== compressedSize || transfer.uncompressedSize !== uncompressedSize) {
          throw new Error('Out-of-order or mismatched PW2 TaCZ asset part')
        }
        const allPartsObserved = offset + partBytes === compressedSize
        if (allPartsObserved) clear()
        else transfer.nextIndex++
        return Object.freeze({ type: 'tacz-play-asset-part', index, compressedSize, uncompressedSize,
          partBytes, allPartsObserved })
      } catch (err) {
        clear()
        throw err
      }
    }
  })
}

module.exports = { CHANNEL, VERSION, PART_BYTES, TRANSFER_MAX, FRAME_MAX, inspectPw2TaCzClockFrame,
  createPw2TaCzStartupTransferObserver }
