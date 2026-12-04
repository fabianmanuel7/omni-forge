'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { readForgeSlot } = require('./create-recipes')

const MOD_ID = 'creativecore'
const MOD_VERSION = '2.12.39'
const CHANNEL = 'creativecore:main'
const VERSION = '1'
const KNOWN_WINDOWS = new Set(['config', 'clientconfig'])
const MAX_PATHS = 1024

const i32 = r => r.take(4).readInt32BE()
function count (r, limit) {
  const size = i32(r)
  if (size < 0 || size > limit) throw new Error('CreativeCore field exceeds the list bound')
  return size
}
const strings = (r, limit) => Object.freeze(Array.from({ length: count(r, limit) }, () => r.string(512)))

function freezeJson (root) {
  if (!root || Array.isArray(root) || typeof root !== 'object') throw new Error('Expected CreativeCore configuration object')
  let nodes = 0
  const walk = (value, depth) => {
    if (++nodes > 12000 || depth > 40) throw new Error('CreativeCore config exceeds structural bounds')
    if (value === null || typeof value === 'boolean' || typeof value === 'string' || Number.isFinite(value)) return value
    if (Array.isArray(value)) return Object.freeze(value.map(v => walk(v, depth + 1)))
    if (typeof value !== 'object') throw new Error('Unsupported CreativeCore JSON value')
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, child]) => {
      if (key.length > 512 || ['__proto__', 'constructor', 'prototype'].includes(key)) {
        throw new Error('Unsupported CreativeCore configuration key')
      }
      return [key, walk(child, depth + 1)]
    })))
  }
  return walk(root, 0)
}

// CreativeCore generic Tag has a tag ID and *unnamed* body; its CompoundTag
// serializer uses ordinary 1.20.1 named-root network NBT.
function readTagFraming (r, named) {
  const start = r.pos
  const root = r.byte()
  if (named && root !== 0 && root !== 10) throw new Error('Expected CreativeCore compound NBT')
  const utf = () => r.take(r.take(2).readUInt16BE())
  let nodes = 0
  function walk (type, depth) {
    if (++nodes > 16384 || depth > 32) throw new Error('CreativeCore NBT exceeds structural bounds')
    switch (type) {
      case 1: r.take(1); break
      case 2: r.take(2); break
      case 3: case 5: r.take(4); break
      case 4: case 6: r.take(8); break
      case 7: r.take(count(r, 65536)); break
      case 8: utf(); break
      case 9: {
        const kind = r.byte()
        const n = count(r, 16384)
        if (kind > 12 || (!kind && n)) throw new Error('Invalid CreativeCore NBT list type')
        for (let i = 0; i < n; i++) walk(kind, depth + 1)
        break
      }
      case 10: {
        let child
        while ((child = r.byte()) !== 0) {
          utf()
          walk(child, depth + 1)
        }
        break
      }
      case 11: r.take(count(r, 65536) * 4); break
      case 12: r.take(count(r, 65536) * 8); break
      default: throw new Error('Invalid CreativeCore NBT tag type')
    }
  }
  if (root !== 0) {
    if (named) utf()
    walk(root, 0)
  }
  return Object.freeze({ tagType: root, nbtBytes: r.pos - start })
}

function decodeCreativeCorePacket (data, { itemName } = {}) {
  const r = new Reader(data)
  const id = r.byte()
  let event
  switch (id) {
    case 1:
      event = { kind: 'config_enabled', path: strings(r, 64), enabled: strings(r, MAX_PATHS) }
      break
    case 2:
      event = { kind: 'config', path: strings(r, 64),
        settings: freezeJson(JSON.parse(r.string(98301))), ignoreRestart: r.bool() }
      break
    case 3: {
      const index = i32(r)
      if (index < 0 || index > 255) throw new Error('Unsupported CreativeCore layer index')
      event = { kind: 'close_layer', index }
      break
    }
    case 4: {
      const name = r.string(128)
      if (!KNOWN_WINDOWS.has(name)) throw new Error('Unknown CreativeCore GUI creator')
      event = { kind: 'open_gui', name, ...readTagFraming(r, true) }
      break
    }
    case 5:
      event = { kind: 'dynamic_control_sync', path: r.string(512), control: r.string(512), ...readTagFraming(r, false) }
      break
    case 6:
      event = { kind: 'dynamic_gui_sync', path: r.string(512), ...readTagFraming(r, false) }
      break
    case 7: {
      const { value, size } = readForgeSlot(r.buffer, r.pos)
      r.take(size)
      const index = i32(r)
      if (index < 0 || index > 40) throw new Error('Unsupported CreativeCore direct inventory index')
      let item = null
      if (value) {
        const name = itemName?.(value.itemId)
        if (typeof name !== 'string' || !RESOURCE.test(name) || name === 'minecraft:air') {
          throw new Error('Unmapped CreativeCore inventory item')
        }
        item = Object.freeze({ itemId: value.itemId, name, count: value.count, nbtBytes: value.nbt?.length ?? 0 })
      }
      event = { kind: 'immediate_item', index, item }
      break
    }
    default:
      throw new Error('Unsupported clientbound CreativeCore message: ' + id)
  }
  r.finish()
  return Object.freeze(event)
}

// Intentionally not a policy-ready channel handler. GUI control callbacks
// carry a local registry-dependent protocol not implemented by this observer.
function createCreativeCoreModel () {
  let updates = 0
  const configs = new Map()
  const enabled = new Map()
  const inventory = new Map()
  const layers = []
  const apply = (event, report = () => {}) => {
    switch (event.kind) {
      case 'config':
      case 'config_enabled': {
        const target = event.kind === 'config' ? configs : enabled
        const path = JSON.stringify(event.path)
        if (target.size >= MAX_PATHS && !target.has(path)) throw new Error('Too many CreativeCore configuration paths')
        target.set(path, event)
        break
      }
      case 'open_gui':
        if (layers.length >= 32) throw new Error('Too many CreativeCore screen layers')
        layers.push(event)
        break
      case 'close_layer':
        if (event.index < layers.length) layers.splice(event.index)
        break
      case 'immediate_item':
        inventory.set(event.index, event.item)
        break
      default:
        throw new Error('Unimplemented CreativeCore dynamic GUI callback: ' + event.path)
    }
    updates++
    report('creativecore_packet_observed', { kind: event.kind, updates })
    return event
  }
  return { apply, resetLayers: () => { layers.length = 0 },
    state: () => ({ updates, layers: layers.slice(),
    configs: new Map(configs), enabled: new Map(enabled), inventory: new Map(inventory) }) }
}

function createCreativeCoreObserver ({ itemName } = {}) {
  const model = createCreativeCoreModel()
  return { observe: (data, report) => model.apply(decodeCreativeCorePacket(data, { itemName }), report), state: model.state }
}

const MENU_TYPE = 'creativecore:container'

function literalMenuTitle (title) {
  if (typeof title !== 'string' || title.length > 512) throw new Error('Invalid CreativeCore container title')
  const parsed = JSON.parse(title)
  const name = typeof parsed === 'string' ? parsed
    : parsed && Object.keys(parsed).length === 1 ? parsed.text : undefined
  if (!KNOWN_WINDOWS.has(name)) throw new Error('Unsupported CreativeCore container title')
  return name
}

// Startup and a deliberately narrow, receipt-gated stock menu lifecycle. It
// is not a policy registration and does not initiate UI or implement callbacks.
function createCreativeCoreStartupReceiver ({ itemName, menuName } = {}) {
  if (typeof menuName !== 'function') throw new Error('Expected exact CreativeCore menu registry lookup')
  const observer = createCreativeCoreModel()
  let activeMenu = null
  let startupPhase = 0

  function resetMenu () {
    activeMenu = null
    observer.resetLayers()
  }

  function observeMenuPacket (packetName, packet) {
    if (packetName === 'respawn' || packetName === 'login') {
      resetMenu()
      if (packetName === 'login') startupPhase = 0
    } else if (packetName === 'open_window') {
      resetMenu()
      if (menuName(packet.inventoryType) !== MENU_TYPE) return false
      if (!Number.isInteger(packet.windowId) || packet.windowId < 1 || packet.windowId > 100) {
        throw new Error('Invalid CreativeCore container window ID')
      }
      activeMenu = { id: packet.windowId, name: literalMenuTitle(packet.windowTitle), layerOpen: false }
      return true
    } else if (packetName === 'close_window' && activeMenu?.id === packet.windowId) {
      resetMenu()
      return true
    }
    return false
  }

  function receive (data, report = () => {}) {
    const event = decodeCreativeCorePacket(data, { itemName })
    if (event.kind === 'open_gui') {
      if (!activeMenu || activeMenu.layerOpen || activeMenu.name !== event.name) {
        throw new Error('CreativeCore layer open has no matching server container')
      }
      observer.apply(event, report)
      activeMenu.layerOpen = true
    } else if (event.kind === 'close_layer') {
      // Vanilla would ignore this if the named layer is already gone or its
      // index is outside the current layer stack. It must not emit an echo.
      if (!activeMenu?.layerOpen || event.index !== 0) return
      observer.apply(event, report)
      resetMenu()
      // Forge's IndexedMessageCodec writes byte discriminator 3 followed by
      // exactly this server-received int layer index. No other packet is sent.
      return Buffer.from(data)
    } else {
      observer.apply(event, report)
      if (event.kind === 'config_enabled' && event.path.length === 0 && startupPhase === 0) {
        startupPhase = 1
      } else if (event.kind === 'config' && event.path.length === 0 && !event.ignoreRestart && startupPhase === 1) {
        startupPhase = 2
        report('creativecore_startup_config_synced', { packets: startupPhase })
      }
    }
  }

  return { receive, observeMenuPacket, state: () => ({
    ...observer.state(), startupPhase, activeMenu: activeMenu ? { ...activeMenu } : null
  }) }
}

module.exports = {
  MOD_ID, MOD_VERSION, CHANNEL, VERSION, MENU_TYPE, decodeCreativeCorePacket,
  createCreativeCoreObserver, createCreativeCoreStartupReceiver
}
