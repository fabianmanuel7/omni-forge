'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE } = require('../codecs')
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

const REGISTRY = 'lrtactical:melee_type'
const NORMAL = 'lrtactical:normal'
// SHA256 of sorted group:resource:content-hash records from the exact original
// manager's cache. Independent of Java Map iteration order and Forge numeric IDs.
const STOCK_CACHE = '19c82757ac91936c80c9e5ac353d00f17d153041d78ea48561d59833ba1662b8'
const installed = new WeakSet()
const live = new WeakSet()
function sha (bytes) { return createHash('sha256').update(bytes).digest('hex') }

// The native writer independently identified this sole stock name. Numeric
// registry IDs, however, come only from the current Forge connection.
function installPw2LiveMeleeType (snapshot) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== 1 ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unexpected stock LR Tactical type snapshot or remappings')
  }
  const id = snapshot.entries.get(NORMAL)
  if (!Number.isSafeInteger(id) || id < 0 || id > 0x7fffffff) {
    throw new Error('Missing or invalid stock LR Tactical type')
  }
  const view = meleeTypeView(id)
  live.add(view)
  return view
}

function meleeTypeView (id) {
  const row = Object.freeze({ name: NORMAL, id })
  return Object.freeze({ registry: REGISTRY, count: 1,
    getByName: name => name === NORMAL ? row : undefined, getById: key => key === id ? row : undefined })
}

function installPw2MeleeType (snapshot, authority) {
  if (!Buffer.isBuffer(authority) || authority.length > 128) throw new Error('Invalid LR Tactical registry authority')
  const text = authority.toString('latin1')
  const match = /^name\tid\nlrtactical:normal\t(0|[1-9][0-9]{0,9})\n$/.exec(text)
  if (!match || match[0] !== text || Number(match[1]) > 0x7fffffff) throw new Error('Invalid LR Tactical registry row')
  const id = Number(match[1])
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== 1 || snapshot.entries.get(NORMAL) !== id ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size || !(snapshot.overrides instanceof Map) ||
      snapshot.overrides.size || !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('LR Tactical type differs from original registry')
  }
  const view = meleeTypeView(id)
  installed.add(view)
  return view
}

// Read the registered SPackSyncMessage data only; never cache/return complete
// JSON definitions or construct game objects. No channel descriptor or handler.
function decodePw2MeleeSync (frame, view) {
  if (!installed.has(view)) throw new Error('Missing local LR Tactical type registry')
  return readStockSync(frame, view)
}

function decodePw2LiveMeleeSync (frame, view) {
  if (!live.has(view)) throw new Error('Missing live LR Tactical type registry')
  return readStockSync(frame, view)
}

function readStockSync (frame, view) {
  if (!Buffer.isBuffer(frame) || frame.length > 1024 * 1024) throw new Error('Invalid LR Tactical data length')
  const reader = new Reader(frame)
  if (reader.byte() !== 1 || reader.count(3) !== 3) throw new Error('Unexpected LR Tactical packet or group count')
  const groups = new Set(); const rows = []; const melee = []
  for (let groupNo = 0; groupNo < 3; groupNo++) {
    const group = reader.count(2)
    if (groups.has(group)) throw new Error('Repeated LR Tactical data group')
    groups.add(group)
    const count = reader.count(64); const names = new Set()
    // Include empty groups as well.
    rows.push(group + '\t' + count)
    for (let i = 0; i < count; i++) {
      const asset = reader.bytes(512).toString('latin1')
      if (!RESOURCE.test(asset) || names.has(asset) || /\s/.test(asset)) throw new Error('Invalid or repeated LR Tactical asset')
      names.add(asset)
      const raw = reader.bytes(65535)
      const json = utf8.decode(raw)
      rows.push(group + '\t' + asset + '\t' + sha(raw))
      if (group !== 2) continue
      const obj = JSON.parse(json)
      if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new Error('Invalid LR Tactical asset object')
      const defaulted = !Object.hasOwn(obj, 'type')
      const row = view.getByName(defaulted ? NORMAL : obj.type)
      if (!row) throw new Error('Unknown LR Tactical asset type')
      melee.push(Object.freeze({ asset, type: row.name, defaulted }))
    }
  }
  reader.finish()
  const digest = sha(rows.sort().join('\n') + '\n')
  if (!melee.length || digest !== STOCK_CACHE) throw new Error('Unverified LR Tactical stock assets')
  melee.sort((a, b) => a.asset < b.asset ? -1 : a.asset > b.asset ? 1 : 0)
  return Object.freeze({ groups: groups.size, entries: rows.length - groups.size, digest, melee: Object.freeze(melee) })
}

module.exports = { installPw2MeleeType, installPw2LiveMeleeType, decodePw2MeleeSync, decodePw2LiveMeleeSync }
