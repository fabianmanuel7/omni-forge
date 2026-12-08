'use strict'

const { Reader, integer, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const CHANNEL = 'create_enchantment_industry:main'
const VERSION = '1'
const MAX_TAG_BYTES = 16 * 1024
const MAX_FRAME = 1 + 4 + 1 + 5 + 1 + MAX_TAG_BYTES + 8
const TYPES = Object.freeze(['enchanting-guide-edit', 'blaze-enchanter-edit'])

function position (raw) {
  return Object.freeze({
    x: Number(BigInt.asIntN(26, raw >> 38n)),
    y: Number(BigInt.asIntN(12, raw)),
    z: Number(BigInt.asIntN(26, raw >> 12n))
  })
}

function packPosition ({ x, y, z }) {
  const out = Buffer.alloc(8)
  out.writeBigUInt64BE((BigInt.asUintN(26, BigInt(x)) << 38n) |
    (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y)))
  return out
}

// Detached reference codec. Only encode immutable samples actually decoded by
// this instance, bound to its own ID/name table. No client, send, UI or handler.
function createPw2CeiSampleCodec (itemView) {
  if (itemView?.registry !== 'minecraft:item' || typeof itemView.getById !== 'function' ||
      typeof itemView.getByName !== 'function') throw new Error('Expected current CEI sample item registry')
  const samples = new WeakMap()
  function checkedName (id) {
    const row = itemView.getById(id)
    const name = row?.name
    if (row?.id !== id || typeof name !== 'string' || name.length > 256 || !RESOURCE.test(name) ||
        /\s/.test(name) || name === 'minecraft:air' || itemView.getByName(name)?.id !== id) {
      throw new Error('Unresolved CEI item identity')
    }
    return name
  }
  function decode (packet) {
    if (!Buffer.isBuffer(packet) || packet.length > MAX_FRAME) throw new Error('Invalid CEI edit frame length')
    const r = new Reader(packet)
    const id = r.byte()
    if (id > 1) throw new Error('Unknown CEI discriminator')
    const index = r.take(4).readInt32BE()
    const { value, size } = readForgeSlot(packet, r.pos)
    r.take(size)
    const pos = id === 1 ? position(r.take(8).readBigUInt64BE()) : null
    r.finish()
    let stack = null
    if (value) {
      if (value.nbt && (value.nbt.length > MAX_TAG_BYTES || value.nbt.readUInt16BE(1) !== 0)) {
        throw new Error('Invalid CEI share tag')
      }
      stack = Object.freeze({ name: checkedName(value.itemId), id: value.itemId, count: value.count,
        shareTagBytes: value.nbt?.length ?? 0 })
    }
    const sample = Object.freeze({ id, type: TYPES[id], index, stack, position: pos })
    // readForgeSlot copies compound NBT; never retain the original frame.
    samples.set(sample, value?.nbt ?? null)
    return sample
  }
  function encode (sample) {
    if (!samples.has(sample)) throw new Error('Unbound CEI sample')
    const head = Buffer.alloc(5)
    head[0] = sample.id
    head.writeInt32BE(sample.index, 1)
    const parts = [head]
    if (!sample.stack) parts.push(Buffer.of(0))
    else {
      const { id, name, count } = sample.stack
      if (checkedName(id) !== name) throw new Error('Changed CEI item registry')
      parts.push(Buffer.of(1), integer(id), Buffer.of(count), samples.get(sample) ?? Buffer.of(0))
    }
    if (sample.position) parts.push(packPosition(sample.position))
    return Buffer.concat(parts)
  }
  return Object.freeze({ decode, encode })
}

module.exports = { CHANNEL, VERSION, MAX_TAG_BYTES, createPw2CeiSampleCodec }
