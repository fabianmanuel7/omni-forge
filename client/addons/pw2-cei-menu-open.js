'use strict'

const { Reader } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')
const { MAX_TAG_BYTES } = require('./pw2-cei-edits')

const MENU = 'create_enchantment_industry:enchanting_guide_for_blaze'
const GUIDE = 'create_enchantment_industry:enchanting_guide'
const HELD_TITLE = Buffer.from('{"translate":"item.create_enchantment_industry.enchanting_guide"}', 'ascii')
// Original unrenamed block-entity provider uses the decorated stack display
// component, not the plain item translation. Compare bytes only, never render.
const BLOCK_TITLE = Buffer.from('{"color":"white","hoverEvent":{"action":"show_item","contents":{"id":"' + GUIDE +
  '"}},"translate":"chat.square_brackets","with":[{"extra":[' + HELD_TITLE.toString('ascii') + '],"text":""}]}', 'ascii')
const MAX_TITLE = Math.max(HELD_TITLE.length, BLOCK_TITLE.length)
const MAX_EXTRA = MAX_TAG_BYTES + 16

// Evidence only. Even a matching envelope does not prove current world/hand
// state, authoritative ghost slot 36, selected enchantment or user intent.
// Never installs a channel, stores a capability or exposes any outgoing bytes.
function readPw2CeiMenuOpen (frame, menuView, itemView) {
  if (!Buffer.isBuffer(frame) || frame.length > MAX_EXTRA + MAX_TITLE + 16) throw new Error('Invalid CEI menu frame')
  const r = new Reader(frame)
  if (r.byte() !== 1) throw new Error('Expected FML OpenContainer discriminator')
  const menuId = r.count(0x7fffffff)
  checkName(menuView, 'minecraft:menu', menuId, MENU)
  const windowId = r.count(100)
  if (windowId === 0) throw new Error('Expected nonzero CEI window')
  // The original two native producers use different titles. Validate against
  // the additional-data variant after decoding its boolean.
  const title = r.bytes(MAX_TITLE)
  const extra = r.bytes(MAX_EXTRA)
  r.finish()
  const { value, size } = readForgeSlot(extra)
  if (value?.count !== 1) throw new Error('Expected a single CEI enchanting guide')
  checkName(itemView, 'minecraft:item', value.itemId, GUIDE)
  if (value.nbt && (value.nbt.length > MAX_TAG_BYTES || value.nbt.readUInt16BE(1) !== 0)) {
    throw new Error('Invalid CEI guide share tag')
  }
  const tail = new Reader(extra)
  tail.take(size)
  const direct = tail.bool()
  if (!title.equals(direct ? HELD_TITLE : BLOCK_TITLE)) throw new Error('Unsupported CEI guide display title')
  let position = null
  if (!direct) {
    const raw = tail.take(8).readBigUInt64BE()
    position = Object.freeze({ x: Number(BigInt.asIntN(26, raw >> 38n)),
      y: Number(BigInt.asIntN(12, raw)), z: Number(BigInt.asIntN(26, raw >> 12n)) })
  }
  tail.finish()
  return Object.freeze({ menu: MENU, menuId, windowId, kind: direct ? 'held-guide' : 'blaze-enchanter',
    guide: GUIDE, guideId: value.itemId, guideShareTagBytes: value.nbt?.length ?? 0, position })
}

function checkName (view, registry, id, name) {
  const byId = view?.getById?.(id)
  const byName = view?.getByName?.(name)
  if (view?.registry !== registry || byId?.name !== name || byId.id !== id ||
      byName?.name !== name || byName.id !== id) throw new Error('Unresolved CEI ' + registry + ' identity')
}

module.exports = { readPw2CeiMenuOpen }
