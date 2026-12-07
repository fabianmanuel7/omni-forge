'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer } = require('./codecs')
const { BLOCKS, projectPw2BlockItemRemaps } = require('./addons/pw2-block-item-remaps')
const { loadPw2BlockNameAtlas } = require('./addons/pw2-block-name-atlas')

const PW2_BLOCK_CATALOG_REGISTRY = BLOCKS
const PW2_BLOCK_CATALOG_COUNT = 14696
const PW2_BLOCK_CATALOG_STATE_COUNT = 1073665
const PW2_BLOCK_CATALOG_AUTHORITY_MAX = 1024 * 1024
const PW2_BLOCK_CATALOG_STATE_MAP_MAX = 512
const PW2_BLOCK_CATALOG_SAMPLES_MAX = 4096
const PW2_BLOCK_CATALOG_BODY_MAX = 16
const RUN_HASH = '5414cf0fdda5132a06be8fa04910560514ead28a6c83229ce4574b12775f4df3'
const NAMES_HASH = 'ebfd2b146282115fb302fb7dec602d81bafba60d4cf458fc1c103167c37e8190'
const POSITION = Object.freeze({ x: -18, y: 64, z: 21 })
const VAULT = 'create:item_vault'
const BASKET = 'farmersdelight:bamboo_basket'
const SPECIMENS = Object.freeze({
  'block-catalog-stairs.bin': 'minecraft:oak_stairs',
  'block-catalog-vault-first.bin': VAULT,
  'block-catalog-vault-second.bin': VAULT,
  'block-catalog-basket.bin': BASKET
})
const PW2_BLOCK_CATALOG_SAMPLE_FILES = Object.freeze(Object.keys(SPECIMENS))
const witnesses = new WeakSet()
let stock

function invalid (what) { throw new Error('Invalid PW2 block catalog ' + what) }
function rows (body, max, what) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > max) invalid(what + ' size')
  const lines = body.toString('latin1').split('\n')
  if (lines.pop() !== '') invalid(what + ' final newline')
  return lines
}
function decimal (text, max, what) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(text) || Number(text) > max) invalid(what)
  return Number(text)
}
function nameDigest (names) {
  return createHash('sha256').update([...names].sort().join('\n') + '\n', 'ascii').digest('hex')
}

function verifyStockAtlas (nativeStateMap) {
  const [header, row, ...extra] = rows(nativeStateMap, PW2_BLOCK_CATALOG_STATE_MAP_MAX, 'native state map')
  if (extra.length || header !== 'stateCount\trunCount\torderedNameRunSha256' ||
      row !== [PW2_BLOCK_CATALOG_STATE_COUNT, PW2_BLOCK_CATALOG_COUNT, RUN_HASH].join('\t')) {
    invalid('native state run fingerprint')
  }
  if (stock) return stock
  const atlas = loadPw2BlockNameAtlas()
  if (atlas.size !== PW2_BLOCK_CATALOG_STATE_COUNT) invalid('pinned atlas state count')
  const digest = createHash('sha256')
  const seen = new Set()
  let start = 0
  let vaultFirst
  // This is the separately pinned name-only atlas. Scan its distinct names
  // and derive the boundary of each contiguous span via its exact get().
  // Never equate registry block IDs to state IDs, infer properties, or copy
  // the 1,073,665 states out of the compact storage.
  for (const { name } of atlas.values()) {
    if (seen.has(name) || atlas.get(start)?.name !== name) invalid('pinned atlas state run bijection')
    seen.add(name)
    if (name === VAULT) vaultFirst = start
    digest.update(start + '\t' + name + '\n', 'ascii')
    let lo = start + 1; let hi = atlas.size
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (atlas.get(mid).name === name) lo = mid + 1
      else hi = mid
    }
    start = lo
  }
  if (seen.size !== PW2_BLOCK_CATALOG_COUNT || start !== PW2_BLOCK_CATALOG_STATE_COUNT ||
      digest.digest('hex') !== RUN_HASH || nameDigest(seen) !== NAMES_HASH ||
      vaultFirst === undefined || atlas.get(vaultFirst + 1)?.name !== VAULT) invalid('pinned atlas does not match native run proof')
  stock = Object.freeze({ atlas, vaultFirst })
  return stock
}

function readAuthority (snapshot, authority) {
  const { alias } = projectPw2BlockItemRemaps(BLOCKS, snapshot)
  const lines = rows(authority, PW2_BLOCK_CATALOG_AUTHORITY_MAX, 'authority')
  if (lines.length !== PW2_BLOCK_CATALOG_COUNT) invalid('authority census')
  const names = []
  const ids = new Map()
  for (const [id, line] of lines.entries()) {
    const columns = line.split('\t')
    const [rawId, name] = columns
    if (columns.length !== 2 || rawId !== String(id) || name.length > 512 ||
        /\s/.test(name) || !RESOURCE.test(name) || ids.has(name)) invalid('authority row/ID/ordering')
    if (snapshot.entries.get(name) !== id) invalid('authority disagrees with Forge snapshot: ' + name)
    names.push(name)
    ids.set(name, id)
  }
  if (nameDigest(names) !== NAMES_HASH) invalid('canonical stock block name-set fingerprint')
  const block = (id, name) => name === undefined ? undefined : Object.freeze({ id, name })
  const getByName = name => block(ids.get(name), ids.has(name) ? name : undefined)
  return {
    registry: BLOCKS,
    count: names.length,
    alias,
    getByName,
    getById: id => Number.isSafeInteger(id) && id >= 0 && id < names.length ? block(id, names[id]) : undefined,
    resolveName: name => getByName(name === alias.oldName ? alias.canonicalName : name)
  }
}

function verifySpecimens (manifest, bodies, view, { atlas, vaultFirst }) {
  const lines = rows(manifest, PW2_BLOCK_CATALOG_SAMPLES_MAX, 'samples')
  if (lines.shift() !== 'file\tblockName\tblockId\tstateId\tx\ty\tz\tbodyBytes' ||
      lines.length !== PW2_BLOCK_CATALOG_SAMPLE_FILES.length ||
      !bodies || Object.getPrototypeOf(bodies) !== Object.prototype ||
      Object.keys(bodies).length !== PW2_BLOCK_CATALOG_SAMPLE_FILES.length ||
      !PW2_BLOCK_CATALOG_SAMPLE_FILES.every(file => Object.hasOwn(bodies, file))) invalid('complete detached specimen set required')
  const { x, y, z } = POSITION
  const canonicalPosition = Buffer.alloc(8)
  const bits = (n, value) => BigInt.asUintN(n, BigInt(value))
  canonicalPosition.writeBigUInt64BE((bits(26, x) << 38n) | (bits(26, z) << 12n) | bits(12, y))
  const verified = new Map()
  for (const line of lines) {
    const cols = line.split('\t')
    const [file, name, id, state, ax, ay, az, bytes] = cols
    const expected = Object.hasOwn(SPECIMENS, file) && SPECIMENS[file]
    if (cols.length !== 8 || !expected || name !== expected || verified.has(file) ||
        ax !== String(x) || ay !== String(y) || az !== String(z)) invalid('specimen identity or coordinates')
    const blockId = decimal(id, PW2_BLOCK_CATALOG_COUNT - 1, 'specimen block ID')
    const stateId = decimal(state, atlas.size - 1, 'specimen state ID')
    const byteLength = decimal(bytes, PW2_BLOCK_CATALOG_BODY_MAX, 'specimen body size')
    const body = bodies[file]
    const block = view.getByName(name)
    if (!block || block.id !== blockId || stateId === blockId || atlas.get(stateId)?.name !== name ||
        !Buffer.isBuffer(body) || body.length < 9 || body.length !== byteLength) invalid('specimen state/block identity or size')
    if ((file === 'block-catalog-vault-first.bin' && stateId !== vaultFirst) ||
        (file === 'block-catalog-vault-second.bin' && stateId !== vaultFirst + 1)) invalid('native Create variant ordinal')
    const r = new Reader(body)
    const position = r.take(8).readBigUInt64BE()
    const signed = (n, value) => Number(BigInt.asIntN(n, value))
    const wireState = r.count(atlas.size - 1)
    r.finish()
    if (signed(26, position >> 38n) !== x || signed(12, position) !== y || signed(26, position >> 12n) !== z ||
        wireState !== stateId || !body.equals(Buffer.concat([canonicalPosition, integer(stateId)]))) {
      invalid('specimen BlockUpdate wire semantics')
    }
    verified.set(file, Object.freeze({ file, type: block, stateId, position: POSITION, byteLength,
      sha256: createHash('sha256').update(body).digest('hex') }))
  }
  return Object.freeze(PW2_BLOCK_CATALOG_SAMPLE_FILES.map(file => verified.get(file)))
}

// Detached original BlockUpdate bodies only. No client observers, world
// delta application, chunk reads, block properties, or PLAY capability.
function makePw2BlockCatalogWitness (snapshot, authority, nativeStateMap, manifest, bodies) {
  const view = readAuthority(snapshot, authority)
  const proof = verifyStockAtlas(nativeStateMap)
  const observations = verifySpecimens(manifest, bodies, view, proof)
  const result = Object.freeze({
    ...view,
    behaviorApplied: false,
    stateCount: proof.atlas.size,
    stateNameRunSha256: RUN_HASH,
    getBlockByStateId: id => view.getByName(proof.atlas.get(id)?.name),
    observations
  })
  witnesses.add(result)
  return result
}

const isPw2BlockCatalogWitness = value => witnesses.has(value)

module.exports = {
  PW2_BLOCK_CATALOG_REGISTRY,
  PW2_BLOCK_CATALOG_COUNT,
  PW2_BLOCK_CATALOG_STATE_COUNT,
  PW2_BLOCK_CATALOG_AUTHORITY_MAX,
  PW2_BLOCK_CATALOG_STATE_MAP_MAX,
  PW2_BLOCK_CATALOG_SAMPLES_MAX,
  PW2_BLOCK_CATALOG_BODY_MAX,
  PW2_BLOCK_CATALOG_SAMPLE_FILES,
  makePw2BlockCatalogWitness,
  isPw2BlockCatalogWitness
}
