'use strict'

const { Reader } = require('../codecs')
const MODS = Object.freeze({
  tetracelium: Object.freeze({ version: '1.3.2', sha256: 'd5990d4678fd28ab3a24aee0a5dcaa1c8f2d50e4a764022903bd41b4b9ac0aeb' }),
  mutil: Object.freeze({ version: '6.3.0', sha256: 'a027af93336e820e95072f3d9d913497e3883f7fa487f1381e42023fcd2ec3c8' })
})
const CHANNEL = 'tetracelium:main'
const VERSION = '1'
const HANDS = Object.freeze(['main_hand', 'off_hand', null])

function decodeTetraceliumClientbound (packet) {
  const r = new Reader(packet)
  const id = r.byte()
  if (id === 0) throw new Error('Unexpected serverbound-only Tetracelium TwilightBoltPacket')
  if (id !== 1) throw new Error('Unknown Tetracelium message discriminator ' + id)
  const hand = r.byte()
  if (hand >= HANDS.length) throw new Error('Invalid Tetracelium hand ordinal')
  const target = { x: r.take(4).readFloatBE(), y: r.take(4).readFloatBE(), z: r.take(4).readFloatBE() }
  if (!Object.values(target).every(Number.isFinite)) throw new Error('Non-finite Tetracelium particle target')
  r.finish()
  return Object.freeze({ kind: 'sap_particle', hand: HANDS[hand], target: Object.freeze(target) })
}

function createTetraceliumAdapter () {
  const attached = new WeakSet()
  let last = null
  function resetLevel () { last = null }
  const handler = Object.freeze({
    version: VERSION,
    play (packet, client, report = () => {}) {
      const event = decodeTetraceliumClientbound(packet)
      if (client && typeof client.on === 'function' && !attached.has(client)) {
        attached.add(client)
        client.on('respawn', resetLevel)
        client.on('end', resetLevel)
      }
      last = event
      report('tetracelium_observed', event)
    }
  })
  return Object.freeze({ handler, resetLevel, state: () => Object.freeze({ last }) })
}

module.exports = { MODS, CHANNEL, VERSION, decodeTetraceliumClientbound, createTetraceliumAdapter }
