'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, MAX_PACKET } = require('../codecs')
const { ITEMS, projectPw2BlockItemRemaps } = require('./pw2-block-item-remaps')
const { readForgeSlot } = require('./create-recipes')

const ROWS = 17064
const MAX_TABLE = 2 * 1024 * 1024
const MAX_SLOTS = 512
const NATIVE_CASES = Object.freeze([
  'content', 'empty', 'cursor', 'modded', 'damaged', 'basket', 'shulker',
  'potion-vanilla', 'potion-modded', 'potion-empty'
])
const views = new WeakSet()
const isPw2ItemInventoryView = view => views.has(view)
const EMPTY_TAG = Buffer.from([0])
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

// Read the original same-boot Forge/BuiltIn native table independently of
// the Forge wire snapshot. Do not retain the Buffer, snapshot, duplicate
// row objects, or allocate an array indexed by an arbitrary wire ID.
function makePw2ItemInventoryInstaller (tsv) {
  if (!Buffer.isBuffer(tsv) || !tsv.length || tsv.length > MAX_TABLE ||
      !tsv.subarray(0, 8).equals(Buffer.from('name\tid\n'))) throw new Error('Invalid PW2 native item table')
  const byName = new Map()
  const dense = new Array(ROWS * 2)
  let sparse
  const nameAt = id => id < dense.length ? dense[id] : sparse?.get(id)
  let off = 8
  while (off < tsv.length) {
    const end = tsv.indexOf(10, off)
    if (end < off || end - off > 267 || byName.size >= ROWS) throw new Error('Invalid PW2 native item row')
    const line = tsv.subarray(off, end)
    const tab = line.indexOf(9)
    if (tab <= 0 || tab > 256) throw new Error('Invalid PW2 item name size')
    const name = line.toString('latin1', 0, tab)
    const decimal = line.toString('latin1', tab + 1)
    const id = Number(decimal)
    if (!RESOURCE.test(name) || /\s/.test(name) || !/^(0|[1-9][0-9]{0,9})$/.test(decimal) ||
        /\s/.test(decimal) || id > 0x7fffffff || byName.has(name) || nameAt(id) !== undefined) {
      throw new Error('Invalid or duplicate PW2 native item row')
    }
    byName.set(name, id)
    if (id < dense.length) dense[id] = name
    else (sparse ??= new Map()).set(id, name)
    off = end + 1
  }
  if (byName.size !== ROWS) throw new Error('Incomplete PW2 native item table')

  const row = (id, name) => name === undefined ? undefined : Object.freeze({ id, name })
  const getByName = name => byName.has(name) ? row(byName.get(name), name) : undefined
  const getById = id => Number.isSafeInteger(id) && id >= 0 ? row(id, nameAt(id)) : undefined
  return snapshot => {
    const { alias, override } = projectPw2BlockItemRemaps(ITEMS, snapshot)
    for (const [name, id] of byName) {
      if (snapshot.entries.get(name) !== id) throw new Error('PW2 native item ID disagrees with Forge snapshot: ' + name)
    }
    const view = Object.freeze({
      registry: ITEMS, count: ROWS, alias, override, behaviorApplied: false,
      getByName, getById, resolveName: name => getByName(name === alias.oldName ? alias.canonicalName : name)
    })
    views.add(view)
    return view
  }
}

// Verify an independently collected name set but learn IDs from this
// connection. Keep compact indices rather than the decoded wire snapshot.
function installPw2LiveItems (snapshot) {
  const { alias, override } = projectPw2BlockItemRemaps(ITEMS, snapshot)
  const names = [...snapshot.entries.keys()]
  for (const name of names) {
    if (typeof name !== 'string' || name.length > 256 || !RESOURCE.test(name) || /\s/.test(name)) {
      throw new Error('Invalid PW2 live item name')
    }
  }
  names.sort()
  const hash = createHash('sha256')
  const byName = new Map()
  // Zero means no entry. A row index fits in Uint16; a sparse wire ID
  // cannot force allocation of an array of that size.
  const dense = new Uint16Array(ROWS * 2)
  let sparse
  for (let i = 0; i < names.length; i++) {
    const name = names[i]
    const id = snapshot.entries.get(name)
    if (!Number.isSafeInteger(id) || id < 0 || id > 0x7ffffffe ||
        (id < dense.length ? dense[id] !== 0 : sparse?.has(id))) throw new Error('Invalid or duplicate PW2 live item ID')
    hash.update(name + '\n', 'ascii')
    byName.set(name, id)
    if (id < dense.length) dense[id] = i + 1
    else (sparse ??= new Map()).set(id, i + 1)
  }
  const authority = require('../../evidence/fixtures/pw2-item-name-set.json')
  if (authority.count !== ROWS || hash.digest('hex') !== authority.namesSha256) throw new Error('PW2 live item name set differs from stock')
  const getByName = name => byName.has(name) ? Object.freeze({ id: byName.get(name), name }) : undefined
  const getById = id => {
    if (!Number.isSafeInteger(id) || id < 0 || id > 0x7ffffffe) return undefined
    const n = id < dense.length ? dense[id] : sparse?.get(id)
    return n ? Object.freeze({ id, name: names[n - 1] }) : undefined
  }
  // Do not brand this live projection as an independent native witness.
  return Object.freeze({
    registry: ITEMS, count: ROWS, alias, override, behaviorApplied: false, getByName, getById,
    resolveName: name => getByName(name === alias.oldName ? alias.canonicalName : name)
  })
}

// Independent read-only view of original inventory packet *bodies*. No
// listener, ACK, inventory click, or mod-specific Java item behavior.
function decodePw2InventoryPacket (mode, body, view) {
  if (!views.has(view)) throw new Error('Expected bound PW2 item evidence')
  if (mode !== 'slot' && mode !== 'content') throw new Error('Unknown PW2 inventory packet type')
  const r = new Reader(body)
  const byte = r.byte()
  const containerId = mode === 'slot' && byte >= 128 ? byte - 256 : byte
  if (containerId < -2 || containerId > 100) throw new Error('Unsupported PW2 inventory container')
  const stateId = r.count(0x7fff)
  function stack () {
    const { value, size } = readForgeSlot(body, r.pos)
    r.take(size)
    if (!value) return null
    const item = view.getById(value.itemId)
    if (!item || item.name === 'minecraft:air') throw new Error('Unknown or empty PW2 present item')
    // Original FriendlyByteBuf.writeNbt emits unnamed compound or TAG_End.
    const tag = value.nbt ?? EMPTY_TAG
    if (value.nbt && tag.readUInt16BE(1) !== 0) throw new Error('Unexpected named PW2 share tag root')
    return Object.freeze({
      id: item.id, name: item.name, count: value.count, overrideOwner: view.override.canonicalId === item.id ? view.override.owner : null,
      shareTagBytes: tag.length, shareTagSha256: digest(tag), hasShareTag: value.nbt !== null
    })
  }
  let result
  if (mode === 'content') {
    const count = r.count(MAX_SLOTS)
    if (!containerId && count !== 46) throw new Error('Unexpected PW2 player menu size')
    result = { mode, containerId, stateId, slots: Object.freeze(Array.from({ length: count }, stack)), carried: stack() }
  } else {
    const slot = r.take(2).readInt16BE()
    if (containerId === -1 ? slot !== -1 : slot < 0 || slot >= (containerId === -2 ? 41 : containerId === 0 ? 46 : MAX_SLOTS)) {
      throw new Error('Unsupported PW2 inventory slot')
    }
    result = { mode, containerId, stateId, slot, stack: stack() }
  }
  r.finish()
  return Object.freeze(result)
}

const HEADER = 'case\tfile\tmode\tcontainerId\tstateId\tcontentIndex\tlogicalName\twireName\twireId\tcount\tshareTagBase64'
const pathFor = key => 'stock-inventory-' + key + '.bin'

// Cases chosen by Pw2ItemPotionProbe. These are fixture contracts, not
// universal Minecraft inventory layouts or guesses about this boot's IDs.
const MODDED = 'create:andesite_alloy'
const PICK = 'minecraft:diamond_pickaxe'
const APPLE = 'minecraft:apple'
const SHELL = 'minecraft:shulker_shell'
const SET_CASE = new Map([
  ['empty', [0, 322, 36, '-', 0]], ['cursor', [-1, 322, -1, APPLE, 3]],
  ['modded', [-2, 323, 8, MODDED, 9]], ['damaged', [0, 324, 36, PICK, 1]],
  ['basket', [0, 325, 9, 'farmersdelight:basket', 2]], ['shulker', [0, 326, 45, SHELL, 1]],
  ...['vanilla', 'modded', 'empty'].map((name, i) => ['potion-' + name, [0, 327 + i, 10, 'minecraft:potion', 1]])
])
const CONTENT_CASE = new Map([[-1, [APPLE, 3]], [9, [MODDED, 9]], [36, [PICK, 1]], [45, [SHELL, 1]]])
// A signed int Damage=17 and a string OmniForgeFixture=stock-only. Compound
// ordering is not significant; neither fixture payload survives in the view.
const damageField = Buffer.from('03000644616d61676500000011', 'hex')
const markerField = Buffer.concat([Buffer.of(8, 0, 16), Buffer.from('OmniForgeFixture'), Buffer.of(0, 10), Buffer.from('stock-only')])
const damageTags = new Set([[damageField, markerField], [markerField, damageField]]
  .map(fields => digest(Buffer.concat([Buffer.of(10, 0, 0), ...fields, Buffer.of(0)]))))
function checkSpecimen (key, packet, index, logical, value) {
  let expected
  if (key === 'content') {
    if (packet.mode !== 'content' || packet.containerId !== 0 || packet.stateId !== 321 || packet.slots.length !== 46) {
      throw new Error('Wrong PW2 stock menu specimen')
    }
    expected = CONTENT_CASE.get(Number(index)) ?? ['-', 0]
  } else {
    const [window, state, slot, name, count] = SET_CASE.get(key)
    if (packet.mode !== 'slot' || packet.containerId !== window || packet.stateId !== state || packet.slot !== slot) {
      throw new Error('Wrong PW2 stock slot specimen')
    }
    expected = [name, count]
  }
  if (logical !== expected[0] || (value?.count ?? 0) !== expected[1] ||
      (logical === PICK && !damageTags.has(value?.shareTagSha256)) ||
      (logical === SHELL && value?.overrideOwner !== 'supplementaries')) {
    throw new Error('Wrong PW2 stock inventory specimen identity')
  }
}

// Match every decoded position to an independent original JVM writer row,
// including the content carried stack. A proof may not omit optional-looking
// empty entries, supply duplicate slots, or omit an entire scenario.
function verifyPw2NativeInventory (view, manifest, samples) {
  if (!views.has(view) || !Buffer.isBuffer(manifest) || manifest.length > 512 * 1024 ||
      !samples || typeof samples !== 'object' || Object.keys(samples).length !== NATIVE_CASES.length) throw new Error('Invalid PW2 native inventory evidence')
  const lines = manifest.toString('latin1').split('\n')
  if (lines.shift() !== HEADER || lines.pop() !== '' || lines.length > 4096) throw new Error('Invalid PW2 inventory manifest')
  const cases = new Map(NATIVE_CASES.map(key => [pathFor(key), { key, positions: new Set() }]))
  let bytes = 0
  let slots = 0
  for (const line of lines) {
    const fields = line.split('\t')
    const [key, file, mode, container, state, index, logical, wire, wireId, count, base64] = fields
    const record = cases.get(file)
    if (fields.length !== 11 || !record || record.key !== key || !Object.hasOwn(samples, file)) throw new Error('Unexpected native inventory case')
    if (!record.packet) {
      if (!Buffer.isBuffer(samples[file]) || (bytes += samples[file].length) > 2 * MAX_PACKET) throw new Error('Oversized native inventory evidence')
      record.packet = decodePw2InventoryPacket(mode, samples[file], view)
    }
    const packet = record.packet
    if (packet.mode !== mode || String(packet.containerId) !== container || String(packet.stateId) !== state ||
        record.positions.has(index)) throw new Error('Inconsistent native inventory header/position')
    let value
    if (mode === 'slot') {
      if (String(packet.slot) !== index) throw new Error('Mismatched native inventory slot')
      value = packet.stack
    } else {
      const i = Number(index)
      if (!Number.isSafeInteger(i) || String(i) !== index || i < -1 || i >= packet.slots.length) throw new Error('Unknown native content slot')
      value = i === -1 ? packet.carried : packet.slots[i]
    }
    if (value === null) {
      if (logical !== '-' || wire !== '-' || wireId !== '-' || count !== '0' || base64 !== '-') throw new Error('Mismatched native empty item')
    } else {
      const native = Buffer.from(base64, 'base64')
      if (native.toString('base64') !== base64 || !native.length || native.length !== value.shareTagBytes ||
          digest(native) !== value.shareTagSha256 || view.resolveName(logical)?.id !== value.id ||
          wire !== value.name || wireId !== String(value.id) || count !== String(value.count)) throw new Error('Mismatched native item or share tag')
    }
    checkSpecimen(key, packet, index, logical, value)
    record.positions.add(index)
    slots++
  }
  for (const { packet, positions } of cases.values()) {
    if (!packet || positions.size !== (packet.mode === 'content' ? packet.slots.length + 1 : 1)) throw new Error('Incomplete PW2 native inventory rows')
  }
  return Object.freeze({ packets: cases.size, slots })
}

module.exports = { installPw2LiveItems, makePw2ItemInventoryInstaller, isPw2ItemInventoryView, decodePw2InventoryPacket, verifyPw2NativeInventory }
