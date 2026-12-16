'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { EventEmitter } = require('node:events')
const { integer, str } = require('../codecs')
const { readLoginExtra: read } = require('./pw2-passive-login-extra')
const SUPP = 'supplementaries:channel'
const TF = 'twilightforest:channel'
const MOW = 'mowziesmobs:net'
const rows = ['full', 'gibbous', 'half', 'crescent', 'new'].map((phase, i) =>
  ({ id: 720 + 5 * i, name: 'mowziesmobs:elokosa_paw_' + phase }))
const items = { registry: 'minecraft:item', getById: id => rows.find(v => v.id === id), getByName: key => rows.find(v => v.name === key) }
const pickle = Buffer.concat([Buffer.of(33, 1, 0), Buffer.alloc(16, 0xea)])
const box = Buffer.from('00 00000001 fffffffd ffffffc0 00000000 00000001 00000100 0000000a ffffabcdef123456'.replaceAll(' ', ''), 'hex')
// Signed VarInt -1 is five bytes; positive 1799 gives a 1800-tick cooldown.
const cooldown = (row, ticks = Buffer.of(0xff, 0xff, 0xff, 0xff, 0x0f, 0x87, 0x0e), registry = items.registry) =>
  Buffer.concat([Buffer.of(16), str(registry), integer(row.id), ticks])

test('extra notices match the pinned native channel table and exact pair, reject all prefixes and tails', () => {
  const table = [2, 3].flatMap(n => readFileSync(join(__dirname, '../../evidence/fixtures/pw2-native-packets-' + n + '.tsv'), 'utf8').split('\n'))
  for (const [channel, frame, name] of [
    [SUPP, pickle, 'PicklePacket'], [TF, box, 'AreaProtectionPacket'], [MOW, cooldown(rows[0]), 'MessageAddInProgressCooldown']
  ]) {
    const pin = table.find(s => s.startsWith(channel + '\t' + frame[0] + '\t' + frame[0] + '\t'))
    assert.equal(pin.split('\t')[3].split('.').at(-1), name)
    const result = read(channel, frame, items)
    assert.ok(Object.isFrozen(result) && Object.isFrozen(result.event))
    assert.equal(result.reply, undefined)
    for (const other of [SUPP, TF, MOW]) if (other !== channel) assert.throws(() => read(other, frame, items))
    for (let i = 0; i < frame.length; i++) assert.throws(() => read(channel, frame.subarray(0, i), items))
    assert.throws(() => read(channel, Buffer.concat([frame, Buffer.of(0)]), items))
    assert.throws(() => read(channel, Buffer.concat([Buffer.of(frame[0] | 128, 0), frame.subarray(1)]), items))
  }
})

test('server pickle relay requires two canonical flags and the UUID, but retains no player identity', () => {
  assert.deepEqual(read(SUPP, pickle), { event: { kind: 'supplementaries-pickle', on: true, isJar: false } })
  for (const i of [1, 2]) assert.throws(() => read(SUPP, Buffer.from(pickle).fill(2, i, i + 1)))
  assert.throws(() => read(SUPP, Buffer.of(33, 0, 1)))
})

test('Twilight area is a bounded fixed-width list, normalized box coordinates and one packed position', () => {
  assert.deepEqual(read(TF, box), { event: { kind: 'twilight-area-protection', boxes: 1 } })
  assert.equal(read(TF, Buffer.alloc(13)).event.boxes, 0)
  for (const n of [-1, 1, 0x7fffffff, 4097]) {
    const frame = Buffer.alloc(n === 4097 ? 13 + n * 24 : 13)
    frame.writeInt32BE(n, 1)
    assert.throws(() => read(TF, frame))
  }
  for (const axis of [5, 9, 13]) {
    const bad = Buffer.from(box)
    bad.writeInt32BE(1000, axis)
    assert.throws(() => read(TF, bad), /bounds/)
  }
})

test('Mowzie remaps all five paws and supports negative starts without trusting unknown items, registries or durations', () => {
  for (const row of rows) {
    assert.deepEqual(read(MOW, cooldown(row), items), {
      event: { kind: 'mowzie-paw-cooldown', item: row.name, start: -1, end: 1799 }
    })
  }
  const valid = cooldown(rows[0])
  for (const view of [null, { ...items, registry: 'minecraft:block' }, { ...items, getById: () => ({ id: 720, name: 'minecraft:stone' }) },
    { ...items, getByName: () => rows[1] }]) assert.throws(() => read(MOW, valid, view))
  assert.throws(() => read(MOW, cooldown({ id: 1 }), items))
  assert.throws(() => read(MOW, cooldown(rows[0], undefined, 'minecraft:block'), items))
  for (const ticks of [Buffer.of(0, 0), Buffer.of(3, 2), Buffer.of(0x80, 0, 1), Buffer.of(0xff, 0xff, 0xff, 0xff, 0x10, 7),
    Buffer.of(0x80, 0x80, 0x80, 0x80, 8, 1)]) assert.throws(() => read(MOW, cooldown(rows[0], ticks), items))
})

test('isolated passive profile dispatches each extra only in active PLAY, with no network writes or private fields in reports', () => {
  const { createPassiveProfile, bindPassiveSuite } = require('../pw2-passive-profile')
  const { buildPolicy } = require('../policy')
  const suite = createPassiveProfile()
  const client = new EventEmitter()
  client.write = () => assert.fail('unexpected packet write')
  const policy = buildPolicy(suite.profile, suite.handlers)
  const observations = []
  let ready = false
  bindPassiveSuite(policy, client, { ready: () => ready, shadows: () => false, getItems: () => items })
  const invoke = (key, bytes) => policy.channels.get(key).play(bytes, client, (event, row) => observations.push(row))
  assert.throws(() => invoke(SUPP, pickle))
  ready = true
  for (const [key, bytes] of [[SUPP, pickle], [TF, box], [MOW, cooldown(rows[1])]]) {
    assert.equal(invoke(key, bytes), undefined)
    assert.deepEqual(observations.at(-1), { name: key, id: bytes[0], bytes: bytes.length })
  }
  assert.equal(observations.length, 3)
  client.emit('end')
  assert.throws(() => invoke(TF, box))
})

test('Jade #1 reads only bounded namespace/path plugin settings and never reports server values', () => {
  const config = text => Buffer.concat([Buffer.of(1), str(text)])
  const decode = text => read('jade:networking', config(text))
  assert.deepEqual(decode(''), { event: { kind: 'jade-config', present: false, namespaces: 0, options: 0 } })
  assert.deepEqual(decode('{}'), { event: { kind: 'jade-config', present: true, namespaces: 0, options: 0 } })
  const text = JSON.stringify({ minecraft: { 'item_storage.items_per_line': 9, furnace: true }, mod_id: { 'fluid/type': 'private:"\\😅' } })
  assert.deepEqual(decode(text), { event: { kind: 'jade-config', present: true, namespaces: 2, options: 3 } })
  const frame = config(text)
  for (let i = 0; i < frame.length; i++) assert.throws(() => read('jade:networking', frame.subarray(0, i)))
  for (const bad of ['{', '[]', 'null', 'false', '{"a":"s"}', '{"a":[]}', '{"a":{"key":null}}',
    '{"a":{"key":1e999}}', '{"a":{"key":[1]}}', '{"a":{"key":{"more":true}}}', '{"A":{}}', '{"a":{"spaces bad":1}}',
    '{"a":{},"a":{}}', '{"a":{"x":true,"\\u0078":false}}', '{"__proto__":{}}', '{"a":{"__proto__":"x"}}',
    '{"a": {"x":"private-malformed}', '{"a":{"x":"' + 'x'.repeat(32767) + '"}}']) {
    assert.throws(() => decode(bad), e => !e.message.includes('private-malformed'))
  }
  for (const bad of [Buffer.of(1, 1, 255), Buffer.of(1, 0x80, 0), Buffer.of(1, 0, 0), Buffer.concat([frame, Buffer.of(0)])]) {
    assert.throws(() => read('jade:networking', bad))
  }
})

test('Jade #0 consumes exactly one bounded network NBT; #4 is a boolean, #2/#3 cannot come from the server', () => {
  const jade = b => read('jade:networking', b)
  assert.deepEqual(jade(Buffer.of(0, 10, 0, 0, 0)), { event: { kind: 'jade-data', tagBytes: 4 } })
  assert.equal(jade(Buffer.of(0, 0)).event.tagBytes, 0)
  assert.deepEqual(jade(Buffer.of(4, 1)), { event: { kind: 'jade-overlay', show: true } })
  assert.equal(jade(Buffer.of(4, 0)).event.show, false)
  for (const b of [Buffer.of(0, 10, 0, 0), Buffer.of(0, 10, 0, 0, 0, 1), Buffer.of(0, 7),
    Buffer.of(2), Buffer.of(3), Buffer.of(4, 2), Buffer.of(4, 0, 0), Buffer.of(5)]) assert.throws(() => jade(b))
})

// Reconstruct the isolated server's default PandaLib/Falling Trees packet
// with an independent 1.20.1 NBT writer. No local config or captured files.
function panda (mutate = () => {}, key = 'fallingtrees:fallingtrees_common') {
  const nbt = require('prismarine-nbt')
  const { comp, byte, list, double } = nbt
  const strings = values => values.length ? list({ type: 'string', value: values }) : list()
  const filter = (tags = [], ids = []) => comp({ whitelist: strings(ids), blacklist: list(), whitelistedTags: strings(tags) })
  const simple = () => comp({ enabled: byte(1), allowedToolFilter: filter(), requireTool: byte(0) })
  const root = comp({
    treeLifetimeLength: double(4),
    disableExtraToolDamage: byte(0),
    trees: comp({
      chorusTree: simple(),
      mushroomTree: simple(),
      genericTree: comp({
        enabled: byte(1), allowedToolFilter: filter(['minecraft:axes']), leavesFilter: filter(['minecraft:leaves']),
        logFilter: filter(['minecraft:logs']),
        algorithm: comp({ maxLogAmount: double(256), maxLeavesRadius: double(7), shouldIgnorePersistentLeaves: byte(1) }),
        requireTool: byte(0)
      }),
      verticalTree: comp({ enabled: byte(1), filter: filter([], ['minecraft:cactus', 'minecraft:bamboo']),
        allowedToolFilter: filter(), requireTool: byte(0) })
    }),
    disableExtraFoodExhaustion: byte(0),
    dynamicMiningSpeed: comp({ maxSpeedMultiplication: double(16), disable: byte(0), speedMultiplication: double(0.5) }),
    disableCrouchMining: byte(0)
  })
  mutate(root.value, nbt)
  return Buffer.concat([Buffer.of(0), str(key), nbt.writeUncompressed(root)])
}

test('PandaLib #0 matches the exact stock 1118-byte server sync; only counts survive', () => {
  const frame = panda()
  assert.equal(frame.length, 1118)
  assert.equal(require('node:crypto').createHash('sha256').update(frame).digest('hex'),
    'be7b443fec5e6372c739231b326124c289009d69ff9b1908649c4526651f3d03')
  const decode = value => read('pandalib:config_sync', value)
  assert.deepEqual(decode(frame), { event: { kind: 'fallingtrees-config', enabledTrees: 4, resources: 5 } })
  assert.equal(decode(panda(v => { v.trees.value.chorusTree.value.enabled.value = 0 })).event.enabledTrees, 3)
  for (let i = 0; i < frame.length; i++) assert.throws(() => decode(frame.subarray(0, i)))
  for (const bad of [Buffer.concat([frame, Buffer.of(0)]), Buffer.alloc(65537), Buffer.from(frame).fill(1, 0, 1),
    panda(undefined, 'fallingtrees:fallingtrees_client'), panda(undefined, 'fallingtrees:../fallingtrees_common')]) assert.throws(() => decode(bad))
})

test('PandaLib enforces tag types, exact field set, resource limits and bounded numeric domains', () => {
  const decode = v => read('pandalib:config_sync', v)
  for (const edit of [
    v => { v.disableCrouchMining.value = 2 },
    v => { delete v.trees.value.verticalTree },
    (v, nbt) => { v.extra = nbt.byte(1) },
    (v, nbt) => { v.treeLifetimeLength = nbt.int(4) },
    v => { v.treeLifetimeLength.value = Number.MAX_VALUE },
    v => { v.dynamicMiningSpeed.value.speedMultiplication.value = NaN },
    v => { v.trees.value.genericTree.value.algorithm.value.maxLogAmount.value = 2.5 },
    v => { v.trees.value.verticalTree.value.filter.value.whitelist.value.value[0] = 'mod:../other' },
    v => { v.trees.value.verticalTree.value.filter.value.whitelist.value.value = Array(1025).fill('minecraft:test') }
  ]) assert.throws(() => decode(panda(edit)))
  const bad = panda()
  const last = bad.lastIndexOf('disableCrouchMining') - 3
  assert.throws(() => decode(Buffer.concat([bad.subarray(0, -1), bad.subarray(last)])))
})

test('Small Ships #14 accepts the stock wind update and signed directions, not malformed floats or ticks', () => {
  const decode = b => read('smallships:channel', b)
  const wind = Buffer.from('0ec1c1b9083f1d134ac1c1b9083f1d134a00', 'hex')
  assert.deepEqual(decode(wind), { event: { kind: 'smallships-wind', transitionTicks: 0 } })
  assert.equal(decode(Buffer.concat([wind.subarray(0, -1), integer(200)])).event.transitionTicks, 200)
  for (let i = 0; i < wind.length; i++) assert.throws(() => decode(wind.subarray(0, i)))
  for (const pos of [1, 5, 9, 13]) {
    const corrupted = Buffer.from(wind)
    for (const value of [NaN, Infinity, -Infinity, ...(pos === 5 || pos === 13 ? [-1] : [])]) {
      corrupted.writeFloatBE(value, pos)
      assert.throws(() => decode(corrupted))
    }
  }
  for (const b of [Buffer.from(wind).fill(1, 0, 1), Buffer.concat([wind, Buffer.of(0)]),
    Buffer.concat([wind.subarray(0, -1), Buffer.from('ffffffff0f', 'hex')])]) assert.throws(() => decode(b))
})

test('optional wind announcements use the active session only and deduplicate reports without adding a login claim', () => {
  const { createPassiveProfile, bindPassiveSuite } = require('../pw2-passive-profile')
  const { buildPolicy } = require('../policy')
  const suite = createPassiveProfile()
  const policy = buildPolicy(suite.profile, suite.handlers)
  const client = new EventEmitter()
  client.write = () => assert.fail('unexpected packet write')
  const name = 'smallships:channel'
  const readWind = suite.localPlayObservers.get(name)
  assert.equal(policy.channels.has(name), false)
  const logs = []
  const invoke = peer => readWind(Buffer.alloc(18, 0).fill(14, 0, 1), peer, (event, row) => logs.push([event, row]))
  let ready = false
  bindPassiveSuite(policy, client, { ready: () => ready, shadows: key => suite.localPlayObservers.has(key) })
  assert.throws(() => invoke(client))
  ready = true
  assert.throws(() => invoke(new EventEmitter()))
  for (let n = 0; n < 128; n++) assert.equal(invoke(client), undefined)
  assert.deepEqual(logs, [['pw2_raw_event', { name, bytes: 18 }]])
  assert.equal(suite.snapshot()[name], 128)
  client.emit('end')
  assert.throws(() => invoke(client))
})

test('WATUT #0 accepts the 5-byte join sync and counts later status without retaining its content', () => {
  const decode = b => read('watut:main', b)
  const empty = Buffer.from('000a000000', 'hex')
  assert.deepEqual(decode(empty), { event: { kind: 'watut-status', tagBytes: 4, empty: true } })
  const nbt = require('prismarine-nbt')
  const status = nbt.writeUncompressed(nbt.comp({ name: nbt.string('ignored'), flag: nbt.byte(1) }))
  const frame = Buffer.concat([Buffer.of(0), status])
  assert.deepEqual(decode(frame), { event: { kind: 'watut-status', tagBytes: status.length, empty: false } })
  for (let i = 0; i < frame.length; i++) assert.throws(() => decode(frame.subarray(0, i)))
  for (const b of [Buffer.of(0, 0), Buffer.from(empty).fill(1, 0, 1), Buffer.concat([frame, Buffer.of(0)])]) assert.throws(() => decode(b))
})
