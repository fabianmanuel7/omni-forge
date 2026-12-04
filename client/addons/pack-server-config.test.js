'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { parsePackServerConfig } = require('./pack-server-config')
const b = text => Buffer.from(text)
const schema = { world: { itemList: 'strings', enabled: 'boolean', scale: 'number', text: 'string' } }
const fixture = '[world]\nitemList = ["minecraft:stone"]\nenabled = true\nscale = 1.5\ntext = "test"\n'

test('pack config retains typed read-only values without applying them', () => {
  const parsed = parsePackServerConfig(b(fixture), schema)
  assert.deepEqual(parsed, { world: { itemList: ['minecraft:stone'], enabled: true, scale: 1.5, text: 'test' } })
  assert(Object.isFrozen(parsed.world.itemList) && Object.isFrozen(parsed.world) && Object.isFrozen(parsed))
})
test('missing or extra fields, new data types and non-finite settings fail closed', () => {
  for (const sample of [fixture + 'extra = 1\n', fixture.replace('enabled = true\n', ''), fixture.replace('true', '2'),
    fixture.replace('1.5', 'inf'), fixture.replace('"minecraft:stone"', '6')]) {
    assert.throws(() => parsePackServerConfig(b(sample), schema))
  }
  assert.throws(() => parsePackServerConfig(Buffer.alloc(65537), schema), /bound/)
})
