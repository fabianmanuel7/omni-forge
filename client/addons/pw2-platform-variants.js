'use strict'
const { Reader } = require('../codecs')
const { startPw2WorldEntityWitness } = require('../pw2-live-world-entities')

const CHANNEL = 'platform:networking'
const VERSION = '2'
const KEYS = Object.freeze(['cow_variants', 'pig_variants', 'chicken_variants', 'wolf_variants',
  'cat_variants', 'frog_variants', 'wolf_sound_variants'].map(key => 'vanillabackport:' + key))
const keySet = new Set(KEYS)
const resource = /^[a-z0-9_.-]+:[a-z0-9_./-]+(?![\s\S])/

// The exact native writer emits the fully qualified ResourceLocation and one
// JSON *string* with no whitespace/escapes. Avoid JSON parsing arbitrary trees.
function decodePw2PlatformVariants (frame) {
  if (!Buffer.isBuffer(frame) || frame.length < 3 || frame.length > 8192) throw Error('Invalid Platform frame bounds')
  const r = new Reader(frame)
  if (r.byte() !== 1) throw Error('Unexpected Platform discriminator')
  const entityId = r.count(0x7fffffff)
  const count = r.count(16)
  const entries = []
  for (let i = 0; i < count; i++) {
    // latin1 is one-to-one: no lossy ASCII reinterpretation or ignored BOM.
    const key = r.bytes(64).toString('latin1')
    if (!keySet.has(key)) throw Error('Unknown Platform tracking key')
    const json = r.bytes(514).toString('latin1')
    const value = json.slice(1, -1)
    if (json.length < 5 || json[0] !== '"' || json.at(-1) !== '"' || !resource.test(value)) {
      throw Error('Expected original Platform ResourceLocation JSON encoding')
    }
    entries.push(Object.freeze({ key, value }))
  }
  r.finish()
  return Object.freeze({ entityId, entries: Object.freeze(entries) })
}

// Detached projection for certified positive entity packet observations only.
// Receiving a key for an unknown entity is not the original world's "absent".
function startPw2PlatformVariantProjection (login, owner) {
  const world = startPw2WorldEntityWitness(login, owner)
  let state = new WeakMap() // key = spawn observation identity, not wire ID
  function close () { world.close(); state = new WeakMap() }
  function receive (frame) {
    try {
      const { entityId, entries } = decodePw2PlatformVariants(frame)
      const target = world.getById(entityId)
      if (!target.positive || target.level !== world.level) throw Error('No verified target for Platform update')
      const next = { ...state.get(target) }
      for (const { key, value } of entries) next[key] = value
      const values = Object.freeze(next)
      if (entries.length) state.set(target, values)
      return Object.freeze({ level: target.level, entityId, appliedEntries: entries.length, values })
    } catch (e) { close(); throw e }
  }
  return Object.freeze({
    observeWorld: (kind, packet) => world.observe(kind, packet), receive, close,
    get (id) { const target = world.getById(id); return state.get(target) }
  })
}
module.exports = { CHANNEL, VERSION, KEYS, decodePw2PlatformVariants, startPw2PlatformVariantProjection }
