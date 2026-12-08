'use strict'

// Strictly non-interactive, stock PW2. See the bytecode census and scope in
// pw2-inventory-sorter-passive.md. No sender, timer, payload copy or slot state.
const { CHANNEL, VERSION } = require('./pw2-inventory-sorter')
function createPw2InventorySorterPassiveHandler () {
  let closed = false
  return Object.freeze({
    version: VERSION,
    play () {
      if (closed) throw new Error('PW2 Inventory Sorter session closed')
      throw new Error('Unexpected clientbound PW2 Inventory Sorter action')
    },
    disconnect () { closed = true }
  })
}

module.exports = { CHANNEL, VERSION, createPw2InventorySorterPassiveHandler }
