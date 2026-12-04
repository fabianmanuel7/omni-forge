'use strict'
const TOML = require('@iarna/toml')
const UTF8 = new TextDecoder('utf-8', { fatal: true })
const PLAIN = obj => obj !== null && obj !== undefined && Object.getPrototypeOf(obj) === Object.prototype
const safeString = text => typeof text === 'string' && text.length <= 4096

// Structural validation for the pinned local test pack only. Server values
// are retained as session metadata; they are never printed, used as paths,
// written as files, or treated as enabled client gameplay features.
function parsePackServerConfig (data, shape) {
  if (!Buffer.isBuffer(data) || data.length > 65536) throw new Error('Pack config exceeds its byte bound')
  let parsed
  try { parsed = TOML.parse(UTF8.decode(data)) } catch { throw new Error('Invalid pack TOML config') }
  let fields = 0
  function visit (value, spec, depth) {
    if (++fields > 8192 || depth > 24) throw new Error('Pack config structural bound exceeded')
    if (typeof spec === 'string') {
      if (spec === 'boolean' && typeof value === 'boolean') return value
      if (spec === 'number' && Number.isFinite(value)) return value
      if (spec === 'string' && safeString(value)) return value
      if (spec === 'strings' && Array.isArray(value) && value.length <= 4096 && value.every(safeString)) {
        return Object.freeze(value.slice())
      }
      throw new Error('Pack config value differs from its local schema')
    }
    if (!PLAIN(spec) || !PLAIN(value)) throw new Error('Invalid pack config section')
    const names = Object.keys(spec)
    if (names.length !== Object.keys(value).length ||
        names.some(name => !Object.hasOwn(value, name) || name === '__proto__' || name === 'constructor')) {
      throw new Error('Unexpected pack config fields')
    }
    return Object.freeze(Object.fromEntries(names.map(key => [key, visit(value[key], spec[key], depth + 1)])))
  }
  return visit(parsed, shape, 0)
}
module.exports = { parsePackServerConfig }
