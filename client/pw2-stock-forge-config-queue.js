'use strict'

const { createHash } = require('node:crypto')
const TOML = require('@iarna/toml')
const { Reader } = require('./codecs')
const { parseForgeServerConfig } = require('./forge-config')
const { configs: stockConfigs } = require('../evidence/fixtures/pw2-stock-login-requirements.json')

const PW2_CONFIG_QUEUE_COUNT = 36
const PW2_CONFIG_QUEUE_FIRST = 32
const PW2_CONFIG_QUEUE_MAX_AUTHORITY = 16 * 1024
const PW2_CONFIG_QUEUE_MAX_SUMMARY = 256
const PW2_CONFIG_QUEUE_MAX_BODIES = 256 * 1024
const PW2_CONFIG_QUEUE_MAX_FRAME = 64 * 1024
const PW2_CONFIG_QUEUE_MAX_TOML = 64 * 1024
const FRAME_HEADER = 'queueIndex\tname\tbodyBytes\tconfigBytes\tbodySha256\tconfigSha256'
const SUMMARY_HEADER = 'frames\tbodyBytes\tconfigBytes\torderedRowsSha256'
const HEX = /^[0-9a-f]{64}$/
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const MAX_TOML_NODES = 8192
const MAX_TOML_DEPTH = 32
const MAX_TOML_KEY = 1024
// The independent census fixes the 36 expected names. The trusted original
// queue from this boot, not the historical census, fixes order and lengths.
const EXPECTED = new Set(stockConfigs.map(({ name }) => name))

function bounded (value, size, label) {
  if (!Buffer.isBuffer(value) || !value.length || value.length > size) {
    throw new Error('Missing or oversized PW2 Forge config ' + label)
  }
  return value
}

function table (value, size, header, count) {
  const lines = Buffer.prototype.toString.call(bounded(value, size, 'table'), 'latin1').split('\n')
  if (lines.pop() !== '' || lines.shift() !== header || lines.length !== count) {
    throw new Error('Invalid PW2 Forge config table header or row count')
  }
  return lines
}

function natural (wire, max, label) {
  const n = Number(wire)
  if (!/^[1-9][0-9]{0,5}$/.test(wire) || n > max) throw new Error('Invalid PW2 Forge config ' + label)
  return n
}

function sha256 (bytes) { return createHash('sha256').update(bytes).digest('hex') }

function frameBody (frame, name, originalSize) {
  const r = new Reader(frame)
  if (r.count(255) !== 4) throw new Error('Not a stock PW2 Forge config body')
  if (r.bytes(128).toString('latin1') !== name) throw new Error('Unexpected PW2 Forge config frame name/order')
  const payload = r.bytes(PW2_CONFIG_QUEUE_MAX_TOML)
  if (payload.length !== originalSize) throw new Error('Wrong PW2 Forge config TOML length')
  r.finish()
  return payload
}

function inspectShape (root) {
  let nodes = 0
  let tables = 0
  let arrays = 0
  let scalars = 0
  let maxDepth = 0
  const visit = (value, depth) => {
    if (++nodes > MAX_TOML_NODES || depth > MAX_TOML_DEPTH) throw new Error('Too complex')
    maxDepth = Math.max(maxDepth, depth)
    if (Array.isArray(value)) {
      arrays++
      for (const child of value) visit(child, depth + 1)
    } else if (value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
      tables++
      for (const key of Object.keys(value)) {
        if (key.length > MAX_TOML_KEY || key.includes('\0')) throw new Error('Invalid key')
        visit(value[key], depth + 1)
      }
    } else if (typeof value === 'boolean' || typeof value === 'bigint' || typeof value === 'string' ||
        (typeof value === 'number' && Number.isFinite(value))) {
      scalars++
    } else {
      throw new Error('Unsupported value')
    }
  }
  visit(root, 0)
  return Object.freeze({ tables, arrays, scalars, maxDepth })
}

function verifyToml (payload, name) {
  try {
    const text = UTF8.decode(payload)
    if (text.startsWith('\uFEFF') || text.includes('\0')) throw new Error('Invalid text')
    const tree = name === 'forge-server.toml' ? { server: parseForgeServerConfig(payload) } : TOML.parse(text)
    return inspectShape(tree)
  } catch {
    // Neither parser diagnostics nor materialized values leave this boundary.
    throw new Error('Invalid or unsupported stock PW2 TOML: ' + name)
  }
}

// Evidence from the original disposable writer: contiguous FML message
// bodies plus Java reader/writer manifests. Never apply raw TOML, configure
// a session, modify files or send acknowledgments. No bytes or values are
// retained in the result, and no partial result survives a failed row.
const verifiedQueues = new WeakSet()

function verifyPw2StockForgeConfigQueue (authority, summary, bodies) {
  const lines = table(authority, PW2_CONFIG_QUEUE_MAX_AUTHORITY, FRAME_HEADER, PW2_CONFIG_QUEUE_COUNT)
  const [summaryLine] = table(summary, PW2_CONFIG_QUEUE_MAX_SUMMARY, SUMMARY_HEADER, 1)
  bounded(bodies, PW2_CONFIG_QUEUE_MAX_BODIES, 'queue')
  if (EXPECTED.size !== PW2_CONFIG_QUEUE_COUNT) throw new Error('Invalid PW2 config census')
  const seen = new Set()
  let start = 0
  let totalToml = 0
  const receipts = lines.map((line, pos) => {
    const fields = line.split('\t')
    const [index, name, rawBodyLength, rawTomlLength, bodySha256, tomlSha256] = fields
    const queueIndex = PW2_CONFIG_QUEUE_FIRST + pos
    if (fields.length !== 6 || index !== String(queueIndex) || !EXPECTED.has(name) ||
        seen.has(name) || !HEX.test(bodySha256) || !HEX.test(tomlSha256)) {
      throw new Error('Unexpected or out-of-order PW2 Forge config manifest row')
    }
    seen.add(name)
    const bodyBytes = natural(rawBodyLength, PW2_CONFIG_QUEUE_MAX_FRAME, 'frame length')
    const configBytes = natural(rawTomlLength, PW2_CONFIG_QUEUE_MAX_TOML, 'TOML length')
    if (bodyBytes <= configBytes || start + bodyBytes > bodies.length) {
      throw new Error('Truncated or wrongly bounded PW2 Forge config queue')
    }
    const body = Buffer.prototype.subarray.call(bodies, start, start + bodyBytes)
    const toml = frameBody(body, name, configBytes)
    if (sha256(body) !== bodySha256 || sha256(toml) !== tomlSha256) {
      throw new Error('PW2 Forge config bytes differ from original: ' + name)
    }
    const shape = verifyToml(toml, name)
    start += bodyBytes
    totalToml += toml.length
    return Object.freeze({ queueIndex, name, bodyBytes, configBytes, bodySha256, configSha256: tomlSha256, shape })
  })
  if (start !== bodies.length) throw new Error('Unexpected PW2 Forge config queue trailing bytes')
  const orderedRowsSha256 = sha256(lines.join('\n') + '\n')
  if (summaryLine !== [PW2_CONFIG_QUEUE_COUNT, start, totalToml, orderedRowsSha256].join('\t')) {
    throw new Error('PW2 Forge config summary differs from original queue')
  }
  const verified = Object.freeze({ frames: PW2_CONFIG_QUEUE_COUNT, bodyBytes: start, configBytes: totalToml, orderedRowsSha256,
    receipts: Object.freeze(receipts), applied: false })
  verifiedQueues.add(verified)
  return verified
}

const isPw2StockForgeConfigQueue = value => verifiedQueues.has(value)

module.exports = { PW2_CONFIG_QUEUE_COUNT, PW2_CONFIG_QUEUE_FIRST, PW2_CONFIG_QUEUE_MAX_AUTHORITY,
  PW2_CONFIG_QUEUE_MAX_SUMMARY, PW2_CONFIG_QUEUE_MAX_BODIES, verifyPw2StockForgeConfigQueue, isPw2StockForgeConfigQueue }
