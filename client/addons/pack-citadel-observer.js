'use strict'
const { CITADEL_CHANNEL, CITADEL_VERSION, decodePackCitadelPlay } = require('./pack-citadel')
const MOD_ID = 'citadel'
const MOD_VERSION = '2.6.3'

function createCitadelObserver () {
  const recent = new Map()
  const hooked = new WeakSet()
  let received = 0
  const handler = Object.freeze({
    version: CITADEL_VERSION,
    play (body, client, report = () => {}) {
      const event = decodePackCitadelPlay(body)
      if (client && typeof client.on === 'function' && !hooked.has(client)) {
        hooked.add(client)
        client.on('respawn', () => recent.clear())
      }
      // Preserve the newest server state for each audited event family without
      // reproducing graphics, changing a mob, reporting raw NBT or sending data.
      recent.set(event.kind, event)
      received++
      report('citadel_observer_event', { kind: event.kind, received })
    }
  })
  return { handler, state: () => ({ received, recent: new Map(recent) }) }
}
module.exports = { MOD_ID, MOD_VERSION, CHANNEL: CITADEL_CHANNEL, VERSION: CITADEL_VERSION, createCitadelObserver }
