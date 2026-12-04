'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { str, integer } = require('../codecs')
const { decodeCreativeCorePacket, createCreativeCoreObserver } = require('./pack-creativecore')

function int (value) {
  const buffer = Buffer.alloc(4)
  buffer.writeInt32BE(value)
  return buffer
}

const enabled = Buffer.concat([Buffer.of(1), int(1), str('creativecore'), int(1), str('test')])
const sync = Buffer.concat([Buffer.of(2), int(1), str('creativecore'), str('{"key":true}'), Buffer.of(0)])
const open = name => Buffer.concat([Buffer.of(4), str(name), Buffer.of(10, 0, 0, 0)])
const dynamic = Buffer.concat([Buffer.of(5), str('custom.control'), str('target'), Buffer.of(3), int(99)])
const immediate = Buffer.concat([Buffer.of(7, 1), integer(7268), Buffer.of(1, 0), int(40)])
const itemName = id => id === 7268 ? 'create:wrench' : undefined

test('passive CreativeCore typed subset retains settings, layers and actual item identity', () => {
  const observer = createCreativeCoreObserver({ itemName })
  observer.observe(enabled)
  observer.observe(sync)
  observer.observe(open('config'))
  observer.observe(open('clientconfig'))
  observer.observe(open('config'))
  observer.observe(Buffer.concat([Buffer.of(3), int(1)]))
  observer.observe(immediate)
  const state = observer.state()
  assert.equal(state.updates, 7)
  assert.deepEqual(state.layers.map(layer => layer.name), ['config'])
  assert.equal(state.configs.get('["creativecore"]').settings.key, true)
  assert.deepEqual(state.enabled.get('["creativecore"]').enabled, ['test'])
  assert.deepEqual(state.inventory.get(40), { itemId: 7268, name: 'create:wrench', count: 1, nbtBytes: 0 })
  assert.equal(observer.handler, undefined)
})

test('serverbound, unsupported dynamic callbacks and malformed packets fail closed', () => {
  const observer = createCreativeCoreObserver({ itemName })
  for (const packet of [Buffer.of(0), open('unknown'), dynamic, sync.subarray(0, -1),
    Buffer.concat([immediate, Buffer.of(0)]), Buffer.concat([Buffer.of(1), int(-1)])]) {
    assert.throws(() => observer.observe(packet))
  }
  assert.equal(observer.state().updates, 0)
  assert.equal(decodeCreativeCorePacket(dynamic).tagType, 3)
})

const javaDir = process.env.OMNI_CREATIVECORE_JAVA_DIR
test('exact CreativeCore reflection writers confirm supported field order and generic tag framing',
  { skip: !javaDir }, () => {
    const read = id => decodeCreativeCorePacket(readFileSync(join(javaDir, id + '.bin')))
    assert.deepEqual(read(1), { kind: 'config_enabled', path: ['creativecore', 'server'], enabled: ['test', 'render.café'] })
    assert.deepEqual(read(2), { kind: 'config', path: ['creativecore'], settings: { enabled: true }, ignoreRestart: true })
    assert.deepEqual(read(3), { kind: 'close_layer', index: 1 })
    assert.deepEqual(read(4), { kind: 'open_gui', name: 'config', tagType: 10, nbtBytes: 20 })
    assert.deepEqual(read(5), { kind: 'dynamic_control_sync', path: '0:demo', control: 'view', tagType: 3, nbtBytes: 5 })
    assert.deepEqual(read(6), { kind: 'dynamic_gui_sync', path: '0:demo', tagType: 8, nbtBytes: 8 })
    const { createCreativeCoreStartupReceiver, MENU_TYPE } = require('./pack-creativecore')
    const startup = createCreativeCoreStartupReceiver({ menuName: id => id === 46 ? MENU_TYPE : undefined })
    const initial = id => readFileSync(join(javaDir, 'startup', id + '.bin'))
    assert.equal(startup.receive(initial(1)), undefined)
    assert.equal(startup.receive(initial(2)), undefined)
    assert.equal(startup.state().startupPhase, 2)
    startup.observeMenuPacket('open_window', { inventoryType: 46, windowId: 1, windowTitle: '{"text":"config"}' })
    startup.receive(readFileSync(join(javaDir, '4.bin')))
    assert.deepEqual(startup.receive(initial(3)), initial(3))
  })

test('dedicated startup config flows without traffic; only verified stock container closure echoes', () => {
  const { createCreativeCoreStartupReceiver, MENU_TYPE } = require('./pack-creativecore')
  const receiver = createCreativeCoreStartupReceiver({ itemName, menuName: id => id === 46 ? MENU_TYPE : 'minecraft:generic_9x3' })
  const events = []
  const receive = data => receiver.receive(data, (name, fields) => events.push([name, fields]))
  const rootEnabled = Buffer.concat([Buffer.of(1), int(0), int(0)])
  const rootConfig = Buffer.concat([Buffer.of(2), int(0), str('{}'), Buffer.of(0)])
  const close = Buffer.concat([Buffer.of(3), int(0)])
  assert.equal(receive(rootEnabled), undefined)
  assert.equal(receive(rootConfig), undefined)
  assert.equal(receiver.state().startupPhase, 2)
  assert.deepEqual(events.at(-1), ['creativecore_startup_config_synced', { packets: 2 }])
  assert.equal(receive(close), undefined)
  assert.throws(() => receive(open('config')), /no matching server container/)
  assert.equal(receiver.observeMenuPacket('open_window', { inventoryType: 11, windowId: 7, windowTitle: '{"text":"config"}' }), false)
  assert.throws(() => receive(open('config')), /no matching server container/)
  const menu = { inventoryType: 46, windowId: 7, windowTitle: '{"text":"config"}' }
  assert.equal(receiver.observeMenuPacket('open_window', menu), true)
  assert.equal(receive(close), undefined) // pending exact named layer
  assert.throws(() => receive(open('clientconfig')), /no matching server container/)
  assert.equal(receive(open('config')), undefined)
  assert.throws(() => receive(dynamic), /Unimplemented CreativeCore dynamic GUI callback/)
  assert.equal(receive(Buffer.concat([Buffer.of(3), int(1)])), undefined)
  const returned = receive(close)
  assert.deepEqual(returned, close)
  assert.notEqual(returned, close)
  assert.equal(receive(close), undefined) // no echo loop
  assert.equal(receiver.state().activeMenu, null)

  receiver.observeMenuPacket('open_window', menu)
  receive(open('config'))
  assert.equal(receiver.observeMenuPacket('close_window', { windowId: 7 }), true)
  assert.equal(receive(close), undefined)
  assert.equal(receiver.state().layers.length, 0)
})
