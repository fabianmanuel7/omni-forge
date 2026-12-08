'use strict'

const { CHANNEL, VERSION, createYungsCaveAdapter } = require('./yungs-cave')

// Per session, per client level; only explicit PW2 profiles should install this.
function createPw2LiveYungsCaveHandler () {
  const adapter = createYungsCaveAdapter()
  let closed = false
  return Object.freeze({
    version: VERSION,
    play (payload, _client, report = () => {}) {
      if (closed) throw new Error('YUNG’s Cave Biomes session closed')
      if (!Buffer.isBuffer(payload) || payload.length > 25) throw new Error('Invalid YUNG’s Cave Biomes frame length')
      // Never pass a network client, coordinates, seed or timing data to telemetry.
      adapter.handler.play(payload, undefined, (event) => report(event, { channel: CHANNEL }))
    },
    tick: adapter.tick,
    state: adapter.state,
    resetLevel: adapter.resetLevel,
    disconnect () {
      closed = true
      adapter.resetLevel()
    }
  })
}

module.exports = { CHANNEL, VERSION, createPw2LiveYungsCaveHandler }
