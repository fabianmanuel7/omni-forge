'use strict'

const { createHash } = require('node:crypto')
const { Reader } = require('../codecs')
const { parseStockConfig } = require('./pw2-glitchcore-config')

const CHANNEL = 'glitchcore:config_sync'
const VERSION = '1'
const SYNC_CONFIG = 1
const MOD_SHA256 = 'e42a8b513da08a910c133caeafad9fc2fcc22fdaaa2eb3e2516e9112a5a0db61'
const MAX_CONFIG_BYTES = 64 * 1024
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Exact PW2 Serene Seasons names, viewed as identifiers only; never paths used for I/O.
const configs = new Map([
  ['sereneseasons/seasons.toml', 'seasons'],
  ['sereneseasons/fertility.toml', 'fertility'],
  ['sereneseasons\\seasons.toml', 'seasons'],
  ['sereneseasons\\fertility.toml', 'fertility']
])

function readFrame (packet) {
  const r = new Reader(packet)
  if (r.byte() !== SYNC_CONFIG) throw new Error('Unknown GlitchCore config discriminator')
  const config = configs.get(utf8.decode(r.bytes(64)))
  if (!config) throw new Error('Unknown PW2 GlitchCore config identifier')
  const data = r.bytes(MAX_CONFIG_BYTES)
  r.finish()
  if (!data.length || data.includes(0)) throw new Error('Invalid GlitchCore config text')
  const text = utf8.decode(data)
  const meta = { config, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
  return { text, meta }
}

function decodeGlitchCoreConfig (packet) { return readFrame(packet).meta }

// Session-local semantic replay for the exact stock corpus, distinct from the
// legacy metadata-only observer. No protocol advertisement, I/O, or replies.
function createGlitchCoreConfigHandler () {
  const state = new Map()
  return Object.freeze({
    version: VERSION,
    play (packet, _client, report) {
      const { text, meta } = readFrame(packet)
      const next = parseStockConfig(meta.config, text)
      state.set(meta.config, next)
      report('pw2_glitchcore_config_applied', meta)
    },
    getConfig (config) { return state.get(config) ?? null },
    reset () { state.clear() }
  })
}

const glitchCoreObserver = Object.freeze({
  version: VERSION,
  play (packet, _client, report) {
    report('pw2_glitchcore_config_observed', decodeGlitchCoreConfig(packet))
  }
})

module.exports = { CHANNEL, VERSION, MOD_SHA256, MAX_CONFIG_BYTES, decodeGlitchCoreConfig, glitchCoreObserver, createGlitchCoreConfigHandler }
