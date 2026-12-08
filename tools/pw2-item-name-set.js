#!/usr/bin/env node
'use strict'

const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { RESOURCE } = require('../client/codecs')

const count = 17064
const limit = 2 * 1024 * 1024

function summarizeNativeItemNames (bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > limit || bytes.some(byte => byte > 0x7f)) {
    throw new Error('Expected a bounded ASCII item authority table')
  }
  const rows = bytes.toString('latin1').split('\n')
  if (rows.length !== count + 2 || rows.shift() !== 'name\tid' || rows.pop() !== '') {
    throw new Error('Expected the original 17,064-row PW2 item authority table')
  }
  const names = new Map()
  const usedIds = new Set()
  for (const line of rows) {
    const f = line.split('\t')
    if (f.length !== 2 || f[0].length > 256 || !RESOURCE.test(f[0]) || /\s/.test(f[0]) ||
        !/^(0|[1-9][0-9]{0,9})$/.test(f[1])) throw new Error('Invalid PW2 item authority row')
    const id = Number(f[1])
    if (id > 0x7ffffffe || usedIds.has(id) || names.has(f[0])) throw new Error('Invalid or repeated PW2 item ID/name')
    names.set(f[0], id)
    usedIds.add(id)
  }
  if (names.get('minecraft:air') !== 0 || !names.has('farmersdelight:bamboo_basket') ||
      names.has('farmersdelight:basket') || !names.has('minecraft:shulker_shell')) {
    throw new Error('Expected original PW2 canonical item names')
  }
  const namesSha256 = createHash('sha256').update([...names.keys()].sort().join('\n') + '\n', 'ascii').digest('hex')
  return { count, namesSha256 }
}

function readAuthority (file) {
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK)
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size > limit) throw new Error('Expected a bounded item authority file')
    const bytes = Buffer.alloc(stat.size + 1)
    let total = 0
    while (total < bytes.length) {
      const n = fs.readSync(fd, bytes, total, bytes.length - total, null)
      if (!n) break
      total += n
    }
    if (total !== stat.size) throw new Error('Item authority file changed during read')
    return bytes.subarray(0, total)
  } finally { fs.closeSync(fd) }
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node tools/pw2-item-name-set.js ITEM_AUTHORITY_TSV')
    console.log(JSON.stringify(summarizeNativeItemNames(readAuthority(process.argv[2])), null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
module.exports = { summarizeNativeItemNames }
