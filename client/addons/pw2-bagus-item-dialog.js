'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')
const { MAX_BAGUS_LABEL_BYTES } = require('./pw2-bagus-play')

const BAGUS_ITEM_DIALOG_ID = 6
const MAX_BAGUS_ITEM_DIALOG_NBT_BYTES = 16 * 1024
// discriminator + text VarInt and bytes + presence + numeric ID + count + NBT
const MAX_BAGUS_ITEM_DIALOG_BYTES = 1 + 2 + MAX_BAGUS_LABEL_BYTES + 1 + 5 + 1 + MAX_BAGUS_ITEM_DIALOG_NBT_BYTES
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Passive and unregistered. itemRegistry is supplied by the caller and must
// refer to the authoritative item map for the current session, not a fixture.
// Packet IDs carry no session provenance, so the caller must enforce it.
function decodePw2BagusItemDialog (bytes, itemRegistry) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_BAGUS_ITEM_DIALOG_BYTES) {
    throw new Error('Invalid Bagus Lib item dialog frame length')
  }
  const r = new Reader(bytes)
  if (r.byte() !== BAGUS_ITEM_DIALOG_ID) throw new Error('Unsupported Bagus Lib item dialog discriminator')
  const text = utf8.decode(r.bytes(MAX_BAGUS_LABEL_BYTES))
  const { value, size } = readForgeSlot(bytes, r.pos)
  r.take(size)
  r.finish()
  let stack = null
  if (value !== null) {
    const { itemId, count, nbt } = value
    const nbtBytes = nbt?.length ?? 0
    if (nbtBytes > MAX_BAGUS_ITEM_DIALOG_NBT_BYTES) throw new Error('Oversized Bagus Lib item dialog NBT')
    if (itemRegistry?.registry !== 'minecraft:item' || typeof itemRegistry.getById !== 'function') {
      throw new Error('Missing current Bagus Lib item dialog registry')
    }
    const row = itemRegistry.getById(itemId)
    if (!row || row.id !== itemId || typeof row.name !== 'string' || row.name.length > 512 ||
        /\s/.test(row.name) || !RESOURCE.test(row.name) || row.name === 'minecraft:air') {
      throw new Error('Unknown Bagus Lib item dialog item ID')
    }
    stack = Object.freeze({ itemId, item: row.name, count, nbtBytes })
  }
  return Object.freeze({ id: BAGUS_ITEM_DIALOG_ID, kind: 'item-dialog', text, stack })
}

module.exports = {
  BAGUS_ITEM_DIALOG_ID, MAX_BAGUS_ITEM_DIALOG_BYTES, MAX_BAGUS_ITEM_DIALOG_NBT_BYTES, decodePw2BagusItemDialog
}
