'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { str } = require('../codecs')
const { createCraftTweakerObserver } = require('./crafttweaker-network')
const { createCentralKitchenObserver } = require('./central-kitchen-network')
test('CraftTweaker retains the in-game clipboard without logging its text or sending a reply', () => {
  const c = createCraftTweakerObserver()
  const t = 'fixture 🧪'
  let meta
  assert.equal(c.handler.play(Buffer.concat([Buffer.from([0]), str(t)]), {}, (_, value) => { meta = value }), undefined)
  assert.equal(c.state().clipboard, t)
  assert.deepEqual(meta, { characters: t.length, messages: 1 })
  assert.throws(() => c.handler.play(Buffer.from([1])), /discriminator/)
  assert.throws(() => c.handler.play(Buffer.from([0, 1])), /end/)
})
test('Central Kitchen has only explicitly outgoing guide messages, not an unknown inbound fallback', () => {
  const kitchen = createCentralKitchenObserver()
  assert.equal(kitchen.handler.version, '1.5.0')
  assert.equal(kitchen.handler.login, undefined)
  assert.throws(() => kitchen.handler.play(Buffer.from([0])), /no clientbound/)
})
