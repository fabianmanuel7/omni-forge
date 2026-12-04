'use strict'

const CHANNEL = 'fossilxcreate:fossilxcreate'
const VERSION = '1'
const MOD_VERSION = '1.0.2'
const JAR_SHA256 = 'd2f8569ecb47b8a466b491105e67d2a5b13fd6010fe03bb9a6b939bb00e63f9f'

// This exact channel requires its name and version during the standard FML
// registry comparison, but has no login or play messages in either direction.
function createFossilXCreateChannel () {
  return Object.freeze({
    version: VERSION,
    play (payload) {
      if (!Buffer.isBuffer(payload)) throw new Error('Invalid Fossil×Create payload')
      // Empty input is also unexpected: the unregistered skeleton has no
      // application message with an empty body. No reply of any kind.
      throw new Error('Unexpected payload on audited empty Fossil×Create channel')
    }
  })
}

module.exports = { CHANNEL, VERSION, MOD_VERSION, JAR_SHA256, createFossilXCreateChannel }
