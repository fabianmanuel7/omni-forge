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
  const isDouble = type === 'fraction' || type === 'lrtSpeedFraction'
  if (token.length > 64 || !(isDouble ? DEC_FLOAT : DEC_INT).test(token)) invalid()
  const n = Number(token.replaceAll('_', ''))
  if (!Number.isFinite(n)) invalid()
  if (isDouble) {
    const [min, max] = type === 'fraction' ? [0, 1] : [0.01, 2]
    if (n < min || n > max) invalid()
    return n
  }
  const [min, max] = Array.isArray(type) ? type : type === 'elevatorRange' ? [3, 4064]
    : [type === 'positive' ? 1 : 0, 2147483647]
  if (!Number.isSafeInteger(n) || n < min || n > max) invalid()
  return n === 0 ? 0 : n // Java Integer has no signed zero.
}

// An exact list of literal table headers (or a single root) is compiled per
// file. Never transfer a field definition between TOML tables.
function makeLoader (tables, project, assemble) {
  const byHeader = new Map(tables.map(([header, section, keys]) => [header, { section, keys }]))
  return Object.freeze(data => {
    if (!Buffer.isBuffer(data) || data.length === 0 || data.length > LIMIT) invalid()
    let text
    try { text = UTF8.decode(data) } catch { invalid() }
    if (text.startsWith('\uFEFF') || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|\r(?!\n)/.test(text)) invalid()
    const lines = text.split(/\r?\n/)
    if (lines.length > 128) invalid()
    const sections = new Map()
    let active = byHeader.get(null)
    if (active) sections.set(active.section, {})
    for (const raw of lines) {
      if (raw.length > 2048) invalid()
      const hash = raw.indexOf('#')
      const line = (hash < 0 ? raw : raw.slice(0, hash)).replace(/^[ \t]+|[ \t]+$/g, '')
      if (!line) continue
      if (/[^\x20-\x7e\t]/.test(line)) invalid()
      if (byHeader.has(line)) {
        active = byHeader.get(line)
        if (sections.has(active.section)) invalid()
        sections.set(active.section, {})
        continue
      }
      const m = /^([A-Za-z_][A-Za-z_0-9]*)[ \t]*=[ \t]*([^ \t]+)$/.exec(line)
      if (!active || !m || !Object.hasOwn(active.keys, m[1])) invalid()
      const values = sections.get(active.section)
      if (Object.hasOwn(values, m[1])) invalid()
      values[m[1]] = scalar(active.keys[m[1]], m[2])
    }
    for (const { section, keys } of byHeader.values()) {
      const values = sections.get(section)
      if (!values || Object.keys(values).length !== Object.keys(keys).length) invalid()
      Object.freeze(values)
    }
    const value = assemble ? assemble(sections) : byHeader.has(null) ? sections.get(null) : Object.freeze(Object.fromEntries(sections))
    return project ? project(value) : value
  })
}

const singleTableConfigs = Object.fromEntries([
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
  version, load: makeLoader([[header, section, keys]], project)
})]))
const { PW2_INVENTORY_SORTER_CONFIG_NAME, parsePw2InventorySorterConfig } = require('../pw2-inventory-sorter-config')
const configHandlers = Object.freeze({
  ...singleTableConfigs,
  [PW2_INVENTORY_SORTER_CONFIG_NAME]: Object.freeze({
    version: '23.0.11',
    load: parsePw2InventorySorterConfig
  }),
  'quarryplus-server.toml': require('./pw2-quarryplus-config').quarryPlusConfigHandler,
  'corpse-server.toml': Object.freeze({ version: '1.20.1-1.0.23', load: makeLoader([
    [null, null, { death_storage_duration: [-1, 2147483647] }],
    ['[corpse]', 'corpse', { skeleton_time: 'natural', lie_on_face: 'bool', show_equipment: 'bool',
      fall_into_void: 'bool', lava_damage: 'bool' }],
    ['[corpse.access]', 'access', { only_owner: 'bool', skeleton: 'bool' }],
    ['[corpse.despawn]', 'despawn', { time: [20, 2147483647], force_time: [-1, 2147483647] }]
  ], null, parts => Object.freeze({ ...parts.get(null), corpse: Object.freeze({ ...parts.get('corpse'),
    access: parts.get('access'), despawn: parts.get('despawn') }) })) }),
  'lrtactical-server.toml': Object.freeze({ version: '0.4.4', load: makeLoader([
    ['["flash shield"]', 'flash shield', { flash_shield_max_durability: [1, 32767], flash_shield_cooldown: [20, 32767] }],
    ['[throwable]', 'throwable', { flash_shield_cooldown: 'lrtSpeedFraction' }],
    ['[melee]', 'melee', { melee_max_target: [1, 512] }]
  ]) })
})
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
