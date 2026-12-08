'use strict'

// Detached reference reader only: no sender, auto-action, listener or registration.
// A wire slot index is not evidence that a user hovered an eligible live menu slot.
const CHANNEL = 'inventorysorter:net'
const VERSION = '1'
const MOD_SHA256 = '987bfb57aaaad23189c9747cb7177b8b20208f5fa1f23a09e442ed7711136263'
const ACTIONS = Object.freeze(['SORT', 'ONEITEMIN', 'ONEITEMOUT'])

function readPw2InventorySorterServerbound (frame) {
  if (!Buffer.isBuffer(frame) || frame.length !== 6 || frame[0] !== 1 || frame[1] >= ACTIONS.length) {
    throw new Error('Invalid PW2 Inventory Sorter ActionMessage')
  }
  return Object.freeze({ action: ACTIONS[frame[1]], slotIndex: frame.readInt32BE(2) })
}

module.exports = { CHANNEL, VERSION, MOD_SHA256, ACTIONS, readPw2InventorySorterServerbound }
