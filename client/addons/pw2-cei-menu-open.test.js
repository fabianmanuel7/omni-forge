'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { integer, str } = require('../codecs')
const { readPw2CeiMenuOpen } = require('./pw2-cei-menu-open')
const MENU = 'create_enchantment_industry:enchanting_guide_for_blaze'
const GUIDE = 'create_enchantment_industry:enchanting_guide'
const TITLE = '{"translate":"item.create_enchantment_industry.enchanting_guide"}'
const BLOCK_TITLE = '{"color":"white","hoverEvent":{"action":"show_item","contents":{"id":"create_enchantment_industry:enchanting_guide"}},' +
  '"translate":"chat.square_brackets","with":[{"extra":[{"translate":"item.create_enchantment_industry.enchanting_guide"}],"text":""}]}'
const b = (...vals) => Buffer.from(vals)
const raw = (...vals) => Buffer.concat(vals)
function view (registry, name, id) {
  const row = Object.freeze({ name, id })
  return { registry, getById: n => n === id ? row : undefined, getByName: s => s === name ? row : undefined }
}
function views (menu, item) { return [view('minecraft:menu', MENU, menu), view('minecraft:item', GUIDE, item)] }
function frame ({ mid = 231, window = 7, title = TITLE, iid = 502, n = 1, tag = b(0), tail = b(1), id = 1, rest = b() } = {}) {
  const extra = raw(b(1), integer(iid), b(n), tag, tail)
  return raw(b(id), integer(mid), integer(window), str(title), integer(extra.length), extra, rest)
}

test('isolated held and blaze menu variants resolve names from supplied tables, not fixed numbers', () => {
  for (const [mid, iid] of [[231, 502], [9021, 3889]]) {
    const v = views(mid, iid)
    const held = readPw2CeiMenuOpen(frame({ mid, iid }), ...v)
    assert.equal(held.kind, 'held-guide')
    assert.equal(held.guideId, iid)
    assert.equal(held.position, null)
    assert.equal(held.windowId, 7)
    const pos = b(255, 255, 255, 128, 0, 0, 48, 64) // (-2,64,3)
    const tagged = b(10, 0, 0, 0)
    const f = frame({ mid, iid, title: BLOCK_TITLE, tail: raw(b(0), pos), tag: tagged })
    const target = readPw2CeiMenuOpen(f, ...v)
    f.fill(0)
    assert.deepEqual(target.position, { x: -2, y: 64, z: 3 })
    assert.equal(target.kind, 'blaze-enchanter')
    assert.equal(target.guideShareTagBytes, tagged.length)
    assert.ok(Object.isFrozen(target.position) && Object.isFrozen(target))
    assert.throws(() => readPw2CeiMenuOpen(frame({ mid, iid }), ...views(mid + 1, iid)))
  }
})

test('held and block titles must exactly match their original producer, with no alternate hover action', () => {
  const v = views(231, 502)
  const tail = raw(b(0), b(255, 255, 255, 128, 0, 0, 48, 64))
  assert.equal(Buffer.byteLength(TITLE), 65)
  assert.equal(Buffer.byteLength(BLOCK_TITLE), 250)
  assert.throws(() => readPw2CeiMenuOpen(frame({ title: BLOCK_TITLE }), ...v), /display title/)
  assert.throws(() => readPw2CeiMenuOpen(frame({ title: TITLE, tail }), ...v), /display title/)
  for (const title of [BLOCK_TITLE.replace('show_item', 'show_text'),
    BLOCK_TITLE.replace('create_enchantment_industry:enchanting_guide', 'minecraft:book'),
    BLOCK_TITLE.replace('"white"', '"black"'), BLOCK_TITLE + ' ']) {
    assert.throws(() => readPw2CeiMenuOpen(frame({ title, tail }), ...v))
  }
})

test('reject wrong IDs, titles, directions of registry resolution, booleans, lengths and ownership', () => {
  const v = views(231, 502)
  for (const opt of [{ id: 0 }, { mid: 502 }, { iid: 231 }, { n: 0 }, { n: 2 }, { window: 0 },
    { window: 101 }, { title: '{"text":"Enchanting Guide"}' }, { tail: b(2) }, { tail: b(0) },
    { tail: Buffer.alloc(10) }, { tail: b(1, 0) }, { tag: b(10, 0, 1, 88, 0) },
    { rest: b(0) }, { tag: b(11, 0, 0) }]) {
    assert.throws(() => readPw2CeiMenuOpen(frame(opt), ...v))
  }
  for (const ix of [0, 1]) {
    const broken = v.slice()
    broken[ix] = { ...v[ix], getByName: () => undefined }
    assert.throws(() => readPw2CeiMenuOpen(frame(), ...broken))
  }
  const good = frame()
  for (let i = 0; i < good.length; i++) assert.throws(() => readPw2CeiMenuOpen(good.subarray(0, i), ...v))
  assert.throws(() => readPw2CeiMenuOpen(Buffer.alloc(40000), ...v))
})

// IDs from independent same-boot vanilla writer/Forge registry tables required.
// A conditional native test is not proof until run (see evidence note).
test('two original CEI opening producers and registered FML writer from same boot', {
  skip: !process.env.OMNI_PW2_CEI_MENU_OPEN_DIR
}, () => {
  const dir = process.env.OMNI_PW2_CEI_MENU_OPEN_DIR
  function lookup (file, name) {
    const rows = fs.readFileSync(path.join(dir, file), 'utf8').trimEnd().split('\n')
    assert.equal(rows.shift(), 'name\tid')
    const matches = rows.filter(line => line.split('\t')[0] === name)
    assert.equal(matches.length, 1)
    const fields = matches[0].split('\t')
    assert.equal(fields.length, 2)
    assert.match(fields[1], /^(0|[1-9]\d{0,9})$/)
    return Number(fields[1])
  }
  const v = views(lookup('menu-types-authority.tsv', MENU), lookup('item-authority.tsv', GUIDE))
  for (const [i, kind] of ['held-guide', 'blaze-enchanter'].entries()) {
    const wire = fs.readFileSync(path.join(dir, 'cei-menu-' + kind + '.bin'))
    const observation = readPw2CeiMenuOpen(wire, ...v)
    assert.equal(observation.menuId, v[0].getByName(MENU).id)
    assert.equal(observation.guideId, v[1].getByName(GUIDE).id)
    assert.equal(observation.guideShareTagBytes, 0)
    // The block frame has its boolean immediately before its 8-byte position.
    const flipped = Buffer.from(wire)
    flipped[flipped.length - (i ? 9 : 1)] ^= 1
    assert.throws(() => readPw2CeiMenuOpen(flipped, ...v), /display title/)
    assert.equal(observation.kind, kind)
    assert.equal(observation.windowId, 37 + i)
    assert.deepEqual(observation.position, i ? { x: -2, y: 64, z: 3 } : null)
  }
})
