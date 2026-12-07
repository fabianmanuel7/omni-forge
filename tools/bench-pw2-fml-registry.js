#!/usr/bin/env node
'use strict'

// No sockets, account, pack files, or Forge server. A/B the two parser
// implementations on reproducible inputs sized from the PW2 fixture.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { performance } = require('node:perf_hooks')
const { Reader, integer, list, str } = require('../client/codecs')

const REPEATS = 9
const PASSES = 80
const RECIPES = [['block', 14696], ['item', 17064]]
const concat = (...parts) => Buffer.concat(parts)

function baseline (r) {
  function unique (rows) {
    const map = new Map(rows)
    if (map.size !== rows.length) throw new Error('Duplicate map key')
    return map
  }
  const entries = unique(r.list(p => [p.resource(), p.count(0x7fffffff)], 50000))
  if (new Set(entries.values()).size !== entries.size) throw new Error('Repeated registry numeric ID')
  const aliases = unique(r.list(p => [p.resource(), p.resource()], 50000))
  const overrides = unique(r.list(p => [p.resource(), p.string(256)], 50000))
  const blocked = r.list(p => p.count(0x7fffffff), 50000)
  r.finish()
  return { entries, aliases, overrides, blocked }
}

function fixture (kind, count) {
  const rows = Array.from({ length: count }, (_, i) =>
    concat(str('fixture' + (i % 91) + ':' + kind + '_record_' + i), integer(i)))
  return Buffer.concat([integer(count), ...rows,
    list([['fixture:old', 'fixture:new']], ([key, value]) => concat(str(key), str(value))),
    list(kind === 'item' ? [['fixture:item', 'otherfixture']] : [], ([key, value]) => concat(str(key), str(value))),
    integer(0)])
}

function child (mode, dir) {
  // Load the same module dependencies in both variants before measurements.
  const { readSnapshot } = require('../client/fml3')
  const parse = mode === 'baseline' ? baseline : readSnapshot
  const frames = RECIPES.map(([kind]) => fs.readFileSync(path.join(dir, kind + '.dat')))
  global.gc(); global.gc()
  let checksum = 0
  let sampledHeapBytes = 0
  const start = performance.now()
  const cpuStart = process.cpuUsage()
  for (let i = 0; i < PASSES; i++) {
    const { entries, aliases, overrides, blocked } = parse(new Reader(frames[i % frames.length]))
    checksum += entries.size + aliases.size + overrides.size + blocked.length
    if (i % 4 === 0) sampledHeapBytes = Math.max(sampledHeapBytes, process.memoryUsage().heapUsed)
  }
  const elapsedMs = performance.now() - start
  const cpu = process.cpuUsage(cpuStart)
  const peakRssKiB = process.resourceUsage().maxRSS
  global.gc(); global.gc()
  const retainedHeapBytes = process.memoryUsage().heapUsed
  return { checksum, elapsedMs, cpuMs: (cpu.user + cpu.system) / 1000,
    peakRssKiB, sampledHeapBytes, retainedHeapBytes }
}

function parent () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-fml-bench-'))
  try {
    for (const [kind, count] of RECIPES) fs.writeFileSync(path.join(dir, kind + '.dat'), fixture(kind, count))
    const raw = { baseline: [], compact: [] }
    for (let i = 0; i < REPEATS; i++) {
      for (const mode of Object.keys(raw).sort((a, b) => i % 2 ? b.localeCompare(a) : a.localeCompare(b))) {
        const out = execFileSync(process.execPath, ['--expose-gc', __filename, '--worker', mode, dir], { encoding: 'utf8' })
        raw[mode].push(JSON.parse(out))
      }
    }
    const medians = Object.fromEntries(Object.entries(raw).map(([mode, runs]) =>
      [mode, Object.fromEntries(Object.keys(runs[0]).map(key =>
        [key, runs.map(r => r[key]).sort((a, b) => a - b)[Math.floor(runs.length / 2)]]))]))
    if (new Set(Object.values(raw).flat().map(r => r.checksum)).size !== 1) throw new Error('Parser result differed')
    return { node: process.version, platform: process.platform, repeatsPerMode: REPEATS,
      alternatingPackets: Object.fromEntries(RECIPES), passesPerProcess: PASSES, medians, raw }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv[2] === '--worker') {
  const [, , , mode, dir] = process.argv
  if (!dir || !['baseline', 'compact'].includes(mode) || !global.gc) throw new Error('Invalid worker arguments')
  console.log(JSON.stringify(child(mode, dir)))
} else {
  console.log(JSON.stringify(parent(), null, 2))
}
