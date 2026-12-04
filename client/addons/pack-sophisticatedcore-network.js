'use strict'

const { Reader, MAX_PACKET, RESOURCE } = require('../codecs')

const CHANNEL = 'sophisticatedcore:channel'
const CHANNEL_VERSION = '1.3.84.2308'
const JAR_SHA256 = 'b9262af063edc20459262d3e99890f0a3ea68c86eeddebe63c806ce386079a96'
const SERVERBOUND = new Set([1, 2, 9, 15])
const SPLIT_TYPES = new Set([3, 6, 10, 14])
const PART_SIZE = 1048570
const MAX_VIRTUAL = 4 * MAX_PACKET
const LIMIT = 8192
const i32 = r => r.take(4).readInt32BE()
const i16 = r => r.take(2).readInt16BE()
const varInt = r => r.count(0xffffffff) | 0

function text (r, maxChars = 32767) {
  const string = r.string(maxChars * 3)
  if (string.length > maxChars) throw new Error('Oversized SophisticatedCore text')
  return string
}

function blockPos (r) {
  const n = r.take(8).readBigUInt64BE()
  return { x: Number(BigInt.asIntN(26, n >> 38n)), y: Number(BigInt.asIntN(12, n)),
    z: Number(BigInt.asIntN(26, n >> 12n)) }
}

function uuid (r) {
  const h = r.take(16).toString('hex')
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-')
}

function counted (count, read) {
  if (count < 0 || count > LIMIT) throw new Error('SophisticatedCore collection exceeds limits')
  return Array.from({ length: count }, read)
}

function map (count, readKey, readValue) {
  const out = new Map()
  counted(count, () => {
    const key = readKey()
    if (out.has(key)) throw new Error('Duplicate SophisticatedCore mapping')
    out.set(key, readValue())
  })
  return out
}

function ints (r, budget) {
  const count = r.count(LIMIT)
  budget.collections -= count
  if (budget.collections < 0) throw new Error('SophisticatedCore total collection budget exceeded')
  return [...new Set(counted(count, () => varInt(r)))]
}

function checkComponent (component) {
  if (component === null || !['object', 'string'].includes(typeof component)) throw new Error('Invalid SophisticatedCore component')
  const queue = [[component, 0]]
  let remaining = 8192
  while (queue.length) {
    const [value, depth] = queue.pop()
    if (--remaining < 0 || depth > 32) throw new Error('SophisticatedCore component exceeds limits')
    if (value && typeof value === 'object') {
      for (const child of Object.values(value)) queue.push([child, depth + 1])
      if (queue.length > remaining) throw new Error('SophisticatedCore component exceeds limits')
    }
  }
}

// Bounded named 1.20.1 network NBT. Retain a detached byte copy without
// interpreting mod-defined configuration or treating it as instructions.
function nbtWalker (r, budget) {
  const string = () => r.take(r.take(2).readUInt16BE()) // modified UTF; no generic conversion
  const length = () => {
    const n = i32(r)
    if (n < 0 || n > r.buffer.length - r.pos) throw new Error('Invalid SophisticatedCore NBT length')
    return n
  }
  const walk = (kind, depth) => {
    if (--budget.nodes < 0 || depth > 48) throw new Error('SophisticatedCore NBT exceeds limits')
    if (kind >= 1 && kind <= 6) return r.take([0, 1, 2, 4, 8, 4, 8][kind])
    switch (kind) {
      case 7: return r.take(length())
      case 8: return string()
      case 9: {
        const tag = r.byte()
        const size = length()
        if (tag > 12 || (!tag && size) || size > budget.nodes) throw new Error('Invalid SophisticatedCore NBT list')
        for (let i = 0; i < size; i++) walk(tag, depth + 1)
        return
      }
      case 10:
        for (let tag; (tag = r.byte());) {
          string()
          walk(tag, depth + 1)
        }
        return
      case 11: return r.take(length() * 4)
      case 12: return r.take(length() * 8)
      default: throw new Error('Unsupported SophisticatedCore NBT tag')
    }
  }
  return { string, length, walk }
}

function nbt (r, budget) {
  const start = r.pos
  const root = r.byte()
  if (root === 0) return null
  if (root !== 10) throw new Error('Invalid SophisticatedCore compound NBT')
  const { string, walk } = nbtWalker(r, budget)
  string()
  walk(root, 0)
  return Buffer.from(r.buffer.subarray(start, r.pos))
}

// RecentCraftedResultStorage.deserializeScopes replaces the entire cache:
// root.scopes[scope ResourceLocation][ingredient ResourceLocation] = up to
// four result ResourceLocations. No player UUID is sent in this packet.
function projectRecentCrafted (tag) {
  if (tag === null) throw new Error('Missing SophisticatedCore recent crafted snapshot')
  const r = new Reader(tag)
  const { string, length, walk } = nbtWalker(r, { nodes: 32768 })
  const ids = name => {
    const raw = name.toString('latin1')
    const id = raw.includes(':') ? raw : 'minecraft:' + raw
    if (!RESOURCE.test(id) || id.length > 512) throw new Error('Invalid SophisticatedCore crafting resource')
    return id
  }
  const names = new Map()
  let projected = 0
  const bump = () => {
    if (++projected > LIMIT) throw new Error('SophisticatedCore recent crafted projection exceeds limits')
  }
  if (r.byte() !== 10) throw new Error('Invalid SophisticatedCore recent crafting compound')
  string()
  for (let field; (field = r.byte());) {
    const key = string()
    if (field !== 10 || !key.equals(Buffer.from('scopes'))) {
      walk(field, 1)
      continue
    }
    names.clear()
    for (let scopeType; (scopeType = r.byte());) {
      bump()
      const scope = ids(string())
      const ingredients = new Map()
      names.set(scope, ingredients)
      if (scopeType !== 10) {
        walk(scopeType, 2) // Java getCompound treats other types as empty.
        continue
      }
      for (let listType; (listType = r.byte());) {
        bump()
        const ingredient = ids(string())
        const results = []
        ingredients.set(ingredient, results)
        if (listType !== 9) {
          walk(listType, 3)
          continue
        }
        const elementType = r.byte()
        const count = length()
        if (elementType > 12 || (!elementType && count) || count > LIMIT) throw new Error('Invalid SophisticatedCore recent crafted list')
        for (let i = 0; i < count; i++) {
          if (elementType === 8 && i < 4) {
            bump()
            results.push(ids(string()))
          } else walk(elementType, 4)
        }
      }
    }
  }
  r.finish()
  return names
}

function stack (r, highCount, budget) {
  if (!r.bool()) return null
  const itemId = r.count(0x7fffffff)
  const count = highCount ? i32(r) : r.take(1).readInt8()
  if (count < 1) throw new Error('Invalid SophisticatedCore item count')
  return { itemId, count, shareTag: nbt(r, budget) }
}

function decodeBody (r, id) {
  const budget = { nodes: 32768, collections: 32768 }
  if (SERVERBOUND.has(id)) throw new Error('SophisticatedCore serverbound packet rejected')
  let body
  switch (id) {
    case 3: {
      const windowId = r.byte()
      const stateId = varInt(r)
      const slots = counted(i16(r), () => stack(r, true, budget))
      body = { kind: 'container_stacks', windowId, stateId, slots, carried: stack(r, false, budget) }
      break
    }
    case 4: body = { kind: 'slot_stack', windowId: r.byte(), stateId: varInt(r), slot: i16(r), stack: stack(r, true, budget) }; break
    case 5: {
      const tag = nbt(r, budget)
      body = { kind: 'recent_crafted', tag, scopes: projectRecentCrafted(tag) }
      break
    }
    case 6: body = { kind: 'player_settings', tagKey: text(r), tag: nbt(r, budget) }; break
    case 7: {
      const blockStorage = r.bool()
      const storageUuid = uuid(r)
      const discItemId = i32(r)
      const target = blockStorage ? { type: 'block', ...blockPos(r) } : { type: 'entity', entityId: i32(r) }
      body = { kind: 'disc_play', storageUuid, discItemId, target }
      break
    }
    case 8: body = { kind: 'disc_stop', storageUuid: uuid(r) }; break
    case 10: body = {
      kind: 'settings_templates',
      indexed: map(i32(r), () => i32(r), () => nbt(r, budget)),
      named: map(i32(r), () => text(r), () => nbt(r, budget))
    }; break
    case 11: body = {
      kind: 'additional_slot_info', inaccessible: ints(r, budget), inaccessibleWithoutOverlay: ints(r, budget),
      slotLimits: map(i32(r), () => i32(r), () => i32(r)), infinite: ints(r, budget),
      filterItemIds: map(i32(r), () => i32(r), () => i32(r))
    }; break
    case 12: body = { kind: 'empty_slot_icons', icons: map(i32(r), () => r.resource(), () => ints(r, budget)) }; break
    case 13: {
      const successful = r.bool()
      if (successful) body = { kind: 'slot_change_result', successful }
      else {
        let component
        try { component = JSON.parse(text(r, 262144)) } catch { throw new Error('Invalid SophisticatedCore component JSON') }
        checkComponent(component)
        body = { kind: 'slot_change_result', successful, component, upgradeSlots: ints(r, budget), inventorySlots: ints(r, budget),
          inventoryParts: ints(r, budget) }
      }
      break
    }
    case 14: body = { kind: 'datapack_settings_template', datapack: text(r), name: text(r), tag: nbt(r, budget) }; break
    case 16: {
      const charge = n => {
        budget.collections -= n
        if (budget.collections < 0) throw new Error('SophisticatedCore highlights exceed limits')
        return n
      }
      const highlights = map(r.count(LIMIT), () => i32(r), () =>
        counted(charge(r.count(LIMIT)), () => counted(charge(r.count(LIMIT)), () => blockPos(r))))
      body = { kind: 'block_highlights', highlights, durationTicks: i32(r) }
      break
    }
    default: throw new Error('Unsupported SophisticatedCore packet discriminator')
  }
  r.finish()
  return { id, ...body }
}

function decodePackSophisticatedCorePlay (packet) {
  const r = new Reader(packet)
  const id = r.byte()
  if (id) return decodeBody(r, id)
  const bytes = r.bytes(PART_SIZE + 1)
  r.finish()
  if (bytes.length < 2 || bytes[0] > 2) throw new Error('Invalid SophisticatedCore fragment')
  return { id, kind: 'fragment', phase: bytes[0], bytes: Buffer.from(bytes.subarray(1)) }
}

function observationKey (event) {
  switch (event.kind) {
    case 'container_stacks': return JSON.stringify(['container', event.windowId])
    case 'slot_stack': return JSON.stringify(['slot', event.windowId, event.slot])
    case 'disc_play':
    case 'disc_stop': return JSON.stringify(['disc', event.storageUuid])
    case 'player_settings': return JSON.stringify(['settings', event.tagKey])
    case 'datapack_settings_template': return JSON.stringify(['datapack', event.datapack, event.name])
    default: return event.kind
  }
}

function createPackSophisticatedCoreObserver () {
  const latest = new Map()
  let storedLength = 0
  let fragments = []
  let partialLength = 0
  function clearPartial () { fragments = []; partialLength = 0 }
  function observe (packet) {
    try {
      let event = decodePackSophisticatedCorePlay(packet)
      let length = packet.length
      if (event.kind === 'fragment') {
        const { phase, bytes } = event
        if ((phase === 1 && fragments.length) || (phase === 0 && !fragments.length) ||
            (phase !== 2 && bytes.length !== PART_SIZE)) throw new Error('Out-of-order SophisticatedCore fragments')
        partialLength += bytes.length
        if (partialLength > MAX_VIRTUAL) throw new Error('SophisticatedCore reassembly exceeds limits')
        fragments.push(bytes)
        if (phase !== 2) return null
        const virtual = Buffer.concat(fragments, partialLength)
        clearPartial()
        length = virtual.length
        // The virtual stream is already independently bounded above. Plain
        // Reader's constructor is restricted to the one-message network limit.
        const r = new Reader(virtual.subarray(0, 0))
        r.buffer = virtual
        const id = r.count(255)
        if (!SPLIT_TYPES.has(id)) throw new Error('Invalid SophisticatedCore fragmented inner type')
        event = decodeBody(r, id)
      }
      // The Java player-settings handler ignores null NBT rather than erasing settings.
      if (event.kind === 'player_settings' && event.tag === null) return event
      const key = observationKey(event)
      const detached = structuredClone(event)
      if (latest.has(key)) storedLength -= latest.get(key).length
      latest.delete(key)
      latest.set(key, { event: detached, length })
      storedLength += length
      while (latest.size > 32 || storedLength > MAX_VIRTUAL) {
        const first = latest.keys().next().value
        storedLength -= latest.get(first).length
        latest.delete(first)
      }
      return event
    } catch (error) {
      clearPartial()
      throw error
    }
  }
  function passiveState () {
    const events = [...latest.values()].map(({ event }) => event)
    const recent = latest.get('recent_crafted')?.event
    const templates = latest.get('settings_templates')?.event
    return {
      recentCrafted: recent ? structuredClone(recent.scopes) : null,
      playerSettings: new Map(events.filter(e => e.kind === 'player_settings').map(e => [e.tagKey, e.tag.byteLength])),
      personalTemplates: templates ? { indexed: templates.indexed.size, named: templates.named.size } : null,
      datapackTemplateCount: events.filter(e => e.kind === 'datapack_settings_template').length
    }
  }
  return Object.freeze({ observe, snapshot: () => [...latest.values()].map(({ event }) => structuredClone(event)), passiveState,
    reset: () => { clearPartial(); latest.clear(); storedLength = 0 } })
}

module.exports = { CHANNEL, CHANNEL_VERSION, JAR_SHA256, PART_SIZE,
  decodePackSophisticatedCorePlay, createPackSophisticatedCoreObserver }
