'use strict'

// Only the scalar, line-oriented TOML subset emitted by these stock
// server specs. In particular, do not lose the TOML integer/double distinction
// by first converting an untyped JS number (e.g. 1 vs 1.0).
const LIMIT = 8192
const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const DEC_INT = /^[+-]?(?:0|[1-9](?:_?[0-9])*)$/
const DEC_FLOAT = /^[+-]?(?:0|[1-9](?:_?[0-9])*)(?:\.(?:[0-9](?:_?[0-9])*)(?:[eE][+-]?[0-9](?:_?[0-9])*)?|[eE][+-]?[0-9](?:_?[0-9])*)$/
function invalid () { throw new Error('Invalid or unsupported PW2 server config') }

function scalar (type, token) {
  if (type === 'bool') {
    if (token === 'true') return true
    if (token === 'false') return false
    invalid()
  }
  if (token.length > 64 || !(type === 'fraction' ? DEC_FLOAT : DEC_INT).test(token)) invalid()
  const n = Number(token.replaceAll('_', ''))
  if (!Number.isFinite(n)) invalid()
  if (type === 'fraction') {
    if (n < 0 || n > 1) invalid()
    return n
  }
  const [min, max] = Array.isArray(type) ? type : type === 'elevatorRange' ? [3, 4064]
    : [type === 'positive' ? 1 : 0, 2147483647]
  if (!Number.isSafeInteger(n) || n < min || n > max) invalid()
  return n === 0 ? 0 : n // Java Integer has no signed zero.
}

function makeLoader (header, section, keys, project) {
  return Object.freeze(data => {
    if (!Buffer.isBuffer(data) || data.length === 0 || data.length > LIMIT) invalid()
    let text
    try { text = UTF8.decode(data) } catch { invalid() }
    if (text.startsWith('\uFEFF') || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(text)) invalid()
    const lines = text.split(/\r?\n/)
    if (lines.length > 128) invalid()
    let haveSection = false
    const values = {}
    for (const raw of lines) {
      if (raw.length > 2048) invalid()
      const hash = raw.indexOf('#')
      const line = (hash < 0 ? raw : raw.slice(0, hash)).replace(/^[ \t]+|[ \t]+$/g, '')
      if (!line) continue
      if (/[^\x20-\x7e\t]/.test(line)) invalid()
      if (line === header) {
        if (haveSection) invalid()
        haveSection = true
        continue
      }
      const m = /^([A-Za-z_][A-Za-z_0-9]*)[ \t]*=[ \t]*([^ \t]+)$/.exec(line)
      if (haveSection !== (section !== null) || !m || !Object.hasOwn(keys, m[1]) || Object.hasOwn(values, m[1])) invalid()
      values[m[1]] = scalar(keys[m[1]], m[2])
    }
    if (Object.keys(values).length !== Object.keys(keys).length) invalid()
    Object.freeze(values)
    if (project) return project(values)
    return section === null ? values : Object.freeze({ [section]: values })
  })
}

const configHandlers = Object.freeze(Object.fromEntries([
  ['charginggadgets-server.toml', '1.11.0', '[general]', 'general', { chargerMaxEnergy: 'natural' }],
  ['lost_aether_content-server.toml', '1.2.3', '["Animal Tweaks"]', 'Animal Tweaks', {
    mutation_wing_colors: 'bool', mutation_animal_sounds: 'bool'
  }],
  ['xptome-server.toml', '2.2.1', null, null, {
    max_xp: 'positive', retrieval_percentage: 'fraction', retrieve_until_next_level: 'bool',
    retrieve_xp_orbs: 'bool', store_until_previous_level: 'bool'
  }],
  ['elevatorid-server.toml', '1.20.1-1.9.2-forge', '[General]', 'General', {
    sameColor: 'bool', range: 'elevatorRange', precisionTarget: 'bool', mobSpawn: 'bool',
    resetPitchNormal: 'bool', resetPitchDirectional: 'bool', useXP: 'bool', XPPointsAmount: 'positive'
  }],
  ['toms_storage-server.toml', '1.7.1', null, null, {
    inventoryConnectorRange: [4, 256], onlyTrimsConnect: 'bool', invCableConnectorMaxScanSize: [16, 2147483647],
    wirelessReach: [4, 64], advWirelessRange: [16, 512], wirelessTermBeaconLvl: [-1, 4],
    wirelessTermBeaconLvlDim: [-1, 4], invLinkBeaconLvl: [-1, 4], invLinkBeaconLvlDim: [-1, 4], invDupScanSize: 'natural'
  }, document => Object.freeze({ document, loaded: Object.freeze({
    onlyTrims: document.onlyTrimsConnect, invRange: document.inventoryConnectorRange ** 2,
    invConnectorMax: document.invCableConnectorMaxScanSize, wirelessRange: document.wirelessReach,
    advWirelessRange: document.advWirelessRange, wirelessTermBeaconLvl: document.wirelessTermBeaconLvl,
    wirelessTermBeaconLvlDim: document.wirelessTermBeaconLvlDim, invLinkBeaconLvl: document.invLinkBeaconLvl,
    invLinkBeaconLvlDim: document.invLinkBeaconLvlDim, invDupScanSize: document.invDupScanSize
  }) })]
].map(([name, version, header, section, keys, project]) => [name, Object.freeze({
  version, load: makeLoader(header, section, Object.freeze(keys), project)
})])))
const configurationFiles = Object.freeze(Object.fromEntries(Object.entries(configHandlers).map(([k, h]) => [k, h.version])))
// No session state lives here. The FML receiver owns the return value only
// after the whole document succeeds. The frozen parser identities can be
// checked by the candidate policy without allowing arbitrary registrations.
const descriptor = Object.freeze({
  profile: Object.freeze({ configurationFiles }),
  handlers: Object.freeze({ configurationFiles: configHandlers })
})
function createPw2SmallServerConfigs () { return descriptor }

module.exports = { createPw2SmallServerConfigs }
