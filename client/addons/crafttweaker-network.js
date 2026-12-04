'use strict'
const { Reader } = require('../codecs')
const MOD_ID = 'crafttweaker'
const MOD_VERSION = '14.0.60'
const CHANNEL = 'crafttweaker:main'
const VERSION = '1.0.0'

function createCraftTweakerObserver () {
  let clipboard = null
  let messages = 0
  return {
    handler: Object.freeze({
      version: VERSION,
      play (packet, _client, report = () => {}) {
        const reader = new Reader(packet)
        if (reader.byte() !== 0) throw new Error('Unsupported CraftTweaker clientbound discriminator')
        const text = reader.string(32767 * 3)
        if (text.length > 32767) throw new Error('CraftTweaker clipboard UTF limit exceeded')
        reader.finish()
        // Logical in-game clipboard only. The receiver never sets the user's
        // system clipboard, executes the string, or sends it anywhere.
        clipboard = text
        messages++
        report('crafttweaker_clipboard_observed', { characters: text.length, messages })
      }
    }),
    state: () => ({ clipboard, messages })
  }
}
module.exports = { MOD_ID, MOD_VERSION, CHANNEL, VERSION, createCraftTweakerObserver }
