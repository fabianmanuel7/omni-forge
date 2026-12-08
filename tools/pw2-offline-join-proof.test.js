'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { verifyPw2OfflineJoin } = require('./pw2-offline-join-proof')
const { statusSha256 } = require('../evidence/prehistoric-world-2-9.3.0.json')

const bind = 'Starting Minecraft server on 127.0.0.1:25765'
const player = 'PW2OfflineLab'
const join = player + ' joined the game'
const leave = player + ' lost connection: Disconnected'
const login = (port, id = 21) => player + '[/127.0.0.1:' + port + '] logged in with entity id ' + id + ' at (1, 2, 3)'
const stop = 'Stopping server'
const lines = [bind, login(33850), join, leave, login(33851, 22), join, leave, stop]
const logged = xs => xs.map((s, i) => '[00:00:0' + i + '] [Server thread/INFO]: ' + s).join('\n')
function client (diagnosticJoin = true, loginPeerPort = 33850, joinEntityId = 21) {
  return {
    diagnosticJoin, statusSha256, required: 93, missing: 0, clientConstructed: true, socketOpens: 2,
    forgeModListProcessed: true, joined: true, spawned: true, keepalives: 2, sessionVerified: true,
    joinEntityId, firstTeleportId: 7, loginPeerPort,
    playMilestones: ['join_game', 'spawned', 'keepalive_received', 'session_verified'],
    completion: { player, forge: true, forcedTcpClose: false, teleports: 1, keepalives: 3, elapsedMs: 35050, maxRssKiB: 118200 }
  }
}
function diagnostic () {
  return {
    mode: 'offline-loopback', joinVerified: false,
    diagnosticSpawnVerified: true, diagnosticReconnectVerified: true,
    diagnostic: client(), diagnosticRepeat: client(true, 33851, 22)
  }
}

test('two separate client receipts and native lab joins produce only an offline-lab result', () => {
  const data = diagnostic()
  data.diagnosticRepeat.completion.maxRssKiB += 300
  assert.deepEqual(verifyPw2OfflineJoin(logged(lines), data), {
    mode: 'offline-loopback', diagnosticOnly: true, statusSha256, nativeJoins: 2,
    reconnectVerified: true, processPeakRssKiB: 118500,
    sessions: [0, 1].map(() => ({ teleports: 1, keepalives: 3, elapsedMs: 35050 }))
  })
  assert.equal(verifyPw2OfflineJoin(logged(lines), {
    mode: 'offline-loopback', joinVerified: true, normal: client(false), repeat: client(false, 33851, 22)
  }).diagnosticOnly, false)
})

test('an incomplete, rejected or borrowed client receipt cannot count as a reconnect', () => {
  for (const opts of [
    a => { delete a.diagnosticRepeat },
    a => { a.diagnosticRepeat = a.diagnostic },
    a => { a.diagnostic.missing = 1 },
    a => { a.diagnostic.playMilestones.reverse() },
    a => { a.diagnosticRepeat.statusSha256 = '0'.repeat(64) },
    a => { a.diagnosticRepeat.socketOpens = 1 },
    a => { a.diagnosticRepeat.firstTeleportId = -1 },
    a => { a.diagnosticRepeat.loginPeerPort = 32768 },
    a => { a.diagnosticRepeat.joinEntityId = 21 },
    a => { a.diagnosticRepeat.completion.forcedTcpClose = true },
    a => { a.diagnosticRepeat.completion.teleports = 0 },
    a => { a.diagnosticRepeat.keepalives = 0 },
    a => { a.diagnosticRepeat.completion.elapsedMs = 34499 },
    a => { a.diagnosticRepeat.failure = { code: 'CLIENT_ERROR' } },
    a => { a.diagnosticRepeat.completion.player = 'SomebodyElse' }
  ]) {
    const data = diagnostic()
    opts(data)
    assert.throws(() => verifyPw2OfflineJoin(logged(lines), data), /connection/)
  }
})

test('native event ordering rejects partial, foreign or duplicated lab runs', () => {
  for (const log of [
    [bind, login(33850), join, leave, stop],
    [bind, login(33850), join, login(33851), join, leave, leave, stop],
    [...lines.slice(0, 6), stop],
    [bind.replace('127.0.0.1', '0.0.0.0'), ...lines.slice(1)],
    [bind, bind, ...lines.slice(1)],
    lines.map(s => s.replace(player, 'SomebodyElse'))
  ]) assert.throws(() => verifyPw2OfflineJoin(logged(log), diagnostic()), /native joins|loopback server boot/)
})
