#!/usr/bin/env node
'use strict'

const fs = require('node:fs')
const { createHash } = require('node:crypto')
const { gzipSync } = require('node:zlib')
const { loadCompactStateAtlas, loadBinaryStateAtlas } = require('../client/addons/pack-block-states')

function encode (text) {
  loadCompactStateAtlas(text)
  const { count, runs } = JSON.parse(text)
  const names = runs.map(([, name]) => Buffer.from(name, 'utf8'))
  const bytes = Buffer.alloc(12 + names.reduce((sum, name) => sum + 6 + name.length, 0))
  bytes.write('OBA1', 0, 'ascii')
  bytes.writeUInt32LE(count, 4)
  bytes.writeUInt32LE(runs.length, 8)
  let current = 12
  for (let i = 0; i < runs.length; i++) {
    const name = names[i]
    if (name.length > 512) throw new Error('Oversized block name')
    bytes.writeUInt32LE(runs[i][0], current)
    bytes.writeUInt16LE(name.length, current + 4)
    name.copy(bytes, current + 6)
    current += 6 + name.length
  }
  loadBinaryStateAtlas(bytes)
  return bytes
}

if (require.main === module) {
  try {
    const [source, output] = process.argv.slice(2)
    if (process.argv.length !== 4) throw new Error('Usage: node tools/pw2-build-binary-atlas.js block-state-runs.json atlas.oba.gz')
    if (fs.statSync(source).size > 4 * 1024 * 1024) throw new Error('Oversized input')
    const text = fs.readFileSync(source, 'utf8')
    const bytes = encode(text)
    const gz = gzipSync(bytes, { level: 9 })
    fs.writeFileSync(output, gz, { flag: 'wx' })
    console.log(JSON.stringify({ jsonBytes: Buffer.byteLength(text), binaryBytes: bytes.length, gzipBytes: gz.length,
      sha256: createHash('sha256').update(gz).digest('hex') }))
  } catch (err) {
    process.exitCode = 1
    console.error(err.message)
  }
}

module.exports = { encode }
