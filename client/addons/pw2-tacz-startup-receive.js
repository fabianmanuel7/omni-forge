'use strict'

const { CHANNEL, VERSION, inspectPw2TaCzClockFrame, createPw2TaCzStartupTransferObserver } = require('./pw2-tacz-startup')
const { createPw2TaCzDataInspector } = require('./pw2-tacz-data')

// Detached TaCZ receive-only routing, not a profile or a transport handler.
// The real clock response is deliberately not sent by this observer.
function createPw2TaCzStartupReceive (mappingPacket) {
  const inspectEntity = createPw2TaCzDataInspector(mappingPacket)
  const transfer = createPw2TaCzStartupTransferObserver()
  let closed = false
  return Object.freeze({
    observe (channel, packet) {
      if (closed) throw new Error('TaCZ startup observer closed')
      if (channel !== CHANNEL || !Buffer.isBuffer(packet) || packet.length === 0) {
        throw new Error('Invalid TaCZ startup frame')
      }
      const id = packet[0]
      if (id === 22) {
        const { entries } = inspectEntity(channel, packet)
        return Object.freeze({ type: 'tacz-entity-data', entries: entries.length })
      }
      if (id === 23) return transfer.observe(channel, VERSION, 'PLAY_TO_CLIENT', packet)
      if (id === 31) return inspectPw2TaCzClockFrame(channel, VERSION, 'PLAY_TO_CLIENT', packet)
      throw new Error('Unexpected clientbound TaCZ startup packet')
    },
    disconnect () {
      closed = true
      transfer.clear()
    }
  })
}

module.exports = { createPw2TaCzStartupReceive }
