'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { attachFml3 } = require('../client/fml3')
const { buildPolicy, checkStatus } = require('../client/policy')
const { Reader, integer, list, str, mapPairs, wrap } = require('../client/codecs')
const { inspectPostLogin } = require('../tools/pw2-post-login-evidence')

const capture = process.env.OMNI_PW2_POST_FRAMES
const source = process.env.OMNI_PW2_STOCK_CONFIGS

test('post-list Forge replay uses original Framework and Backpacked writers and genuine ACKs', {
  skip: !capture || !source
}, () => {
  const stock = require('../evidence/fixtures/pw2-stock-post-login.json')
  const framework = require('../client/addons/pw2-framework')
  const backpacked = require('../client/addons/pw2-backpacked')
  const proven = inspectPostLogin(capture, source)
  assert.deepEqual(proven, stock)

  const applied = new Map()
  const f = framework.createPw2FrameworkConfigSession((key, settings) => {
    assert.equal(applied.has(key), false)
    assert.ok(Object.isFrozen(settings))
    applied.set(key, settings)
    return true
  })
  const b = backpacked.createPw2BackpackedCatalogSession()
  const declarations = { [framework.CHANNEL]: framework.VERSION, [backpacked.CHANNEL]: backpacked.VERSION }
  const policy = buildPolicy({ postLogin: declarations },
    { postLogin: { [framework.CHANNEL]: f.handler, [backpacked.CHANNEL]: b.handler } })
  const advertised = [...Object.entries(declarations), ['fml:handshake', 'FML3']]
  const status = {
    version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, mods: [],
      channels: advertised.map(([name, version]) => ({ name, version, required: true })) }
  }
  // This control omits required stock capabilities deliberately. It must not
  // pass the real PW2 status or represent a complete client.
  const inventory = checkStatus(status, policy, {})
  const client = new EventEmitter()
  const writes = []
  client.write = (name, packet) => {
    assert.equal(name, 'login_plugin_response')
    const r = new Reader(packet.data)
    writes.push({ id: packet.messageId, inner: r.resource(), data: r.bytes() })
    r.finish()
  }
  const fml = attachFml3(client, { inventory, policy, onFailure: error => { throw error }, report () {} })
  const send = (messageId, inner, bytes) => client.emit('login_plugin_request', {
    messageId, channel: 'fml:loginwrapper', data: wrap(inner, bytes)
  })

  send(0, 'fml:handshake', Buffer.concat([
    integer(1), list([], str), mapPairs(advertised), list(['minecraft:item'], str), list([], str)
  ]))
  const declared = new Reader(writes[0].data)
  assert.equal(declared.byte(), 2)
  assert.deepEqual(declared.list(r => r.string()), [])
  assert.deepEqual(declared.list(r => [r.resource(), r.string()]), [['fml:handshake', 'FML3']])
  assert.equal(declared.byte(), 0)
  declared.finish()
  send(1, 'fml:handshake', Buffer.concat([integer(3), str('minecraft:item'), Buffer.from([0])]))

  for (let i = 0; i < stock.framework.configs.length; i++) {
    send(2 + i, framework.CHANNEL, fs.readFileSync(path.join(capture, 'framework-' + i + '.bin')))
    assert.ok(applied.has(stock.framework.configs[i].name))
    assert.equal(writes.at(-1).data.toString('hex'), stock.framework.ackHex)
  }
  assert.throws(() => fml.validatePlayStart(), { code: 'INVALID_POST_LOGIN_SEQUENCE' })
  send(6, backpacked.CHANNEL, Buffer.from(stock.backpacked.hex, 'hex'))
  assert.ok(b.getCatalog())
  assert.equal(writes.at(-1).data.toString('hex'), stock.backpacked.ackHex)
  assert.equal(applied.size, 4)
  assert.deepEqual(writes.map(x => x.id), [0, 1, 2, 3, 4, 5, 6])
  fml.validatePlayStart() // control fixture only; no client connection or spawn
})
