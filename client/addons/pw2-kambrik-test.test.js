'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { str, integer } = require('../codecs')
const { CHANNEL, VERSION, createPw2LiveKambrikTestHandler } = require('./pw2-kambrik-test')
const frame = json => Buffer.concat([Buffer.of(1), str(json)])
const fixture = file => fs.readFileSync(path.join(__dirname, '../../evidence/fixtures', file), 'utf8')
const nativeRows = file => fixture(file).split('\n').map(r => r.split('\t')).filter(([name]) => name === CHANNEL)

test('PW2 Kambrik exact stock registration: required, version 1, single ID 1 client TestMsg', () => {
  assert.deepEqual([CHANNEL, VERSION], ['kambrik:test_msg', '1'])
  assert.deepEqual(nativeRows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(n => nativeRows('pw2-native-packets-' + n + '.tsv')),
    [[CHANNEL, '1', '1', 'io.ejekta.kambrik.internal.TestMsg', 'unspecified', 'true', 'true']])
})

test('PW2 Kambrik reports length only; never touches client, writes a reply or retains text', () => {
  const trap = new Proxy({}, { get () { assert.fail('no network client access') } })
  const a = createPw2LiveKambrikTestHandler()
  const b = createPw2LiveKambrikTestHandler()
  const calls = []
  const report = (...args) => calls.push(args)
  for (const value of ['', 'net send here', 'á雪🦕\n"\\', 'Visible\u001b[31m\u0000', 'a\"},"msg":"b']) {
    assert.equal(a.play(frame(JSON.stringify({ msg: value })), trap, report), undefined)
    assert.deepEqual(calls.pop(), ['pw2_kambrik_test_observed', { messageUtf16Length: value.length }])
  }
  a.play(frame(' { "\\u006dsg" : "é" } \r\n'), trap, report)
  assert.deepEqual(calls.pop(), ['pw2_kambrik_test_observed', { messageUtf16Length: 1 }])
  a.disconnect()
  a.disconnect()
  assert.throws(() => a.play(frame('{"msg":""}'), trap, report), /closed/)
  assert.equal(b.play(frame('{"msg":""}'), trap, report), undefined)
})

test('PW2 Kambrik fails closed on invalid length, index, text or schema, with no event', () => {
  const h = createPw2LiveKambrikTestHandler()
  const bad = ['{}', '{"msg":null}', '{"msg":[]}', '{"msg":{}}', '{"msg":0}', '{"msg":false}', 'null',
    '{"msg":"a","msg":"b"}', '{"wrong":"x"}', '{"msg":"a","extra":1}', '{"__proto__":"x"}',
    '{"msg":"a"}trailing', '{"msg":"a"\n', '{"msg":"\\x43"}', '{"msg":"raw\u0001"}', '\uFEFF{"msg":""}']
  for (const v of [undefined, [], Buffer.alloc(0), Buffer.of(2), Buffer.of(129, 0, 0),
    Buffer.of(1, 0x80, 0), Buffer.of(1, 100, 65), Buffer.of(1, 1, 0xc0), Buffer.alloc(98306),
    Buffer.concat([frame('{"msg":"no"}'), Buffer.of(0)]), ...bad.map(frame)]) {
    let called = false
    assert.throws(() => h.play(v, {}, () => { called = true }))
    assert.equal(called, false)
  }
  const secret = 'example-escape-NEVER-logged'
  assert.throws(() => h.play(frame('{"msg":"' + secret + '\\j"}'), {}, () => {}), e => !e.message.includes(secret))
})

test('PW2 Kambrik enforces native UTF-16 and UTF-8 caps independently', () => {
  const h = createPw2LiveKambrikTestHandler()
  const msg = '雪'.repeat(32757) // the JSON envelope adds ten code units.
  let actual
  h.play(frame(JSON.stringify({ msg })), {}, (_name, data) => { actual = data })
  assert.deepEqual(actual, { messageUtf16Length: msg.length })
  assert.throws(() => h.play(frame(JSON.stringify({ msg: msg + 'a' })), {}, () => {}), /UTF-16/)
  assert.throws(() => h.play(Buffer.concat([Buffer.of(1), integer(98302)]), {}, () => {}))
})

test('PW2 Kambrik original Java writer/reader/writer vectors cross-read by client', { skip: !process.env.OMNI_PW2_KAMBRIK_VECTORS }, () => {
  const rows = fs.readFileSync(process.env.OMNI_PW2_KAMBRIK_VECTORS, 'ascii').trim().split('\n')
  const values = ['net send here', '', 'á雪🦕\n"\\', 'Visible\u001b[31m\u0000']
  assert.equal(rows.length, values.length)
  const h = createPw2LiveKambrikTestHandler()
  for (let i = 0; i < values.length; i++) {
    const m = /^OMNI_PW2_KAMBRIK ([0-9]+) ([a-f0-9]+)$/.exec(rows[i])
    assert.ok(m)
    assert.equal(Number(m[1]), values[i].length)
    const bytes = Buffer.from(m[2], 'hex')
    // Exact content independent of whitespace/escaping choices by Kotlin.
    const { Reader } = require('../codecs')
    const r = new Reader(bytes)
    assert.equal(r.byte(), 1)
    assert.deepEqual(JSON.parse(r.string()), { msg: values[i] })
    r.finish()
    let receipt
    h.play(bytes, null, (name, value) => { receipt = [name, value] })
    assert.deepEqual(receipt, ['pw2_kambrik_test_observed', { messageUtf16Length: Number(m[1]) }])
  }
})
