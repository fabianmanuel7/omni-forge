'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { VERSION, IMPLEMENTED, decodeXaeroMinimap, createXaeroMinimapAdapter } = require('./pack-xaero-minimap')

function byteTag (name, value) {
  const key = Buffer.from(name)
  return Buffer.concat([Buffer.of(1, 0, key.length), key, Buffer.of(value)])
}
const rules = (...tags) => Buffer.concat([Buffer.of(4, 10, 0, 0), ...tags, Buffer.of(0)])

test('validated Xaero Minimap compatibility emits exact native reply, not packet reflection', () => {
  const observer = createXaeroMinimapAdapter()
  const requests = []
  const client = { write: () => assert.fail('unexpected direct write') }
  assert.equal(observer.handler.version, VERSION)
  assert.deepEqual(IMPLEMENTED, [0, 1, 2, 3, 4])
  const request = Buffer.of(1, 0, 0, 0, 3)
  const reply = observer.handler.play(request, client, (...args) => requests.push(args))
  assert.deepEqual(reply, Buffer.of(1, 0, 0, 0, 3))
  assert.notEqual(reply, request)
  assert.equal(observer.state().protocol, 3)
  assert.equal(observer.handler.play(Buffer.of(0, 255, 255, 255, 255), client), undefined)
  assert.equal(observer.state().mapId, -1)
  assert.equal(observer.handler.play(Buffer.of(3), client), undefined)
  assert.deepEqual(requests, [['xaero_minimap_observed', { kind: 'handshake', updates: 1, tracked: 0 }]])
})

test('strict flat network NBT and unsupported Minimap packets fail closed', () => {
  const observer = createXaeroMinimapAdapter()
  const initial = rules(byteTag('cm', 0), byteTag('ncm', 1), byteTag('r', 0))
  observer.handler.play(initial)
  assert.deepEqual(observer.state().rules, { kind: 'rules', allowCaveMode: false, allowNetherCaveMode: true, allowRadar: false })
  for (const packet of [Buffer.of(1, 0, 0, 0, 2), Buffer.of(3, 0), Buffer.of(5),
    rules(byteTag('cm', 0), byteTag('cm', 1), byteTag('ncm', 1), byteTag('r', 0)),
    rules(byteTag('cm', 0), byteTag('ncm', 1), byteTag('r', 2)),
    rules(byteTag('cm', 0), byteTag('ncm', 1)), initial.subarray(0, initial.length - 1)]) {
    assert.throws(() => observer.handler.play(packet))
  }
  assert.equal(observer.state().updates, 1)
})

const javaDir = process.env.OMNI_XAERO_MINIMAP_JAVA_DIR
test('all five exact Java Xaero Minimap writers match the passive receive state', { skip: !javaDir }, () => {
  const read = id => readFileSync(join(javaDir, id + '.bin'))
  const observer = createXaeroMinimapAdapter()
  const synthetic = '00112233-4455-6677-8899-aabbccddeeff'
  assert.deepEqual(observer.handler.play(read(1)), read(1))
  assert.equal(observer.handler.play(read(4)), undefined)
  assert.equal(observer.state().rules.allowCaveMode, false)
  assert.equal(observer.state().rules.allowNetherCaveMode, true)
  assert.equal(observer.state().rules.allowRadar, true)
  observer.handler.play(read(0))
  assert.equal(observer.state().mapId, -1234567)
  observer.handler.play(read('2-update'))
  assert.equal(observer.state().tracked.get(synthetic).dimension, 'minecraft:overworld')
  assert.equal(decodeXaeroMinimap(read('2-update')).z, -3.5)
  observer.handler.play(read('2-remove'))
  assert.equal(observer.state().tracked.size, 0)
  observer.handler.play(read('2-update'))
  observer.handler.play(read(3))
  assert.equal(observer.state().tracked.size, 0)
})
