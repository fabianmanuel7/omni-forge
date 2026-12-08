'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { str, integer } = require('../codecs')
const { CHANNEL, VERSION, createPw2LiveBountifulClipboardHandler: handler } = require('./pw2-bountiful-clipboard')
const raw = s => Buffer.concat([Buffer.of(1), str(s)])
const msg = text => raw(JSON.stringify({ text }))
const trap = new Proxy({}, { get () { throw Error('must not access host or connection') } })
const nativeRows = f => fs.readFileSync(path.join(__dirname, '../../evidence/fixtures', f), 'utf8')
  .split('\n').map(row => row.split('\t')).filter(([n]) => n === CHANNEL)

test('Bountiful client message has exactly one native indexed row (not other Bountiful channels)', () => {
  assert.deepEqual([CHANNEL, VERSION], ['bountiful:clipboard_copy', '1'])
  assert.deepEqual(nativeRows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(n => nativeRows('pw2-native-packets-' + n + '.tsv')),
    [[CHANNEL, '1', '1', 'io.ejekta.bountiful.content.messages.ClipboardCopy', 'unspecified', 'true', 'true']])
})

test('virtual clipboard is isolated, matches original keyboard empty guard, and never logs or replies', () => {
  const a = handler(); const b = handler()
  assert.equal(a.matchesClipboard(''), false)
  for (const [input, match] of [
    ['private & 🦕\n\"', 'private & 🦕\n\"'], ['', 'private & 🦕\n\"'], ['pre\0post', 'pre'],
    ['\uD800 x\uDC00', '? x?'], ['\0hidden', ''], ['', '']
  ]) {
    let event
    assert.equal(a.play(msg(input), trap, (...args) => { event = args }), undefined)
    assert.deepEqual(event, ['pw2_bountiful_clipboard_received', { updated: input.length > 0 }])
    assert.equal(a.matchesClipboard(match), true)
    assert.equal(b.matchesClipboard(match), false)
  }
  a.play(raw(' { "\\u0074ext" : "  x  " } \t'), trap)
  assert.ok(a.matchesClipboard('  x  '))
  b.play(msg('other'), trap)
  assert.ok(!a.matchesClipboard('other'))
  a.disconnect(); a.disconnect()
  assert.ok(!a.matchesClipboard('  x  '))
  assert.ok(b.matchesClipboard('other'))
  assert.throws(() => a.play(msg('later'), trap), /closed/)
})

test('invalid or incomplete packets leave previous text intact and report nothing', () => {
  const a = handler()
  a.play(msg('known'), trap)
  const bad = [null, Buffer.of(0), Buffer.of(2, 0), Buffer.of(1, 0x80, 0), Buffer.of(1, 1, 0xc0),
    Buffer.concat([msg('ok'), Buffer.of(0)]), Buffer.alloc(98306), ...[
      '{"text":"a","text":"b"}', '{"text":"a","other":false}', '[]', '{"other":"x"}', '{"text":0}', '{}',
      '{"text":false}', '{"text":null}', '{"text":"private-leak\\j"}', '{"text":"raw\x00"}',
      '{"text":"x"}trailing', '\uFEFF{"text":""}', '{"text":"unfinished', '{"__proto__":"x"}'
    ].map(raw)]
  let reports = 0
  for (const frame of bad) {
    assert.throws(() => a.play(frame, trap, () => reports++), e => !e.message.includes('private-leak'))
    assert.ok(a.matchesClipboard('known'))
  }
  assert.equal(reports, 0)
})

test('wire UTF-8 and decoded UTF-16 bounds are separately enforced before projection', () => {
  const a = handler()
  const ok = '雪'.repeat(32767 - '{"text":""}'.length)
  a.play(msg(ok), trap)
  assert.ok(a.matchesClipboard(ok))
  assert.throws(() => a.play(msg(ok + 'x'), trap), /UTF-16/)
  assert.throws(() => a.play(Buffer.concat([Buffer.of(1), integer(98302)]), trap))
  assert.ok(a.matchesClipboard(ok))
})

test('registered stock Kambrik writer, reader and Bountiful serializer native cross-read',
  { skip: !process.env.OMNI_PW2_BOUNTIFUL_VECTORS }, () => {
    const rows = fs.readFileSync(process.env.OMNI_PW2_BOUNTIFUL_VECTORS, 'ascii').trim().split('\n')
    const values = ['example:objective', '', 'á雪🦕\n"\\', 'pre\u0000post']
    const projected = [values[0], values[0], values[2], 'pre']
    assert.equal(rows.length, values.length)
    const a = handler()
    for (let i = 0; i < rows.length; i++) {
      const [, length, hex] = /^OMNI_PW2_BOUNTIFUL ([0-9]+) ([a-f0-9]+)$/.exec(rows[i]) || []
      assert.equal(Number(length), values[i].length)
      const frame = Buffer.from(hex, 'hex')
      const { Reader } = require('../codecs')
      const r = new Reader(frame)
      assert.equal(r.byte(), 1)
      assert.deepEqual(JSON.parse(r.string()), { text: values[i] })
      r.finish()
      assert.equal(a.play(frame, trap), undefined)
      assert.ok(a.matchesClipboard(projected[i]))
    }
  })
