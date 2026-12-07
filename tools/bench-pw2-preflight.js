#!/usr/bin/env node
'use strict'

// Compare only session.js, with the same installed dependencies and fixtures
// on both sides. The test server is loopback-only and should see no logins.
const assert = require('node:assert/strict')
const { execFile, execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseArgs, promisify } = require('node:util')
const { compactStatus, startForgeFixture } = require('../tests/forge-fixture')
const { inventory } = require('../evidence/prehistoric-world-2-9.3.0.json')

const ROOT = path.resolve(__dirname, '..')
const ENTRY = path.join(ROOT, 'client/session.js')
const run = promisify(execFile)

const SAMPLE = `
  const Module = require('node:module')
  const { readFileSync } = require('node:fs')
  const { dirname } = require('node:path')
  const [filename, source, scenario, port] = process.argv.slice(1)
  const mod = new Module(filename)
  mod.filename = filename
  mod.paths = Module._nodeModulePaths(dirname(filename))
  mod._compile(readFileSync(source, 'utf8'), filename)
  const { runSession } = mod.exports
  const input = {username:'OmniBench', host:'127.0.0.1', localTest:true, timeout:2}
  const report = code => {
    const m = process.memoryUsage()
    const files = Object.keys(require.cache)
    console.log(JSON.stringify({code, peakRssKiB:process.resourceUsage().maxRSS,
      heapUsedBytes:m.heapUsed, externalBytes:m.external,
      fmlLoaded:files.includes(require.resolve(dirname(filename) + '/fml3'))}))
  }
  if (scenario === 'load') report('LOAD')
  else if (scenario === 'config') runSession({...input,port:0}).catch(err=>report(err.code))
  else if (scenario === 'wire') runSession({...input,port:Number(port)}).catch(err=>report(err.code))
`

function git (args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1024 * 1024 })
}

const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

function summary (rows) {
  const peaks = rows.map(row => row.peakRssKiB)
  return {
    peakRssMedianKiB: median(peaks),
    peakRssRangeKiB: [Math.min(...peaks), Math.max(...peaks)],
    heapUsedMedianBytes: median(rows.map(row => row.heapUsedBytes)),
    externalMedianBytes: median(rows.map(row => row.externalBytes)),
    fmlLoaded: rows.some(row => row.fmlLoaded)
  }
}

async function main () {
  const { values } = parseArgs({ options: { base: { type: 'string' }, runs: { type: 'string', default: '7' } } })
  if (process.platform !== 'linux') throw new Error('Run this benchmark on Linux (maxRSS is KiB).')
  if (!/^(?:HEAD|[0-9a-f]{7,40})$/.test(values.base ?? '')) {
    throw new Error('Usage: node tools/bench-pw2-preflight.js --base BASE_COMMIT_SHA [--runs 7]')
  }
  const runs = Number(values.runs)
  if (!/^(?:3|5|7|9|11|13|15)$/.test(values.runs)) throw new Error('--runs must be odd, from 3 to 15.')
  const baselineCommit = git(['rev-parse', '--verify', values.base + '^{commit}']).trim()
  const baselineBlob = git(['rev-parse', baselineCommit + ':client/session.js']).trim()
  const currentBlob = git(['hash-object', ENTRY]).trim()
  const currentHead = git(['rev-parse', '--verify', 'HEAD']).trim()
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'omni-bench-preflight-'))
  const previous = path.join(temp, 'before.js')
  let fixture
  try {
    fs.writeFileSync(previous, git(['show', baselineCommit + ':client/session.js']), { mode: 0o600 })
    const mods = inventory.mods.map(([id, marker]) => ({ id, marker: marker ?? undefined }))
    const channels = inventory.channels.map(([res, version, required]) => ({ res, version, required }))
    fixture = await startForgeFixture({ status: { fmlNetworkVersion: 3, d: compactStatus({ mods, channels }) } })
    const rows = {}
    for (const [scenario, code] of Object.entries({ load: 'LOAD', config: 'INVALID_LIMITS', wire: 'REQUIRED_CHANNEL_UNSUPPORTED' })) {
      const sides = { before: [], after: [] }
      for (let i = 0; i < runs; i++) {
        for (const side of i % 2 === 0 ? ['before', 'after'] : ['after', 'before']) {
          const source = side === 'before' ? previous : ENTRY
          const { stdout } = await run(process.execPath, ['-e', SAMPLE, ENTRY, source, scenario, String(fixture.port)], { timeout: 10_000 })
          const sample = JSON.parse(stdout)
          assert.equal(sample.code, code, 'Benchmark comparison changed session behavior')
          sides[side].push(sample)
        }
      }
      rows[scenario] = { before: summary(sides.before), after: summary(sides.after) }
    }
    assert.equal(fixture.evidence.pings, 2 * runs)
    assert.deepEqual(fixture.evidence.logins, [])
    assert.deepEqual(fixture.evidence.pluginResponses, [])
    assert.deepEqual(fixture.evidence.errors, [])
    console.log(JSON.stringify({
      kind: 'local STATUS replay, no login or active-session measurement',
      node: process.version,
      baselineCommit, baselineBlob, currentHead, currentBlob,
      runsPerSide: runs, alternatingOrder: true,
      fixture: { mods: inventory.mods.length, channels: inventory.channels.length, pings: fixture.evidence.pings, logins: 0 },
      rows
    }, null, 2))
  } finally {
    if (fixture) await fixture.close()
    fs.rmSync(temp, { recursive: true, force: true })
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1 })
