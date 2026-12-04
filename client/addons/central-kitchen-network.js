'use strict'

const MOD_ID = 'create_central_kitchen'
const MOD_VERSION = '1.5.1'
const CHANNEL = 'create_central_kitchen:farmersdelight'
const VERSION = '1.5.0'

function createCentralKitchenObserver () {
  // FDNetworkEntries has only BlazeStoveGuideSyncPacket (ID 0,
  // PLAY_TO_SERVER). It is only sent by a guide menu. An idle observer never
  // opens the guide or mutates a server menu.
  return { handler: Object.freeze({ version: VERSION, play () {
    throw new Error('Create Central Kitchen has no clientbound messages in the audited pack')
  } }) }
}
module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, createCentralKitchenObserver }
