'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { Reader } = require('../client/codecs')
const { readSnapshot } = require('../client/fml3')

const targets = Object.freeze(['minecraft:block', 'minecraft:item', 'minecraft:fluid', 'forge:fluid_type'])
const lexical = (a, b) => a < b ? -1 : a > b ? 1 : 0
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const pairs = map => [...map].sort(([a], [b]) => lexical(a, b))
const encode = value => JSON.stringify(value)

function readBounded (file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size < 1 || stat.size > 1024 * 1024) throw new Error('Unexpected registry frame size')
    const bytes = Buffer.allocUnsafe(stat.size + 1)
    let n = 0; let k
    while (n < bytes.length && (k = fs.readSync(fd, bytes, n, bytes.length - n, null)) !== 0) n += k
    if (n !== stat.size) throw new Error('Snapshot changed during comparison')
    return bytes.subarray(0, n)
  } finally { fs.closeSync(fd) }
}

function snapshotBoot (directory) {
  const result = new Map()
  let total = 0
  for (let index = 1; index <= 28; index++) {
    const bytes = readBounded(path.join(directory, 'forge-registry-' + index + '.bin'))
    if ((total += bytes.length) > 4194304) throw new Error('Aggregate registry frames too large')
    const reader = new Reader(bytes)
    if (reader.count(255) !== 3) throw new Error('Unexpected registry frame type')
    const name = reader.resource()
    if (!targets.includes(name)) continue
    if (result.has(name) || !reader.bool()) throw new Error('Repeated or empty selected snapshot')
    const snapshot = readSnapshot(reader)
    result.set(name, { ...snapshot, bytes: bytes.length, rawSha256: sha(bytes) })
  }
  if (result.size !== targets.length) throw new Error('Selected snapshots missing')
  return result
}

function compare (a, b) {
  return targets.map(name => {
    const left = a.get(name); const right = b.get(name)
    const leftNames = [...left.entries.keys()].sort(lexical)
    const rightNames = [...right.entries.keys()].sort(lexical)
    const sameNames = encode(leftNames) === encode(rightNames)
    const aliases = pairs(left.aliases)
    const overrides = pairs(left.overrides)
    const blocked = [...left.blocked].sort((x, y) => x - y)
    const sameRemaps = encode([aliases, overrides, blocked]) ===
      encode([pairs(right.aliases), pairs(right.overrides), [...right.blocked].sort((x, y) => x - y)])
    let commonEntries = 0; let renumbered = 0
    for (const [key, id] of left.entries) {
      if (!right.entries.has(key)) continue
      commonEntries++
      if (right.entries.get(key) !== id) renumbered++
    }
    return {
      name, sameNames, commonEntries, renumbered, sameRemaps,
      ...(sameRemaps ? { aliases, overrides, blocked } : {}),
      captures: [left, right].map(({ entries, bytes, rawSha256 }) => ({ entries: entries.size, bytes, rawSha256 }))
    }
  })
}

if (require.main === module) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: node tools/pw2-compare-registry-boots.js BOOT_1_FRAMES BOOT_2_FRAMES')
    process.stdout.write(JSON.stringify(compare(snapshotBoot(process.argv[2]), snapshotBoot(process.argv[3])), null, 2) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}

module.exports = { compare, snapshotBoot, targets }
