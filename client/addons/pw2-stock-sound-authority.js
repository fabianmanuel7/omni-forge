'use strict'

const { RESOURCE } = require('../codecs')
const { SOUND_EVENT_ROWS, projectPw2SoundEvents, decodePw2StockSound } = require('./pw2-stock-sound')

const PW2_SOUND_AUTHORITY_MAX = 1024 * 1024
const PW2_SOUND_MANIFEST_MAX = 4096
const PW2_SOUND_BODY_MAX = 576
const MAX_ID = 0x7ffffffe
const REGISTERED = 'create:cardboard_bonk'
const INLINE = 'omniforge:synthetic_sound'
const SEED = 0x0102030405060708n
const MANIFEST_HEADER = 'file\tmode\tholder\tname\tregistryId\twireHolder\tbodyBytes\n'
const SPECIMENS = Object.freeze(['registered', 'inline'].flatMap(holder =>
  ['position', 'entity'].map(mode => Object.freeze({ holder, mode, file: `stock-sound-${mode}-${holder}.bin` }))))
const PW2_SOUND_SPECIMENS = Object.freeze(SPECIMENS.map(({ file }) => file))

function bounded (body, limit, label) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > limit) {
    throw new Error('Missing or oversized original PW2 sound ' + label)
  }
  return body
}

function parseAuthority (body) {
  const bytes = bounded(body, PW2_SOUND_AUTHORITY_MAX, 'authority')
  const lines = Buffer.prototype.toString.call(bytes, 'latin1').split('\n')
  if (lines.pop() !== '' || lines.shift() !== 'name\tid' || lines.length !== SOUND_EVENT_ROWS) {
    throw new Error('Invalid PW2 sound authority table')
  }
  const ids = new Set()
  const byName = new Map()
  let previous = ''
  for (const line of lines) {
    const [name, wire, ...rest] = line.split('\t')
    if (rest.length || name.length > 256 || !RESOURCE.test(name) || name <= previous) {
      throw new Error('Invalid, duplicate or out-of-order PW2 sound authority name')
    }
    const id = Number(wire)
    if (!/^(?:0|[1-9][0-9]{0,9})$/.test(wire) || id > MAX_ID || ids.has(id)) {
      throw new Error('Invalid or duplicate PW2 sound authority ID')
    }
    previous = name
    ids.add(id)
    byName.set(name, id)
  }
  if (!byName.has(REGISTERED)) throw new Error('Missing stock registered PW2 sound witness in authority')
  return byName
}

function matchesOriginal (packet, mode, holder, id) {
  if (packet.kind !== mode || packet.sound.kind !== holder || packet.source !== 'block' ||
      packet.volume !== 0.75 || packet.pitch !== 1.25 || packet.seed !== SEED) return false
  if (mode === 'position') {
    if (packet.x !== 1.25 || packet.y !== 64.5 || packet.z !== -2.75) return false
  } else if (packet.entityId !== 4242) return false
  return holder === 'registered'
    ? packet.sound.name === REGISTERED && packet.sound.id === id
    : packet.sound.name === INLINE && packet.sound.fixedRange === 12.5
}

// Detached packet data only: no handler, entity action, audio, or registry
// admission. The actual frame must match the independent same-boot native
// Forge/BuiltIn/Holder table, then the four original writer specimens.
function makePw2SoundEventInstaller (authority, manifest, samples) {
  const byName = parseAuthority(authority)
  if (!samples || Object.getPrototypeOf(samples) !== Object.prototype ||
      Reflect.ownKeys(samples).length !== PW2_SOUND_SPECIMENS.length) {
    throw new Error('Expected all four original PW2 sound specimens')
  }
  const id = byName.get(REGISTERED)
  let expected = MANIFEST_HEADER
  const specimens = SPECIMENS.map(({ file, mode, holder }) => {
    const descriptor = Object.getOwnPropertyDescriptor(samples, file)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) {
      throw new Error('Expected original PW2 sound specimen: ' + file)
    }
    const sample = Buffer.from(bounded(descriptor.value, PW2_SOUND_BODY_MAX, 'specimen ' + file))
    const row = holder === 'registered' ? [REGISTERED, id, id + 1] : [INLINE, -1, 0]
    expected += [file, mode, holder, ...row, sample.length].join('\t') + '\n'
    return { file, mode, holder, sample }
  })
  if (Buffer.compare(bounded(manifest, PW2_SOUND_MANIFEST_MAX, 'manifest'), Buffer.from(expected, 'ascii')) !== 0) {
    throw new Error('PW2 sound writer manifest differs from original authority or specimens')
  }
  return snapshot => {
    const view = projectPw2SoundEvents(snapshot)
    for (const [name, id] of snapshot.entries) {
      if (byName.get(name) !== id) throw new Error('PW2 sound snapshot differs from original authority')
    }
    for (const { file, mode, holder, sample } of specimens) {
      if (!matchesOriginal(decodePw2StockSound(sample, mode, view), mode, holder, id)) {
        throw new Error('PW2 sound body differs from original writer witness: ' + file)
      }
    }
    return view
  }
}

module.exports = { makePw2SoundEventInstaller, PW2_SOUND_AUTHORITY_MAX, PW2_SOUND_MANIFEST_MAX, PW2_SOUND_BODY_MAX, PW2_SOUND_SPECIMENS }
