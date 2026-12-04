'use strict'

const { Reader } = require('../codecs')

const MOD_ID = 'treechop'
const MOD_VERSION = '0.19.0'
const CHANNEL = 'minecraft:treechop-channel'
const CHANNEL_VERSION = '7'
const SHA256 = '219fbe5bf8d862dc7b524ca5a0151f66bba4d53a01010858e136a9e8c4d55d4f'
// Each registration passes ResourceLocation.hashCode() to Forge, whose
// IndexedMessageCodec retains one unsigned byte. These actual wire IDs were
// verified against the initialized exact-JAR channel encoder.
const IDS = Object.freeze({ request: 163, confirm: 26, permissions: 100, update: 143 })
const SETTINGS = Object.freeze(['choppingEnabled', 'fellingEnabled', 'sneakBehavior', 'treeMustHaveLeaves', 'chopInCreativeMode'])
const BEHAVIORS = new Set(['NONE', 'INVERT_CHOPPING', 'INVERT_FELLING'])
const CONFIRMATIONS = Object.freeze(['accept', 'deny', 'silent'])
const MAX_TRACKED_BLOCKS = 512
const MAX_UPDATE_NBT_BYTES = 16 * 1024

function readBlockPos (r) {
  const pos = r.take(8).readBigUInt64BE()
  return Object.freeze({
    x: Number(BigInt.asIntN(26, pos >> 38n)),
    y: Number(BigInt.asIntN(12, pos)),
    z: Number(BigInt.asIntN(26, pos >> 12n))
  })
}

function readSetting (r, confirmed) {
  const field = SETTINGS[r.byte()]
  if (!field) throw new Error('Unknown TreeChop settings field')
  let value
  if (field === 'sneakBehavior') {
    value = r.string(64 * 3)
    if (!BEHAVIORS.has(value)) throw new Error('Unknown TreeChop sneaking behavior')
  } else value = r.bool()
  if (!confirmed) return Object.freeze({ field, value })
  const event = CONFIRMATIONS[r.byte()]
  if (!event) throw new Error('Unknown TreeChop settings confirmation event')
  return Object.freeze({ field, value, event })
}

function readList (r, confirmed) {
  const length = r.take(4).readInt32BE(0)
  // A Permissions Set contains up to 11 unique pairs (4x2 bool values +
  // 3 sneaking choices). A confirmation may contain ordered updates.
  if (length < 0 || length > (confirmed ? 256 : 11)) throw new Error('Invalid TreeChop settings list count')
  const result = []
  const seen = new Set()
  for (let i = 0; i < length; i++) {
    const setting = readSetting(r, confirmed)
    if (!confirmed) {
      const key = JSON.stringify([setting.field, setting.value])
      if (seen.has(key)) throw new Error('Duplicate TreeChop permitted setting')
      seen.add(key)
    }
    result.push(setting)
  }
  return Object.freeze(result)
}

function nbtName (r) {
  return r.take(r.take(2).readUInt16BE(0)).toString('utf8')
}

function skipNbt (r, type, depth = 0) {
  if (depth > 24) throw new Error('TreeChop block NBT nesting exceeds receive budget')
  if (type >= 1 && type <= 6) { r.take([0, 1, 2, 4, 8, 4, 8][type]); return }
  if (type === 8) { r.take(r.take(2).readUInt16BE(0)); return }
  if (type === 7 || type === 11 || type === 12) {
    const size = r.take(4).readInt32BE(0)
    const width = type === 7 ? 1 : type === 11 ? 4 : 8
    if (size < 0 || size * width > MAX_UPDATE_NBT_BYTES) throw new Error('Invalid TreeChop NBT array length')
    r.take(size * width)
    return
  }
  if (type === 9) {
    const valueType = r.byte()
    const size = r.take(4).readInt32BE(0)
    if (size < 0 || size > 4096 || valueType > 12 || (!valueType && size)) throw new Error('Invalid TreeChop NBT list')
    for (let i = 0; i < size; i++) skipNbt(r, valueType, depth + 1)
    return
  }
  if (type === 10) {
    for (;;) {
      const nested = r.byte()
      if (nested === 0) break
      nbtName(r)
      skipNbt(r, nested, depth + 1)
    }
    return
  }
  throw new Error('Unknown TreeChop NBT tag type ' + type)
}

const CHOP_FIELDS = new Map([
  ['OriginalState', 3], ['Chops', 3], ['Shape', 3],
  ['UnchoppedRadius', 3], ['MaxNumChops', 3], ['SupportFactor', 6]
])

function readChopsTag (r) {
  if (r.buffer.length - r.pos > MAX_UPDATE_NBT_BYTES) throw new Error('TreeChop block NBT exceeds receive budget')
  const tag = new Map()
  const seen = new Set()
  try {
    if (r.byte() !== 10) throw new Error('Expected TreeChop block NBT compound')
    nbtName(r)
    for (;;) {
      const type = r.byte() // EOF is never an implicit TAG_End.
      if (type === 0) break
      const name = nbtName(r)
      if (seen.has(name)) throw new Error('Duplicate TreeChop block field ' + name)
      seen.add(name)
      if (!CHOP_FIELDS.has(name)) {
        // Other base BlockEntity data is structurally validated but not applied.
        skipNbt(r, type)
        continue
      }
      if (CHOP_FIELDS.get(name) !== type) throw new Error('Invalid TreeChop block field ' + name)
      tag.set(name, type === 3 ? r.take(4).readInt32BE(0) : r.take(8).readDoubleBE(0))
    }
  } catch (err) {
    if (err.message === 'Unexpected end of packet') throw new Error('Invalid or truncated TreeChop block NBT')
    throw err
  }
  function read (name, fallback) {
    const part = tag.has(name) ? tag.get(name) : fallback
    if (!Number.isFinite(part)) throw new Error('Invalid TreeChop block field ' + name)
    return part
  }
  const originalStateId = read('OriginalState')
  const chops = read('Chops')
  const shapeOrdinal = read('Shape')
  const unchoppedRadius = read('UnchoppedRadius', 8)
  const maxNumChops = read('MaxNumChops', 7)
  const supportFactor = read('SupportFactor', 7)
  if (originalStateId < 0 || chops < 0 || shapeOrdinal < 0 || shapeOrdinal >= 56 ||
      unchoppedRadius < 0 || maxNumChops < 0 || supportFactor < 0) {
    throw new Error('Invalid range for TreeChop block fields')
  }
  // The exact client block-entity loader reads SupportFactor as getInt even
  // though its encoder writes NBT double, so retain both representations.
  const clientSupportFactor = Math.min(0x7fffffff, Math.floor(supportFactor))
  return Object.freeze({ originalStateId, chops, shapeOrdinal, unchoppedRadius, maxNumChops, supportFactor, clientSupportFactor })
}

function decodeTreeChopClientbound (packet) {
  const r = new Reader(packet)
  const id = r.byte()
  let result
  if (id === IDS.confirm) result = { kind: 'confirm_settings', entries: readList(r, true) }
  else if (id === IDS.permissions) result = { kind: 'permissions', entries: readList(r, false) }
  else if (id === IDS.update) result = { kind: 'update_chops', position: readBlockPos(r), chops: readChopsTag(r) }
  else if (id === IDS.request) throw new Error('TreeChop settings requests are serverbound-only')
  else throw new Error('Unknown TreeChop packet ID ' + id)
  r.finish()
  return Object.freeze(result)
}

function createTreeChopReceiveAdapter () {
  const effectiveSettings = new Map()
  const blockStates = new Map()
  let permissions = Object.freeze([])
  let lastConfirmation = Object.freeze([])
  let received = 0
  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (packet, _client, report = () => {}) {
      const update = decodeTreeChopClientbound(packet)
      if (update.kind === 'confirm_settings') {
        // The authoritative returned value is stored for ACCEPT, DENY and
        // SILENT alike; the event controls the original client's feedback.
        for (const entry of update.entries) effectiveSettings.set(entry.field, entry.value)
        lastConfirmation = update.entries
        report('treechop_settings_observed', { count: update.entries.length })
      } else if (update.kind === 'permissions') {
        permissions = update.entries // server snapshot replaces previous values
        report('treechop_permissions_observed', { count: update.entries.length })
      } else {
        const { x, y, z } = update.position
        const key = x + ',' + y + ',' + z
        blockStates.delete(key)
        blockStates.set(key, update)
        if (blockStates.size > MAX_TRACKED_BLOCKS) blockStates.delete(blockStates.keys().next().value)
        report('treechop_block_observed', { x, y, z, chops: update.chops.chops })
      }
      received++
    }
  })
  return Object.freeze({
    handler,
    state: () => Object.freeze({
      received, effectiveSettings: new Map(effectiveSettings), blockStates: new Map(blockStates),
      permissions, lastConfirmation
    })
  })
}
module.exports = {
  MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, SHA256, IDS, decodeTreeChopClientbound, createTreeChopReceiveAdapter
}
