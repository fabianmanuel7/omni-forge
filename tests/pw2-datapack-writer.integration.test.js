'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const nbt = require('prismarine-nbt')
const { decodePw2ExposureLensRegistry } = require('../client/addons/pw2-exposure-lens')

const lab = process.env.OMNI_PW2_DATAPACK_FRAMES

test('the original Forge network registry writer emits one decodable PW2 Exposure lens', { skip: !lab }, () => {
  const file = path.join(lab, 'exposure-lens.nbt')
  assert.ok(fs.statSync(file).size < 2048)
  const { byId, byName } = decodePw2ExposureLensRegistry(nbt.parseUncompressed(fs.readFileSync(file), 'big'))
  assert.equal(byId.size, 1)
  const lens = byName.get('exposure:spyglass')
  assert.deepEqual(lens.definition, { minFocalLength: 55, maxFocalLength: 200, item: 'minecraft:spyglass' })
  assert.equal(byId.get(lens.id), lens)
})

test('existing Create and Moonlight readers decode all rows from exact PW2 network writers', { skip: !lab }, () => {
  const { decodeProjectileRegistry } = require('../client/addons/create-projectile-registry')
  const { decodeMoonlightRegistry } = require('../client/addons/moonlight-datapack-registries')
  const specs = [
    ['create-projectile.nbt', decodeProjectileRegistry, 35],
    ['moonlight-soft-fluids.nbt', raw => decodeMoonlightRegistry(raw, 'moonlight:soft_fluids'), 137],
    ['moonlight-map-markers.nbt', raw => decodeMoonlightRegistry(raw, 'moonlight:map_markers'), 35]
  ]
  for (const [name, decode, count] of specs) {
    const file = path.join(lab, name)
    assert.ok(fs.statSync(file).size < 65536)
    const result = decode(nbt.parseUncompressed(fs.readFileSync(file)))
    assert.equal(result.byId.size, count)
    assert.equal(result.byName.size, count)
  }
})
