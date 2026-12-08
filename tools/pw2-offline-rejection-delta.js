'use strict'

// Summarize native Forge refusals during two failed, same-boot stock-lab
// attempts. This deliberately cannot serve as evidence of world entry.
const { RESOURCE } = require('../client/codecs')
const STOCK_STATUS = 'ee7923291513f86647f92fbb2cfcc8114c2a1a2e5a8f7d03a32caea459c98f10'
const REQUIRED = 93
const MAX_LOG = 12 * 1024 * 1024

function exactNames (values) {
  if (!Array.isArray(values) || values.length === 0 || values.length > REQUIRED ||
      values.some(v => typeof v !== 'string' || v.length > 256 || !RESOURCE.test(v))) {
    throw new Error('Invalid Forge rejection names')
  }
  const names = new Set(values)
  if (names.size !== values.length) throw new Error('Duplicate Forge rejection name')
  return names
}

function readPw2OfflineRejectionPair (consoleText, result) {
  if (typeof consoleText !== 'string' || Buffer.byteLength(consoleText) > MAX_LOG ||
      !/^\[[^\r\n]+\]: Stopping server[ \t]*\r?$/m.test(consoleText) ||
      /^.*PW2OfflineLab.*(?:joined the game|logged in with entity id).*$/m.test(consoleText)) {
    throw new Error('Expected a clean, refused stock loopback run')
  }
  const sets = [...consoleText.matchAll(/^\[[^\r\n]+\]: Channels \[([^\]\r\n]+)\] rejected their client side version number[ \t]*\r?$/gm)]
    .map(([, names]) => exactNames(names.split(',').map(s => s.trim())))
  if (result?.mode !== 'offline-loopback' || result.joinVerified !== false ||
      result.diagnosticSpawnVerified !== false || result.diagnosticReconnectVerified !== false ||
      sets.length !== 2) throw new Error('Expected two refused same-boot attempts')
  const attempts = [result.referenceDiagnostic, result.diagnostic]
  for (const [i, row] of attempts.entries()) {
    if (row?.diagnosticJoin !== true || row.statusSha256 !== STOCK_STATUS || row.required !== REQUIRED ||
        row.clientConstructed !== true || row.missing !== sets[i].size || row.joined !== false ||
        row.spawned !== false || row.keepalives !== 0 || row.sessionVerified !== false) {
      throw new Error('Forge refusals disagree with exact-stock diagnostic evidence')
    }
  }
  return Object.freeze({
    reference: Object.freeze([...sets[0]].sort()),
    candidate: Object.freeze([...sets[1]].sort())
  })
}

function verifyPw2OfflineRejectionDelta (consoleText, result, expectedRemoved) {
  const expected = Array.isArray(expectedRemoved) && expectedRemoved.length === 0
    ? new Set()
    : exactNames(expectedRemoved)
  const pair = readPw2OfflineRejectionPair(consoleText, result)
  const referenceSet = new Set(pair.reference)
  const candidateSet = new Set(pair.candidate)
  const removed = [...referenceSet].filter(name => !candidateSet.has(name)).sort()
  const added = [...candidateSet].filter(name => !referenceSet.has(name)).sort()
  if (added.length || removed.length !== expected.size || removed.some(n => !expected.has(n))) {
    throw new Error('Native rejection difference does not match the requested comparison')
  }
  return { reference: referenceSet.size, candidate: candidateSet.size, removed, added }
}

module.exports = { readPw2OfflineRejectionPair, verifyPw2OfflineRejectionDelta }
