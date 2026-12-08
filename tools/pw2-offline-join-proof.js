'use strict'

// Post-run verifier only: no connection, capabilities, or gate changes.
// Supply the client JSON and server log from the *same* completed harness
// run. Not a signature or protection from someone modifying lab artifacts.
const stock = require('../evidence/prehistoric-world-2-9.3.0.json')
const USER = 'PW2OfflineLab'
const REQUIRED = stock.inventory.channels.filter(([, , acceptsAbsence]) => acceptsAbsence === false).length
const EXPECTED = ['join_game', 'spawned', 'keepalive_received', 'session_verified']
const MAX_LOG = 12 * 1024 * 1024

function validInt (n, lower, upper) {
  return Number.isInteger(n) && n >= lower && n <= upper
}

function verifyAttempt (row, expectDiagnostic) {
  const end = row?.completion
  if (row?.diagnosticJoin !== expectDiagnostic || row.statusSha256 !== stock.statusSha256 ||
      row.required !== REQUIRED || row.missing !== 0 || row.clientConstructed !== true ||
      row.socketOpens !== 2 || row.forgeModListProcessed !== true || row.failure !== undefined ||
      row.joined !== true || row.spawned !== true || row.sessionVerified !== true ||
      !validInt(row.joinEntityId, -0x80000000, 0x7fffffff) ||
      !validInt(row.firstTeleportId, 0, 0x7fffffff) ||
      !validInt(row.loginPeerPort, 1024, 65535) ||
      !Array.isArray(row.playMilestones) || row.playMilestones.length !== EXPECTED.length ||
      EXPECTED.some((event, i) => row.playMilestones[i] !== event) ||
      !Number.isSafeInteger(row.keepalives) || row.keepalives < 1 ||
      end?.player !== USER || end.forge !== true || end.forcedTcpClose !== false ||
      !Number.isSafeInteger(end.teleports) || end.teleports < 1 ||
      !Number.isSafeInteger(end.keepalives) || end.keepalives < row.keepalives ||
      !Number.isSafeInteger(end.elapsedMs) || end.elapsedMs < 34500 ||
      !Number.isSafeInteger(end.maxRssKiB) || end.maxRssKiB <= 0) {
    throw new Error('Expected complete stock client receipt on each connection')
  }
  return { teleports: end.teleports, keepalives: end.keepalives, elapsedMs: end.elapsedMs }
}

function verifyPw2OfflineJoin (consoleText, result) {
  if (result?.mode !== 'offline-loopback' || typeof consoleText !== 'string' || Buffer.byteLength(consoleText) > MAX_LOG) {
    throw new Error('Expected an exact-stock offline loopback run')
  }
  const diagnostic = result.joinVerified === false && result.diagnosticSpawnVerified === true &&
    result.diagnosticReconnectVerified === true
  if (result.joinVerified !== true && !diagnostic) throw new Error('No two successful client connections')
  const rows = diagnostic ? [result.diagnostic, result.diagnosticRepeat] : [result.normal, result.repeat]
  if (rows[0] === rows[1]) throw new Error('Expected two distinct client connection records')
  const sessions = rows.map(row => verifyAttempt(row, diagnostic))

  const events = []
  const nativeLogins = []
  let port
  for (const line of consoleText.split(/\r?\n/)) {
    const match = /^\[[^\r\n]+\]: (.*)$/.exec(line)
    if (!match) continue
    const message = match[1]
    const bind = /^Starting Minecraft server on 127\.0\.0\.1:([0-9]{4,5})$/.exec(message)
    if (bind) {
      if (port || Number(bind[1]) < 1024 || Number(bind[1]) > 65535) throw new Error('Expected one valid loopback server boot')
      port = Number(bind[1])
      events.push('bind')
    } else if (message.startsWith(USER + '[/127.0.0.1:')) {
      const login = /^PW2OfflineLab\[\/127\.0\.0\.1:([0-9]{4,5})\] logged in with entity id (-?[0-9]{1,10}) at /.exec(message)
      if (login) {
        events.push('login')
        nativeLogins.push({ port: Number(login[1]), entityId: Number(login[2]) })
      }
    } else if (message === USER + ' joined the game') {
      events.push('join')
    } else if (message.startsWith(USER + ' lost connection: ')) {
      events.push('leave')
    } else if (message === 'Stopping server') {
      events.push('stop')
    }
  }
  const exact = ['bind', 'login', 'join', 'leave', 'login', 'join', 'leave', 'stop']
  if (JSON.stringify(events) !== JSON.stringify(exact)) throw new Error('Expected two independent native joins followed by clean shutdown')
  if (rows.some((row, i) => nativeLogins[i].port !== row.loginPeerPort || nativeLogins[i].entityId !== row.joinEntityId)) {
    throw new Error('Client connection and native login witnesses do not match')
  }
  return {
    mode: 'offline-loopback',
    diagnosticOnly: diagnostic,
    statusSha256: stock.statusSha256,
    nativeJoins: 2,
    reconnectVerified: true,
    sessions,
    // One Node process contains both attempts; this is not a per-session or
    // an EC2 measurement, and includes the stock preflight.
    processPeakRssKiB: Math.max(...rows.map(row => row.completion.maxRssKiB))
  }
}

// Successful claims must publish the corroborated proof separately. A
// refused diagnostic is still a normal, inspectable harness result.
if (require.main === module) {
  const { readFileSync } = require('node:fs')
  try {
    const [, , clientFile, consoleFile, ...rest] = process.argv
    if (!clientFile || !consoleFile || rest.length) throw new Error('Expected client JSON and native server log paths')
    const result = JSON.parse(readFileSync(clientFile, 'utf8'))
    if (result.joinVerified === true || result.diagnosticReconnectVerified === true) {
      console.log(JSON.stringify(verifyPw2OfflineJoin(readFileSync(consoleFile, 'utf8'), result), null, 2))
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { verifyPw2OfflineJoin }
