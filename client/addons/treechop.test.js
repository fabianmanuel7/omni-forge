'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { str } = require('../codecs')
const { MOD_ID, MOD_VERSION, CHANNEL, CHANNEL_VERSION, SHA256, IDS, decodeTreeChopClientbound,
  createTreeChopReceiveAdapter } = require('./treechop')

const settings = Buffer.from('1a00000005000100010001020e494e564552545f46454c4c494e4702030000040101', 'hex')
const permissions = Buffer.from('64000000030100020e494e564552545f46454c4c494e470001', 'hex')
const chops = Buffer.from('8fffffecc000351fec0a000003000f556e63686f707065645261646975730000000703000553686170650000000803000d4f726967696e616c53746174650000004c06000d537570706f7274466163746f72402180000000000003000543686f70730000000303000b4d61784e756d43686f70730000000a00', 'hex')

function i32 (value) {
  const out = Buffer.alloc(4)
  out.writeInt32BE(value)
  return out
}
function blockPos (x, y, z) {
  const out = Buffer.alloc(8)
  out.writeBigUInt64BE((BigInt.asUintN(26, BigInt(x)) << 38n) |
    (BigInt.asUintN(26, BigInt(z)) << 12n) | BigInt.asUintN(12, BigInt(y)))
  return out
}
function intTag (name, number) {
  const str = Buffer.from(name)
  const prefix = Buffer.alloc(3)
  prefix[0] = 3
  prefix.writeUInt16BE(str.length, 1)
  return Buffer.concat([prefix, str, i32(number)])
}
function defaultChops (pos = chops.subarray(1, 9), shape = 0) {
  return Buffer.concat([Buffer.from([IDS.update]), pos, Buffer.from([10, 0, 0]),
    intTag('OriginalState', 76), intTag('Chops', 3), intTag('Shape', shape), Buffer.from([0])])
}

test('matches exact build metadata and actual unsigned Forge discriminators', () => {
  assert.equal(MOD_ID, 'treechop')
  assert.equal(MOD_VERSION, '0.19.0')
  assert.equal(CHANNEL, 'minecraft:treechop-channel')
  assert.equal(CHANNEL_VERSION, '7')
  assert.equal(SHA256, '219fbe5bf8d862dc7b524ca5a0151f66bba4d53a01010858e136a9e8c4d55d4f')
  assert.deepEqual(IDS, { request: 163, confirm: 26, permissions: 100, update: 143 })
  assert.throws(() => decodeTreeChopClientbound(Buffer.from([163])), /serverbound-only/)
})

test('decodes the actual Java confirmation for all field kinds and all event outcomes', () => {
  assert.deepEqual(decodeTreeChopClientbound(settings), {
    kind: 'confirm_settings',
    entries: [
      { field: 'choppingEnabled', value: true, event: 'accept' },
      { field: 'fellingEnabled', value: false, event: 'deny' },
      { field: 'sneakBehavior', value: 'INVERT_FELLING', event: 'silent' },
      { field: 'treeMustHaveLeaves', value: false, event: 'accept' },
      { field: 'chopInCreativeMode', value: true, event: 'deny' }
    ]
  })
})

test('decodes Java permissions and permits two distinct allowable values for a field', () => {
  const expected = [
    { field: 'fellingEnabled', value: false },
    { field: 'sneakBehavior', value: 'INVERT_FELLING' },
    { field: 'choppingEnabled', value: true }
  ]
  assert.deepEqual(decodeTreeChopClientbound(permissions), { kind: 'permissions', entries: expected })
  const both = Buffer.from([IDS.permissions, 0, 0, 0, 2, 0, 0, 0, 1])
  assert.deepEqual(decodeTreeChopClientbound(both).entries, [
    { field: 'choppingEnabled', value: false }, { field: 'choppingEnabled', value: true }
  ])
})

test('decodes authentic Java chopped-log NBT and exact fallback parameters', () => {
  assert.deepEqual(decodeTreeChopClientbound(chops), {
    kind: 'update_chops', position: { x: -77, y: -20, z: 849 },
    chops: { originalStateId: 76, chops: 3, shapeOrdinal: 8, unchoppedRadius: 7,
      maxNumChops: 10, supportFactor: 8.75, clientSupportFactor: 8 }
  })
  const input = blockPos(-33554432, 2047, 33554431)
  const result = decodeTreeChopClientbound(defaultChops(input, 55))
  assert.deepEqual(result.position, { x: -33554432, y: 2047, z: 33554431 })
  assert.deepEqual(result.chops, { originalStateId: 76, chops: 3, shapeOrdinal: 55, unchoppedRadius: 8,
    maxNumChops: 7, supportFactor: 7, clientSupportFactor: 7 })
})

test('rejects unknown, truncated, noncanonical or malformed state', () => {
  const badBehavior = Buffer.concat([Buffer.from([IDS.confirm]), i32(1), Buffer.from([2]), str('UNKNOWN'), Buffer.from([0])])
  const badEvent = Buffer.concat([Buffer.from([IDS.confirm]), i32(1), Buffer.from([0, 0, 3])])
  const badBool = Buffer.concat([Buffer.from([IDS.permissions]), i32(1), Buffer.from([0, 2])])
  const badField = Buffer.concat([Buffer.from([IDS.permissions]), i32(1), Buffer.from([6, 1])])
  const duplicate = Buffer.concat([Buffer.from([IDS.permissions]), i32(2), Buffer.from([0, 1, 0, 1])])
  const invalidCount = Buffer.concat([Buffer.from([IDS.permissions]), i32(-1)])
  assert.throws(() => decodeTreeChopClientbound(badBehavior), /sneaking behavior/)
  assert.throws(() => decodeTreeChopClientbound(badEvent), /confirmation event/)
  assert.throws(() => decodeTreeChopClientbound(badBool), /Invalid boolean/)
  assert.throws(() => decodeTreeChopClientbound(badField), /settings field/)
  assert.throws(() => decodeTreeChopClientbound(duplicate), /Duplicate/)
  assert.throws(() => decodeTreeChopClientbound(invalidCount), /list count/)
  assert.throws(() => decodeTreeChopClientbound(chops.subarray(0, -1)), /truncated TreeChop/)
  const trailingZeroInsideField = defaultChops()
  assert.equal(trailingZeroInsideField.at(-2), 0)
  assert.throws(() => decodeTreeChopClientbound(trailingZeroInsideField.subarray(0, -1)), /truncated TreeChop/)
  const unknownNestedData = Buffer.from('0a0009466f726765446174610900017803000000010000000100', 'hex')
  const blockWithAdditionalData = Buffer.concat([trailingZeroInsideField.subarray(0, -1), unknownNestedData, Buffer.from([0])])
  assert.deepEqual(decodeTreeChopClientbound(blockWithAdditionalData), decodeTreeChopClientbound(trailingZeroInsideField))
  assert.throws(() => decodeTreeChopClientbound(defaultChops(undefined, 56)), /Invalid range/)
  assert.throws(() => decodeTreeChopClientbound(defaultChops().subarray(0, 10)), /NBT/)
  assert.throws(() => decodeTreeChopClientbound(Buffer.concat([settings, Buffer.from([0])])), /trailing/)
  assert.throws(() => decodeTreeChopClientbound(Buffer.from([255])), /Unknown/)
})

test('records authoritative confirmation after DENY, replaces permissions, and never writes replies', () => {
  const adapter = createTreeChopReceiveAdapter()
  const reports = []
  const client = { write () { assert.fail('receive-only decoder cannot send a packet') } }
  for (const packet of [settings, permissions, chops]) {
    assert.equal(adapter.handler.play(packet, client, (...report) => reports.push(report)), undefined)
  }
  let state = adapter.state()
  assert.deepEqual(reports, [
    ['treechop_settings_observed', { count: 5 }],
    ['treechop_permissions_observed', { count: 3 }],
    ['treechop_block_observed', { x: -77, y: -20, z: 849, chops: 3 }]
  ])
  assert.equal(state.effectiveSettings.get('fellingEnabled'), false)
  assert.equal(state.lastConfirmation[1].event, 'deny')
  assert.equal(state.blockStates.get('-77,-20,849').chops.chops, 3)
  assert.equal(state.received, 3)
  assert.equal(state.permissions.length, 3)
  adapter.handler.play(Buffer.from([IDS.permissions, 0, 0, 0, 0]), client)
  state = adapter.state()
  assert.deepEqual(state.permissions, [])
  assert.equal(state.effectiveSettings.size, 5)
  assert.equal(createTreeChopReceiveAdapter().state().received, 0)
  assert.throws(() => adapter.handler.play(Buffer.from([1]), client))
  assert.equal(adapter.state().received, 4)
})

test('bounds retained block snapshots independently of settings state', () => {
  const adapter = createTreeChopReceiveAdapter()
  adapter.handler.play(settings)
  for (let i = 0; i < 520; i++) adapter.handler.play(defaultChops(blockPos(i, 50, 50)))
  const state = adapter.state()
  assert.equal(state.blockStates.size, 512)
  assert.equal(state.blockStates.has('7,50,50'), false)
  assert.equal(state.blockStates.has('8,50,50'), true)
  assert.equal(state.effectiveSettings.size, 5)
  state.blockStates.clear()
  assert.equal(adapter.state().blockStates.size, 512)
})
