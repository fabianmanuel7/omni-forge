#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { TextDecoder } = require('node:util')
const { Reader } = require('../client/codecs')
const { readSnapshot } = require('../client/fml3')

const REGISTRY = 'minecraft:command_argument_type'
const HEADER = 'name\tid\tserializerClass\targumentClasses\tevidence\tfile'
const TYPE = /^[a-z0-9_.-]{1,64}:[a-z0-9_./-]{1,128}$/
const JAVA = /^[\w$]+(?:\.[\w$]+)+$/
const SINGLETON = 'net.minecraft.commands.synchronization.SingletonArgumentInfo'
const EVIDENCE = new Set(['metadata-only', 'singleton-unavailable', 'singleton-native-tree'])
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

function readBounded (file, limit) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const info = fs.fstatSync(fd)
    if (!info.isFile() || info.size < 1 || info.size > limit) throw new Error('Invalid native evidence file size')
    const bytes = Buffer.allocUnsafe(info.size + 1)
    let at = 0; let got
    while (at < bytes.length && (got = fs.readSync(fd, bytes, at, bytes.length - at, null))) at += got
    if (at !== info.size) throw new Error('Native evidence changed during read')
    return bytes.subarray(0, at)
  } finally {
    fs.closeSync(fd)
  }
}

function parseCatalog (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 65536) throw new Error('Invalid native command catalog size')
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  if (!text.startsWith(HEADER + '\n') || !text.endsWith('\n')) throw new Error('Invalid command catalog header')
  const rows = text.slice(HEADER.length + 1, -1).split('\n')
  if (rows.length !== 85) throw new Error('Expected 85 native command catalog rows')
  const names = new Set()
  const ids = new Set()
  return rows.map(row => {
    const [name, rawId, serializer, rawClasses, evidence, file, extra] = row.split('\t')
    if (extra !== undefined || !TYPE.test(name) || !/^(?:0|[1-9][0-9]{0,5})$/.test(rawId) ||
        !JAVA.test(serializer) || serializer.length > 256 || !EVIDENCE.has(evidence)) throw new Error('Invalid native command catalog row')
    const id = Number(rawId)
    const argumentClasses = rawClasses === '-' ? [] : rawClasses?.split(',')
    if (!argumentClasses || argumentClasses.length > 16 || argumentClasses.some(x => !JAVA.test(x) || x.length > 256) ||
        new Set(argumentClasses).size !== argumentClasses.length || ids.has(id) || names.has(name) ||
        (serializer === SINGLETON) !== (evidence !== 'metadata-only') ||
        file !== (evidence === 'singleton-native-tree' ? 'command-singleton-' + id + '.bin' : '-')) {
      throw new Error('Inconsistent native command catalog row')
    }
    names.add(name)
    ids.add(id)
    return { name, id, serializer, argumentClasses, evidence, file: file === '-' ? null : file }
  })
}

function compareSnapshot (records, snapshot) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== records.length ||
      snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length ||
      records.some(record => snapshot.entries.get(record.name) !== record.id)) {
    throw new Error('Built-in catalog and same-boot Forge command snapshot disagree')
  }
}

function report (dir) {
  const bytes = readBounded(path.join(dir, 'command-argument-catalog.tsv'), 65536)
  const rows = parseCatalog(bytes)
  let snapshot
  let snapshotRaw
  for (let i = 1; i <= 28; i++) {
    const raw = readBounded(path.join(dir, 'forge-registry-' + i + '.bin'), 1048576)
    const r = new Reader(raw)
    if (r.count(255) !== 3) throw new Error('Expected exact Forge registry frame')
    if (r.resource() !== REGISTRY) continue
    if (snapshot || !r.bool()) throw new Error('Missing or duplicate native command snapshot body')
    snapshot = readSnapshot(r)
    snapshotRaw = raw
  }
  compareSnapshot(rows, snapshot)
  const uncovered = rows.filter(row => row.evidence !== 'singleton-native-tree')
  const trees = rows.filter(row => row.file).map(({ name, id, file }) => {
    const raw = readBounded(path.join(dir, file), 2048)
    return { name, id, file, bytes: raw.length, sha256: digest(raw) }
  })
  const mixed = ['command-arguments-puffish.bin', 'command-arguments-puffish.tsv'].map(file => {
    const raw = readBounded(path.join(dir, file), 2048)
    return { file, bytes: raw.length, sha256: digest(raw) }
  })
  return {
    scope: 'Stock native command serialization and same-boot Forge IDs. No command execution, authentication, or runtime profile.',
    registered: rows.length,
    catalogSha256: digest(bytes),
    forgeSnapshotSha256: digest(snapshotRaw),
    matchedSameBootNameAndId: true,
    nativeSingletonTrees: trees.length,
    singletonFactoriesUnavailable: rows.filter(x => x.evidence === 'singleton-unavailable').map(x => x.name),
    missingArgumentClassBinding: rows.filter(x => !x.argumentClasses.length).map(x => x.name),
    otherEvidenceKinds: Object.fromEntries(uncovered.map(row => [row.name, row.evidence])),
    trees,
    mixed
  }
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node tools/pw2-command-catalog.js NATIVE_FRAMES_DIR')
    process.stdout.write(JSON.stringify(report(process.argv[2]), null, 2) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}

module.exports = { parseCatalog, compareSnapshot, report }
