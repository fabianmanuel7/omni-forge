'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { str } = require('../codecs')
const { CHANNEL, VERSION, SYNC_ID, packetIdentifier, createPackArchitecturyAdapter } = require('./pack-architectury-network')

function count (value) {
  const b = Buffer.alloc(4)
  b.writeInt32BE(value)
  return b
}

const frame = (id, body) => Buffer.concat([str(id), body])
const sync = names => frame(SYNC_ID, Buffer.concat([count(names.length), ...names.map(str)]))

test('native Architectury sync reply lists real own C2S registry, never echoes server mod entries', () => {
  const model = createPackArchitecturyAdapter()
  assert.equal(CHANNEL, 'architectury:network')
  assert.equal(model.handler.version, VERSION)
  const request = sync([SYNC_ID, 'sample:server_action'])
  const events = []
  const response = model.handler.play(request, { write: () => assert.fail('Handler wrote directly') }, (...event) => events.push(event))
  assert.deepEqual(response, sync([SYNC_ID]))
  assert.deepEqual(model.state().serverReceivers, new Set([SYNC_ID, 'sample:server_action']))
  assert.deepEqual(packetIdentifier(request), { id: SYNC_ID, bodyBytes: request.length - str(SYNC_ID).length })
  assert.deepEqual(events, [['architectury_receiver_ids_synced', { serverReceivers: 2, localReceivers: 1, updates: 1 }]])
  assert.throws(() => model.handler.play(sync(['sample:other'])), /lacks the native/)
  assert.throws(() => model.handler.play(sync([SYNC_ID, SYNC_ID])), /Duplicate/)
  assert.throws(() => model.handler.play(frame(SYNC_ID, count(-1))), /bound/)
  assert.throws(() => model.handler.play(frame(SYNC_ID, count(2049))), /bound/)
  assert.throws(() => model.handler.play(Buffer.concat([request, Buffer.of(0)])), /trailing/)
  assert.equal(model.state().updates, 1)
})

test('only supplied exact clientbound body decoders run, unsupported and trailing bytes fail closed', () => {
  const model = createPackArchitecturyAdapter({
    inbound: new Map([['proof:data', r => Object.freeze({ value: r.byte() })]])
  })
  assert.throws(() => model.handler.play(frame('proof:unknown', Buffer.of(1))), /Unsupported.*proof:unknown/)
  assert.throws(() => model.handler.play(frame('proof:data', Buffer.of(1, 2))), /trailing/)
  assert.equal(model.state().observed.size, 0)
  assert.equal(model.handler.play(frame('proof:data', Buffer.of(42))), undefined)
  assert.deepEqual(model.state().observed.get('proof:data'), { value: 42 })
  assert.deepEqual(model.handler.play(sync([SYNC_ID])), sync([SYNC_ID]))
})

const javaDir = process.env.OMNI_ARCHITECTURY_JAVA_DIR
test('exact Java Architectury startup writer matches both frames', { skip: !javaDir }, () => {
  const read = file => readFileSync(join(javaDir, file))
  const model = createPackArchitecturyAdapter()
  assert.deepEqual(model.handler.play(read('server.bin')), read('client.bin'))
  assert.deepEqual(model.state().serverReceivers, new Set([SYNC_ID, 'proof:server_action']))
})
