'use strict'

// Exact PW2 Disenchanting Table 5.0.2, original indexed S2C ID 2.
// Detached. Does not register a channel, send a packet or claim live chunk state.
const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')
const TABLE = 'disenchanting_table:disenchanting_table'
const MAX_FRAME = 64 * 1024
const MAX_SHARE_TAG = 16 * 1024

function decodePw2DisenchantingItems (payload, items) {
  if (!Buffer.isBuffer(payload) || payload.length < 16 || payload.length > MAX_FRAME) {
    throw new Error('Invalid Disenchanting Table item frame length')
  }
  const r = new Reader(payload)
  if (r.byte() !== 2 || r.take(4).readInt32BE() !== 3) throw new Error('Expected original three-slot Disenchanting Table item update')
  const slots = []
  for (let n = 0; n < 3; n++) {
    const { value, size } = readForgeSlot(payload, r.pos)
    r.take(size)
    if (value === null) { slots.push(null); continue }
    const { itemId, count, nbt } = value
    if (nbt && (nbt.length > MAX_SHARE_TAG || nbt.readUInt16BE(1) !== 0)) throw new Error('Invalid Disenchanting Table share tag')
    if (items?.registry !== 'minecraft:item' || typeof items.getById !== 'function' || typeof items.getByName !== 'function') {
      throw new Error('Missing current bidirectional item map')
    }
    const idRow = items.getById(itemId)
    const name = idRow?.name
    if (typeof name !== 'string' || name.length > 256 || /\s/.test(name) || !RESOURCE.test(name) ||
        name === 'minecraft:air' || idRow.id !== itemId || idRow.name !== name) throw new Error('Unknown Disenchanting Table item')
    const nameRow = items.getByName(name)
    if (nameRow?.id !== itemId || nameRow.name !== name) throw new Error('Disenchanting Table item registry mismatch')
    // Preserve the complete bounded Forge share-tag representation without retaining mutable packet views.
    slots.push(Object.freeze({ itemId, name, count, shareTagHex: nbt?.toString('hex') ?? null }))
  }
  const packed = r.take(8).readBigUInt64BE()
  r.finish()
  const pos = Object.freeze({ x: Number(BigInt.asIntN(26, packed >> 38n)),
    y: Number(BigInt.asIntN(12, packed)), z: Number(BigInt.asIntN(26, packed >> 12n)) })
  return Object.freeze({ pos, slots: Object.freeze(slots) })
}

module.exports = { TABLE, MAX_FRAME, MAX_SHARE_TAG, decodePw2DisenchantingItems }
