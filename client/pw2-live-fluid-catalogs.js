'use strict'

const { createHash } = require('node:crypto')
const { RESOURCE } = require('./codecs')
const pins = require('../evidence/fixtures/pw2-fluid-catalog-pins.json')
const compactEntityCatalogs = new WeakSet()

// Login identity only: not a serializer, fluid model or detached replay witness.
// Pins contain no historical IDs. Keep one array of keys and eight bytes per
// row for the two indexes, regardless of how sparse the live IDs happen to be.
function installPw2LiveFluidCatalog (registry, snapshot) {
  if (!Object.hasOwn(pins, registry)) throw new Error('Unknown PW2 fluid catalog registry')
  return installIdentityIndex(registry, snapshot, pins[registry])
}

// The two public installers have disjoint, fixed pin sets; callers cannot supply pins.
function installIdentityIndex (registry, snapshot, { count, namesSha256 }, alias) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== count ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size !== (alias ? 1 : 0) ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unexpected PW2 ' + registry + ' snapshot or remappings')
  }
  const names = [...snapshot.entries.keys()]
  if (names.length !== count || names.some(key => typeof key !== 'string' || key.length > 256 ||
      !RESOURCE.test(key) || /\s/.test(key))) throw new Error('Invalid PW2 catalog resource name')
  names.sort()
  if (createHash('sha256').update(names.join('\n') + '\n', 'ascii').digest('hex') !== namesSha256) {
    throw new Error('Unrecognized PW2 ' + registry + ' name set')
  }
  const ids = new Uint32Array(count)
  const byId = new Uint32Array(count)
  for (let index = 0; index < count; index++) {
    const id = snapshot.entries.get(names[index])
    if (!Number.isInteger(id) || id < 0 || id > 0x7fffffff) throw new Error('Invalid PW2 catalog numeric ID')
    ids[index] = id
    byId[index] = index
  }
  byId.sort((a, b) => ids[a] - ids[b])
  for (let i = 1; i < count; i++) {
    if (ids[byId[i - 1]] === ids[byId[i]]) throw new Error('Duplicate PW2 catalog numeric ID')
  }
  function lookup (key, numeric) {
    if (numeric ? !Number.isInteger(key) : typeof key !== 'string') return
    let lo = 0
    let hi = count - 1
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1
      const index = numeric ? byId[mid] : mid
      const value = numeric ? ids[index] : names[index]
      if (value === key) return Object.freeze({ name: names[index], id: ids[index] })
      if (value < key) lo = mid + 1
      else hi = mid - 1
    }
  }
  // Closures retain the compact indexes, never the caller's mutable snapshot.
  const getByName = key => lookup(key, false)
  const view = { registry, count, getByName, getById: id => lookup(id, true) }
  // Canonical lookup does not resolve aliases. Forge distinguishes the two.
  if (alias) {
    view.alias = alias
    view.resolveName = key => getByName(key === alias.oldName ? alias.canonicalName : key)
  }
  return Object.freeze(view)
}

// #22–28: names, IDs, and the one verified block alias only. Block registry IDs
// are NOT block state IDs; entity and metadata keys are NOT payload decoders.
function installPw2LiveTailCatalog (registry, snapshot) {
  const tailPins = require('../evidence/fixtures/pw2-tail-catalog-pins.json')
  if (!Object.hasOwn(tailPins, registry)) throw new Error('Unknown PW2 tail catalog registry')
  const alias = registry === 'minecraft:block'
    ? require('./addons/pw2-block-item-remaps').projectPw2BlockItemRemaps(registry, snapshot).alias
    : undefined
  const view = installIdentityIndex(registry, snapshot, tailPins[registry], alias)
  if (registry === 'minecraft:entity_type') compactEntityCatalogs.add(view)
  return view
}

function isPw2CompactEntityCatalog (view) { return compactEntityCatalogs.has(view) }

module.exports = { installPw2LiveFluidCatalog, installPw2LiveTailCatalog, isPw2CompactEntityCatalog }
