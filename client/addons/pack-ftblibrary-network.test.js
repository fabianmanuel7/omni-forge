'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { Reader, integer, str } = require('../codecs')
const { createPackArchitecturyAdapter } = require('./pack-architectury-network')
const { SYNC_KNOWN_REGISTRIES, decodeKnownServerRegistries, createFtbLibraryNetworkReaders } = require('./pack-ftblibrary-network')

const itemName = id => id === 7268 ? 'create:wrench' : undefined
const item = id => Buffer.concat([Buffer.of(1), integer(id), Buffer.of(1, 0)])
const advancement = (id, title, icon) => Buffer.concat([str(id), str(JSON.stringify(title)), icon])
const body = (dimensions, advancements) => Buffer.concat([integer(dimensions.length), ...dimensions.map(str),
  integer(advancements.length), ...advancements])
const frame = body => Buffer.concat([str(SYNC_KNOWN_REGISTRIES), body])

test('real FTB Library startup contains dimensions and displayed advancements, with no reply', () => {
  const model = createPackArchitecturyAdapter({ inbound: createFtbLibraryNetworkReaders({ itemName }) })
  const title = { translate: 'advancements.create.test.title', with: [{ text: 'Café' }], color: 'gold' }
  const payload = body(['minecraft:overworld', 'minecraft:the_nether'],
    [advancement('create:proof', title, item(7268)), advancement('minecraft:proof', 'Legacy title', Buffer.of(0))])
  const events = []
  assert.equal(model.handler.play(frame(payload), { write: () => assert.fail('unexpected packet') }, (...args) => events.push(args)), undefined)
  const event = model.state().observed.get(SYNC_KNOWN_REGISTRIES)
  assert.deepEqual(event.dimensions, ['minecraft:overworld', 'minecraft:the_nether'])
  assert.deepEqual(event.advancements, [
    { id: 'create:proof', name: title, icon: { itemId: 7268, item: 'create:wrench', count: 1, nbtBytes: 0 } },
    { id: 'minecraft:proof', name: 'Legacy title', icon: null }
  ])
  assert.deepEqual(events, [['architectury_mod_payload_observed', { identifier: SYNC_KNOWN_REGISTRIES }]])
  assert.equal(Object.isFrozen(event.advancements[0].name.with), true)
})

test('FTB Library refuses unknown item IDs, malformed components, duplicates and trailing bytes', () => {
  const model = createPackArchitecturyAdapter({ inbound: createFtbLibraryNetworkReaders({ itemName }) })
  const row = advancement('create:proof', 'valid', item(7268))
  const malformed = Buffer.concat([str('create:proof'), str('not JSON'), Buffer.of(0)])
  for (const candidate of [
    body(['minecraft:overworld', 'minecraft:overworld'], []),
    body([], [row, row]),
    body([], [advancement('create:proof', 'valid', item(0))]),
    body([], [malformed]),
    Buffer.concat([body([], [row]), Buffer.of(0)]),
    body([], [row]).subarray(0, -1)
  ]) assert.throws(() => model.handler.play(frame(candidate)))
  assert.equal(model.state().observed.size, 0)
})

const javaDirectory = process.env.OMNI_FTBLIBRARY_JAVA_DIR
test('exact Java FTB Library startup writer round-trips dimensions without game server boot', { skip: !javaDirectory }, () => {
  const r = new Reader(readFileSync(join(javaDirectory, 'registries.bin')))
  const result = decodeKnownServerRegistries(r, itemName)
  r.finish()
  assert.deepEqual(result.dimensions, ['minecraft:overworld', 'minecraft:the_nether', 'minecraft:the_end'])
  assert.deepEqual(result.advancements, [])
})
