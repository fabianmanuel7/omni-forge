'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { execFileSync } = require('node:child_process')
const path = require('node:path')
const { str, integer } = require('../codecs')
const { CHANNEL, VERSION, BOOK, MOD_SHA256, createPw2LivePatchouliHandler } = require('./pw2-patchouli')
const catalog = require('./pw2-patchouli-catalog.json')
const page = n => n < 0 ? Buffer.from([0xff, 0xff, 0xff, 0xff, 0x0f]) : integer(n)
const open = (book, entry, n) => Buffer.concat([Buffer.of(0), str(book), str(entry), page(n)])
const EGG = 'unusual_prehistory:features/miscellaneous/incubation'
const CREATIVE = 'unusual_prehistory:creative/unlock_all_advancements'
const writeless = new Proxy({}, { get () { throw Error('unexpected client access') } })
const vectors = new Map([
  ['index', open(BOOK, '', 0)], ['entry', open(BOOK, EGG, 2)], ['negative', open(BOOK, CREATIVE, -1)], ['reload', Buffer.of(1)]
])
test('PW2 Patchouli exact stock S2C table has a bounded, never interactive request projection', () => {
  const h = createPw2LivePatchouliHandler()
  assert.equal(CHANNEL, 'patchouli:main')
  assert.equal(VERSION, h.version)
  assert.equal(MOD_SHA256, '05f7b5d52f6b8f0fd7f8b4822fa07a192d1394d83a264309c9d221d6d4fd21c5')
  assert.equal(Object.keys(catalog).length, 49)
  assert.equal(Object.values(catalog).filter(x => x !== null).length, 47)
  const events = []
  const report = (e, data) => events.push([e, data])
  h.play(vectors.get('index'), writeless, report)
  assert.deepEqual(h.state().request, { book: BOOK, entry: null, page: 0, advancement: null, generation: 0 })
  h.play(vectors.get('entry'), writeless, report)
  assert.deepEqual(h.state().request, { book: BOOK, entry: EGG, page: 2, advancement: 'unusual_prehistory:obtain_egg', generation: 0 })
  h.play(vectors.get('negative'), writeless, report)
  assert.deepEqual(h.state().request, { book: BOOK, entry: CREATIVE, page: -1, advancement: 'unusual_prehistory:open_book_creative', generation: 0 })
  assert.ok(Object.isFrozen(h.state().request))
  assert.equal(h.bind, undefined)
  assert.deepEqual(events.map(x => x[0]), Array(3).fill('pw2_patchouli_open_requested'))
  h.play(vectors.get('reload'), writeless, report)
  assert.deepEqual(h.state(), { generation: 1, request: null })
  assert.equal(events.at(-1)[0], 'pw2_patchouli_reloaded')
  h.play(vectors.get('entry'), writeless, report)
  assert.equal(h.state().request.generation, 1)
})

test('PW2 Patchouli ignores unknown books, refuses invalid stock entries or frames atomically and releases on disconnect', () => {
  const h = createPw2LivePatchouliHandler()
  h.play(vectors.get('entry'), writeless)
  const previous = h.state()
  const noEvent = () => assert.fail('no effect expected')
  h.play(open('other:book', 'other:entry', 0), writeless, noEvent)
  for (const bad of [open(BOOK, 'unusual_prehistory:absent', 2), open(BOOK, 'other:INVALID', 0),
    Buffer.of(0), Buffer.of(2), Buffer.of(1, 0), Buffer.concat([vectors.get('entry'), Buffer.of(0)]),
    Buffer.concat([Buffer.of(0), str(BOOK), str(''), Buffer.of(0x81, 0)])]) {
    assert.throws(() => h.play(bad, writeless, noEvent))
    assert.deepEqual(h.state(), previous)
  }
  const other = createPw2LivePatchouliHandler()
  h.disconnect()
  h.disconnect()
  assert.deepEqual(h.state(), { generation: 0, request: null })
  assert.throws(() => h.play(vectors.get('entry'), writeless, noEvent), /closed/)
  other.play(vectors.get('entry'), writeless)
  assert.equal(other.state().request.entry, EGG)
})

const pack = process.env.OMNI_PW2_PATCHOULI_PACK
test('PW2 Patchouli installed original book regenerates all stock en_us identities and gates', { skip: !pack }, () => {
  const gen = execFileSync('python3', [path.join(__dirname, 'pw2-patchouli-catalog.py'), pack], { encoding: 'utf8' })
  assert.equal(gen, fs.readFileSync(path.join(__dirname, 'pw2-patchouli-catalog.json'), 'utf8'))
})

const evidence = process.env.OMNI_PW2_PATCHOULI_VECTORS
test('PW2 Patchouli decodes exact original Java writer/reader/writer payloads', { skip: !evidence }, () => {
  const lines = fs.readFileSync(evidence, 'utf8').trimEnd().split('\n')
  assert.equal(lines.length, vectors.size)
  const seen = new Set()
  const h = createPw2LivePatchouliHandler()
  for (const line of lines) {
    const m = /^OMNI_PW2_CODEC (index|entry|negative|reload)(?: ([0-9a-f]*))?$/.exec(line)
    assert.ok(m && !seen.has(m[1]))
    seen.add(m[1])
    const id = m[1] === 'reload' ? 1 : 0
    const raw = Buffer.concat([Buffer.of(id), Buffer.from(m[2] || '', 'hex')])
    assert.deepEqual(raw, vectors.get(m[1]))
    h.play(raw, writeless)
  }
})
