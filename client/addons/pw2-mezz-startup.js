'use strict'

const { CHANNEL, VERSION, createPw2MezzConfigIdentitySession } = require('./pw2-mezz-config')
const { createPw2MezzChunkObserver } = require('./pw2-mezz-chunks')

// Detached PW2 startup projection. Explicit validated specimens only.
// Received booleans never affect permissions; the server remains authoritative.
function createPw2MezzStartupObserver ({ identityProof, chunkProof } = {}) {
  const identity = createPw2MezzConfigIdentitySession(identityProof)
  const schema = createPw2MezzChunkObserver(chunkProof)
  let closed = false
  return Object.freeze({
    observe (frame) {
      if (closed) throw new Error('MezzConfig startup observer closed')
      if (!Buffer.isBuffer(frame) || frame.length === 0) throw new Error('Invalid MezzConfig startup frame')
      if (frame[0] === 0) return identity.receive(frame)
      if (frame[0] !== 1) throw new Error('Unexpected MezzConfig startup discriminator')
      if (!identity.hasIdentity()) throw new Error('MezzConfig snapshot arrived before server identity')
      return schema.observe(frame)
    },
    snapshot () {
      return Object.freeze({ identityObserved: identity.hasIdentity(), schemaObserved: schema.hasSnapshot() })
    },
    disconnect () {
      closed = true
      identity.disconnect()
      schema.disconnect()
    }
  })
}

module.exports = { CHANNEL, VERSION, createPw2MezzStartupObserver }
