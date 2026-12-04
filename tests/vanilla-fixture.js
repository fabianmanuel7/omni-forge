'use strict'

const { once } = require('node:events')
const mc = require('minecraft-protocol')
const data = require('minecraft-data')('1.20.1')
const HOST = '127.0.0.1'
const VERSION = '1.20.1'

function longDecimal (value) {
  if (Array.isArray(value)) return String((BigInt(value[0]) << 32n) | BigInt(value[1] >>> 0))
  return String(value)
}

async function startVanillaFixture ({ sendPosition = true, disconnectAfterMs, beforePing } = {}) {
  const server = mc.createServer({
    host: HOST,
    port: 0,
    version: VERSION,
    motd: 'Local isolated Forge compatible-client fixture',
    'online-mode': false,
    keepAlive: false,
    kickTimeout: 4_000,
    beforePing
  })
  const sessions = []
  const errors = []
  server.on('error', err => errors.push(err))
  server.on('playerJoin', client => {
    const evidence = { username: client.username, teleportSent: 1200 + sessions.length, confirmed: [], keepalive: [], sentKeepalive: [], ended: false }
    sessions.push(evidence)
    client.on('error', err => errors.push(err))
    client.on('end', () => { evidence.ended = true })
    client.on('teleport_confirm', packet => evidence.confirmed.push(packet.teleportId))
    client.on('keep_alive', packet => evidence.keepalive.push(longDecimal(packet.keepAliveId)))
    const heartbeat = setInterval(() => {
      const id = (1_000_000n + BigInt(client.id) * 1_000n) + BigInt(evidence.sentKeepalive.length)
      evidence.sentKeepalive.push(String(id))
      client.write('keep_alive', { keepAliveId: id })
    }, 173)
    heartbeat.unref()
    client.once('end', () => clearInterval(heartbeat))
    client.write('login', {
      ...data.loginPacket,
      entityId: client.id,
      isHardcore: false,
      gameMode: 3,
      previousGameMode: -1,
      hashedSeed: [0, 0],
      maxPlayers: 4,
      viewDistance: 2,
      simulationDistance: 2,
      reducedDebugInfo: false,
      enableRespawnScreen: true,
      isDebug: false,
      isFlat: true
    })
    if (sendPosition) {
      client.write('position', {
        x: 0,
        y: 70,
        z: 0,
        yaw: 0,
        pitch: 0,
        flags: 0,
        teleportId: evidence.teleportSent
      })
    }
    if (disconnectAfterMs !== undefined) {
      const timer = setTimeout(() => client.end('fixture_disconnect'), disconnectAfterMs)
      timer.unref()
      client.once('end', () => clearTimeout(timer))
    }
  })
  await once(server, 'listening')
  return {
    host: HOST,
    port: server.socketServer.address().port,
    sessions,
    errors,
    close: () => new Promise(resolve => {
      server.socketServer.once('close', resolve)
      server.close()
    })
  }
}

module.exports = { startVanillaFixture }
