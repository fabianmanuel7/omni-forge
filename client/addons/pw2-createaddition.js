'use strict'

const CHANNEL = 'createaddition:main'
const VERSION = '1'
const ZERO = Object.freeze({ demand: 0, buff: 0, saturation: 0 })

// The original mod holds ONE set of client display values, not a per-block
// map. The stock receive path ignores the completely consumed packed BlockPos.
// This is the no-goggles, no-tooltip headless profile: merely connecting never
// produces ObservePacket. There is no serverbound or autonomous sender here.
function createPw2LiveCreateAdditionHandler () {
  let cache = ZERO
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report = () => {}) {
      if (closed) throw new Error('PW2 Create Addition session closed')
      if (!Buffer.isBuffer(frame) || frame.length !== 17 || frame[0] !== 1) {
        throw new Error('Invalid PW2 Create Addition energy notification')
      }
      // Every bit pattern in the eight-byte packed BlockPos at [1,9) is
      // well-defined, and the original cache setter never uses its coordinates.
      const demand = frame.readInt32BE(9)
      const buff = frame.readInt32BE(13)
      // Java computes isub using signed int wrap, then widens the result to double.
      cache = Object.freeze({ demand, buff, saturation: (buff - demand) | 0 })
      report('pw2_createaddition_energy_cache_applied', cache)
    },
    current () { return cache },
    disconnect () { closed = true; cache = ZERO }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveCreateAdditionHandler }
