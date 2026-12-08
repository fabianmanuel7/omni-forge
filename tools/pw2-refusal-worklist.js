#!/usr/bin/env node
'use strict'

// Data aid, not a negotiation policy. Never treats missing registration,
// encoded packet count or unspecified direction as permission to announce.
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { buildReport } = require('./pw2-channel-inventory')
const { readPw2OfflineRejectionPair } = require('./pw2-offline-rejection-delta')
const pinned = require('../evidence/pw2-channel-inventory-recheck.json')

function buildRefusalWorklist (pair, channelBytes, packetBytes) {
  const report = buildReport(channelBytes, packetBytes)
  if (report.statusDifferences.length || report.statusSha256 !== pinned.statusSha256 ||
      report.nativeChannelsSha256 !== pinned.nativeChannelsSha256 ||
      report.nativePacketsSha256 !== pinned.nativePacketsSha256) {
    throw new Error('Expected the pinned exact-stock native registration tables')
  }
  const required = new Map(report.channels.map(row => [row.name, row]))
  let rejected
  for (const phase of ['reference', 'candidate']) {
    const names = pair?.[phase]
    if (!Array.isArray(names) || !names.length || names.length > required.size ||
        new Set(names).size !== names.length || names.some(name => !required.has(name))) {
      throw new Error('Refusals must be distinct required channels from the same stock STATUS')
    }
    if (phase === 'candidate') rejected = names
  }
  const rows = rejected.map(name => {
    const row = required.get(name)
    if (row.observation !== 'simple-channel') throw new Error('Candidate refusal missing original registration')
    return {
      name, version: row.version,
      messages: row.messages.length,
      explicitClientbound: row.messages.filter(m => m.direction.endsWith('_TO_CLIENT')).length,
      explicitServerbound: row.messages.filter(m => m.direction.endsWith('_TO_SERVER')).length,
      unspecified: row.messages.filter(m => m.direction === 'unspecified').length
    }
  }).sort((a, b) => a.messages - b.messages || (a.name < b.name ? -1 : 1))
  return {
    scope: 'Named native Forge refusals ranked by registered message count, not implementation complexity or permission to announce.',
    statusSha256: report.statusSha256,
    nativeChannelsSha256: report.nativeChannelsSha256,
    nativePacketsSha256: report.nativePacketsSha256,
    candidateRefusals: rows.length,
    zeroIndexed: rows.filter(r => r.messages === 0).length,
    oneIndexed: rows.filter(r => r.messages === 1).length,
    twoIndexed: rows.filter(r => r.messages === 2).length,
    indexedMessages: rows.reduce((n, r) => n + r.messages, 0),
    rows
  }
}

function readStockRegistration () {
  const dir = path.join(__dirname, '../evidence/fixtures')
  const channelBytes = readFileSync(path.join(dir, 'pw2-native-channels.tsv'))
  const parts = [0, 1, 2, 3].map(i => readFileSync(path.join(dir, 'pw2-native-packets-' + i + '.tsv')))
  return [channelBytes, Buffer.concat(parts)]
}

if (require.main === module) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: node tools/pw2-refusal-worklist.js STOCK_CONSOLE_LOG OFFLINE_ENTRY_JSON')
    const pair = readPw2OfflineRejectionPair(
      readFileSync(process.argv[2], 'utf8'), JSON.parse(readFileSync(process.argv[3], 'utf8'))
    )
    console.log(JSON.stringify(buildRefusalWorklist(pair, ...readStockRegistration()), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { buildRefusalWorklist, readStockRegistration }
