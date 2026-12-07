#!/usr/bin/env node
'use strict'

// Isolated fresh processes; only block-name lookup, not a Forge session.
const { spawnSync } = require('node:child_process')
const { readFileSync } = require('node:fs')
const { gunzipSync } = require('node:zlib')
const { performance } = require('node:perf_hooks')
const { loadCompactStateAtlas, loadBinaryStateAtlas } = require('../client/addons/pack-block-states')
const LIMIT = 4 * 1024 * 1024
const ROUNDS = 9
const median = list => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]

function load (file, format) {
  const content = gunzipSync(readFileSync(file), { maxOutputLength: LIMIT })
  return format === 'json' ? loadCompactStateAtlas(content.toString('utf8')) : loadBinaryStateAtlas(content)
}

function worker (file, format) {
  global.gc()
  const before = process.memoryUsage()
  const t = performance.now()
  const atlas = load(file, format)
  const loadMs = performance.now() - t
  global.gc()
  const steady = process.memoryUsage()
  let checksum = 0
  const tLookup = performance.now()
  for (let i = 0; i < 200000; i++) {
    const id = ((i % 200 === 0 ? (i * 811) : (i % 96) + Math.floor(i / 200) * 1079) % atlas.size)
    const name = atlas.get(id).name
    checksum = (Math.imul(checksum, 31) + name.length + name.charCodeAt(name.length - 1)) >>> 0
  }
  console.log(JSON.stringify({
    checksum, states: atlas.size, loadMs, lookupMs: performance.now() - tLookup,
    rssDeltaKiB: (steady.rss - before.rss) / 1024,
    heapDeltaKiB: (steady.heapUsed - before.heapUsed) / 1024,
    arrayBufferDeltaKiB: (steady.arrayBuffers - before.arrayBuffers) / 1024,
    peakRssKiB: process.resourceUsage().maxRSS
  }))
}

function compare ([jsonPath, binaryPath]) {
  const args = { json: jsonPath, binary: binaryPath }
  const raw = { json: [], binary: [] }
  for (let i = 0; i < ROUNDS; i++) {
    const order = i % 2 === 0 ? ['json', 'binary'] : ['binary', 'json']
    for (const format of order) {
      const p = spawnSync(process.execPath, ['--expose-gc', __filename, '--worker', args[format], format],
        { encoding: 'utf8', timeout: 15000 })
      if (p.status !== 0) throw new Error(p.stderr || p.error || 'Worker failed')
      raw[format].push(JSON.parse(p.stdout))
    }
  }
  const rows = [...raw.json, ...raw.binary]
  if (rows.some(r => r.checksum !== rows[0].checksum || r.states !== rows[0].states)) throw new Error('Lookup replay differs')
  const oldAtlas = load(jsonPath, 'json')
  const newAtlas = load(binaryPath, 'binary')
  if (oldAtlas.size !== newAtlas.size) throw new Error('State count differs')
  for (let id = 0; id < oldAtlas.size; id++) {
    if (oldAtlas.get(id).name !== newAtlas.get(id).name) throw new Error('State mapping differs at ' + id)
  }
  const result = { roundsPerFormat: ROUNDS, identicalStateIds: oldAtlas.size, node: process.version, workload: '200000 name lookups; no sockets or login', raw }
  for (const format of ['json', 'binary']) {
    result[format] = Object.fromEntries(Object.keys(raw[format][0]).map(k => [k, median(raw[format].map(r => r[k]))]))
  }
  console.log(JSON.stringify(result, null, 2))
}

try {
  if (process.argv[2] === '--worker' && process.argv.length === 5 && global.gc) worker(...process.argv.slice(3))
  else if (process.argv.length === 4) compare(process.argv.slice(2))
  else throw new Error('Usage: node tools/bench-pw2-atlas.js atlas.json.gz atlas.oba.gz')
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
}
