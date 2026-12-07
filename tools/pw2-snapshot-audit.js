'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { Reader } = require('../client/codecs')
const { readSnapshot } = require('../client/fml3')
const { BASE_REGISTRIES, validateBaseRegistry } = require('../client/forge-stock')
const { parseRequirements } = require('./pw2-coverage')

function readBounded (file, max) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size < 1 || stat.size > max) throw new Error('Unexpected snapshot file size')
    const data = Buffer.allocUnsafe(stat.size + 1)
    let n = 0; let k
    while (n < data.length && (k = fs.readSync(fd, data, n, data.length - n, null)) !== 0) n += k
    if (n !== stat.size) throw new Error('Snapshot file changed during read')
    return data.subarray(0, n)
  } finally {
    fs.closeSync(fd)
  }
}

function inspect (bytes) {
  const r = new Reader(bytes)
  if (r.count(255) !== 3) throw new Error('Not a Forge registry frame')
  const name = r.resource()
  const snapshot = r.bool() ? readSnapshot(r) : null
  r.finish()
  const entries = snapshot?.entries.size ?? 0
  const aliases = snapshot?.aliases.size ?? 0
  const overrides = snapshot?.overrides.size ?? 0
  const blocked = snapshot?.blocked.length ?? 0
  let nonVanillaEntries = 0
  for (const key of snapshot?.entries.keys() ?? []) {
    if (!key.startsWith('minecraft:')) nonVanillaEntries++
  }

  // Exercise the current stock validator only if the runtime names it.
  // Deliberately do not invoke installs, produce ACKs or claim compatibility.
  let baseValidator = 'not-a-base-registry'
  if (BASE_REGISTRIES.has(name)) {
    try {
      validateBaseRegistry(name, snapshot)
      baseValidator = 'accepted'
    } catch (error) {
      if (aliases || overrides || blocked) baseValidator = 'rejects-remapping'
      else if (nonVanillaEntries) baseValidator = 'rejects-mod-entries'
      else throw error
    }
  }
  return { name, bytes: bytes.length, entries, aliases, overrides, blocked, nonVanillaEntries, baseValidator }
}

function audit (directory) {
  const manifest = parseRequirements(readBounded(path.join(directory, 'requirements.tsv'), 128 * 1024))
  if (manifest.registries.length !== 28) throw new Error('Expected all 28 registry frames')
  const expected = new Map(manifest.registries.map(row => [row.name, row]))
  const actual = []
  let total = 0
  for (let i = 1; i <= expected.size; i++) {
    const bytes = readBounded(path.join(directory, 'forge-registry-' + i + '.bin'), 1024 * 1024)
    if ((total += bytes.length) > 4 * 1024 * 1024) throw new Error('Aggregate snapshot size exceeds bound')
    actual.push(inspect(bytes))
  }
  if (new Set(actual.map(row => row.name)).size !== expected.size || actual.some(row => {
    const entry = expected.get(row.name)
    return !entry || entry.bytes !== row.bytes || entry.entries !== row.entries
  })) throw new Error('Snapshot frames do not match the laboratory manifest')
  return actual.sort((a, b) => a.name.localeCompare(b.name))
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node tools/pw2-snapshot-audit.js FRAMES_DIR')
    process.stdout.write(JSON.stringify(audit(process.argv[2]), null, 2) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}

module.exports = { inspect, audit }
