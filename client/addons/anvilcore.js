'use strict'

const MOD_ID = 'anvilcore'
const MOD_VERSION = '10.1'
const CHANNEL = 'anvilcore:anvilcore'
const VERSION = '1'
const AUDITED_JAR_SHA256 = 'ff59d6276c2b3076262df06db394992f363d3ec08e29afc2ee7b5b9731a0426e'

/**
 * This exact pack registration is a SimpleChannel with no packet types.
 * Do not use it on a different pack: another library consumer can register
 * new message formats with AnvilCore's public helper without changing v1.
 */
function createAnvilCoreAdapter () {
  return Object.freeze({
    handler: Object.freeze({
      version: VERSION,
      play () {
        throw new Error('Unexpected message on audited empty AnvilCore channel')
      }
    })
  })
}

module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, AUDITED_JAR_SHA256, createAnvilCoreAdapter }
