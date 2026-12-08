'use strict'

const { CHANNEL, VERSION, MOD_SHA256 } = require('./pack-farmers-network')
const SKILLET = 'farmersdelight:skillet'
const validSlot = n => Number.isInteger(n) && n >= 0 && n < 9
const validStack = (stack, id) => Number.isSafeInteger(id) && id > 0 && stack?.present === true &&
  stack.itemId === id && stack.itemCount === 1 &&
  (stack.nbtData == null || (stack.nbtData.type === 'compound' && stack.nbtData.name === '' &&
    stack.nbtData.value != null && typeof stack.nbtData.value === 'object' && !Array.isArray(stack.nbtData.value) &&
    (Object.getPrototypeOf(stack.nbtData.value) === null || Object.getPrototypeOf(stack.nbtData.value) === Object.prototype) &&
    !Object.hasOwn(stack.nbtData.value, 'FlipTimeStamp')))

// No complete inventory, NBT, client, username or entity record retained.
// The headless client never selects slots, opens menus or starts item use.
// Observe the local player's server state; unknown/missing evidence denies.
function createSkilletWitness () {
  let player, selected, hand, consumed
  let main = Array(9).fill(false)
  let off = false
  function reset () { main.fill(false); off = false; selected = null; hand = null; consumed = false }
  reset()
  return Object.freeze({
    start (id) { reset(); player = Number.isSafeInteger(id) ? id : undefined },
    clear () { reset() },
    select (slot) { selected = validSlot(slot) ? slot : null; hand = null },
    content (packet, id) {
      if (packet?.windowId !== 0 || !Array.isArray(packet.items) || packet.items.length !== 46) {
        reset(); return
      }
      const next = packet.items.slice(36, 45).map(s => validStack(s, id))
      const nextOff = validStack(packet.items[45], id)
      // An entire replacement can be a different stack of the same item.
      hand = null
      main = next; off = nextOff
    },
    slot (packet, id) {
      const w = packet?.windowId, s = packet?.slot
      if (w === -1) return // carried cursor, not held
      if (!Number.isInteger(s) || (w !== 0 && w !== -2)) { reset(); return }
      const index = w === 0 ? s - 36 : s
      const ready = validStack(packet.item, id)
      if (validSlot(index)) {
        if (hand === 'main' && index === selected) hand = null
        main[index] = ready
      } else if (s === (w === 0 ? 45 : 40)) {
        if (hand === 'off') hand = null
        off = ready
      }
    },
    metadata (packet) {
      if (player === undefined || packet?.entityId !== player || !Array.isArray(packet.metadata)) return
      const rows = packet.metadata.filter(row => row?.key === 8)
      if (!rows.length) return
      if (rows.length !== 1 || rows[0].type !== 'byte' || !Number.isInteger(rows[0].value) ||
          rows[0].value < 0 || rows[0].value > 7) { hand = null; return }
      const flags = rows[0].value
      if (!(flags & 1)) { hand = null; consumed = false; return }
      hand = flags & 2 ? (off ? 'off' : null) : (validSlot(selected) && main[selected] ? 'main' : null)
    },
    consume () {
      if (consumed || !(hand === 'off' && off || hand === 'main' && validSlot(selected) && main[selected])) return false
      consumed = true; return true
    }
  })
}

function createPw2FarmersDelightHandler () {
  let send, closed = false
  const actions = Object.freeze({
    flipSkillet () {
      if (arguments.length !== 0) throw new Error('flipSkillet takes no arguments')
      if (!send || closed) throw new Error('No active Farmer’s Delight control')
      send(Buffer.of(0))
    }
  })
  return Object.freeze({
    version: VERSION,
    play () { throw new Error('Farmer’s Delight has no clientbound PLAY messages') },
    bind (fn) {
      if (closed || send || typeof fn !== 'function') throw new Error('Invalid Farmer’s Delight control binding')
      send = fn; return actions
    },
    disconnect () { closed = true; send = undefined }
  })
}

module.exports = { CHANNEL, VERSION, MOD_SHA256, SKILLET, createSkilletWitness, createPw2FarmersDelightHandler }
