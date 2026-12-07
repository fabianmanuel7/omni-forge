'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const mc = require('minecraft-protocol')
const { runSession } = require('../client/session')
const { Reader, wrap, integer, list, str, mapPairs } = require('../client/codecs')

const local = '127.0.0.1'
const notification = 'fixture:notice'
const mapping = 'fixture:mapping'
const fml = 'fml:handshake'

test('pinned client dispatches early wrapped queries on the wire without a vanilla fallback response', async t => {
  const channels = [[notification, '1'], [mapping, '2'], [fml, 'FML3']]
  const server = mc.createServer({
    host: local, port: 0, version: '1.20.1', 'online-mode': false, hideErrors: true,
    beforePing: response => ({
      ...response, forgeData: {
        fmlNetworkVersion: 3, mods: [], channels: channels.map(([name, version]) => ({ name, version, required: true }))
      }
    })
  })
  await once(server, 'listening')
  t.after(() => new Promise(resolve => {
    for (const c of Object.values(server.clients)) {
      clearTimeout(c.closeTimer)
      c.socket.destroy()
    }
    server.socketServer.close(resolve)
  }))
  const received = []
  const sent = []
  const applied = []
  server.on('connection', c => {
    const onLogin = c.listeners('login_start').find(fn => fn.name === 'onLogin')
    assert.equal(typeof onLogin, 'function')
    c.removeListener('login_start', onLogin)
    const request = (id, channel, data) => {
      sent.push(id)
      c.write('login_plugin_request', { messageId: id, channel: 'fml:loginwrapper', data: wrap(channel, data) })
    }
    c.once('login_start', () => {
      request(0, notification, Buffer.from([4]))
      request(1, mapping, Buffer.from([5]))
    })
    c.on('login_plugin_response', packet => {
      received.push(packet)
      if (packet.messageId === 1) {
        request(2, fml, Buffer.concat([integer(1), list([], str), mapPairs(channels), Buffer.alloc(2)]))
      } else if (packet.messageId === 2) {
        c.end('Fixture verified wrapped response and ModList')
      }
    })
  })

  const events = []
  await assert.rejects(runSession({
    host: local, port: server.socketServer.address().port, username: 'LabOnly', localTest: true, timeout: 8,
    profile: { earlyLogin: { [notification]: '1', [mapping]: '2' } },
    report: (name, values) => events.push({ name, ...values })
  }, { handlers: { earlyLogin: {
    [notification]: { version: '1', maxBytes: 1, reply: 'none', decode (data) {
      assert.deepEqual(data, Buffer.from([4]))
      applied.push('notification')
    } },
    [mapping]: { version: '2', maxBytes: 1, reply: 'wrapped', maxReplyBytes: 1, decode (data) {
      assert.deepEqual(data, Buffer.from([5]))
      applied.push('mapping')
      return Buffer.from([6])
    } }
  } } }), { code: 'SERVER_DISCONNECTED', message: 'Fixture verified wrapped response and ModList' })

  assert.deepEqual(sent, [0, 1, 2])
  assert.deepEqual(applied, ['notification', 'mapping'])
  assert.deepEqual(received.map(r => r.messageId), [1, 2])
  const mapReply = new Reader(received[0].data)
  assert.equal(mapReply.resource(), mapping)
  assert.deepEqual(mapReply.bytes(), Buffer.from([6]))
  mapReply.finish()
  const listReply = new Reader(received[1].data)
  assert.equal(listReply.resource(), fml)
  const r = new Reader(listReply.bytes())
  assert.equal(r.byte(), 2)
  assert.deepEqual(r.list(x => x.string()), [])
  assert.deepEqual(r.list(x => [x.resource(), x.string()]), [[fml, 'FML3']])
  assert.equal(r.byte(), 0)
  r.finish()
  listReply.finish()
  assert.equal(events.some(event => event.name === 'spawned'), false)
})
