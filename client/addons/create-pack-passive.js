'use strict'

const { Reader } = require('../codecs')
const { CHANNEL, VERSION, IMPLEMENTED, createCreateIdleAdapter, planGraphRepairs } = require('./create-network-idle')
const { MINECART_OPCODE, createCreateMinecartObserver } = require('./create-startup-extra')
const { createRailGraphState } = require('./create-rail-graph')
const { createRailTrainState } = require('./create-rail-train')
const STARTUP = Object.freeze([...IMPLEMENTED, MINECART_OPCODE, 85, 87])

// Exact loopback packet router, not a declaration of Create gameplay
// support. No interactive controls and no unconditional protocol responses.
function createExactCreatePassive ({ groups = [] } = {}) {
  const idle = createCreateIdleAdapter()
  const rail = createRailGraphState()
  const trains = createRailTrainState()
  const cart = createCreateMinecartObserver()
  const dispatch = new Map()
  const counts = new Map()
  const clients = new WeakSet()
  let initialSignalGroups = false

  for (const group of groups) {
    if (!Array.isArray(group.ids) || typeof group.observe !== 'function') throw new Error('Invalid Create observer group')
    for (const id of group.ids) {
      if (!Number.isInteger(id) || id < 66 || id > 112 || STARTUP.includes(id) || dispatch.has(id)) {
        throw new Error('Unrecognized or overlapping Create receiver ID: ' + id)
      }
      dispatch.set(id, group.observe)
    }
  }
  function hook (client) {
    if (!client || clients.has(client)) return
    clients.add(client)
    client.on('entity_destroy', ({ entityIds }) => {
      for (const id of entityIds) {
        cart.forget(id)
        for (const group of groups) group.forgetEntity?.(id)
      }
    })
    client.on('respawn', () => {
      cart.reset()
      for (const group of groups) group.resetLevel?.()
    })
  }
  const handler = Object.freeze({
    version: VERSION,
    play (payload, client, report = () => {}) {
      const id = new Reader(payload).byte()
      hook(client)
      if (IMPLEMENTED.includes(id)) {
        idle.handler.play(payload, client, report)
        if (id === 86 && payload[1] === 1) initialSignalGroups = true
        if (id === 95) {
          const snapshot = rail.snapshot()
          // GlobalRailwayManager sends full graphs before the initial edge
          // groups on join. Until then never infer a complete rail replica.
          const plan = planGraphRepairs(idle.state().lastRollCall, { ...snapshot, complete: initialSignalGroups })
          if (plan && (plan.repairGraphNetIds.length || plan.staleGraphNetIds.length)) {
            throw new Error('Create rail roll call differs from the observed replica; repair is not implemented')
          }
        }
      } else if (id === 85 || id === 87) {
        const event = (id === 85 ? rail : trains).observe(payload)
        report('create_' + event.kind, { discriminator: id })
      } else if (id === MINECART_OPCODE) {
        const event = cart.observe(payload)
        report('create_' + event.kind, { discriminator: id })
      } else if (dispatch.has(id)) {
        const event = dispatch.get(id)(payload, client)
        if (!event || typeof event.kind !== 'string') throw new Error('Unconfirmed Create packet observation ' + id)
        report('create_' + event.kind, { discriminator: id })
      } else {
        throw new Error('Unsupported Create clientbound packet ' + id)
      }
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  })
  return Object.freeze({ handler, observed: () => new Map(counts),
    supported: () => [...STARTUP, ...dispatch.keys()].sort((a, b) => a - b),
    initialSignalGroups: () => initialSignalGroups })
}

module.exports = { CHANNEL, VERSION, STARTUP, createExactCreatePassive }
