'use strict'

// Additional PW2 9.3.0 stock documents in the opt-in loopback client. Unlike
// a raw file checksum this commitment survives comments/key reordering, but
// no unknown key, changed scalar, or reordered list can slip into the view.
const { createHash } = require('node:crypto')
const TOML = require('@iarna/toml')
const { configs } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const hashes = require('../../evidence/fixtures/pw2-stock-config-digests.json')
const expected = new Map(configs.map(({ name }) => [name, hashes[name]]))
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function readStockDocument (name, data) {
  if (!expected.has(name) || !Buffer.isBuffer(data) || !data.length || data.length > 65536) throw new Error('Invalid stock document')
  let count = 0
  function canonical (node, depth) {
    if (++count > 8192 || depth > 32) throw new Error('Excessive TOML nesting')
    if (typeof node === 'string' || typeof node === 'boolean' || Number.isFinite(node)) return node
    if (Array.isArray(node)) return Object.freeze(node.map(value => canonical(value, depth + 1)))
    if (node && (Object.getPrototypeOf(node) === Object.prototype || Object.getPrototypeOf(node) === null)) {
      const view = Object.create(null)
      for (const key of Object.keys(node).sort()) {
        if (key.length > 1024 || ['__proto__','constructor','prototype'].includes(key)) throw new Error('Unexpected table key')
        view[key] = canonical(node[key], depth + 1)
      }
      return Object.freeze(view)
    }
    throw new Error('Unsupported scalar')
  }
  try {
    const text = decoder.decode(data)
    if (text.startsWith('\uFEFF') || text.includes('\x00')) throw new Error('Unexpected text')
    const view = canonical(TOML.parse(text), 0)
    const hash = createHash('sha256').update(JSON.stringify(view)).digest('hex')
    if (expected.get(name) !== hash) throw new Error('Unexpected stock values')
    return view
  } catch { throw new Error('Invalid or modified PW2 stock document: ' + name) }
}

module.exports = { readStockDocument }
