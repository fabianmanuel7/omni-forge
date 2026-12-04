'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { integer, str } = require('../codecs')
const { decodeDecursioClientbound, createDecursioStagesAdapter } = require('./decursio-stages')
const { installDecursioCommands, installDecursioMenu } = require('./decursio-registries')

const int = n => {
  const b = Buffer.alloc(4)
  b.writeInt32BE(n)
  return b
}
const stages = (...names) => Buffer.concat([integer(0), int(names.length), ...names.map(str)])
const menu = n => Buffer.concat([integer(1), int(n)])

test('expected stage sync updates per-session state atomically and clears old stages', () => {
  const first = createDecursioStagesAdapter()
  const other = createDecursioStagesAdapter()
  const observed = []
  const add = (name, vars) => observed.push({ name, ...vars })
  first.handler.play(stages('Basic', 'BASIC', 'Next'), undefined, add)
  assert.deepEqual(first.state().stages, ['basic', 'next'])
  assert.equal(other.state().snapshots, 0)
  assert.throws(() => first.handler.play(stages('invalid' + 'x'.repeat(64))), /UTF-16/)
  assert.deepEqual(first.state().stages, ['basic', 'next'])
  first.handler.play(stages(), undefined, add)
  assert.deepEqual(first.state().stages, [])
  assert.deepEqual(observed.map(e => e.stages), [['basic', 'next'], []])
})

test('stage payload validates bounds and UTF-8 using Java length limits', () => {
  assert.deepEqual(decodeDecursioClientbound(stages('🥭'.repeat(32))).stages, ['🥭'.repeat(32)])
  assert.throws(() => decodeDecursioClientbound(stages('🥭'.repeat(33))), /UTF-16/)
  assert.throws(() => decodeDecursioClientbound(Buffer.concat([integer(0), int(-1)])), /stage count/)
  assert.throws(() => decodeDecursioClientbound(Buffer.concat([integer(0), int(4097)])), /stage count/)
  assert.throws(() => decodeDecursioClientbound(Buffer.concat([integer(0), int(1), Buffer.from([2, 0xc0, 0x80])])))
  assert.throws(() => decodeDecursioClientbound(Buffer.concat([stages('a'), Buffer.from([0])])), /trailing/)
})

test('headless restrict menu models the request read-only, without writes', () => {
  const adapter = createDecursioStagesAdapter()
  const events = []
  const client = { write () { assert.fail('Unexpected client write') } }
  assert.equal(adapter.handler.play(menu(0), client, (...event) => events.push(event)), undefined)
  assert.equal(adapter.state().windowId, 0)
  assert.deepEqual(events, [['decursio_restrict_menu_observed', { windowId: 0 }]])
  assert.throws(() => adapter.handler.play(menu(256), client), /window ID/)
  assert.throws(() => adapter.handler.play(Buffer.from([2]), client), /serverbound only/)
  assert.throws(() => adapter.handler.play(Buffer.from([3]), client), /Unimplemented/)
  assert.throws(() => adapter.handler.play(Buffer.from([1]), client), /end of packet/)
})

const snapshot = entries => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const parsers = ['stage_argument', 'restriction_argument', 'tooltip_argument'].map(key => 'decursio_stages:' + key)

test('command registry maps just the three audited zero-byte parser templates', () => {
  const client = { version: '1.20.1' }
  const entries = [['brigadier:bool', 0], ...parsers.map((key, index) => [key, index + 1])]
  installDecursioCommands(snapshot(entries), client)
  const node = client.customPackets['1.20'].types.forge_command_node
  const fields = node[1].find(field => field.name === 'extraNodeData').type[1].fields[2][1]
  const mappings = fields.find(field => field.name === 'parser').type[1].mappings
  const properties = fields.find(field => field.name === 'properties').type[1].fields
  assert.deepEqual(Object.values(mappings), ['brigadier:bool', ...parsers])
  assert.deepEqual(parsers.map(id => properties[id]), ['void', 'void', 'void'])
  assert.throws(() => installDecursioCommands(snapshot([...entries, ['alpha:unknown', 9]]), { version: '1.20.1' }), /Unsupported/)
  assert.throws(() => installDecursioCommands(snapshot(entries.slice(0, -1)), { version: '1.20.1' }), /Unexpected/)
})

test('only the audited Decursio menu type is accepted alongside stock menus', () => {
  const entries = [['minecraft:generic_9x1', 0], ['decursio_stages:restrict_menu', 24]]
  const result = installDecursioMenu(snapshot(entries))
  assert.equal(result.ids.get(24), 'decursio_stages:restrict_menu')
  assert.equal(result.identifiers.get('minecraft:generic_9x1'), 0)
  assert.throws(() => installDecursioMenu(snapshot(entries.slice(0, 1))), /Missing/)
  assert.throws(() => installDecursioMenu(snapshot([...entries, ['alpha:other', 25]])), /Unsupported entry/)
})
