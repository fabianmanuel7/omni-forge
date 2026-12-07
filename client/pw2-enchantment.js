'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE } = require('./codecs')

const PW2_ENCHANTMENT_REGISTRY = 'minecraft:enchantment'
const PW2_ENCHANTMENT_COUNT = 140
const PW2_ENCHANTMENT_AUTHORITY_MAX = 16 * 1024
const PW2_ENCHANTMENT_SAMPLES_MAX = 4096
const PW2_ENCHANTMENT_BODY_MAX = 128
const STOCK_NAMES_SHA = '44bec9993e4c1a96a537ef25c65eac7a561d58d3fc5bc45a45daba8cbf618842'
const MAX_ID = 0x7fffffff
const TAG_COMPOUND = 10
const TAG_STRING = 8
const TAG_SHORT = 2
const TAG_END = 0
const SPECIMENS = Object.freeze({
  'enchantment-aqua-affinity.bin': Object.freeze({ name: 'minecraft:aqua_affinity', level: 1 }),
  'enchantment-create-capacity.bin': Object.freeze({ name: 'create:capacity', level: 2 })
})
const PW2_ENCHANTMENT_SAMPLE_FILES = Object.freeze(Object.keys(SPECIMENS))
const witnesses = new WeakSet()

function invalid (what) { throw new Error('Invalid PW2 enchantment ' + what) }
const sha = data => createHash('sha256').update(data).digest('hex')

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

function project (snapshot, authority) {
  const lines = rows(authority, PW2_ENCHANTMENT_AUTHORITY_MAX, 'authority')
  if (lines.length !== PW2_ENCHANTMENT_COUNT ||
      !(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_ENCHANTMENT_COUNT ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) invalid('expected full stock census without remaps')
  const byName = new Map()
  const byId = new Map()
  let last = -1
  for (const line of lines) {
    const columns = line.split('\t')
    if (columns.length !== 2) invalid('authority row')
    const [rawId, name] = columns
    const id = decimal(rawId, MAX_ID, 'authority ID')
    if (!RESOURCE.test(name) || /\s/.test(name) || name.length > 256 || id <= last || byName.has(name)) {
      invalid('authority duplicate or malformed identity')
    }
    if (snapshot.entries.get(name) !== id) invalid('authority differs from original Forge snapshot: ' + name)
    const type = Object.freeze({ id, name })
    byName.set(name, type)
    byId.set(id, type)
    last = id
  }
  if (sha([...byName.keys()].sort().join('\n') + '\n') !== STOCK_NAMES_SHA) invalid('stock name-set fingerprint')
  return {
    registry: PW2_ENCHANTMENT_REGISTRY,
    count: byName.size,
    getByName: name => byName.get(name),
    getById: id => byId.get(id)
  }
}

function readAscii (reader, max) {
  const size = reader.take(2).readUInt16BE()
  if (!size || size > max) invalid('NBT string size')
  return reader.take(size).toString('latin1')
}
function encodeAscii (text) {
  const n = Buffer.alloc(2)
  n.writeUInt16BE(text.length)
  return Buffer.concat([n, Buffer.from(text, 'ascii')])
}

// Strictly the two observed detached data-only scalar tag shapes written by
// the original EnchantmentHelper; no general NBT decoder or ItemStack use.
function decodePw2DetachedEnchantmentSpecimen (file, body) {
  const expected = Object.hasOwn(SPECIMENS, file) && SPECIMENS[file]
  if (!expected || !Buffer.isBuffer(body) || !body.length || body.length > PW2_ENCHANTMENT_BODY_MAX) invalid('unknown specimen or body size')
  const reader = new Reader(body)
  if (reader.byte() !== TAG_COMPOUND || reader.take(2).readUInt16BE() !== 0) invalid('NBT unnamed compound root')
  const rebuilt = [Buffer.of(TAG_COMPOUND, 0, 0)]
  let key; let level
  for (let i = 0; i < 2; i++) {
    const tag = reader.byte()
    if (tag !== TAG_STRING && tag !== TAG_SHORT) invalid('NBT unproved scalar tag')
    const name = readAscii(reader, 3)
    if (tag === TAG_STRING && name === 'id' && key === undefined) {
      key = readAscii(reader, 96)
      if (key !== expected.name) invalid('NBT original enchantment identity')
      rebuilt.push(Buffer.of(TAG_STRING), encodeAscii('id'), encodeAscii(key))
    } else if (tag === TAG_SHORT && name === 'lvl' && level === undefined) {
      level = reader.take(2).readInt16BE()
      if (level !== expected.level) invalid('NBT original enchantment level')
      const scalar = Buffer.alloc(2)
      scalar.writeInt16BE(level)
      rebuilt.push(Buffer.of(TAG_SHORT), encodeAscii('lvl'), scalar)
    } else invalid('NBT unknown, mismatched or duplicate field')
  }
  if (key === undefined || level === undefined || reader.byte() !== TAG_END) invalid('NBT complete scalar compound required')
  reader.finish()
  rebuilt.push(Buffer.of(TAG_END))
  if (!body.equals(Buffer.concat(rebuilt))) invalid('NBT byte roundtrip')
  return Object.freeze({ name: key, level, byteLength: body.length, sha256: sha(body) })
}

function makePw2EnchantmentWitness (snapshot, authority, manifest, bodies) {
  const view = project(snapshot, authority)
  const lines = rows(manifest, PW2_ENCHANTMENT_SAMPLES_MAX, 'samples')
  if (lines.shift() !== 'file\tname\tenchantmentId\tlevel\tbodyBytes' ||
      lines.length !== PW2_ENCHANTMENT_SAMPLE_FILES.length ||
      !bodies || Object.getPrototypeOf(bodies) !== Object.prototype ||
      Object.keys(bodies).length !== PW2_ENCHANTMENT_SAMPLE_FILES.length ||
      !PW2_ENCHANTMENT_SAMPLE_FILES.every(k => Object.hasOwn(bodies, k))) invalid('complete detached specimen set required')
  const verified = new Map()
  for (const line of lines) {
    const cols = line.split('\t')
    const [file, name, id, level, length] = cols
    const expected = Object.hasOwn(SPECIMENS, file) && SPECIMENS[file]
    if (cols.length !== 5 || !expected || verified.has(file) || name !== expected.name ||
        level !== String(expected.level)) invalid('native specimen identity or level')
    const type = view.getByName(name)
    if (!type || type.id !== decimal(id, MAX_ID, 'specimen native ID')) invalid('native specimen registry ID')
    const observation = decodePw2DetachedEnchantmentSpecimen(file, bodies[file])
    if (observation.byteLength !== decimal(length, PW2_ENCHANTMENT_BODY_MAX, 'specimen body length')) invalid('native specimen body size mismatch')
    verified.set(file, Object.freeze({ file, type, ...observation }))
  }
  const result = Object.freeze({
    ...view,
    behaviorApplied: false,
    observations: Object.freeze(PW2_ENCHANTMENT_SAMPLE_FILES.map(file => verified.get(file)))
  })
  witnesses.add(result)
  return result
}

const isPw2EnchantmentWitness = value => witnesses.has(value)

module.exports = {
  PW2_ENCHANTMENT_REGISTRY,
  PW2_ENCHANTMENT_COUNT,
  PW2_ENCHANTMENT_AUTHORITY_MAX,
  PW2_ENCHANTMENT_SAMPLES_MAX,
  PW2_ENCHANTMENT_BODY_MAX,
  PW2_ENCHANTMENT_SAMPLE_FILES,
  decodePw2DetachedEnchantmentSpecimen,
  makePw2EnchantmentWitness,
  isPw2EnchantmentWitness
}
