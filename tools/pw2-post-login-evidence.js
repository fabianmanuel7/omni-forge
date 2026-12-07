#!/usr/bin/env node
'use strict'

const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Reader } = require('../client/codecs')

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const stock = new Map([
  ['backpacked:backpack', ['backpacked.backpack.toml', 'cbfbabfb7f7cd59a553ebb4b40aef768dc13a65d96d60919aecc8236360ff05d']],
  ['refurbished_furniture:server', ['refurbished_furniture.server.toml', 'efdaadf971793469e24dde4124018966058b13720d7e397570c877fefe437c2c']],
  ['backpacked:server', ['backpacked.server.toml', '6c6652cb17c0319eb38a48e4362bda7a7f81ad45140407ddd8f2403433bbb447']],
  ['backpacked:augments', ['backpacked.augments.toml', 'ec666d5d094b6cb94ba803fa5ad6b6c9f61e6a2633af698ad27b54e7fde02b87']]
])

function readBounded (file, cap) {
  const flags = fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK
  const fd = fs.openSync(file, flags)
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size > cap) throw new Error('Unexpected fixture file size or type')
    const bytes = Buffer.allocUnsafe(stat.size + 1)
    let size = 0
    while (size < bytes.length) {
      const count = fs.readSync(fd, bytes, size, bytes.length - size, null)
      if (!count) break
      size += count
    }
    if (size !== stat.size) throw new Error('Fixture changed while reading')
    return bytes.subarray(0, size)
  } finally { fs.closeSync(fd) }
}

function inspectPostLogin (capture, source) {
  const configs = []
  const seen = new Set()
  const read = (file, cap) => readBounded(path.join(capture, file), cap)
  for (let i = 0; i < stock.size; i++) {
    const bytes = read('framework-' + i + '.bin', 32768)
    const r = new Reader(bytes)
    if (r.byte() !== 3) throw new Error('Expected Framework configuration')
    const nameBytes = r.bytes(64)
    const name = nameBytes.toString('latin1')
    if (!stock.has(name) || seen.has(name)) throw new Error('Unknown or duplicate stock configuration')
    seen.add(name)
    const body = r.bytes(32768)
    r.finish()
    const [file, bodySha256] = stock.get(name)
    const original = readBounded(path.join(source, file), 32768)
    if (hash(original) !== bodySha256 || !body.equals(original)) throw new Error('Framework writer bytes differ from stock')
    configs.push({ name, bytes: bytes.length, sha256: hash(bytes), bodyBytes: body.length, bodySha256 })
  }
  const catalog = read('backpacked.bin', 360)
  if (catalog.length !== 360 || catalog[0] !== 28) throw new Error('Unexpected Backpacked frame')
  const acks = read('ack.txt', 6).toString('ascii')
  if (acks !== '01\n1b\n') throw new Error('Unexpected Java ACK proof')
  return {
    pack: 'Prehistoric World 2 9.3.0', forge: '47.4.20',
    source: 'Stock server queue and ACK encoders, disposable Forge instance, zero logins.',
    framework: { ackHex: '01', configs },
    backpacked: { ackHex: '1b', hex: catalog.toString('hex'), sha256: hash(catalog) }
  }
}

if (require.main === module) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: node tools/pw2-post-login-evidence.js FRAME_DIR STOCK_CONFIG_DIR')
    process.stdout.write(JSON.stringify(inspectPostLogin(process.argv[2], process.argv[3]), null, 2) + '\n')
  } catch (err) {
    console.error(err.message)
    process.exitCode = 1
  }
}

module.exports = { inspectPostLogin }
