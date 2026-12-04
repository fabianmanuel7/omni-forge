'use strict'

const { Reader, RESOURCE } = require('../codecs')

const CHANNEL = 'xaerolib:main'
const VERSION = '1.0'
const MOD_VERSION = '1.7.1'
const MOD_SHA256 = 'ed0b37a56c21b7ae7e502697d0ec9ff4290c208ec3e9fdcf303585e58bc340d2'

function modifiedUtf (r) {
  const bytes = r.take(r.take(2).readUInt16BE())
  let result = ''
  const tail = i => {
    if (i >= bytes.length || (bytes[i] & 0xc0) !== 0x80) throw new Error('Invalid XaeroLib NBT UTF')
    return bytes[i] & 63
  }
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]
    if (b > 0 && b < 0x80) result += String.fromCharCode(b)
    else if (b >= 0xc0 && b <= 0xdf) {
      const c = ((b & 31) << 6) | tail(++i)
      if (c && c < 0x80) throw new Error('Overlong XaeroLib NBT UTF')
      result += String.fromCharCode(c)
    } else if (b >= 0xe0 && b <= 0xef) {
      const c = ((b & 15) << 12) | (tail(++i) << 6) | tail(++i)
      if (c < 0x800) throw new Error('Overlong XaeroLib NBT UTF')
      result += String.fromCharCode(c)
    } else throw new Error('Invalid XaeroLib NBT UTF')
  }
  return result
}

function networkNbt (r) {
  if (r.byte() !== 10) throw new Error('Expected XaeroLib compound NBT')
  modifiedUtf(r)
  let budget = 32768
  function count () {
    const n = r.take(4).readInt32BE()
    if (n < 0 || n > budget) throw new Error('Invalid XaeroLib NBT length')
    return n
  }
  function visit (type, depth) {
    if (--budget < 0 || depth > 32) throw new Error('Oversized XaeroLib NBT tree')
    let value
    switch (type) {
      case 1: value = r.take(1).readInt8(); break
      case 2: value = r.take(2).readInt16BE(); break
      case 3: value = r.take(4).readInt32BE(); break
      case 4: value = r.take(8).readBigInt64BE().toString(); break
      case 5: value = r.take(4).readFloatBE(); break
      case 6: value = r.take(8).readDoubleBE(); break
      case 8: value = modifiedUtf(r); break
      case 7: case 11: case 12: {
        const n = count()
        budget -= n
        value = Object.freeze(Array.from({ length: n }, () => type === 7 ? r.take(1).readInt8() :
          type === 11 ? r.take(4).readInt32BE() : r.take(8).readBigInt64BE().toString()))
        break
      }
      case 9: {
        const child = r.byte()
        const n = count()
        if (child > 12 || (!child && n)) throw new Error('Invalid XaeroLib NBT list type')
        value = Object.freeze(Array.from({ length: n }, () => visit(child, depth + 1)))
        break
      }
      case 10:
        value = Object.create(null)
        for (let child; (child = r.byte()) !== 0;) {
          const key = modifiedUtf(r)
          if (Object.hasOwn(value, key)) throw new Error('Duplicate XaeroLib NBT field')
          value[key] = visit(child, depth + 1)
        }
        Object.freeze(value)
        break
      default: throw new Error('Invalid XaeroLib NBT tag')
    }
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Non-finite XaeroLib config value')
    return Object.freeze({ type, value })
  }
  return visit(10, 0).value
}

function field (tags, key, type, optional = false) {
  const tag = tags[key]
  if (tag === undefined && optional) return null
  if (tag?.type !== type) throw new Error('Invalid XaeroLib NBT field: ' + key)
  return tag.value
}

function flag (tags, key) {
  const n = field(tags, key, 1)
  if (n !== 0 && n !== 1) throw new Error('Invalid XaeroLib reset flag')
  return n === 1
}

function decodeXaeroLibClientbound (payload) {
  const r = new Reader(payload)
  const id = r.byte()
  if (id === 0 || id === 1) {
    if (r.byte() !== 1) throw new Error('Invalid XaeroLib notification marker')
    r.finish()
    return Object.freeze({ kind: id === 0 ? 'server_notice' : 'dimension_notice' })
  }
  if (id === 6 || id === 8) throw new Error('Unexpected serverbound-only XaeroLib message')
  if (![2, 3, 4, 5, 7].includes(id)) throw new Error('Unknown XaeroLib discriminator ' + id)
  if ((id === 2 || id === 7) && payload.length > 65536) throw new Error('Oversized XaeroLib config selector')
  const tags = networkNbt(r)
  r.finish()
  let event
  if (id === 2) {
    const raw = field(tags, 'c', 8)
    const channelId = raw.includes(':') ? raw : 'minecraft:' + raw
    if (channelId.length > 512 || !RESOURCE.test(channelId)) throw new Error('Invalid XaeroLib config channel ID')
    event = { kind: 'config_channel', channelId }
  } else if (id === 3 || id === 4) {
    const entries = Object.freeze(Object.entries(field(tags, 'o', 10)).map(([optionId, tag]) => Object.freeze({ optionId, tag })))
    event = id === 3 ? { kind: 'enforced_config', reset: flag(tags, 'r'), entries } :
      { kind: 'profile_edit', profileId: field(tags, 'i', 8), entries }
  } else if (id === 5) {
    const entries = Object.freeze(field(tags, 'e', 9).map(({ type, value }) => {
      if (type !== 10) throw new Error('Invalid XaeroLib profile entry')
      return Object.freeze({ id: field(value, 'i', 8), name: field(value, 'n', 8) })
    }))
    event = { kind: 'profile_info', entries, enforcedProfileId: field(tags, 'd', 8, true), reset: flag(tags, 'r') }
  } else event = { kind: 'profile_delete', profileId: field(tags, 'i', 8) }
  return Object.freeze(event)
}

function createXaeroLibAdapter () {
  const observed = new Map()
  const attached = new WeakSet()
  let currentChannel = null
  let serverNotice = false
  let dimensionNotice = false
  let retainedWireBytes = 0
  function resetLevel () { dimensionNotice = false }
  function resetSession () {
    resetLevel()
    serverNotice = false
    currentChannel = null
    retainedWireBytes = 0
    observed.clear()
  }
  function attach (client) {
    if (!client || typeof client.on !== 'function' || attached.has(client)) return
    attached.add(client)
    client.on('respawn', resetLevel)
    client.on('end', resetSession)
  }
  const handler = Object.freeze({
    version: VERSION,
    play (payload, client, report = () => {}) {
      const event = decodeXaeroLibClientbound(payload)
      attach(client)
      if (event.kind === 'server_notice') serverNotice = true
      else if (event.kind === 'dimension_notice') dimensionNotice = true
      else if (event.kind === 'config_channel') currentChannel = event.channelId
      else {
        const key = JSON.stringify([currentChannel, event.kind])
        if (observed.has(key)) retainedWireBytes -= observed.get(key).size
        observed.delete(key)
        observed.set(key, { event: Object.freeze({ configChannel: currentChannel, ...event }), size: payload.length })
        retainedWireBytes += payload.length
        while (observed.size > 64 || retainedWireBytes > 2 * 1024 * 1024) {
          const first = observed.keys().next().value
          retainedWireBytes -= observed.get(first).size
          observed.delete(first)
        }
      }
      // Config observation only. No profile queries, acknowledgments, permission
      // synthesis, or edits, and no untrusted option/profile contents in reports.
      report('xaerolib_observed', { kind: event.kind, entries: event.entries?.length })
    }
  })
  return Object.freeze({ handler, resetLevel, resetSession, state: () => Object.freeze({
    serverNotice, dimensionNotice, currentChannel, retainedWireBytes,
    observed: Object.freeze([...observed.values()].map(({ event }) => event))
  }) })
}

module.exports = { CHANNEL, VERSION, MOD_VERSION, MOD_SHA256, decodeXaeroLibClientbound, createXaeroLibAdapter }
