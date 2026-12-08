'use strict'

const { Reader, RESOURCE } = require('../codecs')

const CHANNEL = 'easymagic:1'
const VERSION = '1'
const MENU = 'easymagic:enchanting'
const MENU_REGISTRY = 'minecraft:menu'
const ENCHANTMENTS = 'minecraft:enchantment'
const MENU_COUNT = 257
const ENCHANTMENT_COUNT = 140
const MAX_CONTAINER_ID = 100 // ServerPlayer#nextContainerCounter
const MAX_FRAME = 5 + 3 * 127 * 6

function invalid (label) { throw new Error('Invalid PW2 Easy Magic ' + label) }

// PuzzlesLib V2 SimpleChannel: discriminator zero, then the original
// FriendlyByteBuf signed byte, 3 signed-byte list counts, int & short pairs.
function decodePw2EasyMagic (frame) {
  if (!Buffer.isBuffer(frame) || frame.length < 5 || frame.length > MAX_FRAME) invalid('frame length')
  const r = new Reader(frame)
  if (r.byte() !== 0) invalid('discriminator')
  const containerId = r.take(1).readInt8()
  const slots = []
  for (let slot = 0; slot < 3; slot++) {
    const count = r.take(1).readInt8()
    if (count < 0) invalid('negative list count')
    const entries = []
    for (let i = 0; i < count; i++) {
      const raw = r.take(6)
      entries.push(Object.freeze({ id: raw.readInt32BE(0), level: raw.readInt16BE(4) }))
    }
    slots.push(Object.freeze(entries))
  }
  r.finish()
  return Object.freeze({ containerId, slots: Object.freeze(slots) })
}

function liveView (getter, registry, count) {
  const view = getter()
  if (view?.registry !== registry || view.count !== count ||
      typeof view.getByName !== 'function' || typeof view.getById !== 'function') invalid('missing ' + registry + ' view')
  return view
}
function lookupId (view, id) {
  if (!Number.isInteger(id) || id < 0 || id > 0x7fffffff) invalid('registry ID')
  const row = view.getById(id)
  const name = row?.name
  if (row?.id !== id || typeof name !== 'string' || name.length > 256 ||
      !RESOURCE.test(name) || /\s/.test(name)) invalid('unknown registry entry')
  const reverse = view.getByName(name)
  if (reverse?.id !== id || reverse.name !== name) invalid('conflicting registry identity')
  return name
}

// A passive per-session projection of the original screen's three list
// replacements. No screen created here: only actual validated OpenScreen can
// prove the active stock Easy Magic screen; detached data never promotes it.
function createPw2LiveEasyMagicHandler () {
  let authority = null
  let active = null
  let started = false
  let closed = false
  return Object.freeze({
    version: VERSION,
    bind ({ getMenuRegistry, getEnchantmentRegistry } = {}) {
      if (closed || authority || typeof getMenuRegistry !== 'function' ||
          typeof getEnchantmentRegistry !== 'function') invalid('authority binding')
      authority = { getMenuRegistry, getEnchantmentRegistry }
    },
    start () {
      if (closed || started || !authority) invalid('session start')
      liveView(authority.getMenuRegistry, MENU_REGISTRY, MENU_COUNT)
      liveView(authority.getEnchantmentRegistry, ENCHANTMENTS, ENCHANTMENT_COUNT)
      started = true
    },
    observeMenuPacket (name, packet) {
      if (!started || closed) return
      if (name === 'open_window') {
        active = null
        const id = packet?.windowId
        if (!Number.isInteger(id) || id < 1 || id > MAX_CONTAINER_ID) invalid('open screen container ID')
        const menus = liveView(authority.getMenuRegistry, MENU_REGISTRY, MENU_COUNT)
        if (lookupId(menus, packet?.inventoryType) === MENU) active = { id, slots: null }
      } else if (name === 'close_window' || name === 'open_horse_window' || name === 'open_book' ||
          name === 'open_sign_entity' || name === 'respawn' || name === 'death_combat_event' ||
          name === 'other_screen') {
        // Client's screen can disappear independent of a previously recorded
        // container counter. Invalidate first rather than carry stale state.
        active = null
      } else if (name === 'custom_payload' && packet?.channel === 'fml:play' &&
          (!Buffer.isBuffer(packet.data) || packet.data[0] !== 0)) {
        // The vanilla OpenScreen path below is intentionally not the separate
        // Forge OpenContainer implementation or unknown fml:play format.
        active = null
      }
    },
    play (frame, _client, report = () => {}) {
      if (!started || closed) invalid('session phase')
      const { containerId, slots } = decodePw2EasyMagic(frame)
      if (!active || active.id !== containerId) return
      const enchants = liveView(authority.getEnchantmentRegistry, ENCHANTMENTS, ENCHANTMENT_COUNT)
      // Resolve from the current session only and replace all lists atomically.
      const resolved = slots.map(entries => Object.freeze(entries.map(({ id, level }) =>
        Object.freeze({ name: lookupId(enchants, id), level }))))
      active.slots = Object.freeze(resolved)
      report('pw2_easy_magic_hints_observed', { offers: resolved.map(entries => entries.length) })
    },
    snapshot () {
      return active && Object.freeze({ containerId: active.id, slots: active.slots })
    },
    disconnect () {
      active = null
      authority = null
      started = false
      closed = true
    }
  })
}

module.exports = { CHANNEL, VERSION, decodePw2EasyMagic, createPw2LiveEasyMagicHandler }
