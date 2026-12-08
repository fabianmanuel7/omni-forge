'use strict'

const { CHANNEL, VERSION, validatePw2MezzConfigIdentityFrame } = require('./pw2-mezz-config')
const { decodePw2MezzJeiSettings } = require('./pw2-mezz-chunks')

// Exact PW2 9.3.0 MezzConfig 0.7.1/JEI 15.75.0.244; both IDs are PLAY_TO_CLIENT.
// Construct once per connection. Descriptive server settings only: no command,
// disk, identity getter, packet writer or permission-granting capability.
function createPw2LiveMezzConfigHandler () {
  let identity = null
  let settings = null
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (packet, _client, report) {
      if (closed) throw new Error('PW2 MezzConfig session is closed')
      if (!Buffer.isBuffer(packet) || packet.length === 0) throw new Error('Invalid PW2 MezzConfig frame')
      if (packet[0] === 0) {
        validatePw2MezzConfigIdentityFrame(packet)
        const uuid = packet.subarray(1)
        if (identity === null) {
          // Do not retain the inbound buffer or its backing allocation.
          identity = Buffer.alloc(16)
          uuid.copy(identity)
        } else if (!identity.equals(uuid)) {
          // Same as the stock client: retain the first identity; do not tear down
          // the session. Report only the conflict, never either UUID or its hash.
          report('pw2_mezz_config_identity_conflict', {})
        }
      } else if (packet[0] === 1) {
        if (identity === null) throw new Error('PW2 MezzConfig snapshot before server identity')
        settings = decodePw2MezzJeiSettings(packet)
        report('pw2_mezz_config_applied', { entries: 3 })
      } else {
        throw new Error('Unexpected PW2 MezzConfig discriminator')
      }
    },
    hasIdentity: () => identity !== null,
    getConfig: () => settings,
    disconnect () {
      closed = true
      if (identity !== null) identity.fill(0)
      identity = null
      settings = null
    }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveMezzConfigHandler }
