'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { Reader, str, integer } = require('../codecs')
const { CHANNEL, MAX_FRAME_BYTES, decodeFrameworkConfig, createPw2FrameworkConfigSession } = require('./pw2-framework')
const rows = require('./pw2-framework-projection')

const hash = input => createHash('sha256').update(input).digest('hex')
const build = (name, body, id = 3) => Buffer.concat([Buffer.from([id]), str(name), integer(body.length), body])
const stockDir = process.env.OMNI_PW2_STOCK_CONFIG_DIR
const captureDir = process.env.OMNI_PW2_POST_LOGIN_FRAME_DIR
function countSettings (object) {
  return Object.values(object).reduce((n, value) => n + (value && typeof value === 'object' && !Array.isArray(value)
    ? countSettings(value) : 1), 0)
}

test('four exact typed Framework documents match committed Java capture keys, body lengths and hashes', () => {
  const { configs, ackHex } = require('../../evidence/fixtures/pw2-stock-post-login.json').framework
  assert.equal(CHANNEL, 'framework:handshake')
  assert.equal(ackHex, '01')
  assert.deepEqual(configs.map(r => [r.name, r.bodyBytes, r.bodySha256]).sort(),
    rows.map(([key, length, digest]) => [key, length, digest]).sort())
  assert.equal(Math.max(...configs.map(r => r.bytes)), MAX_FRAME_BYTES)
  assert.deepEqual(rows.map(row => countSettings(row[3])), [42, 12, 6, 27])
  const [,,, settings] = rows[0]
  assert.equal(settings.cosmetics.defaultCosmetic, 'backpacked:vintage')
  assert.equal(settings.inventory.bannedItems.length, 49)
  assert.ok(Object.isFrozen(settings.inventory.bannedItems))
  assert.throws(() => settings.inventory.bannedItems.push('unused'), TypeError)
})

test('Framework rejects wrong discriminator, keys, declared lengths, digest, truncations and trailing data before sink', () => {
  let calls = 0
  const session = createPw2FrameworkConfigSession(() => { calls++; return true })
  const doc = rows[2]
  const badBody = Buffer.alloc(doc[1], 0x20)
  const sample = build(doc[0], badBody)
  const cases = [
    Buffer.alloc(MAX_FRAME_BYTES + 1), Buffer.alloc(0), build(doc[0], badBody, 2), build('unknown:config', badBody),
    build('\uFEFF' + doc[0], badBody), build(doc[0] + '\u0000', badBody),
    build(doc[0], badBody.subarray(1)), sample, Buffer.concat([sample, Buffer.from([0])]),
    Buffer.from([3, 0x80, 0x00, 0]), Buffer.concat([Buffer.from([3]), str(doc[0]), Buffer.from([0x80, 0x00])])
  ]
  for (const frame of cases) assert.throws(() => session.handler.login(frame))
  for (let i = 0; i < sample.length; i++) assert.throws(() => session.handler.login(sample.subarray(0, i)))
  assert.equal(calls, 0)
  assert.equal(session.installed(doc[0]), undefined)
  assert.equal(session.complete(), false)
})

test('the Framework login candidate is not an advertised play channel and refuses an absent sink', () => {
  assert.throws(() => createPw2FrameworkConfigSession(), /sink/)
  const { handler } = createPw2FrameworkConfigSession(() => true)
  assert.equal(handler.play, undefined)
  assert.equal(typeof handler.login, 'function')
  assert.equal(require('../policy').buildPolicy().channels.has(CHANNEL), false)
})

test('all 87 cached properties match an independent TOML parse of the exact stock originals', {
  skip: !stockDir && 'Set OMNI_PW2_STOCK_CONFIG_DIR to the stock pack config directory'
}, () => {
  const toml = require('@iarna/toml')
  for (const [name, size, expected, settings] of rows) {
    const source = fs.readFileSync(path.join(stockDir, name.replace(':', '.') + '.toml'))
    assert.equal(source.length, size)
    assert.equal(hash(source), expected)
    assert.deepEqual(settings, JSON.parse(JSON.stringify(toml.parse(source.toString('utf8')))))
    const decoded = decodeFrameworkConfig(build(name, source))
    assert.equal(decoded.key, name)
    assert.equal(decoded.settings, settings)
  }
})

test('all four original Java frames must be applied synchronously, in any order, before individual original ACKs', {
  skip: !captureDir && 'Set OMNI_PW2_POST_LOGIN_FRAME_DIR to the disposable writer capture directory'
}, () => {
  const { configs, ackHex } = require('../../evidence/fixtures/pw2-stock-post-login.json').framework
  const installed = []
  const bound = createPw2FrameworkConfigSession((name, settings) => {
    installed.push({ name, settings })
    return true
  })
  const other = createPw2FrameworkConfigSession(() => true)
  const frames = Array.from({ length: 4 }, (_, i) => fs.readFileSync(path.join(captureDir, 'framework-' + i + '.bin')))
  for (const [index, frame] of [...frames].reverse().entries()) {
    const actual = configs.find(c => c.sha256 === hash(frame))
    assert.ok(actual)
    const reader = new Reader(frame)
    assert.equal(reader.byte(), 3)
    assert.equal(reader.resource(), actual.name)
    assert.equal(hash(reader.bytes(MAX_FRAME_BYTES)), actual.bodySha256)
    reader.finish()
    for (const apply of [() => false, () => {}, () => Promise.resolve(true), () => Promise.reject(new Error('async sink failed')), () => { throw Error('sink failed') }]) {
      const failed = createPw2FrameworkConfigSession(apply)
      assert.throws(() => failed.handler.login(frame))
      assert.equal(failed.installed(actual.name), undefined)
    }
    let reentrant
    reentrant = createPw2FrameworkConfigSession(() => reentrant.handler.login(frame))
    assert.throws(() => reentrant.handler.login(frame), /Reentrant/)
    assert.equal(reentrant.installed(actual.name), undefined)
    assert.equal(bound.handler.login(frame).toString('hex'), ackHex)
    assert.throws(() => bound.handler.login(frame), /Repeated/)
    assert.equal(other.installed(actual.name), undefined)
    assert.equal(installed[index].name, actual.name)
    frame.fill(0)
    assert.equal(bound.installed(actual.name), installed[index].settings)
    assert.equal(bound.complete(), index === 3)
  }
  assert.equal(installed.length, 4)
})
