'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { installPw2LiveMenuTypes } = require('../pw2-live-small-registries')
const { CHANNEL, VERSION, decodePw2EasyMagic: decode, createPw2LiveEasyMagicHandler: handler } = require('./pw2-easy-magic')
const lines = f => readFileSync(join(__dirname, '../../evidence/fixtures', f), 'ascii').trimEnd().split('\n')
const menuNames = lines('pw2-menu-names.txt')
const menuName = 'easymagic:enchanting'
const frame = (window, slots = [[], [], []]) => Buffer.concat([Buffer.of(0, window), ...slots.flatMap(rows => [
  Buffer.of(rows.length), ...rows.map(([id, level]) => {
    const bytes = Buffer.alloc(6); bytes.writeInt32BE(id); bytes.writeInt16BE(level, 4); return bytes
  })])])
const aqua = 'minecraft:aqua_affinity'
const efficiency = 'minecraft:efficiency'
const mending = 'minecraft:mending'
const trap = new Proxy({}, { get () { throw new Error('unexpected client access, UI, or network') } })

function authority (offset = 0, modifyEnchants = v => v) {
  const entries = [aqua, efficiency, mending].map((name, i) => Object.freeze({ name, id: offset + i }))
  const menus = installPw2LiveMenuTypes({ entries: new Map(menuNames.map((s, i) => [s, i + offset])),
    aliases: new Map(), overrides: new Map(), blocked: [] })
  // The real session gets these views from its successful Forge handshake;
  // here inject a synthetic narrow enchantment lookup to isolate adapter logic.
  const enchants = modifyEnchants({ registry: 'minecraft:enchantment', count: 140,
    getByName: key => entries.find(e => e.name === key), getById: key => entries.find(e => e.id === key) })
  return { getMenuRegistry: () => menus, getEnchantmentRegistry: () => enchants }
}
const container = (a, id = 7, type = menuName) => ({ windowId: id, inventoryType: a.getMenuRegistry().getByName(type).id })
const stockRows = f => lines(f).map(row => row.split('\t')).filter(row => row[0] === CHANNEL)

test('required version 1 with a single indexed message: ID zero and S2C inferred from original registration', () => {
  assert.deepEqual([CHANNEL, VERSION], ['easymagic:1', '1'])
  assert.deepEqual(stockRows('pw2-native-channels.tsv'), [[CHANNEL, VERSION, 'rejected', 'simple', '1']])
  assert.deepEqual([0, 1, 2, 3].flatMap(n => stockRows('pw2-native-packets-' + n + '.tsv')),
    [[CHANNEL, '0', '0', 'fuzs.easymagic.network.S2CEnchantingDataMessage', 'unspecified', 'true', 'true']])
})

test('start/bind gate and native exact causality: only matching current screen applies atomic three-list replace', () => {
  const h = handler(); const a = authority(821)
  assert.throws(() => h.start(), /start/)
  h.bind(a)
  assert.throws(() => h.bind(a), /binding/)
  h.observeMenuPacket('open_window', container(a)) // ignored ahead of validated local PLAY
  assert.throws(() => h.play(frame(7), trap), /phase/)
  h.start()
  assert.throws(() => h.start(), /start/)
  const events = []
  const receive = v => assert.equal(h.play(v, trap, (...args) => events.push(args)), undefined)
  receive(frame(7, [[[821, 1]], [], []]))
  assert.equal(h.snapshot(), null)
  assert.equal(events.length, 0)
  h.observeMenuPacket('open_window', container(a))
  assert.deepEqual(h.snapshot(), { containerId: 7, slots: null })
  receive(frame(6, [[[821, 1]], [], []]))
  assert.deepEqual(h.snapshot(), { containerId: 7, slots: null })
  receive(frame(7, [[[821, 1], [822, 3]], [], [[823, 1]]]))
  const applied = h.snapshot()
  assert.deepEqual(applied, { containerId: 7,
    slots: [[{ name: aqua, level: 1 }, { name: efficiency, level: 3 }], [], [{ name: mending, level: 1 }]] })
  assert.equal(Object.isFrozen(applied.slots[0][0]), true)
  assert.deepEqual(events, [['pw2_easy_magic_hints_observed', { offers: [2, 0, 1] }]])
  for (const bad of [frame(7, [[[821, 1]], [[1, 2]], []]), frame(7, [[[821, 1]], [], [[-1, 1]]])]) {
    assert.throws(() => receive(bad), /registry/)
    assert.strictEqual(h.snapshot().slots, applied.slots)
  }
  receive(frame(7))
  assert.deepEqual(h.snapshot(), { containerId: 7, slots: [[], [], []] })
})

test('current mapping, open replacement, close, all level/GUI barriers, and isolated reconnect', () => {
  const a = authority(800)
  const b = authority(1800)
  const h = handler(); h.bind(a); h.start()
  const fresh = handler(); fresh.bind(b); fresh.start()
  const w = container(a, 100)
  assert.equal(fresh.snapshot(), null)
  assert.throws(() => fresh.observeMenuPacket('open_window', w), /unknown registry entry/)
  const resets = [
    ['open_window', container(a, 100, 'minecraft:enchantment')],
    ['open_window', container(a, 101)],
    ['close_window', { windowId: 100 }],
    ['open_horse_window', {}], ['open_book', {}], ['open_sign_entity', {}],
    ['death_combat_event', {}], ['respawn', {}], ['other_screen', {}],
    ['custom_payload', { channel: 'fml:play', data: Buffer.of(1) }]
  ]
  for (const [kind, packet] of resets) {
    h.observeMenuPacket('open_window', w)
    h.play(frame(100), trap)
    if (kind === 'open_window' && packet.windowId === 101) assert.throws(() => h.observeMenuPacket(kind, packet), /container ID/)
    else h.observeMenuPacket(kind, packet)
    assert.equal(h.snapshot(), null)
    h.play(frame(100), trap, () => assert.fail('stale session applied'))
  }
  h.observeMenuPacket('open_window', w)
  h.play(frame(100, [[[800, 1]], [], []]), trap)
  h.observeMenuPacket('custom_payload', { channel: 'fml:play', data: Buffer.of(0) })
  assert.deepEqual(h.snapshot().slots[0], [{ name: aqua, level: 1 }])
  h.observeMenuPacket('open_window', w)
  assert.equal(h.snapshot().slots, null)
  h.disconnect(); h.disconnect()
  assert.equal(h.snapshot(), null)
  assert.throws(() => h.play(frame(100), trap), /phase/)
  fresh.observeMenuPacket('open_window', container(b, 100))
  assert.throws(() => fresh.play(frame(100, [[[800, 1]], [], []]), trap), /registry/)
  fresh.play(frame(100, [[[1800, 1]], [], []]), trap)
  assert.deepEqual(fresh.snapshot().slots[0], [{ name: aqua, level: 1 }])
})

test('bounded signed wire shape exhausts buffer and rejects truncated, extra, or unsupported data', () => {
  const wire = frame(100, [[[0x7fffffff, -32768]], [], [[64, 32767]]])
  assert.deepEqual(decode(wire), { containerId: 100,
    slots: [[{ id: 0x7fffffff, level: -32768 }], [], [{ id: 64, level: 32767 }]] })
  assert.deepEqual(decode(frame(-128)), { containerId: -128, slots: [[], [], []] })
  const largest = Array.from({ length: 127 }, () => [13, 5])
  assert.deepEqual(decode(frame(1, [largest, largest, largest])).slots.map(s => s.length), [127, 127, 127])
  for (const bad of [null, new Uint8Array(wire), Buffer.alloc(2292), Buffer.of(1, 7, 0, 0, 0),
    Buffer.of(0, 7, 128, 0, 0), Buffer.concat([wire, Buffer.of(0)])]) assert.throws(() => decode(bad))
  for (let i = 0; i < wire.length; i++) assert.throws(() => decode(wire.subarray(0, i)))
})

const vectors = process.env.OMNI_PW2_EASY_MAGIC_VECTORS || join(__dirname, 'pw2-easy-magic-vectors.txt')
test('original PuzzlesLib decoder and original Forge indexed writer/reader/writer vectors',
  () => {
    const native = readFileSync(vectors, 'ascii').trimEnd().split('\n')
    const ids = new Map(native.filter(line => line.startsWith('OMNI_PW2_EASY_MAGIC_ID ')).map(line => {
      const match = /^OMNI_PW2_EASY_MAGIC_ID ([a-z:_]+) ((?:0|[1-9][0-9]*))$/.exec(line)
      assert.ok(match)
      const id = Number(match[2])
      assert.ok(id <= 0x7fffffff)
      return [match[1], id]
    }))
    assert.equal(ids.size, 4)
    assert.equal(new Set(ids.values()).size, ids.size)
    for (const key of [aqua, efficiency, mending, 'create:capacity']) assert.ok(ids.has(key))
    const rows = native.filter(line => line.startsWith('OMNI_PW2_EASY_MAGIC '))
    const idOf = n => ids.get(n)
    const expected = [['empty', 1, [[], [], []]],
      ['choices', 7, [[[idOf(aqua), 1], [idOf(efficiency), 3]], [], [[idOf(mending), 1]]]],
      ['last-window', 100, [[], [[idOf(efficiency), 5]], []]],
      ['modded', 7, [[], [[idOf('create:capacity'), 2]], []]]]
    assert.equal(native.length, ids.size + rows.length)
    assert.equal(rows.length, expected.length)
    for (const [i, [label, id, slots]] of expected.entries()) {
      const row = /^OMNI_PW2_EASY_MAGIC ([a-z-]+) ((?:[a-f0-9]{2})+)$/.exec(rows[i])
      assert.ok(row); assert.equal(row[1], label)
      const body = Buffer.from(row[2], 'hex')
      assert.deepEqual(body, frame(id, slots))
      assert.deepEqual(decode(body), { containerId: id, slots: slots.map(rows => rows.map(([id, level]) => ({ id, level }))) })
    }
  })
