'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const POTION = 'minecraft:potion'
const EMPTY_POTION = 'minecraft:empty'
const POTION_COUNT = 104
const MAX_AUTHORITY_BYTES = 32 * 1024
const MAX_POTION_BODY = 512
const MAX_ITEM_ID = 0x7fffffff
const MAX_STATE_ID = 0x7fff
const requiredPotions = [EMPTY_POTION, 'minecraft:swiftness', 'deep_aether:remedy_potion']
const boundViews = new WeakSet()
const decodedSlots = new WeakMap()
const viewTokens = new WeakMap()

function viewToken (view) {
  if (!viewTokens.has(view)) viewTokens.set(view, Object.freeze({}))
  return viewTokens.get(view)
}

const validName = name => typeof name === 'string' && name.length <= 256 &&
  RESOURCE.test(name) && !/\s/.test(name)

function checkPotionSnapshot (snapshot) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== POTION_COUNT ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unexpected PW2 potion snapshot or remappings')
  }
}

// SHA-256 of the 104 canonical names (ASCII sort, LF after every key)
// independently emitted by BuiltInRegistries in pw2-native-potion-authority.tsv.
// No numeric IDs from the captured boot participate in this identity check.
const LIVE_STOCK_NAMES = '53786ec2bded75719d8e11ff8478d5215e7e9d6cec40a8701fb295a02d93341a'
function installPw2LivePotions (snapshot) {
  checkPotionSnapshot(snapshot)
  const byId = new Map()
  const byName = new Map()
  for (const [name, id] of snapshot.entries) {
    if (!validName(name) || !Number.isSafeInteger(id) || id < 0 || id > MAX_ITEM_ID || byId.has(id)) {
      throw new Error('Invalid live PW2 potion name or ID')
    }
    const row = Object.freeze({ id, name })
    byName.set(name, row)
    byId.set(id, row)
  }
  const digest = createHash('sha256').update([...byName.keys()].sort().join('\n') + '\n').digest('hex')
  if (digest !== LIVE_STOCK_NAMES) throw new Error('Unexpected stock PW2 potion names')
  // This view describes identity only: no effects, PLAY receipt, or
  // authority to use the detached same-boot SetSlot fixture reader.
  return Object.freeze({ registry: POTION, count: byName.size,
    getById: id => byId.get(id), getByName: name => byName.get(name) })
}

function makePw2PotionInstaller (nativeTsv) {
  if (!Buffer.isBuffer(nativeTsv) || !nativeTsv.length || nativeTsv.length > MAX_AUTHORITY_BYTES ||
      nativeTsv.some(byte => byte > 127)) throw new Error('Invalid PW2 native potion authority')
  const lines = nativeTsv.toString('ascii').split('\n')
  if (lines.shift() !== 'name\tid' || lines.length !== POTION_COUNT + 1 || lines.pop() !== '') {
    throw new Error('Unexpected PW2 native potion table shape')
  }
  const byId = new Map()
  const byName = new Map()
  for (const line of lines) {
    const [name, nativeId, extra] = line.split('\t')
    if (extra !== undefined || !validName(name) || !/^(?:0|[1-9][0-9]{0,9})$/.test(nativeId)) {
      throw new Error('Invalid PW2 native potion row')
    }
    const id = Number(nativeId)
    if (id > MAX_ITEM_ID || byId.has(id) || byName.has(name)) throw new Error('Invalid or duplicate PW2 potion ID')
    const row = Object.freeze({ id, name })
    byId.set(id, row)
    byName.set(name, row)
  }
  if (requiredPotions.some(name => !byName.has(name))) throw new Error('Missing expected PW2 vanilla or modded potion')

  // The BuiltIn authority is separately written from original registry
  // objects by the laboratory observer. Require the complete Forge mapping.
  return snapshot => {
    checkPotionSnapshot(snapshot)
    for (const [name, row] of byName) {
      if (snapshot.entries.get(name) !== row.id) throw new Error('PW2 potion differs from same-boot authority: ' + name)
    }
    const view = Object.freeze({
      registry: POTION,
      count: byName.size,
      getById: id => byId.get(id),
      getByName: name => byName.get(name)
    })
    boundViews.add(view)
    return view
  }
}

function checkViews (itemView, potionView) {
  const { isPw2ItemInventoryView } = require('./pw2-item-inventory')
  if (!isPw2ItemInventoryView(itemView) || !boundViews.has(potionView)) throw new Error('Expected installed PW2 item and potion views')
}

// This is a deliberately strict, passive reader for the original
// PotionUtils.setPotion specimens. Do not infer effects, drink a potion,
// or interpret arbitrary custom potion NBT. The legacy named compound
// includes its root name; Potion is a TAG_String with ASCII bytes.
function potionTag (nbt) {
  if (nbt === null) return { kind: 'end', name: EMPTY_POTION }
  const reader = new Reader(nbt)
  if (reader.byte() !== 10 || reader.take(2).readUInt16BE() !== 0) throw new Error('Unexpected PW2 potion tag root')
  const tag = reader.byte()
  if (tag !== 8 || !reader.take(reader.take(2).readUInt16BE()).equals(Buffer.from('Potion'))) {
    throw new Error('Unsupported PW2 potion stack tag')
  }
  const name = reader.take(reader.take(2).readUInt16BE()).toString('latin1')
  if (!validName(name) || name === EMPTY_POTION || reader.byte() !== 0) {
    throw new Error('Unexpected PW2 Potion key or extra tags')
  }
  reader.finish()
  return { kind: 'string', name }
}

// Original ClientboundContainerSetSlotPacket body, with neither frame
// length nor packet ID. Item ID comes from the current Boot; Potion is
// carried as a canonical resource name in the ItemStack tag, never as
// the numeric potion-registry ID.
function decodePw2PotionSetSlot (body, itemView, potionView) {
  checkViews(itemView, potionView)
  if (!Buffer.isBuffer(body) || body.length > MAX_POTION_BODY) throw new Error('Invalid PW2 potion SetSlot body size')
  const reader = new Reader(body)
  const windowId = reader.take(1).readInt8()
  const stateId = reader.count(MAX_STATE_ID)
  const slot = reader.take(2).readInt16BE()
  const { value, size } = readForgeSlot(body, reader.pos)
  reader.take(size)
  reader.finish()
  if (!value) throw new Error('Missing PW2 potion stack')
  const item = itemView.getById(value.itemId)
  if (item?.id !== value.itemId || item?.name !== POTION || value.count !== 1) {
    throw new Error('Unexpected item or count in PW2 potion SetSlot')
  }
  const { kind, name } = potionTag(value.nbt)
  const potion = potionView.getByName(name)
  if (!potion) throw new Error('Unknown PW2 Potion key: ' + name)
  const decoded = Object.freeze({
    windowId, stateId, slot,
    stack: Object.freeze({ id: value.itemId, name: POTION, count: value.count }),
    potion
  })
  // Brand the result without retaining either complete registry view.
  decodedSlots.set(decoded, { itemToken: viewToken(itemView), potionToken: viewToken(potionView), kind })
  return decoded
}

function encodePw2PotionSetSlot (decoded, itemView, potionView) {
  checkViews(itemView, potionView)
  const prior = decodedSlots.get(decoded)
  if (!prior || prior.itemToken !== viewTokens.get(itemView) || prior.potionToken !== viewTokens.get(potionView)) {
    throw new Error('Unbound PW2 potion SetSlot')
  }
  const window = Buffer.alloc(1)
  window.writeInt8(decoded.windowId)
  const slot = Buffer.alloc(2)
  slot.writeInt16BE(decoded.slot)
  let nbt
  if (prior.kind === 'end') nbt = Buffer.of(0)
  else {
    const name = Buffer.from(decoded.potion.name, 'ascii')
    const size = Buffer.alloc(2)
    size.writeUInt16BE(name.length)
    nbt = Buffer.concat([Buffer.of(10, 0, 0, 8, 0, 6), Buffer.from('Potion'), size, name, Buffer.of(0)])
  }
  return Buffer.concat([
    window, integer(decoded.stateId), slot, Buffer.of(1), integer(decoded.stack.id), Buffer.of(decoded.stack.count), nbt
  ])
}

module.exports = { POTION, POTION_COUNT, installPw2LivePotions, makePw2PotionInstaller, decodePw2PotionSetSlot, encodePw2PotionSetSlot }
