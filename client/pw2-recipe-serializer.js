'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer, str } = require('./codecs')
const { isPw2ItemInventoryView } = require('./addons/pw2-item-inventory')

const PW2_RECIPE_SERIALIZER_REGISTRY = 'minecraft:recipe_serializer'
const PW2_RECIPE_SERIALIZER_COUNT = 177
const PW2_RECIPE_AUTHORITY_MAX = 32 * 1024
const PW2_RECIPE_SAMPLES_MAX = 32 * 1024
const PW2_RECIPE_BODY_MAX = 512
const MAX_ID = 0x7fffffff
const MAX_NAME = 256
const CATEGORY_MISC = 3
const WITNESSES = new WeakSet()
const SPECIMENS = Object.freeze({
  'recipe-serializer-repair.bin': Object.freeze(['minecraft:crafting_special_repairitem', 'minecraft:repair_item', 'misc']),
  'recipe-serializer-book.bin': Object.freeze(['minecraft:crafting_special_bookcloning', 'minecraft:book_cloning', 'misc']),
  'recipe-serializer-backpack.bin': Object.freeze(['sophisticatedbackpacks:backpack_dye', 'sophisticatedbackpacks:backpack_dye', 'misc']),
  'recipe-serializer-stonecutting.bin': Object.freeze(['minecraft:stonecutting', 'minecraft:stone_slab_from_stone_stonecutting', '-'])
})
const PW2_RECIPE_SAMPLE_FILES = Object.freeze(Object.keys(SPECIMENS))

function bad (what) { throw new Error('Invalid PW2 recipe serializer ' + what) }
function decimal (text, max, what) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(text) || Number(text) > max) bad(what)
  return Number(text)
}
function name (value, what) {
  if (value.length > MAX_NAME || /\s/.test(value) || !RESOURCE.test(value)) bad(what)
  return value
}
function rows (bytes, max, what) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > max) bad(what + ' size')
  const lines = bytes.toString('latin1').split('\n')
  if (lines.pop() !== '') bad(what + ' final newline')
  return lines
}

// The Java capture independently confirms both directions of the Forge and
// BuiltIn ID/object tables before emitting this table; IDs may vary by boot.
function project (snapshot, authority) {
  const lines = rows(authority, PW2_RECIPE_AUTHORITY_MAX, 'authority')
  if (lines.length !== PW2_RECIPE_SERIALIZER_COUNT ||
      !(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_RECIPE_SERIALIZER_COUNT ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    bad('expected full stock census without remaps')
  }
  const byName = new Map()
  const byId = new Map()
  let last = -1
  for (const line of lines) {
    const columns = line.split('\t')
    if (columns.length !== 2) bad('authority row')
    const id = decimal(columns[0], MAX_ID, 'authority ID')
    const key = name(columns[1], 'authority name')
    if (id <= last || byName.has(key)) bad('duplicate or unordered authority row')
    if (snapshot.entries.get(key) !== id) bad('authority disagrees with Forge snapshot: ' + key)
    const row = Object.freeze({ name: key, id })
    byName.set(key, row)
    byId.set(id, row)
    last = id
  }
  for (const [serializer] of Object.values(SPECIMENS)) {
    if (!byName.has(serializer)) bad('missing native specimen type: ' + serializer)
  }
  return {
    registry: PW2_RECIPE_SERIALIZER_REGISTRY,
    count: byName.size,
    getByName: value => byName.get(value),
    getById: value => byId.get(value)
  }
}

function readTaglessSlot (reader, itemView, expectedName, expectedCount) {
  if (!reader.bool()) bad('missing present stonecutting item')
  const id = reader.count(MAX_ID)
  const count = reader.byte()
  if (reader.byte() !== 0) bad('unsupported stonecutting item share tag')
  const item = itemView.getById(id)
  if (!item || item.name !== expectedName || itemView.getByName(expectedName)?.id !== id || count !== expectedCount) {
    bad('stonecutting item identity or count')
  }
  return Object.freeze({ id, name: item.name, count })
}
function encodeTaglessSlot ({ id, count }) {
  return Buffer.concat([Buffer.of(1), integer(id), Buffer.of(count, 0)])
}

// Private bounded reader of four detached single-entry *body* specimens.
// No generic recipe reader and no installed PLAY/crafting/inventory behavior.
function specimen (body, expected, view, itemView) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > PW2_RECIPE_BODY_MAX) bad('body size')
  const reader = new Reader(body)
  if (reader.count(1) !== 1) bad('single-entry packet census')
  const serializer = name(reader.bytes(MAX_NAME).toString('latin1'), 'packet serializer')
  const key = name(reader.bytes(MAX_NAME).toString('latin1'), 'packet recipe')
  const type = view.getByName(serializer)
  if (serializer !== expected[0] || key !== expected[1] || !type) bad('packet serializer or recipe identity')
  const lead = [integer(1), str(serializer), str(key)]
  let observed
  if (expected[2] === 'misc') {
    if (reader.count(CATEGORY_MISC) !== CATEGORY_MISC) bad('stock special crafting category')
    lead.push(integer(CATEGORY_MISC))
    observed = { category: 'misc' }
  } else {
    if (reader.count(0) !== 0 || reader.count(1) !== 1) bad('stonecutting group or ingredient count')
    const ingredient = readTaglessSlot(reader, itemView, 'minecraft:stone', 1)
    const result = readTaglessSlot(reader, itemView, 'minecraft:stone_slab', 2)
    lead.push(str(''), integer(1), encodeTaglessSlot(ingredient), encodeTaglessSlot(result))
    observed = { category: null, group: '', ingredient, result }
  }
  reader.finish()
  if (!Buffer.concat(lead).equals(body)) bad('noncanonical recipe body')
  return Object.freeze({ type, recipe: key, ...observed, byteLength: body.length,
    sha256: createHash('sha256').update(body).digest('hex') })
}

function makePw2RecipeSerializerWitness (snapshot, authority, manifest, bodies, itemView) {
  if (!isPw2ItemInventoryView(itemView)) bad('expected already verified item view')
  const view = project(snapshot, authority)
  const lines = rows(manifest, PW2_RECIPE_SAMPLES_MAX, 'samples')
  if (lines.shift() !== 'file\tserializer\trecipe\tcategory\tbodyBytes' ||
      lines.length !== PW2_RECIPE_SAMPLE_FILES.length ||
      !bodies || Object.getPrototypeOf(bodies) !== Object.prototype ||
      Object.keys(bodies).length !== PW2_RECIPE_SAMPLE_FILES.length ||
      !PW2_RECIPE_SAMPLE_FILES.every(file => Object.hasOwn(bodies, file))) {
    bad('expected complete detached specimen set')
  }
  const verified = new Map()
  for (const line of lines) {
    const cols = line.split('\t')
    const [file, serializer, recipe, category, bytes] = cols
    const expected = Object.hasOwn(SPECIMENS, file) && SPECIMENS[file]
    if (cols.length !== 5 || !expected || verified.has(file) ||
        serializer !== expected[0] || recipe !== expected[1] || category !== expected[2]) {
      bad('samples specimen identity')
    }
    const got = specimen(bodies[file], expected, view, itemView)
    if (got.byteLength !== decimal(bytes, PW2_RECIPE_BODY_MAX, 'samples body size')) bad('samples body size mismatch')
    verified.set(file, got)
  }
  const result = Object.freeze({ ...view, behaviorApplied: false,
    observations: Object.freeze(PW2_RECIPE_SAMPLE_FILES.map(file => Object.freeze({ file, ...verified.get(file) }))) })
  WITNESSES.add(result)
  return result
}

const isPw2RecipeSerializerWitness = value => WITNESSES.has(value)

module.exports = {
  PW2_RECIPE_SERIALIZER_REGISTRY,
  PW2_RECIPE_SERIALIZER_COUNT,
  PW2_RECIPE_AUTHORITY_MAX,
  PW2_RECIPE_SAMPLES_MAX,
  PW2_RECIPE_BODY_MAX,
  PW2_RECIPE_SAMPLE_FILES,
  makePw2RecipeSerializerWitness,
  isPw2RecipeSerializerWitness
}
