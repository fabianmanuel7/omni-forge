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

module.exports = { CHANNEL, VERSION, MOD_SHA256, OPEN_CURIOS, encodePw2CraftingOnAStickAction, decodePw2CraftingOnAStickServerbound }
