'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { gunzipSync } = require('node:zlib')
const { test } = require('node:test')
const { parseUncompressed } = require('prismarine-nbt')
const { integer } = require('../codecs')
const {
  PART_SIZE, decodePackSophisticatedBackpacksPlay: decode, createPackSophisticatedBackpacksObserver
} = require('./pack-sophisticatedbackpacks-network')

const golden = new Map(readFileSync(process.env.OMNI_SBP_GOLDEN ?? join(__dirname, 'pack-sophisticatedbackpacks-network.golden.txt'), 'utf8')
  .trimEnd().split('\n').map(line => {
    const [prefix, kind, compressed] = line.split(' ')
    assert.equal(prefix, 'OMNI_SBP')
    return [kind, gunzipSync(Buffer.from(compressed, 'base64'), { maxOutputLength: 1048576 })]
  }))
const uuid = '12345678-1234-5678-9abc-0123456789ab'

test('original Java receives all three body kinds, optional compounds, and opaque mod content', () => {
  assert.equal(golden.size, 6)
  const contents = decode(golden.get('contents'))
  assert.equal(contents.backpackUuid, uuid)
  assert.equal(parseUncompressed(contents.tag, 'big').value.Fixture.value, 'Original backpack writer')
  assert.deepEqual(decode(golden.get('client_info')), {
    id: 9, kind: 'client_info', slotIndex: -2, tag: contents.tag, columnsTaken: 17
  })
  assert.deepEqual(decode(golden.get('null_info')), {
    id: 9, kind: 'client_info', slotIndex: 35, tag: null, columnsTaken: 0
  })
  assert.deepEqual(decode(golden.get('capture')), {
    id: 12, kind: 'capture_effect', entityType: 'minecraft:cow', tag: contents.tag,
    position: { x: -10.75, y: 63.125, z: 4 }, collapsePosition: { x: -9.25, y: 62, z: 6.5 },
    yRot: -18.25, xRot: 34.75
  })
})

test('genuine 1.07 MB split and receiver invariants: no output before final part, no app replies', () => {
  const observer = createPackSophisticatedBackpacksObserver()
  const client = { write: () => assert.fail('observer must never send') }
  const part0 = golden.get('split_0')
  const part1 = golden.get('split_1')
  assert.equal(decode(part0).phase, 1)
  assert.equal(decode(part0).bytes.length, PART_SIZE)
  assert.equal(decode(part1).phase, 2)
  observer.handler.play(part0, client)
  assert.equal(observer.state().observed, 0)
  observer.handler.play(part1, client)
  const saved = observer.state().latest[0]
  assert.equal(saved.backpackUuid, uuid)
  assert.equal(saved.tag.length, 1_070_018)
  assert.ok(saved.tag.subarray(-20).every(value => value === 0))
  saved.tag.fill(255)
  assert.equal(observer.state().latest[0].tag[0], 10)
  observer.reset()
  assert.deepEqual(observer.state(), { observed: 0, latest: [] })
})

test('rejects wrong directions, unknown or incomplete messages and malformed split or NBT', () => {
  const observer = createPackSophisticatedBackpacksObserver()
  const fragment = (phase, wire) => Buffer.concat([integer(0), integer(1 + wire.length), Buffer.from([phase]), wire])
  for (const id of [1, 2, 3, 5, 6, 7, 8, 10, 11, 13, 255]) {
    assert.throws(() => decode(Buffer.from([id])), /discriminator/)
  }
  for (const label of ['contents', 'capture', 'client_info']) {
    const frame = golden.get(label)
    assert.throws(() => decode(frame.subarray(0, -1)), /end of packet/)
    assert.throws(() => decode(Buffer.concat([frame, Buffer.from([0])])), /trailing/)
  }
  const corruptNbt = Buffer.from(golden.get('contents'))
  corruptNbt[17] = 9
  assert.throws(() => decode(corruptNbt), /NBT root/)
  assert.throws(() => observer.observe(fragment(0, Buffer.alloc(PART_SIZE))), /order/)
  assert.throws(() => observer.observe(fragment(1, Buffer.from([4]))), /order/)
  assert.throws(() => observer.observe(fragment(2, golden.get('capture'))), /inner discriminator/)
  assert.equal(observer.state().observed, 0)
  observer.observe(golden.get('split_0'))
  assert.throws(() => observer.observe(golden.get('split_0')), /order/)
  assert.equal(observer.observe(golden.get('contents')).backpackUuid, uuid)
})
