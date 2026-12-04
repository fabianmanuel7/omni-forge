'use strict'

const MOD_ID = 'farmersdelight'
const MOD_VERSION = '1.3.4'
const MOD_SHA256 = '34f03eb671ea1ca579b00c98e4541404cb96d1a292014aed9cc5eb45ad8afbce'
const CHANNEL = 'farmersdelight:main'
const VERSION = '1'

/**
 * Passive client compatibility for the pinned JAR. The only wire message
 * is the client's explicit skillet key action. No clientbound state exists.
 */
function createFarmersNetworkAdapter () {
  return Object.freeze({
    handler: Object.freeze({
      version: VERSION,
      play (packet) {
        if (Buffer.isBuffer(packet) && packet.length === 1 && packet[0] === 0) {
          throw new Error('Unexpected serverbound-only Farmer’s Delight FlipSkilletMessage')
        }
        throw new Error('Invalid clientbound payload on audited Farmer’s Delight channel')
      }
    })
  })
}

module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, CHANNEL, VERSION, createFarmersNetworkAdapter }
