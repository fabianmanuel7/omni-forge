'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const { Reader, wrap } = require('../client/codecs')
const { attachFml3 } = require('../client/fml3')
const { buildPolicy, checkStatus } = require('../client/policy')
const { createPw2TaCzEntityMappingSession } = require('../client/addons/pw2-tacz-entity-sync')
const { createPw2TaczTweaksEarlyLogin } = require('../client/addons/pw2-tacz-tweaks')
const published = require('../evidence/fixtures/pw2-stock-early-login.json')
const { inventory: stock } = require('../evidence/prehistoric-world-2-9.3.0.json')

const capture = process.env.OMNI_PW2_PHASE_FRAMES
const names = [['tacz:handshake', '1.0.14'], ['tacztweaks:handshake', '2.15']]

test('genuine stock early frames are consumed but the incomplete PW2 profile still cannot negotiate',
  { skip: !capture }, () => {
    const read = (file, limit) => {
      const full = path.join(capture, file)
      const stat = fs.statSync(full)
      assert.ok(stat.isFile() && stat.size > 0 && stat.size <= limit)
      return fs.readFileSync(full)
    }
    const profile = buildPolicy({
      loginOnly: Object.fromEntries(names)
    }, {
      loginOnly: {
        'tacz:handshake': createPw2TaCzEntityMappingSession,
        'tacztweaks:handshake': createPw2TaczTweaksEarlyLogin
      }
    })
    const channels = stock.channels.map(([name, version, required]) => ({ name, version, required }))
    assert.throws(() => checkStatus({
      version: { protocol: 763 },
      forgeData: { fmlNetworkVersion: 3, channels, mods: [] }
    }, profile, {}), err => err.code === 'REQUIRED_CHANNEL_UNSUPPORTED')

    // Replay only the known Java output in memory, without a socket/session.
    const client = new EventEmitter()
    const failures = []; const seen = []; const sent = []
    client.write = (event, packet) => sent.push({ event, ...packet })
    attachFml3(client, {
      inventory: { channels: new Map(channels.map(x => [x.name, x])) },
      policy: profile,
      onFailure: error => failures.push(error.code),
      report: (event, data) => { if (event === 'forge_early_login') seen.push(data) }
    })
    const deliver = (messageId, channel, file, limit) => client.emit('login_plugin_request', {
      messageId, channel: 'fml:loginwrapper', data: wrap(channel, read(file, limit))
    })
    deliver(70, names[0][0], 'early-tacz.bin', 400)
    deliver(71, names[1][0], 'early-tacz-tweaks.bin', 443)
    assert.deepEqual(failures, [])
    assert.deepEqual(seen, [
      { channel: 'tacz:handshake', bytes: 400, replied: true },
      { channel: 'tacztweaks:handshake', bytes: 443, replied: false }
    ])
    assert.equal(sent.length, 1)
    assert.equal(sent[0].event, 'login_plugin_response')
    assert.equal(sent[0].messageId, 70)
    const reader = new Reader(sent[0].data)
    assert.equal(reader.resource(), names[0][0])
    assert.equal(reader.bytes().toString('hex'), published.ackHex)
    reader.finish()
    deliver(73, 'fml:handshake', 'early-fml-modlist.bin', 65536)
    assert.deepEqual(failures, ['UNSUPPORTED_DATAPACK_REGISTRY'])
    assert.equal(sent.length, 1, 'no ModList response for the incomplete profile')
  })
