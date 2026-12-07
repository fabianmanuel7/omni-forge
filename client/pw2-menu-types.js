'use strict'

const { createHash } = require('node:crypto')
const { Reader, RESOURCE, integer, str } = require('./codecs')

const PW2_MENU_REGISTRY = 'minecraft:menu'
const PW2_MENU_COUNT = 257
const PW2_MENU_AUTHORITY_MAX = 16 * 1024
const PW2_MENU_SAMPLES_MAX = 64 * 1024
const PW2_MENU_BODY_MAX = 128
const MAX_ID = 0x7fffffff
const MAX_NAME = 128
const VANILLA = 'minecraft:generic_9x1'
const TWILIGHT = 'twilightforest:uncrafting'
const viewProofs = new WeakMap()

function rows (body, header, fields, max, source) {
  if (!Buffer.isBuffer(body) || !body.length || body.length > max) {
    throw new Error('Invalid PW2 menu ' + source + ' size')
  }
  // Native menu authority/witness text is ASCII. latin1 avoids UTF-8 BOM normalization.
  const lines = body.toString('latin1').split('\n')
  if (lines.pop() !== '' || lines.shift() !== header || lines.length !== PW2_MENU_COUNT) {
    throw new Error('Invalid PW2 menu ' + source + ' table')
  }
  let lastName = ''
  return lines.map(line => {
    const row = line.split('\t')
    const name = row[0]
    if (row.length !== fields || name.length > MAX_NAME || !RESOURCE.test(name) || name <= lastName) {
      throw new Error('Invalid, duplicate or out-of-order PW2 menu ' + source + ' name')
    }
    lastName = name
    return row
  })
}

function natural (raw, max, label) {
  if (!/^(?:0|[1-9][0-9]{0,9})$/.test(raw) || Number(raw) > max) {
    throw new Error('Invalid PW2 menu ' + label)
  }
  return Number(raw)
}

function makePw2MenuTypeInstaller (authority) {
  const byName = new Map()
  const byId = new Map()
  for (const [name, rawId] of rows(authority, 'name\tid', 2, PW2_MENU_AUTHORITY_MAX, 'authority')) {
    const id = natural(rawId, MAX_ID, 'type ID')
    if (byId.has(id)) throw new Error('Duplicate PW2 menu type ID')
    const type = Object.freeze({ name, id })
    byName.set(name, type)
    byId.set(id, type)
  }
  if (!byName.has(VANILLA) || !byName.has(TWILIGHT)) {
    throw new Error('PW2 menu authority lacks required vanilla or Twilight specimens')
  }
  const names = Object.freeze([...byName.keys()])
  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== PW2_MENU_COUNT ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
      throw new Error('Expected complete PW2 menu snapshot with no remaps')
    }
    for (const [name, id] of snapshot.entries) {
      if (byName.get(name)?.id !== id || !byName.has(name)) {
        throw new Error('PW2 menu snapshot differs from original authority')
      }
    }
    const view = Object.freeze({
      registry: PW2_MENU_REGISTRY,
      count: PW2_MENU_COUNT,
      getByName: name => byName.get(name),
      getById: id => byId.get(id)
    })
    viewProofs.set(view, names)
    return view
  }
}

function stockTitle (name) {
  if (name === VANILLA) return ['translate', 'container.chest']
  if (name === TWILIGHT) return ['translate', 'container.twilightforest.uncrafting_table']
  return ['text', 'PW2']
}

function verifyPw2NativeMenuTypes (manifest, bodies, view) {
  const names = viewProofs.get(view)
  if (!names) throw new Error('Expected installed PW2 menu type view')
  if (!Buffer.isBuffer(bodies) || !bodies.length || bodies.length > PW2_MENU_SAMPLES_MAX) {
    throw new Error('Invalid PW2 menu body aggregate')
  }
  const table = rows(manifest, 'name\tcontainerId\ttitleKind\ttitle\tbytes\tsha256', 6,
    PW2_MENU_SAMPLES_MAX, 'writer')
  const observations = []
  let start = 0
  for (const [i, [name, rawContainerId, titleKind, title, length, sha256]] of table.entries()) {
    const type = view.getByName(names[i])
    const expectedContainerId = 1 + (i % 127)
    const [expectedTitleKind, expectedTitle] = stockTitle(names[i])
    const containerId = natural(rawContainerId, 127, 'container ID')
    const byteLength = natural(length, PW2_MENU_BODY_MAX, 'body length')
    if (name !== type.name || containerId !== expectedContainerId ||
        titleKind !== expectedTitleKind || title !== expectedTitle) {
      throw new Error('PW2 menu writer table names, positions or titles differ from stock specimens')
    }
    if (!byteLength || start + byteLength > bodies.length || !/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error('Missing or malformed PW2 menu writer body')
    }
    const body = bodies.subarray(start, start + byteLength)
    if (createHash('sha256').update(body).digest('hex') !== sha256) {
      throw new Error('PW2 menu writer digest mismatch for ' + name)
    }
    const reader = new Reader(body)
    const wireContainerId = reader.count(127)
    const wireMenuTypeId = reader.count(MAX_ID)
    const titleBytes = reader.bytes(120)
    reader.finish()
    if (wireContainerId !== containerId || view.getById(wireMenuTypeId) !== type) {
      throw new Error('PW2 menu writer container or registry ID mismatch for ' + name)
    }
    // Only the detached stock fixtures' simple Components are supported. No generic
    // chat parser, metadata normalization, or extra Forge OpenContainer data.
    const canonicalTitle = JSON.stringify({ [expectedTitleKind]: expectedTitle })
    if (!titleBytes.equals(Buffer.from(canonicalTitle, 'utf8'))) {
      throw new Error('PW2 menu writer title differs from exact original for ' + name)
    }
    const encoded = Buffer.concat([integer(containerId), integer(type.id), str(canonicalTitle)])
    if (!body.equals(encoded)) throw new Error('PW2 menu writer byte roundtrip mismatch for ' + name)
    observations.push(Object.freeze({ type, containerId, titleKind, title, byteLength, sha256 }))
    start += byteLength
  }
  if (start !== bodies.length) throw new Error('Unexpected trailing PW2 menu writer aggregate data')
  return Object.freeze(observations)
}

module.exports = {
  PW2_MENU_REGISTRY,
  PW2_MENU_COUNT,
  PW2_MENU_AUTHORITY_MAX,
  PW2_MENU_SAMPLES_MAX,
  PW2_MENU_BODY_MAX,
  makePw2MenuTypeInstaller,
  verifyPw2NativeMenuTypes
}
