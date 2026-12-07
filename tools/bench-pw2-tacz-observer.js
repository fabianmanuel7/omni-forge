#!/usr/bin/env node
'use strict'

// Local decoder microbenchmark. Both reusable input frames are allocated
// before the baseline. Counts describe logical bytes inspected, not I/O or
// inflated data, and process deltas are not EC2 or integration measurements.
const assert = require('node:assert/strict')
const { performance } = require('node:perf_hooks')
const { integer } = require('../client/codecs')
const { CHANNEL, VERSION, PART_BYTES, createPw2TaCzStartupTransferObserver } = require('../client/addons/pw2-tacz-startup')

if (typeof global.gc !== 'function') {
  process.stderr.write('Usage: node --expose-gc tools/bench-pw2-tacz-observer.js\n')
  process.exitCode = 1
} else {
  const compressed = PART_BYTES + 5
  const frame = (index, size) => Buffer.concat([
    Buffer.of(23), Buffer.alloc(16, 1), integer(index), integer(compressed),
    integer(compressed), integer(size), Buffer.alloc(size)
  ])
  const head = frame(0, PART_BYTES)
  const tail = frame(1, 5)
  const transfer = createPw2TaCzStartupTransferObserver()
  const cycle = () => {
    assert.equal(transfer.observe(CHANNEL, VERSION, 'PLAY_TO_CLIENT', head).allPartsObserved, false)
    assert.equal(transfer.observe(CHANNEL, VERSION, 'PLAY_TO_CLIENT', tail).allPartsObserved, true)
  }
  for (let i = 0; i < 10000; i++) cycle()
  global.gc()
  const baseline = process.memoryUsage()
  const start = performance.now()
  const transfers = 30000
  for (let i = 0; i < transfers; i++) cycle()
  const elapsedMs = performance.now() - start
  global.gc()
  const end = process.memoryUsage()
  console.log(JSON.stringify({
    scope: 'synthetic detached metadata observer, reusable frames, no decompression or sockets',
    transfers, frames: transfers * 2, logicalBodyBytes: transfers * compressed,
    elapsedMs: Math.round(elapsedMs),
    heapUsedDelta: end.heapUsed - baseline.heapUsed,
    externalDelta: end.external - baseline.external,
    rssDelta: end.rss - baseline.rss
  }, null, 2))
}
