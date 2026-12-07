'use strict'

const { once } = require('node:events')
const mc = require('minecraft-protocol')

const HOST = '127.0.0.1'
const UNKNOWN = 'fixture:unimplemented'
const REQUEST_ID = 163

function vint (value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0x7fffffff) throw new RangeError('fixture VarInt')
  const out = []
  do {
    const part = value & 127
    value >>>= 7
    out.push(part | (value ? 128 : 0))
  } while (value)
  return Buffer.from(out)
}

function str (value) {
  const raw = Buffer.from(value, 'utf8')
  return Buffer.concat([vint(raw.length), raw])
}

function array (elements) {
  return Buffer.concat([vint(elements.length), ...elements])
}

// Mirrors the official Forge 1.20.1 status encoding. In particular, a byte
// can leave >15 bits buffered at EOF; the exact Forge tail masking is tested.
function packStatus (raw) {
  const chars = [raw.length & 0x7fff, (raw.length >>> 15) & 0x7fff]
  let pending = 0
  let bits = 0
  for (const byte of raw) {
    if (bits >= 15) {
      chars.push(pending & 0x7fff)
      pending >>>= 15
      bits -= 15
    }
    pending |= byte << bits
    bits += 8
  }
  if (bits > 0) chars.push(pending & 0x7fff)
  return String.fromCharCode(...chars)
}

function compactStatus ({ channels = [], mods = [], truncated = false } = {}) {
  const num = Buffer.alloc(2)
  num.writeUInt16BE(mods.length)
  const supportedMods = new Set(mods.map(mod => mod.id))
  const channel = (name, version, required) => Buffer.concat([str(name), str(version), Buffer.from([+required])])
  const modRecords = mods.map(({ id, marker }) => {
    const entries = channels.filter(({ res }) => res.startsWith(id + ':'))
    const omit = marker === undefined
    return Buffer.concat([
      vint(entries.length * 2 + +omit),
      str(id),
      ...(omit ? [] : [str(marker)]),
      ...entries.map(({ res, version, required }) => channel(res.slice(id.length + 1), version, required))
    ])
  })
  const otherRecords = channels.filter(({ res }) => !supportedMods.has(res.split(':')[0]))
    .map(({ res, version, required }) => channel(res, version, required))
  return packStatus(Buffer.concat([Buffer.from([+truncated]), num, ...modRecords, array(otherRecords)]))
}

function loginModList ({ mods = [], channels = [], registries = [], datapacks = [] } = {}) {
  const payload = Buffer.concat([
    vint(1),
    array(mods.map(str)),
    array(channels.map(({ res, version }) => Buffer.concat([str(res), str(version)]))),
    array(registries.map(str)),
    array(datapacks.map(str))
  ])
  return Buffer.concat([str('fml:handshake'), vint(payload.length), payload])
}

async function startForgeFixture ({ status = { fmlNetworkVersion: 3, channels: [], mods: [] }, loginRequest, disconnectOnReply = false } = {}) {
  const evidence = { pings: 0, handshakes: [], logins: [], pluginResponses: [], errors: [] }
  const server = mc.createServer({
    host: HOST,
    port: 0,
    version: '1.20.1',
    'online-mode': false,
    hideErrors: true,
    kickTimeout: 6_000,
    beforePing: response => {
      evidence.pings++
      return { ...response, forgeData: status }
    }
  })
  server.on('error', error => evidence.errors.push(error))
  // This fixture never accepts a Forge client into PLAY: it tests the protocol's
  // status/login boundary and whether a client reflects an unimplemented ad.
  server.on('connection', client => {
    client.once('set_protocol', ({ serverHost, serverPort, nextState }) => {
      evidence.handshakes.push({ serverHost, serverPort, nextState })
    })
    const builtin = client.listeners('login_start').find(listener => listener.name === 'onLogin')
    if (!builtin) {
      client.end('fixture_login_not_installed')
      evidence.errors.push(new Error('minecraft-protocol fixture login plugin changed'))
      return
    }
    client.removeListener('login_start', builtin)
    client.on('login_plugin_response', packet => {
      evidence.pluginResponses.push(packet)
      if (disconnectOnReply) client.end('fixture_complete_after_login_reply')
    })
    client.once('login_start', packet => {
      evidence.logins.push(packet.username)
      if (loginRequest) client.write('login_plugin_request', {
        messageId: REQUEST_ID, channel: 'fml:loginwrapper', data: loginRequest
      })
    })
  })
  await once(server, 'listening')
  return {
    host: HOST,
    port: server.socketServer.address().port,
    evidence,
    close: () => new Promise(resolve => {
      // Fixtures do not exercise graceful server shutdown. Re-ending a
      // successful STATUS connection here can leave the pinned protocol
      // library's first 30-second close timer referenced.
      for (const client of Object.values(server.clients)) {
        clearTimeout(client.closeTimer)
        client.socket.destroy()
      }
      server.socketServer.close(resolve)
    })
  }
}

module.exports = { UNKNOWN, compactStatus, loginModList, startForgeFixture }
