'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const nbt = require('prismarine-nbt')
const {
  decodePw2ExposureFilterRegistry,
  decodePw2ExposureColorPaletteRegistry
} = require('../client/addons/pw2-exposure-datapack')

const lab = process.env.OMNI_PW2_DATAPACK_FRAMES
// Hash over the entire stock ARGB table in index order, independently derived
// from the two original Exposure 1.9.24 resource JSONs as unsigned 32-bit BE.
const stockColors = {
  'exposure:map_colors': '6b1b5d2f5c8434006d563204e9813a29ba5a25a46c6e4dd46c3a6cfcd9d711f7',
  'exposure:map_colors_plus': '5772e7ca60e62ba1e673ac9ac42ab5e8f0a8bd4be3419881b3cb6f8936a15d79'
}

test('the original Forge writer emits decodable stock Exposure filters and all 512 palette values', { skip: !lab }, () => {
  const file = path.join(lab, 'exposure-registries.nbt')
  const stat = fs.statSync(file)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= 32 * 1024)
  const bytes = fs.readFileSync(file)
  const frame = nbt.proto.parsePacketBuffer('nbt', bytes)
  assert.equal(frame.metadata.size, bytes.length, 'one complete uncompressed native NBT root')

  const filters = decodePw2ExposureFilterRegistry(frame.data)
  assert.equal(filters.byId.size, 19)
  assert.equal(filters.byName.size, 19)
  for (const [name, entry] of filters.byName) {
    assert.equal(entry.name, name)
    assert.equal(filters.byId.get(entry.id), entry)
  }
  assert.equal(filters.byName.get('exposure:blue_pane').definition.attachmentTint, 0x00253192)
  assert.deepEqual(filters.byName.get('exposure:white_pane').definition, {
    item: 'minecraft:white_stained_glass_pane',
    shader: 'exposure:shaders/post/white_tint.json',
    attachmentTexture: 'exposure:textures/gui/filter/stained_glass.png',
    attachmentTint: 0xffffffff
  })
  assert.deepEqual(filters.byName.get('exposure:broken_interplanar_projector').definition, {
    item: 'exposure:broken_interplanar_projector',
    shader: 'exposure:shaders/post/bsod.json',
    attachmentTexture: 'exposure:textures/gui/filter/broken_interplanar_projector.png',
    attachmentTint: 0xffffffff
  })

  const palettes = decodePw2ExposureColorPaletteRegistry(frame.data)
  assert.equal(palettes.byId.size, 2)
  assert.equal(palettes.byName.size, 2)
  for (const [name, sha256] of Object.entries(stockColors)) {
    const { id, definition } = palettes.byName.get(name)
    assert.equal(palettes.byId.get(id).definition, definition)
    assert.equal(definition.size, 256)
    assert.equal(definition.colorAt(255), 0)
    const ordered = Buffer.alloc(256 * 4)
    for (let i = 0; i < 256; i++) ordered.writeUInt32BE(definition.colorAt(i), i * 4)
    assert.equal(createHash('sha256').update(ordered).digest('hex'), sha256, name)
  }
})
