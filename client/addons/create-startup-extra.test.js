'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { decodeCreateMinecartUpdate, createCreateMinecartObserver, decodeRailwaysStartup } = require('./create-startup-extra')

const frame = text => Buffer.from(text, 'hex')
const empty = frame('4b000002dd0a000000')
const populated = frame(
  '4b000002dd0a00000a0011496e7465726e616c5374616c6c446174610900064d6f74696f6e06000000033fd00000000000000000000000000000' +
  'bfe0000000000000090003506f7306000000033ff8000000000000c00400000000000040080000000000000500055069746368c1f00000050003' +
  '59617742b40000000a0011436f6e6e6563746564436f75706c696e670b0009436f6e6e656374656400000004ffeeddccbbaa9988776655443322' +
  '11000500064c656e6774683ff0000001000b436f6e7472617074696f6e010b00044d61696e0000000400112233445566778899aabbccddeeff0000'
)

test('exact Create packet #75 writer returns empty and populated minecart capabilities', () => {
  assert.deepEqual(decodeCreateMinecartUpdate(empty), { kind: 'minecart_controller_update', entityId: 733, controller: {} })
  const { controller } = decodeCreateMinecartUpdate(populated)
  assert.deepEqual(controller.InternalStallData, { Pos: [1.5, -2.5, 3], Motion: [0.25, 0, -0.5], Yaw: 90, Pitch: -30 })
  assert.deepEqual(controller.ConnectedCoupling, { Main: '00112233-4455-6677-8899-aabbccddeeff',
    Connected: 'ffeeddcc-bbaa-9988-7766-554433221100', Length: 1.875, Contraption: true })
  assert(Object.isFrozen(controller.InternalStallData.Pos))
})

test('minecart observer replaces snapshots, rejects malformed or unrelated data and forgets tracked IDs', () => {
  const observer = createCreateMinecartObserver({ maxEntries: 1 })
  observer.observe(populated)
  assert.throws(() => observer.observe(populated.subarray(0, -1)))
  assert.throws(() => observer.observe(Buffer.concat([empty, Buffer.from([0])])), /trailing/)
  const unknown = Buffer.from(populated); unknown[11] = 0x51
  assert.throws(() => observer.observe(unknown), /unexpected.*field/i)
  assert.equal(observer.state().get(733).ConnectedCoupling.Length, 1.875)
  observer.observe(empty)
  assert.deepEqual(observer.state().get(733), {})
  const next = Buffer.from(empty); next.writeInt32BE(9, 1)
  observer.observe(next)
  assert.deepEqual([...observer.state().keys()], [9])
  observer.forget(9)
  assert.equal(observer.state().size, 0)
  observer.observe(next)
  observer.reset()
  assert.equal(observer.state().size, 0)
})

test("Steam 'n' Rails exact native join messages verify independent raw protocol and mod versions", () => {
  assert.deepEqual(decodeRailwaysStartup(frame('000d')), { kind: 'railways_network_version', version: 13 })
  assert.deepEqual(decodeRailwaysStartup(frame('0305312e372e33')), { kind: 'railways_mod_version', version: '1.7.3' })
  assert.throws(() => decodeRailwaysStartup(frame('000e')), /network version/)
  assert.throws(() => decodeRailwaysStartup(frame('0305312e372e34')), /mod version/)
  assert.throws(() => decodeRailwaysStartup(frame('0505312e372e33')), /Unimplemented/)
  assert.throws(() => decodeRailwaysStartup(frame('0305312e372e3300')), /trailing/)
})
