'use strict'

// Limited, read-only codecs for the exact pack builds recorded in README.
// These are not channel profiles: no message is sent and no channel is advertised.
const decoder = new TextDecoder('utf-8', { fatal: true })
const LIMIT = 2 * 1024 * 1024
const entriesMax = 4096

function reader (data) {
  if (!Buffer.isBuffer(data) || data.length > LIMIT) throw new Error('Invalid payload size')
  let i = 0
  function take (n) {
    if (n > data.length - i) throw new Error('Truncated payload')
    const next = data.subarray(i, i + n)
    i += n
    return next
  }
  function vint () {
    let result = 0
    for (let pos = 0; pos < 5; pos++) {
      const b = take(1)[0]
      if (pos === 4 && (b & 0xf8)) throw new Error('Invalid VarInt')
      result += (b & 127) * 2 ** (7 * pos)
      if (!(b & 128)) return result
    }
    throw new Error('Invalid VarInt')
  }
  function string (max) {
    const len = vint()
    if (len > max * 3) throw new Error('String byte limit exceeded')
    const entry = decoder.decode(take(len))
    if (entry.length > max) throw new Error('String character limit exceeded')
    return entry
  }
  function int () { return take(4).readInt32BE() }
  function count () {
    const n = int()
    if (n < 0 || n > entriesMax) throw new Error('Invalid entry count')
    return n
  }
  function done () { if (i !== data.length) throw new Error('Unexpected trailing payload') }
  return { vint, string, int, count, done }
}

function decodeDecursioSnapshot (packet) {
  const r = reader(packet)
  if (r.vint() !== 0) throw new Error('Not a Decursio stage snapshot')
  const n = r.count()
  const stages = []
  for (let i = 0; i < n; i++) stages.push(r.string(64))
  r.done()
  return stages
}

function decodeTetraUpdate (packet) {
  const r = reader(packet)
  if (r.vint() !== 9) throw new Error('Not a Tetra data update')
  const directory = r.string(32767)
  const n = r.count()
  const values = new Map()
  for (let i = 0; i < n; i++) {
    const name = r.string(32767)
    const canonical = name.includes(':') ? name : 'minecraft:' + name
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(canonical) || values.has(canonical)) throw new Error('Invalid or duplicate resource location')
    values.set(canonical, JSON.parse(r.string(32767)))
  }
  r.done()
  return { directory, values }
}
module.exports = { decodeDecursioSnapshot, decodeTetraUpdate }
