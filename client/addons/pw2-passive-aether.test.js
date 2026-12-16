'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { str, integer } = require('../codecs')
const { createAetherProjection } = require('./pw2-passive-aether')

const playerUuid = '00112233-4455-6677-8899-aabbccddeeff'
const moaUuid = 'ffeeddcc-bbaa-9988-7766-554433221100'
const fromHex = text => Buffer.from(text, 'hex')
const i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
const frame = (id, ...body) => Buffer.concat([Buffer.of(id), ...body])

// Fixtures encoded offline by Aether 1.5.2 BasePacket.encode into Forge
// 47.4.20 FriendlyByteBuf, prefixed with the registered byte (not live traffic).
const fixtures = [
  ['0001', { kind: 'travel', displayAetherTravel: true }],
  ['0100112233445566778899aabbccddeeff0723616362643233', { kind: 'perkApply', perk: 'developerGlow', playerUuid, hexColor: '#acbd23' }],
  ['0200112233445566778899aabbccddeeff', { kind: 'perkRemove', perk: 'developerGlow', playerUuid }],
  ['030100112233445566778899aabbccddeeff0723616362643233', { kind: 'perkSync', perk: 'developerGlow', entries: [{ playerUuid, hexColor: '#acbd23' }] }],
  ['0500112233445566778899aabbccddeeff06433142324133', { kind: 'perkApply', perk: 'halo', playerUuid, hexColor: 'C1B2A3' }],
  ['0600112233445566778899aabbccddeeff', { kind: 'perkRemove', perk: 'halo', playerUuid }],
  ['070100112233445566778899aabbccddeeff06433142324133', { kind: 'perkSync', perk: 'halo', entries: [{ playerUuid, hexColor: 'C1B2A3' }] }],
  ['0800112233445566778899aabbccddeeff01ffeeddccbbaa9988776655443322110004626c7565', { kind: 'perkApply', perk: 'moaSkin', playerUuid, moaUuid, skinId: 'blue' }],
  ['0900112233445566778899aabbccddeeff', { kind: 'perkRemove', perk: 'moaSkin', playerUuid }],
  ['0a0100112233445566778899aabbccddeeff0004626c7565', { kind: 'perkSync', perk: 'moaSkin', entries: [{ playerUuid, moaUuid: null, skinId: 'blue' }] }],
  ['0b000004d2000004d3ffffffff', { kind: 'cloudMinion', entityId: 1234, rightId: 1235, leftId: -1 }],
  ['0c000004d200000014', { kind: 'healthReset', entityId: 1234, value: 20 }],
  ['0d00', { kind: 'leavingAether', leaving: false }],
  ['0e000004d201', { kind: 'moaInteract', playerId: 1234, mainHand: true }],
  ['0f0e7b2274657874223a22536f6c227d00005dc0', { kind: 'openSunAltar', name: '{"text":"Sol"}', timeScale: 24000 }],
  ['10', { kind: 'portalTravelSound' }],
  ['11000004d2', { kind: 'queenDialogue', queenId: 1234 }],
  ['12000004d2000004d3', { kind: 'remountAerbunny', vehicleId: 1234, aerbunnyId: 1235 }],
  ['13000004d200', { kind: 'invisibility', playerId: 1234, invisible: false }],
  ['14000004d2000004d3', { kind: 'setVehicle', passengerId: 1234, vehicleId: 1235 }],
  ['1501', { kind: 'toolDebuff', debuffTools: true }],
  ['16000004d23fc0000000000000bfd0000000000000', { kind: 'zephyrSnowballHit', entityId: 1234, xSpeed: 0.125, zSpeed: -0.25 }],
  ['290000002a0a7365744a756d70696e67000000030100', { kind: 'playerSync', entityId: 42, field: 'setJumping', value: false }],
  ['290000002a107365744c61737452696464656e4d6f610000000401ffeeddccbbaa99887766554433221100', { kind: 'playerSync', entityId: 42, field: 'setLastRiddenMoa', value: moaUuid }],
  ['290000002a107365744c61737452696464656e4d6f610000000400', { kind: 'playerSync', entityId: 42, field: 'setLastRiddenMoa', value: null }],
  ['290000002a117365744c6966655368617264436f756e740000000001fffffff9', { kind: 'playerSync', entityId: 42, field: 'setLifeShardCount', value: -7 }],
  ['2a0d736574457465726e616c446179000000030101', { kind: 'timeSync', entityId: null, field: 'setEternalDay', value: true }],
  ['2b000004d20f73657450686f656e69784172726f77000000030101', { kind: 'phoenixArrowSync', entityId: 1234, field: 'setPhoenixArrow', value: true }]
]

test('PW2 Aether clientbound packets match the original encoders exactly and never send replies', () => {
  const { read } = createAetherProjection()
  const client = new Proxy({}, { get () { assert.fail('unexpected client access') } })
  for (const [hex, expected] of fixtures) {
    const b = fromHex(hex)
    const event = read(b, client)
    assert.deepEqual(event, { id: b[0], ...expected })
    assert.ok(Object.isFrozen(event))
    for (let n = 0; n < b.length; n++) assert.throws(() => read(b.subarray(0, n), client))
    assert.throws(() => read(Buffer.concat([b, Buffer.of(0)]), client))
  }
})

test('PW2 Aether validates Nitrogen field owners, ordinals, presence and booleans', () => {
  const { read } = createAetherProjection()
  const ints = ['setGoldenDartCount', 'setPoisonDartCount', 'setEnchantedDartCount', 'setRemedyStartDuration', 'setLifeShardCount']
  const bools = ['setHitting', 'setMoving', 'setJumping', 'setGravititeJumpActive', 'setAttackedWithInvisibility',
    'setInvisibilityEnabled', 'setWearingInvisibilityCloak', 'setShouldSyncBetweenClients']
  const player = (field, type, ...values) => frame(41, i32(987), str(field), i32(type), ...values)
  for (const field of [...ints, ...bools, 'setLastRiddenMoa']) {
    const ordinal = ints.includes(field) ? 0 : bools.includes(field) ? 3 : 4
    assert.equal(read(player(field, ordinal, Buffer.of(0))).value, null)
    assert.throws(() => read(player(field, ordinal, Buffer.of(2))))
    assert.throws(() => read(player(field, ordinal === 0 ? 3 : 0, Buffer.of(0))))
    assert.throws(() => read(frame(43, i32(987), str(field), i32(ordinal), Buffer.of(0))))
    assert.throws(() => read(frame(42, str(field), i32(ordinal), Buffer.of(0))))
  }
  for (const field of ints) {
    for (const n of [-2147483648, 0, 2147483647]) assert.equal(read(player(field, 0, Buffer.of(1), i32(n))).value, n)
  }
  for (const field of bools) {
    for (const n of [0, 1]) assert.equal(read(player(field, 3, Buffer.of(1, n))).value, Boolean(n))
    assert.throws(() => read(player(field, 3, Buffer.of(1, 2))))
  }
  for (const field of ['setPhoenixArrow', 'setEternalDay', 'toString', '__proto__', '\uFEFFsetHitting', 'setMoving\0']) {
    assert.throws(() => read(player(field, 3, Buffer.of(0))))
  }
})

test('PW2 Aether bounds maps, item NBT, text and numeric inputs; rejects client-only sends', () => {
  const { read } = createAetherProjection()
  for (const id of [3, 7, 10]) {
    assert.deepEqual(read(Buffer.of(id, 0)).entries, [])
    assert.throws(() => read(frame(id, integer(4097))))
    assert.throws(() => read(frame(id, Buffer.of(128, 0))))
  }
  const row = Buffer.concat([Buffer.alloc(16), str('ffffff')])
  assert.throws(() => read(frame(3, Buffer.of(2), row, row)))
  assert.throws(() => read(frame(8, Buffer.alloc(16), Buffer.of(2), str('blue'))))
  assert.throws(() => read(frame(1, Buffer.alloc(16), Buffer.of(1, 255))))
  assert.throws(() => read(frame(5, Buffer.alloc(16), str('a'.repeat(513)))))
  assert.equal(read(Buffer.of(4, 0)).item, null)
  const b = fromHex('04018101020a0000030001410000000100')
  const item = read(b).item
  b.fill(0)
  assert.deepEqual(item, { itemId: 129, count: 2, nbt: fromHex('0a0000030001410000000100') })
  for (const bad of ['0402', '040101ff00', '040101010a0000', '04010101020000']) assert.throws(() => read(fromHex(bad)))
  for (const json of ['null', '{', '[]']) assert.throws(() => read(frame(15, str(json), i32(24000))))
  for (const n of [Infinity, -Infinity, NaN]) {
    const bad = Buffer.alloc(8); bad.writeDoubleBE(n)
    assert.throws(() => read(frame(22, i32(5), Buffer.alloc(8), bad)))
  }
  for (let id = 23; id <= 255; id++) {
    if (id < 41 || id > 43) assert.throws(() => read(Buffer.of(id)), /discriminator/)
  }
  assert.throws(() => read(null))
  assert.throws(() => read(Buffer.alloc(1024 * 1024 + 1)))
})

test('PW2 Aether does not accumulate a quota across observations or leak state into reconnects', () => {
  const a = createAetherProjection()
  const b = createAetherProjection()
  const p = fromHex('290000002a0a7365744a756d70696e67000000030100')
  for (let i = 0; i < 10000; i++) {
    p[p.length - 1] = i & 1
    assert.equal(a.read(p).value, !!(i & 1))
  }
  a.close()
  a.close()
  assert.throws(() => a.read(p), /closed/)
  assert.equal(b.read(p).value, true)
})
