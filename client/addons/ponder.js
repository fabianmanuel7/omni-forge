'use strict'
const { Reader, RESOURCE } = require('../codecs')

const MOD_ID = 'ponder'
const MOD_VERSION = '1.0.91'
const MOD_SHA256 = '86e6b64372aba6d9c56f2c35725ea26d8febf2c75eed9950566e7f2849443b34'
const CHANNEL = 'ponder:main'
const CHANNEL_VERSION = '1'
const MAX_UTF = 32767

function readUtf (r) {
  const text = r.string(MAX_UTF * 3)
  if (text.length > MAX_UTF) throw new Error('Ponder UTF-16 length limit exceeded')
  return text
}

function decodePonderClientbound (payload) {
  const r = new Reader(payload)
  const index = r.count(16)
  let packet
  if (index === 1) packet = { kind: 'action', action: readUtf(r), value: readUtf(r) }
  else if (index === 2) packet = { kind: 'config', path: readUtf(r), value: readUtf(r) }
  else throw new Error('Unsupported Ponder clientbound discriminator: ' + index)
  r.finish()
  return packet
}

function parseConfigPath (raw) {
  if (raw.length > 512) throw new Error('Ponder config path is too long')
  const separator = raw.indexOf(':')
  const mod = separator <= 0 ? MOD_ID : raw.slice(0, separator)
  const location = separator === -1 ? raw : raw.slice(separator + 1)
  const pieces = location.split('.')
  const type = pieces.shift().toLowerCase()
  if (!/^[a-z][a-z0-9_]*$/.test(mod) || !['client', 'common', 'server'].includes(type) ||
      pieces.some(part => !/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(part))) throw new Error('Unsupported Ponder config path')
  return { mod, type, key: pieces.join('.') }
}

function readBool (raw) {
  if (/^true$/i.test(raw)) return true
  if (/^false$/i.test(raw)) return false
  throw new Error('Unsupported Ponder Boolean value')
}

function readFloat (raw) {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?[fFdD]?$/.test(raw)) {
    throw new Error('Unsupported Ponder floating-point value')
  }
  const value = Math.fround(Number(raw.replace(/[fFdD]$/, '')))
  if (!Number.isFinite(value)) throw new Error('Non-finite Ponder floating-point value')
  return value
}

const ponderConfig = Object.freeze({
  comfyReading: readBool,
  editingMode: readBool,
  'placementAssist.indicatorType' (raw) {
    if (!['TEXTURE', 'TRIANGLE', 'NONE'].includes(raw)) throw new Error('Unknown Ponder placement indicator')
    return raw
  },
  'placementAssist.indicatorScale' (raw) {
    const value = readFloat(raw)
    if (value < 0) throw new Error('Negative Ponder placement-indicator scale')
    return value
  }
})

function toResourceId (value) {
  const id = value.includes(':') ? value : 'minecraft:' + value
  if (id.length > 512 || !RESOURCE.test(id)) throw new Error('Invalid Ponder scene identifier')
  return id
}

function createPonderAdapter ({ includeCreateActions = false } = {}) {
  let reloadGeneration = 0
  let view = null
  let lastTest = null
  let create = {}
  const config = { comfyReading: false, editingMode: false,
    'placementAssist.indicatorType': 'TEXTURE', 'placementAssist.indicatorScale': 1 }

  function applyCreateAction (action, value) {
    if (!includeCreateActions) throw new Error('Unconfigured Create extension action on Ponder')
    switch (action) {
      case 'rainbowDebug':
        if (value && value !== 'info') create = { ...create, rainbowDebug: /^true$/i.test(value) }
        return
      case 'overlayReset':
        create = { ...create, overlayOffset: [0, 0] }
        return
      case 'overlayScreen':
        view = { kind: 'create-goggle-config' }
        return
      case 'experimentalLighting':
        create = { ...create, experimentalLighting: true }
        return
      case 'fabulousWarning':
        create = { ...create, ignoreFabulousWarning: true }
        return
      case 'zoomMultiplier': {
        const factor = readFloat(value)
        if (factor > 0) create = { ...create, zoomMultiplier: factor }
        return
      }
      case 'camAngleYawTarget':
      case 'camAnglePitchTarget':
        create = { ...create, [action]: readFloat(value) }
        return
      case 'camAngleFunction': {
        const parts = value.split(':')
        if (parts.length > 2) throw new Error('Unsupported Create camera animation function')
        const mode = ['LINEAR', 'EXPONENTIAL'].includes(parts[0]) ? parts[0] : 'LINEAR'
        let speed = -1
        if (parts.length === 2) {
          try { speed = readFloat(parts[1]) } catch { /* exact Java falls back to -1 */ }
        }
        create = { ...create, animation: { mode, speed } }
        return
      }
      default:
        throw new Error('Unsupported Ponder action: ' + action.slice(0, 128))
    }
  }

  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (payload, _client, report = () => {}) {
      const message = decodePonderClientbound(payload)
      if (message.kind === 'config') {
        const { mod, type, key } = parseConfigPath(message.path)
        if (type !== 'client' || mod !== MOD_ID || !Object.hasOwn(ponderConfig, key)) {
          throw new Error('Unimplemented Ponder client config target')
        }
        const value = ponderConfig[key](message.value)
        config[key] = value
        report('ponder_config_updated', { key, value })
        return
      }
      const { action, value } = message
      switch (action) {
        case 'test':
          lastTest = value
          report('ponder_test_message', { message: value })
          return
        case 'configScreen':
          view = value === '' ? { kind: 'config-index' } : { kind: 'config-submenu', ...parseConfigPath(value) }
          report('ponder_view_requested', { ...view })
          return
        case 'openPonder':
          if (value === 'index' || value === 'ponder:index') view = { kind: 'index' }
          else if (value === 'ponder:tags') view = { kind: 'tags' }
          else view = { kind: 'scene-request', scene: toResourceId(value) }
          report('ponder_view_requested', { ...view })
          return
        case 'reloadPonder':
          reloadGeneration++
          report('ponder_reloaded', { generation: reloadGeneration })
          return
        default:
          applyCreateAction(action, value)
          report('ponder_create_action', { action })
      }
    }
  })
  return { handler, state: () => structuredClone({ config, create, view, reloadGeneration, lastTest }) }
}

module.exports = { MOD_ID, MOD_VERSION, MOD_SHA256, CHANNEL, CHANNEL_VERSION, decodePonderClientbound, createPonderAdapter }
