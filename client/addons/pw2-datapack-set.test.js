'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { datapackRegistries: advertised } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const { decodePw2DatapackSet } = require('./pw2-datapack-set')

const { syntheticCodec, compound, str } = require('./pw2-datapack-test-fixture')
const bird = 'naturalist:bird_variant'
const entries = (codec, key) => codec.value[key].value.value.value.value

test('one synthetic full root feeds exactly 56 mod projections; Naturalist is read once', () => {
  const codec = syntheticCodec()
  const input = entries(codec, bird)[0].element.value
  let reads = 0
  const texture = input.texture
  Object.defineProperty(input, 'texture', { get () { reads++; return texture } })
  const decoded = decodePw2DatapackSet(codec, [...advertised].reverse())
  assert.equal(reads, 1)
  assert.deepEqual(new Set(decoded.keys()), new Set(advertised))
  for (const { byId, byName } of decoded.values()) {
    assert.ok(byId instanceof Map && byName instanceof Map)
    assert.equal(byId.size, byName.size)
    for (const [id, projected] of byId) {
      assert.equal(id, projected.id)
      assert.equal(byName.get(projected.name), projected)
    }
  }
  texture.value = 'naturalist:other'
  input.biomes.value.value[0] = 'minecraft:desert'
  const birdRow = decoded.get(bird).byId.get(9)
  assert.equal(birdRow.texture, 'naturalist:entity/synthetic')
  assert.deepEqual(birdRow.biomes, ['minecraft:plains'])
  const palette = decoded.get('exposure:color_palette').byId.get(0).definition
  entries(codec, 'exposure:color_palette')[0].element.value.colors.value.value[0] = 'FFABCDEF'
  assert.equal(palette.colorAt(0), 0xff000000)
})

test('refuses a missing, duplicate, foreign or non-array advertised ModList key set', () => {
  const codec = syntheticCodec()
  for (const candidate of [
    undefined, new Set(advertised), advertised.slice(0, -1),
    [...advertised.slice(1), advertised[1]], [...advertised.slice(1), 'example:other']
  ]) assert.throws(() => decodePw2DatapackSet(codec, candidate), /advertised/)
})

test('refuses missing or unrecognized root keys, inherited keys, and bad vanilla envelopes', () => {
  for (const damage of [
    codec => { delete codec.value[bird] },
    codec => { codec.value['example:unadvertised'] = compound({}) },
    codec => { codec.value['minecraft:unrecognized'] = compound({}) },
    codec => { const saved = codec.value[bird]; delete codec.value[bird]; Object.setPrototypeOf(codec.value, { [bird]: saved }) },
    codec => { codec.value['minecraft:damage_type'] = str('wrong tag') },
    codec => { codec.type = 'list' }
  ]) {
    const codec = syntheticCodec()
    damage(codec)
    assert.throws(() => decodePw2DatapackSet(codec, advertised), /PW2 datapack set/)
  }
})

test('late malformed or repeated wire rows fail without retaining state between calls', () => {
  const codec = syntheticCodec()
  const rows = entries(codec, 'twilight:restrictions')
  rows[8].id.value = 0
  assert.throws(() => decodePw2DatapackSet(codec, advertised), /Twilight/)
  rows[8].id.value = 88
  const first = decodePw2DatapackSet(codec, advertised)
  rows[8].id.value = 99
  const second = decodePw2DatapackSet(codec, advertised)
  assert.equal(first.get('twilight:restrictions').byId.get(88).name, 'twilightforest:thornlands')
  assert.equal(second.get('twilight:restrictions').byId.get(99).name, 'twilightforest:thornlands')
  assert.equal(first.get('twilight:restrictions').byId.has(99), false)
})
