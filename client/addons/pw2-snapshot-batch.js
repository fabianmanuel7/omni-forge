'use strict'

const { Reader, RESOURCE, MAX_PACKET } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { registries } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const { projectPw2BlockItemRemaps } = require('./pw2-block-item-remaps')
const { FLUID, FLUID_TYPE, projectPw2FluidRegistry } = require('./pw2-fluid-registries')
const { SOUND_EVENT, projectPw2SoundEvents } = require('./pw2-stock-sound')

const STOCK = new Map(registries.map(row => [row.name, Object.freeze({ ...row })]))
const STOCK_REGISTRY_COUNT = 28
const MAX_BATCH_BYTES = 2 * 1024 * 1024
const STOCK_ROWS = [...STOCK.values()].reduce((n, row) => n + row.entries, 0)

const ITEM = 'minecraft:item'
const BLOCK = 'minecraft:block'

class StockRegistryReader extends Reader {
  resource () {
    const name = this.bytes(256).toString('latin1')
    if (!RESOURCE.test(name) || /\s/.test(name)) throw new Error('Invalid PW2 Forge resource')
    return name
  }

  // readSnapshot calls string only for the override's owning mod ID here.
  string (limit) {
    const name = this.bytes(limit).toString('latin1')
    if (!/^[a-z][a-z0-9_]{0,63}$/.test(name) || /\s/.test(name)) throw new Error('Invalid PW2 Forge override owner')
    return name
  }
}

function snapshotFrame (bytes, expectedName) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_PACKET) throw new Error('Invalid PW2 Forge registry frame size')
  const r = new StockRegistryReader(bytes)
  if (r.count(255) !== 3) throw new Error('Not a PW2 Forge registry frame')
  const name = r.resource()
  const stock = STOCK.get(name)
  if (!stock || name !== expectedName) throw new Error('Unexpected or out-of-order PW2 Forge registry frame: ' + name)
  // Some session IDs vary; allow the maximal VarInt growth per entry from
  // the baseline without assuming a byte-for-byte registry snapshot.
  if (bytes.length > stock.bytes + 4 * stock.entries + 32) throw new Error('Oversized PW2 Forge registry frame: ' + name)
  if (!r.bool()) throw new Error('Missing PW2 Forge snapshot: ' + name)
  const rowCount = r.pos
  if (r.count(stock.entries) !== stock.entries) throw new Error('Unexpected PW2 Forge registry rows: ' + name)
  r.pos = rowCount
  const snapshot = readSnapshot(r)
  let remaps
  if (name === BLOCK || name === ITEM) remaps = projectPw2BlockItemRemaps(name, snapshot)
  else if (snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length) {
    throw new Error('Unsupported PW2 Forge registry remapping: ' + name)
  }
  return { snapshot, remaps }
}

function projectItems (snapshot, remaps) {
  const byName = new Map(snapshot.entries)
  const dense = new Array(byName.size * 2)
  let sparse
  for (const [name, id] of byName) {
    if (id < dense.length) dense[id] = name
    else (sparse ??= new Map()).set(id, name)
  }
  const row = (id, name) => name === undefined ? undefined : Object.freeze({ id, name })
  return Object.freeze({
    registry: ITEM,
    count: byName.size,
    getById (id) {
      if (!Number.isInteger(id) || id < 0) return undefined
      return row(id, id < dense.length ? dense[id] : sparse?.get(id))
    },
    getByName (name) {
      const id = byName.get(name)
      return id === undefined ? undefined : row(id, name)
    },
    alias: remaps.alias,
    override: remaps.override,
    behaviorApplied: false
  })
}

function stockProjectionPlan () {
  return new Map([
    [ITEM, projectItems],
    [FLUID, snapshot => projectPw2FluidRegistry(FLUID, snapshot)],
    [FLUID_TYPE, snapshot => projectPw2FluidRegistry(FLUID_TYPE, snapshot)],
    [SOUND_EVENT, projectPw2SoundEvents]
  ])
}

// Offline laboratory candidate. The provided order is the exact same-boot
// captured wire sequence, not a client-side guess or fixed across boots.
// Projector callbacks are trusted local code, must be side-effect-free and
// return detached immutable views. Projectors receive only structural records,
// never a client/session or raw frame. No ACK or registration is exposed.
function createPw2SnapshotBatch (order, projectors = stockProjectionPlan()) {
  if (!Array.isArray(order) || STOCK.size !== STOCK_REGISTRY_COUNT ||
      order.length !== STOCK_REGISTRY_COUNT || new Set(order).size !== STOCK_REGISTRY_COUNT ||
      order.some(name => !STOCK.has(name))) throw new Error('Expected the exact 28 PW2 Forge registry names')
  if (!(projectors instanceof Map) || projectors.size > STOCK.size) throw new Error('Invalid PW2 Forge projector plan')
  const plan = new Map(projectors)
  for (const [name, projector] of plan) {
    if (!STOCK.has(name) || typeof projector !== 'function') throw new Error('Invalid PW2 Forge registry projector')
  }
  const queue = Object.freeze([...order])
  const staged = new Map()
  let frameCount = 0
  let byteCount = 0
  let rowCount = 0
  let broken = false
  let published

  function abort (error) {
    broken = true
    staged.clear()
    plan.clear()
    throw error
  }

  function stage (frame) {
    if (published || broken) throw new Error('PW2 Forge registry batch is closed')
    try {
      if (frameCount >= queue.length) throw new Error('Too many PW2 Forge registry frames')
      if (!Buffer.isBuffer(frame) || byteCount + frame.length > MAX_BATCH_BYTES) {
        throw new Error('PW2 Forge aggregate snapshot bytes exceed bound')
      }
      const name = queue[frameCount]
      const { snapshot, remaps } = snapshotFrame(frame, name)
      const projector = plan.get(name)
      if (projector) {
        const view = projector(snapshot, remaps)
        if (!view || view.registry !== name || !Object.isFrozen(view) || Buffer.isBuffer(view) ||
            view instanceof Map || view === snapshot || typeof view.then === 'function') {
          throw new Error('Invalid PW2 Forge registry projection: ' + name)
        }
        staged.set(name, view)
      }
      byteCount += frame.length
      rowCount += snapshot.entries.size
      ++frameCount
    } catch (error) {
      abort(error)
    }
  }

  function finish () {
    if (published) return published
    if (broken) throw new Error('PW2 Forge registry batch is closed')
    if (frameCount !== queue.length || rowCount !== STOCK_ROWS || staged.size !== plan.size) {
      abort(new Error('Incomplete PW2 Forge registry batch'))
    }
    plan.clear()
    published = Object.freeze({
      structuralFrames: frameCount,
      structuralRows: rowCount,
      wireBytes: byteCount,
      projectedNames: Object.freeze([...staged.keys()]),
      // An unknown registry is not a usable empty lookup.
      getProjection (name) {
        if (!staged.has(name)) throw new Error('PW2 Forge registry has no semantic projector: ' + name)
        return staged.get(name)
      },
      playAdmissionVerified: false
    })
    return published
  }

  return Object.freeze({ stage, finish })
}

module.exports = { createPw2SnapshotBatch, stockProjectionPlan, MAX_BATCH_BYTES }
