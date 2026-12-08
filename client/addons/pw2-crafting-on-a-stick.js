'use strict'

const CHANNEL = 'crafting_on_a_stick:main'
const VERSION = '1.0.0'
const MOD_SHA256 = 'b66dada0efff8ce5e89ecf84fdeb7b38ef4d72f23fb89644dec7065690858eac'
const OPEN_CURIOS = 'open_curios'

// Exact PW2 9.3.0 Forge SimpleChannel: one id byte and no message body.
// The caller must explicitly select the action on an admitted game session.
// This codec does not hold or access a client, register listeners, or write.
function encodePw2CraftingOnAStickAction (action) {
  if (arguments.length !== 1 || action !== OPEN_CURIOS) throw new Error('Expected an explicit Crafting on a Stick open_curios action with no arguments')
  return Buffer.of(0)
}

// Fixture/reference parser for serverbound wire bytes, NOT a client receiver.
// Reject padding even though the Java packet constructor has no fields to read.
function decodePw2CraftingOnAStickServerbound (packet) {
  if (!Buffer.isBuffer(packet) || packet.length !== 1 || packet[0] !== 0) {
    throw new Error('Invalid PW2 Crafting on a Stick serverbound frame')
  }
  return OPEN_CURIOS
}

// A fresh, revocable lease per runSession. Retaining a closed control must
// not retain the network session, its registries or its socket.
function createPw2CraftingOnAStickHandler () {
  let send
  let closed = false
  const actions = Object.freeze({
    openCurios () {
      if (arguments.length !== 0) throw new Error('openCurios takes no arguments')
      if (!send || closed) throw new Error('No active Crafting on a Stick connection')
      send(encodePw2CraftingOnAStickAction(OPEN_CURIOS))
    }
  })
  return Object.freeze({
    version: VERSION,
    play () { throw new Error('Crafting on a Stick has no clientbound PLAY messages') },
    bind (sendIfSpawned) {
      if (send || closed || typeof sendIfSpawned !== 'function') throw new Error('Invalid Crafting on a Stick control binding')
      send = sendIfSpawned
      return actions
    },
    disconnect () { closed = true; send = undefined }
  })
}

module.exports = { CHANNEL, VERSION, MOD_SHA256, OPEN_CURIOS, encodePw2CraftingOnAStickAction,
  decodePw2CraftingOnAStickServerbound, createPw2CraftingOnAStickHandler }
