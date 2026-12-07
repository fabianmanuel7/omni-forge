'use strict'

const { createHash } = require('node:crypto')
const { readFileSync, statSync } = require('node:fs')
const { resolve } = require('node:path')
const { gunzipSync } = require('node:zlib')
const { loadBinaryStateAtlas } = require('./pack-block-states')

const GZIP_BYTES = 121866
const MAX_DECOMPRESSED = 1024 * 1024
const SHA256 = '8443c32034711abfac3baf5a44fd80f612cf00f0e614ba76049d633e261c48e4'
const STOCK_PATH = resolve(__dirname, '../../evidence/fixtures/pw2-block-name-atlas.oba.gz')

// Explicitly loaded by an auditor or future PW2 profile. Never used to infer
// variants/properties or to trust an incoming server registry snapshot.
function loadPw2BlockNameAtlas (file = STOCK_PATH) {
  const stat = statSync(file)
  if (!stat.isFile() || stat.size !== GZIP_BYTES) throw new Error('Wrong PW2 block-name atlas size')
  const input = readFileSync(file)
  if (input.length !== GZIP_BYTES || createHash('sha256').update(input).digest('hex') !== SHA256) {
    throw new Error('Wrong PW2 block-name atlas fingerprint')
  }
  return loadBinaryStateAtlas(gunzipSync(input, { maxOutputLength: MAX_DECOMPRESSED }))
}

module.exports = { loadPw2BlockNameAtlas }
