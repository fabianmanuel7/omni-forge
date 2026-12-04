'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const mc = require('minecraft-protocol')
const { str, integer } = require('../codecs')
const { createPatchouliAdapter, decodePatchouliClientbound } = require('./patchouli')
const { ITEM, SOUND_OPEN, SOUND_FLIP, SHAPED, SHAPELESS,
  installPatchouliItems, installPatchouliSounds, installPatchouliRecipes, patchouliRecipeTypes } = require('./patchouli-registries')

const pageBytes = n => n >= 0
  ? integer(n)
  : Buffer.from([0x80 | (n & 127), 0x80 | ((n >>> 7) & 127),
      0x80 | ((n >>> 14) & 127), 0x80 | ((n >>> 21) & 127), n >>> 28])

const open = (book, entry, page) => Buffer.concat([Buffer.from([0]), str(book), str(entry), pageBytes(page)])
const snapshot = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })

test('decodes book index, nullable entry and signed page correctly', () => {
  assert.deepEqual(decodePatchouliClientbound(open('patchouli:probe', '', 0)),
    { kind: 'open', book: 'patchouli:probe', entry: null, page: 0 })
  assert.deepEqual(decodePatchouliClientbound(open('probe', 'chat:clip/page', -1)),
    { kind: 'open', book: 'minecraft:probe', entry: 'chat:clip/page', page: -1 })
  assert.equal(decodePatchouliClientbound(open('patchouli:probe', '', -2147483648)).page, -2147483648)
  assert.deepEqual(decodePatchouliClientbound(Buffer.from([1])), { kind: 'reload' })
})

test('read-only open/reload/open updates state independently without server writes', () => {
  const updates = []
  const notices = []
  const adapter = createPatchouliAdapter({ onReload: gen => updates.push(gen) })
  const other = createPatchouliAdapter()
  const fakeClient = { write () { assert.fail('No packet is sent') } }
  const report = (event, payload) => notices.push({ event, ...payload })
  adapter.handler.play(open('patchouli:probe', '', 0), fakeClient, report)
  adapter.handler.play(Buffer.from([1]), fakeClient, report)
  assert.equal(adapter.state().view.stale, true)
  adapter.handler.play(open('patchouli:probe', 'patchouli:entry', 2), fakeClient, report)
  assert.deepEqual(adapter.state(), {
    generation: 1, opens: 2, view: { generation: 1, stale: false, book: 'patchouli:probe', entry: 'patchouli:entry', page: 2 }
  })
  assert.deepEqual(updates, [1])
  assert.deepEqual(notices.map(row => row.event), ['patchouli_book_opened', 'patchouli_reloaded', 'patchouli_book_opened'])
  assert.equal(other.state().view, null)
})

test('rejects malformed packets before changing state', () => {
  for (const data of [
    Buffer.from([0]), Buffer.from([1, 0]), Buffer.from([2]),
    open('patchouli:BAD', '', 0), open('patchouli:probe', 'other:BAD', 0),
    Buffer.concat([Buffer.from([0]), str('patchouli:probe'), str(''), Buffer.from([0x81, 0])]),
    Buffer.concat([Buffer.from([0]), str('patchouli:probe'), str(''), Buffer.from([0x81, 0x80, 0x80, 0x80, 0x20])])
  ]) assert.throws(() => decodePatchouliClientbound(data))
})

test('only exact known item/sound additions are accepted and mapped', () => {
  const items = installPatchouliItems(snapshot([[ITEM, 1255], ['minecraft:stick', 12]]))
  assert.equal(items.ids.get(1255), ITEM)
  const sounds = installPatchouliSounds(snapshot([[SOUND_OPEN, 1474], [SOUND_FLIP, 1475],
    ['minecraft:entity.wolf.ambient', 12]]))
  assert.equal(sounds.identifiers.get(SOUND_FLIP), 1475)
  assert.throws(() => installPatchouliItems(snapshot([[ITEM, 1255], ['patchouli:unknown', 1256]])), /Unsupported/)
  assert.throws(() => installPatchouliSounds(snapshot([[SOUND_OPEN, 1474]])), /Missing/)
})

test('Patchouli book recipes have no extra resource field and preserve packet boundary', () => {
  const client = { version: '1.20.1' }
  const mapping = installPatchouliRecipes(snapshot([[SHAPED, 24], [SHAPELESS, 25],
    ['minecraft:crafting_shapeless', 0]]), client)
  assert.equal(mapping.ids.get(25), SHAPELESS)
  const common = { version: '1.20.1', state: 'play', customPackets: client.customPackets }
  const encoder = mc.createSerializer({ ...common, isServer: true })
  const decoder = mc.createDeserializer({ ...common, isServer: false })
  const dataA = { width: 1, height: 1, group: 'local', category: 0, ingredients: [[[]]],
    result: { present: false }, showNotification: true }
  const dataB = { group: '', category: 1, ingredients: [[]], result: { present: false } }
  const bytes = encoder.createPacketBuffer({ name: 'declare_recipes', params: { recipes: [
    { type: SHAPED, recipeId: 'fixture:a', data: dataA }, { type: SHAPELESS, recipeId: 'fixture:b', data: dataB }
  ] } })
  const result = decoder.parsePacketBuffer(bytes)
  assert.equal(result.metadata.size, bytes.length)
  assert.deepEqual(result.data.params.recipes.map(recipe => recipe.data), [dataA, dataB])
  const variants = patchouliRecipeTypes()
  variants.get(SHAPED)[1][0].type = 'i8'
  assert.equal(patchouliRecipeTypes().get(SHAPED)[1][0].type, 'varint')
})
