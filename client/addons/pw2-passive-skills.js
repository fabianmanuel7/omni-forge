'use strict'

const { Reader } = require('../codecs')
const { readField } = require('./pw2-passive-wire')

// Pufferfish's Skills 0.19.2, client/network/packets/in. Each payload has
// its own raw ResourceLocation on the wire (no SimpleChannel opcode).
const events = Object.freeze({
  show_category: '', hide_category: '', new_point: '', skill_update: 's?',
  points_update: 'ii', experience_update: 'iii', exchange_update: 'ii'
})
const PREFIX = 'puffish_skills:'
const channels = Object.freeze(Object.keys(events).map(name => PREFIX + name))
const i32 = r => r.take(4).readInt32BE()
const strings = (r, seen) => {
  const key = r.string(512)
  if (!key || seen.has(key)) throw new Error('Invalid or duplicate skill key')
  seen.add(key)
}
function icon (r) {
  const type = r.count(2)
  if (type === 1) readField(r, 'I')
  else r.resource()
}
function frame (r) {
  if (r.count(1) === 0) r.count(2)
  else {
    if (r.bool()) r.resource()
    r.resource()
    if (r.bool()) r.resource()
    r.resource()
    if (r.bool()) r.resource()
  }
}
function text (r) {
  for (let n = 0; n < 3; n++) readField(r, 'C')
}
function category (r) {
  i32(r); text(r); icon(r)
  r.resource(); i32(r); i32(r); r.count(4)
  // Five pairs for connections, three exchange colors, two for category.
  for (let n = 0; n < 15; n++) i32(r)
  r.bool(); i32(r)
  const definitions = new Set()
  for (let n = r.count(4096); n > 0; n--) {
    strings(r, definitions)
    text(r); frame(r); icon(r); readField(r, 'f')
    for (let i = 0; i < 5; i++) i32(r)
  }
  const skills = new Set()
  for (let n = r.count(8192); n > 0; n--) {
    strings(r, skills)
    i32(r); i32(r)
    if (!definitions.has(r.string(512))) throw new Error('Unknown skill definition')
    r.bool()
  }
  let connections = 0
  for (let section = 0; section < 2; section++) {
    for (let n = r.count(16384); n > 0; n--) {
      if (!skills.has(r.string(512)) || !skills.has(r.string(512))) throw new Error('Unknown skill edge')
      r.bool()
      connections++
    }
  }
  const states = new Set()
  for (let n = r.count(8192); n > 0; n--) {
    strings(r, states)
    r.count(4)
  }
  for (const key of states) if (!skills.has(key)) throw new Error('Unknown skill state')
  const points = i32(r); const spent = i32(r)
  const provider = r.count(2)
  for (let n = [0, 4, 3][provider]; n > 0; n--) i32(r)
  return { definitions: definitions.size, skills: skills.size, connections, states: states.size, points, spent, provider }
}
function readSkillEvent (channel, bytes) {
  if (!channels.includes(channel) || !Buffer.isBuffer(bytes) || !bytes.length || bytes.length > 1024 * 1024) throw new Error('Invalid skill event')
  const r = new Reader(bytes)
  const id = r.resource()
  const kind = channel.slice(PREFIX.length)
  const data = kind === 'show_category' ? category(r) : { values: Array.from(events[kind], op => readField(r, op)) }
  r.finish()
  return Object.freeze({ kind, id, ...data })
}

module.exports = { channels, readSkillEvent }
