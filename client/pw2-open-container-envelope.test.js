'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { join } = require('node:path')
const { readFileSync } = require('node:fs')
const { createHash } = require('node:crypto')
const { createPw2OpenContainerWitness: create } = require('./pw2-open-container-envelope')
const { integer } = require('./codecs')
const sha = b => createHash('sha256').update(b).digest('hex')
const dir = join(__dirname, '../evidence/fixtures')
const names = readFileSync(join(dir, 'pw2-menu-names.txt'), 'ascii').trimEnd().split('\n')
const cart = 'minecraft:generic_9x1', other = 'twilightforest:uncrafting'
function snapshot (a, b) {
  return { entries: new Map(names.map((name, i) => [name, name === cart ? a : name === other ? b : 500+i])),
    aliases: new Map(), overrides: new Map(), blocked: [] }
}
function frame (id, win, title, extra) {
  const buf = Buffer.from(title)
  return Buffer.concat([Buffer.from([1]), integer(id), integer(win), integer(buf.length), buf, integer(extra.length), extra])
}
test('replay original Forge indexed writer/reader vectors as envelopes, including prefix limits and remappable menu IDs', () => {
  const owner = {}, witness = create(owner, snapshot(17, 300))
  const data = readFileSync(join(dir, 'pw2-forge-open-container-vectors.txt'), 'ascii').trimEnd().split('\n')
  assert.equal(data.length, 6)
  for (const row of data) {
    const [prefix, type, win, size, length, hash, extraHash, hex] = row.split(' ')
    assert.equal(prefix, 'OMNI_PW2_OPEN')
    const n = Number(size), id = Number(type), wid = Number(win)
    const title = n % 2 === 0 ? '{"text":"PW2 🎒"}' : '{"translate":"container.chest"}'
    const extra = Buffer.alloc(n)
    for (let i = 0; i < n; i++) extra[i] = (31 * i + n) & 255
    const buf = frame(id, wid, title, extra)
    assert.equal(sha(buf), hash)
    assert.equal(buf.length, Number(length))
    if (n <= 1) assert.equal(buf.toString('hex'), hex)
    const event = witness.observe(owner, buf)
    buf.fill(0)
    assert.deepEqual(event, { menu: n % 2 === 0 ? cart : other, typeId: id, windowId: wid,
      titleKind: n % 2 === 0 ? 'text' : 'translate', titleBytes: Buffer.byteLength(title),
      titleSha256: sha(Buffer.from(title)), extraBytes: n, extraSha256: extraHash })
    assert.ok(Object.isFrozen(event))
  }
})
test('strict producer envelope rejects unsupported titles, malformed lengths, tails and wrong kinds without approving factories', () => {
  const owner = {}, witness = create(owner, snapshot(17, 300)), read = b => witness.observe(owner, b)
  const build = (title, extra = Buffer.alloc(0)) => frame(17, 1, title, extra)
  const original = build('{"text":"ok"}')
  for (let i = 0; i < original.length; i++) assert.throws(() => read(original.subarray(0, i)))
  for (const text of ['null', '[]', '1', '"abc"', '{}', '{"text":2}', '{"text":"a","bold":true}',
    '{"text":"ok","text":"no"}', '{"translate":"a b"}', '{"text":"x","clickEvent":{}}',
    '{"text":"\\ud800"}', '{"text":"\\n"}', '{"text":"a'.padEnd(2050, 'x') + '"}']) {
    assert.throws(() => read(build(text)))
  }
  assert.throws(() => read(build(Buffer.from([0xff]))))
  for (const b of [Buffer.concat([Buffer.from([0]), original.subarray(1)]),
    Buffer.concat([original, Buffer.alloc(1)]), frame(199, 1, '{"text":"ok"}', Buffer.alloc(0)),
    frame(17, 101, '{"text":"ok"}', Buffer.alloc(0)), frame(17, 0, '{"text":"ok"}', Buffer.alloc(0)),
    build('{"text":"ok"}', Buffer.alloc(32598)), Buffer.concat([original.subarray(0, -1), Buffer.from([0x80,0])])]) {
    assert.throws(() => read(b))
  }
})
test('witness is connection scoped, requires pinned 257-name snapshot and cannot set a current menu on reuse', () => {
  const a = {}, b = {}, s = snapshot(17, 300)
  const first = create(a, s)
  s.entries.clear()
  assert.throws(() => create(b, s))
  assert.throws(() => create(a, snapshot(17, 300)))
  const second = create(b, snapshot(300, 17))
  const f = frame(17, 1, '{"text":"PW2"}', Buffer.alloc(0))
  assert.throws(() => first.observe(b, f))
  assert.equal(first.observe(a, f).menu, cart)
  assert.equal(second.observe(b, f).menu, other)
  first.close()
  assert.throws(() => first.observe(a, f))
  assert.equal(second.observe(b, f).menu, other)
})
