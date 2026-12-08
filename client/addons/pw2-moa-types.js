'use strict'

const { Reader, str } = require('../codecs')

const MOA_TYPE = 'aether:moa_type'
const HEADER = 'name\tid\tegg\tmaxJumps\tspeedBits\tspawnChance\tmoaTexture\tsaddleTexture\tfile'
const MAX_TSV = 4096
const MAX_BODY = 64
const MAX_ID = 0x7fffffff

// Exact object constructors in Aether 1.5.2 and Lost Aether Content 1.2.3.
// Runtime IDs are intentionally absent. Java float bits preserve the stock
// value exactly, rather than comparing decimal strings or using an epsilon.
const STOCK = new Map()
for (const [mod, color, maxJumps, speed, spawnChance] of [
  ['aether', 'blue', 3, 0.155, 100],
  ['aether', 'white', 4, 0.155, 50],
  ['aether', 'black', 8, 0.155, 25],
  ['lost_aether_content', 'brown', 3, 0.2, 0],
  ['lost_aether_content', 'orange', 2, 0.3, 30]
]) {
  const name = mod + ':' + color
  const directory = mod === 'aether' ? 'textures/entity/mobs/moa/' : 'textures/entity/moa/'
  const f = Buffer.alloc(4)
  f.writeFloatBE(speed)
  STOCK.set(name, Object.freeze({
    name, egg: name + '_moa_egg', maxJumps, speedBits: f.readUInt32BE(), speed: f.readFloatBE(),
    spawnChance, moaTexture: mod + ':' + directory + color + '_moa.png',
    saddleTexture: 'aether:textures/entity/mobs/moa/' + (color === 'black' ? 'black_' : '') + 'moa_saddle.png'
  }))
}

// Input is producer-owned, same-boot TSV, not an inventory provided by the
// server. Verify the native getters' values as well as the distinct ID map.
function nativeTable (input) {
  if (!(Buffer.isBuffer(input) || typeof input === 'string') || input.length > MAX_TSV) {
    throw new Error('Missing or oversized native PW2 moa table')
  }
  const text = Buffer.isBuffer(input) ? input.toString('latin1') : input
  const lines = text.split('\n')
  if (lines.length !== STOCK.size + 2 || lines.pop() !== '' || lines.shift() !== HEADER) {
    throw new Error('Invalid native PW2 moa table header or count')
  }
  const entries = new Map()
  const ids = new Set()
  for (const line of lines) {
    const [name, sid, egg, jumps, bits, chance, texture, saddle, file, ...extra] = line.split('\t')
    const spec = STOCK.get(name)
    const id = Number(sid)
    if (!spec || entries.has(name) || ids.has(id) || !Number.isSafeInteger(id) || id < 0 ||
        id > MAX_ID || sid !== String(id) || extra.length || egg !== spec.egg ||
        jumps !== String(spec.maxJumps) || bits !== String(spec.speedBits) ||
        chance !== String(spec.spawnChance) || texture !== spec.moaTexture || saddle !== spec.saddleTexture ||
        file !== 'moa-type-' + id + '.bin') throw new Error('Invalid native PW2 moa descriptor')
    entries.set(name, Object.freeze({ id, ...spec }))
    ids.add(id)
  }
  return entries
}

function makePw2MoaTypeInstaller (nativeEvidence) {
  const rows = nativeTable(nativeEvidence)
  return snapshot => projectMoaTypes(snapshot, rows)
}

// The live snapshot provides connection-local IDs. Known type names and
// descriptors come only from the audited pack; do not reuse recorded IDs.
function installPw2LiveMoaTypes (snapshot) {
  return projectMoaTypes(snapshot)
}

function projectMoaTypes (snapshot, expectedIds) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== STOCK.size ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unsupported PW2 moa registry layout or remapping')
  }
  const rows = new Map()
  const ids = new Map()
  for (const [name, id] of snapshot.entries) {
    const spec = STOCK.get(name)
    if (!spec || !Number.isInteger(id) || id < 0 || id > MAX_ID || ids.has(id) ||
        (expectedIds && expectedIds.get(name)?.id !== id)) {
      throw new Error(expectedIds ? 'PW2 moa registry and native IDs differ' : 'Invalid PW2 moa registry name or ID')
    }
    const row = expectedIds ? expectedIds.get(name) : Object.freeze({ id, ...spec })
    rows.set(name, row)
    ids.set(id, row)
  }
  return Object.freeze({
      registry: MOA_TYPE, count: rows.size,
      getByName: name => rows.get(name),
      getById: id => ids.get(id),
      // Moa.setMoaType writes MoaType.toString() to DATA_MOA_TYPE_ID
      // (vanilla EntityDataSerializers.STRING). This is *only* the complete
      // value of an assigned type, not a metadata packet, sentinel or packet ID.
      resolveEntityType (body) {
        if (!Buffer.isBuffer(body) || body.length > MAX_BODY) throw new Error('Invalid PW2 moa value length')
        const r = new Reader(body)
        const name = r.bytes(MAX_BODY - 1).toString('latin1')
        r.finish()
        const row = rows.get(name)
        if (!row) throw new Error('Unknown or unassigned PW2 moa entity type')
        return row
      },
      encodeEntityType (row) {
        if (!row || ids.get(row.id) !== row) throw new Error('Expected a member of the PW2 moa registry')
        return str(row.name)
      },
      behaviorApplied: false
  })
}

module.exports = { MOA_TYPE, makePw2MoaTypeInstaller, installPw2LiveMoaTypes }
