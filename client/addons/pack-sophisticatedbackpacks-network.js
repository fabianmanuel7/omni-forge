'use strict'

const { Reader, MAX_PACKET } = require('../codecs')

const CHANNEL = 'sophisticatedbackpacks:channel'
const CHANNEL_VERSION = '3.24.67.2109'
const JAR_SHA256 = '1e241870bc8aab7b709847e447156e12abc44d727ed7954b1c618da74347aa3b'
const PART_SIZE = 1048570
const MAX_VIRTUAL = 4 * MAX_PACKET
const RETAINED_ENTRIES = 32

function uuid (r) {
  const hex = r.take(16).toString('hex')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

function compound (r) {
  const start = r.pos
  const type = r.byte()
  if (type === 0) return null
  if (type !== 10) throw new Error('Invalid Backpacks NBT root')
  let nodes = 32768
  const text = () => r.take(r.take(2).readUInt16BE())
  const length = () => {
    const size = r.take(4).readInt32BE()
    if (size < 0 || size > r.buffer.length - r.pos) throw new Error('Invalid Backpacks NBT array size')
    return size
  }
  function walk (tag, depth) {
    if (--nodes < 0 || depth > 48) throw new Error('Backpacks NBT structure exceeds limits')
    if (tag >= 1 && tag <= 6) {
      r.take([0, 1, 2, 4, 8, 4, 8][tag])
    } else if (tag === 7) r.take(length())
    else if (tag === 8) text()
    else if (tag === 9) {
      const element = r.byte()
      const size = length()
      if (element > 12 || (!element && size) || size > nodes) throw new Error('Invalid Backpacks NBT list')
      for (let i = 0; i < size; i++) walk(element, depth + 1)
    } else if (tag === 10) {
      for (let child; (child = r.byte());) {
        text()
        walk(child, depth + 1)
      }
    } else if (tag === 11) r.take(length() * 4)
    else if (tag === 12) r.take(length() * 8)
    else throw new Error('Invalid Backpacks NBT child tag')
  }
  text() // named vanilla 1.20.1 root; retain original modified UTF bytes
  walk(type, 0)
  return Buffer.from(r.buffer.subarray(start, r.pos))
}

const signed = r => r.take(4).readInt32BE()
function finite (number) {
  if (!Number.isFinite(number)) throw new Error('Nonfinite Backpacks effect coordinate/rotation')
  return number
}
function vec3 (r) {
  return Object.freeze({
    x: finite(r.take(8).readDoubleBE()),
    y: finite(r.take(8).readDoubleBE()),
    z: finite(r.take(8).readDoubleBE())
  })
}

function body (r, id) {
  let event
  if (id === 4) {
    event = { id, kind: 'backpack_contents', backpackUuid: uuid(r), tag: compound(r) }
  } else if (id === 9) {
    event = { id, kind: 'client_info', slotIndex: signed(r), tag: compound(r), columnsTaken: signed(r) }
  } else if (id === 12) {
    event = {
      id, kind: 'capture_effect', entityType: r.resource(), tag: compound(r),
      position: vec3(r), collapsePosition: vec3(r),
      yRot: finite(r.take(4).readFloatBE()), xRot: finite(r.take(4).readFloatBE())
    }
  } else {
    throw new Error('Unsupported SophisticatedBackpacks clientbound discriminator ' + id)
  }
  r.finish()
  return event
}

function decodePackSophisticatedBackpacksPlay (packet) {
  const r = new Reader(packet)
  const id = r.byte()
  if (id !== 0) return body(r, id)
  const part = r.bytes(PART_SIZE + 1)
  r.finish()
  if (part.length < 2 || part[0] > 2) throw new Error('Invalid Backpacks split packet')
  return { id, kind: 'fragment', phase: part[0], bytes: Buffer.from(part.subarray(1)) }
}

function createPackSophisticatedBackpacksObserver () {
  const latest = new Map()
  let fragments = []
  let partialLength = 0
  let retainedBytes = 0
  let observed = 0
  function resetPartial () {
    fragments = []
    partialLength = 0
  }
  const detach = event => ({ ...event, tag: event.tag && Buffer.from(event.tag) })
  function observe (packet) {
    try {
      let event = decodePackSophisticatedBackpacksPlay(packet)
      let bytes = packet.length
      if (event.kind === 'fragment') {
        const { phase, bytes: fragment } = event
        if ((phase === 1 && fragments.length) || (phase === 0 && !fragments.length) ||
            (phase !== 2 && fragment.length !== PART_SIZE)) throw new Error('Unexpected Backpacks split packet order')
        partialLength += fragment.length
        if (partialLength > MAX_VIRTUAL) throw new Error('Backpacks fragment reassembly exceeds limits')
        fragments.push(fragment)
        if (phase !== 2) return null
        bytes = partialLength
        const payload = Buffer.concat(fragments, partialLength)
        resetPartial()
        // This virtual stream is separately bounded above, unlike a wire frame.
        const r = new Reader(payload.subarray(0, 0))
        r.buffer = payload
        const id = r.count(255)
        if (id !== 4 && id !== 9) throw new Error('Invalid Backpacks split inner discriminator')
        event = body(r, id)
      }

      const key = event.kind === 'backpack_contents' ? event.kind + ':' + event.backpackUuid : event.kind
      if (latest.has(key)) retainedBytes -= latest.get(key).bytes
      latest.delete(key)
      latest.set(key, { event, bytes })
      retainedBytes += bytes
      observed++
      while (retainedBytes > MAX_VIRTUAL || latest.size > RETAINED_ENTRIES) {
        const oldest = latest.keys().next().value
        retainedBytes -= latest.get(oldest).bytes
        latest.delete(oldest)
      }
      return detach(event)
    } catch (error) {
      resetPartial()
      throw error
    }
  }
  const handler = Object.freeze({
    version: CHANNEL_VERSION,
    play (packet, _client, report = () => {}) {
      const event = observe(packet)
      if (event) report('sophisticatedbackpacks_clientbound_observed', { kind: event.kind, observed })
    }
  })
  return Object.freeze({
    handler,
    observe,
    state: () => ({ observed, latest: Array.from(latest.values(), entry => detach(entry.event)) }),
    reset () {
      resetPartial()
      latest.clear()
      retainedBytes = 0
      observed = 0
    }
  })
}

module.exports = { CHANNEL, CHANNEL_VERSION, JAR_SHA256, PART_SIZE, decodePackSophisticatedBackpacksPlay, createPackSophisticatedBackpacksObserver }
