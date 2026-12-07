'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE } = require('./codecs')

const PW2_THROWABLE_TYPE_REGISTRY = 'lrtactical:throwable_type'
const PW2_THROWABLE_TYPE_NAMES = Object.freeze([
  'lrtactical:effect_cloud', 'lrtactical:explode', 'lrtactical:smoke', 'lrtactical:sticky', 'lrtactical:stun'
])
const PW2_THROWABLE_TYPE_COUNT = PW2_THROWABLE_TYPE_NAMES.length
const PW2_THROWABLE_TYPE_AUTHORITY_MAX = 1024
const PW2_THROWABLE_TYPE_SAMPLES_MAX = 4096
const PW2_THROWABLE_TYPE_PACK_BYTES = 9286
const ASSETS_SHA = 'c82f3d786dc82f56e78a6c79dbc357164d6e170c6376c92a058e2ae1318e9510'
const PACK_CONTENT_SHA = '19c82757ac91936c80c9e5ac353d00f17d153041d78ea48561d59833ba1662b8'
const GROUP_COUNTS = Object.freeze([10, 6, 3])
const TYPE_GROUP = 1
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const witnesses = new WeakSet()

function invalid (what) { throw new Error('Invalid PW2 LR Tactical throwable type ' + what) }
function sha (body) { return createHash('sha256').update(body).digest('hex') }

function rows (body, max, what) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > max) invalid(what + ' size')
  const lines = body.toString('latin1').split('\n')
  if (lines.pop() !== '') invalid(what + ' final newline')
  return lines
}
function name (key) {
  if (typeof key !== 'string' || key.length > 512 || !RESOURCE.test(key) || /\s/.test(key)) invalid('asset resource')
  return key
}

function project (snapshot, authority) {
  const lines = rows(authority, PW2_THROWABLE_TYPE_AUTHORITY_MAX, 'authority')
  if (lines.length !== PW2_THROWABLE_TYPE_COUNT ||
      !(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_THROWABLE_TYPE_COUNT ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) invalid('stock identity census or remapping')
  const byName = new Map()
  const byId = new Map()
  let last = -1
  for (const line of lines) {
    const cols = line.split('\t')
    const [wire, key] = cols
    const id = Number(wire)
    if (cols.length !== 2 || !/^(?:0|[1-9][0-9]{0,9})$/.test(wire) || id > 0x7fffffff || id <= last ||
        !PW2_THROWABLE_TYPE_NAMES.includes(key) || byName.has(key) || snapshot.entries.get(key) !== id) {
      invalid('authority row differs from original identities')
    }
    const type = Object.freeze({ id, name: key })
    byName.set(key, type)
    byId.set(id, type)
    last = id
  }
  return {
    registry: PW2_THROWABLE_TYPE_REGISTRY,
    count: PW2_THROWABLE_TYPE_COUNT,
    getByName: name => byName.get(name),
    getById: id => byId.get(id)
  }
}

function nativeAssetTypes (manifest, view) {
  const lines = rows(manifest, PW2_THROWABLE_TYPE_SAMPLES_MAX, 'native assets')
  if (lines.shift() !== 'asset\ttype' || lines.length !== GROUP_COUNTS[TYPE_GROUP]) invalid('native assets census')
  if (sha(lines.join('\n') + '\n') !== ASSETS_SHA) invalid('native asset relation fingerprint')
  const pairs = new Map()
  const seen = new Set()
  let last = ''
  for (const line of lines) {
    const cols = line.split('\t')
    const [asset, key] = cols
    const type = view.getByName(key)
    if (cols.length !== 2 || name(asset) <= last || !type) invalid('native asset reference')
    last = asset
    pairs.set(asset, type)
    seen.add(key)
  }
  if (seen.size !== PW2_THROWABLE_TYPE_COUNT) invalid('native assets do not cover the whole type registry')
  return pairs
}

function checkPack (packet, pairs) {
  if (!Buffer.isBuffer(packet) || packet.length !== PW2_THROWABLE_TYPE_PACK_BYTES) invalid('stock PackSync size')
  const reader = new Reader(packet)
  if (reader.byte() !== 1 || reader.count(3) !== 3) invalid('PackSync discriminator or group census')
  const records = []
  const assets = []
  const groups = new Set()
  for (let i = 0; i < GROUP_COUNTS.length; i++) {
    const group = reader.count(2)
    const count = reader.count(64)
    if (groups.has(group) || count !== GROUP_COUNTS[group]) invalid('PackSync repeated group or wrong stock census')
    groups.add(group)
    const keys = new Set()
    records.push(group + '\t' + count)
    for (let k = 0; k < count; k++) {
      const key = name(reader.bytes(512).toString('latin1'))
      const bytes = reader.bytes(PW2_THROWABLE_TYPE_PACK_BYTES)
      if (keys.has(key)) invalid('PackSync duplicate asset')
      keys.add(key)
      records.push(group + '\t' + key + '\t' + sha(bytes))
      if (group === TYPE_GROUP) assets.push([key, bytes])
    }
  }
  reader.finish()
  if (sha(records.sort().join('\n') + '\n') !== PACK_CONTENT_SHA) invalid('PackSync stock content fingerprint')
  // Only after the entire original cache has been checked, parse the six
  // type references. Do not construct or return gameplay definitions.
  for (const [key, bytes] of assets) {
    const obj = JSON.parse(UTF8.decode(bytes))
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) ||
        !Object.hasOwn(obj, 'type') || pairs.get(key)?.name !== name(obj.type)) invalid('PackSync index type reference')
  }
  return Object.freeze({ groupCount: groups.size, entryCount: records.length - groups.size,
    byteLength: packet.length, contentSha256: PACK_CONTENT_SHA })
}

// A projection of exact original Forge registry IDs and detached index data;
// no channel observer, effects, factories, or gameplay behavior.
function makePw2ThrowableTypeWitness (snapshot, authority, manifest, packSync) {
  const view = project(snapshot, authority)
  const pairs = nativeAssetTypes(manifest, view)
  const sync = checkPack(packSync, pairs)
  const assets = Object.freeze([...pairs].map(([asset, type]) => Object.freeze({ asset, type })))
  const result = Object.freeze({ ...view, behaviorApplied: false, assets, sync, getTypeForAsset: key => pairs.get(key) })
  witnesses.add(result)
  return result
}

const isPw2ThrowableTypeWitness = value => witnesses.has(value)

module.exports = {
  PW2_THROWABLE_TYPE_REGISTRY,
  PW2_THROWABLE_TYPE_COUNT,
  PW2_THROWABLE_TYPE_NAMES,
  PW2_THROWABLE_TYPE_AUTHORITY_MAX,
  PW2_THROWABLE_TYPE_SAMPLES_MAX,
  PW2_THROWABLE_TYPE_PACK_BYTES,
  makePw2ThrowableTypeWitness,
  isPw2ThrowableTypeWitness
}
