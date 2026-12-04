'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { IMPLEMENTED, decodeCreateIdle, createCreateIdleAdapter, planGraphRepairs } = require('./create-network-idle')

const buf = text => Buffer.from(text, 'hex')
const groupId = '00112233-4455-6677-8899-aabbccddeeff'
const GOLDEN = {
  speed: '43',
  signalAdd: '56010100112233445566778899aabbccddeeff0106',
  signalRemove: '56000100112233445566778899aabbccddeeff00',
  signalEmpty: '56010000',
  railRoll: '5f0400000011fffffffe0000001580000000',
  persistent: '54000001410a00000a0011437265617465546f6f6c626f78446174610800096f776e65724e616d65000941c080eda0bdedba83030006616e63686f72ffffffef0000'
}

test('consumes exact original Java passive-packet goldens, including modified UTF', () => {
  assert.deepEqual(IMPLEMENTED, [67, 84, 86, 95])
  assert.deepEqual(decodeCreateIdle(buf(GOLDEN.speed)), { discriminator: 67, kind: 'server_speed' })
  assert.deepEqual(decodeCreateIdle(buf(GOLDEN.signalAdd)),
    { discriminator: 86, kind: 'signal_groups', add: true, groups: [{ id: groupId, color: 'cyan' }] })
  assert.deepEqual(decodeCreateIdle(buf(GOLDEN.signalRemove)),
    { discriminator: 86, kind: 'signal_groups', add: false, groups: [{ id: groupId }] })
  assert.deepEqual(decodeCreateIdle(buf(GOLDEN.signalEmpty)),
    { discriminator: 86, kind: 'signal_groups', add: true, groups: [] })
  assert.deepEqual(decodeCreateIdle(buf(GOLDEN.railRoll)), {
    discriminator: 95, kind: 'rail_roll_call', graphs: [
      { netId: 17, checksum: -2 }, { netId: 21, checksum: -2147483648 }
    ]
  })
  const entity = decodeCreateIdle(buf(GOLDEN.persistent))
  assert.equal(entity.entityId, 321)
  assert.equal(entity.nbt.type, 'compound')
  const toolbox = entity.nbt.value.CreateToolboxData
  assert.equal(toolbox.type, 'compound')
  assert.deepEqual(toolbox.value.anchor, { type: 'int', value: -17 })
  assert.deepEqual(toolbox.value.ownerName, { type: 'string', value: 'A\0🚃' })
})

test('retains relevant headless state without any writes or graph outbox', () => {
  const { handler, state } = createCreateIdleAdapter()
  const client = { write: () => assert.fail('This partial decoder must not send') }
  const events = []
  for (const key of ['speed', 'signalAdd', 'signalEmpty', 'railRoll', 'persistent']) {
    handler.play(buf(GOLDEN[key]), client, (...args) => events.push(args))
  }
  assert.equal(state().observed, 5)
  assert.equal(state().speedSamples, 1)
  assert.equal(state().signalGroups.get(groupId), 'cyan')
  assert.equal(state().lastRollCall.graphs.length, 2)
  assert.equal(state().lastPersistentSnapshot.entityId, 321)
  assert.deepEqual(events.at(-1), ['create_persistent_snapshot', { entityId: 321, observed: 5 }])
  state().signalGroups.clear()
  assert.equal(state().signalGroups.size, 1)
  handler.play(buf(GOLDEN.signalRemove), client)
  assert.equal(state().signalGroups.size, 0)
  assert.equal(planGraphRepairs(state().lastRollCall), null)
  // A real complete caller-supplied replica can calculate a plan, never send.
  assert.deepEqual(planGraphRepairs(state().lastRollCall, { complete: true,
    graphs: new Map([[17, new Set([-1, -2, 1])], [99, new Set([4])]]) }),
  { repairGraphNetIds: [21], staleGraphNetIds: [99] })
  assert.deepEqual(planGraphRepairs(state().lastRollCall, { complete: true,
    graphs: new Map([[21, new Set([2147483647, 1])], [17, new Set([5])]]) }),
  { repairGraphNetIds: [17], staleGraphNetIds: [] })
})

test('rejects unknown, graph/train, wrong direction, malformed and trailing frames', () => {
  for (const [hex, message] of [
    ['55', /Unimplemented/], ['57', /Unimplemented/], ['2c', /Serverbound/], ['ff', /Unsupported/],
    ['4300', /trailing/], ['5f01', /Odd/], ['5f0400000011000000020000001100000003', /Duplicate/],
    ['5f0200000011', /Unexpected end/], ['540000000100', /compound/],
    ['54000000010a0000080001780001410000', /trailing/],
    ['54000000010a0000080001780001ff00', /modified UTF/],
    ['54000000010a00000b0001787fffffff00', /Oversized/],
    [GOLDEN.signalAdd.slice(0, -2) + '09', /VarInt/]
  ]) assert.throws(() => decodeCreateIdle(buf(hex)), message)
})
