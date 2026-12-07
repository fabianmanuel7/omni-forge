'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const nbt = require('prismarine-nbt')

const lab = process.env.OMNI_PW2_DATAPACK_FRAMES

// Census independently derived from data/naturalist/naturalist/*_variant in
// Naturalist 2.0.9. Map order and wire IDs belong to the live registry snapshot.
const stockCounts = {
  alligator: 1, anglerfish: 2, ant: 1, bass: 3, bear: 1, bird: 8, black_bear: 1,
  blobfish: 1, boar: 1, butterfly: 7, capybara: 1, caterpillar: 1, catfish: 1,
  clam: 2, crab: 5, deer: 1, desert_scorpion: 1, dragonfly: 3, duck: 1, elephant: 1,
  firefly: 1, giant_isopod: 2, giraffe: 1, great_white_shark: 1, hedgehog: 3, hippo: 1,
  jellyfish: 5, jungle_scorpion: 2, komodo_dragon: 1, lion: 1, lizard: 4, lizard_tail: 4,
  mammoth: 1, mole: 1, ostrich: 1, piranha: 1, rat: 3, ray: 3, rhino: 1, snail: 1,
  snake: 3, starfish: 4, tiger: 4, tortoise: 3, turkey: 1, vulture: 1, whale: 1, zebra: 1
}
const resourceId = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/
const key = kind => 'naturalist:' + kind + '_variant'

test('the original PW2 Naturalist network writer preserves 48 registries and 99 typed variants',
  { skip: !lab }, () => {
    const { decodePw2NaturalistRegistries } = require('../client/addons/pw2-naturalist')
    const file = path.join(lab, 'naturalist-variants.nbt')
    const stat = fs.statSync(file)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= 128 * 1024)
    const bytes = fs.readFileSync(file)
    const frame = nbt.proto.parsePacketBuffer('nbt', bytes)
    assert.equal(frame.metadata.size, bytes.length, 'exactly one complete uncompressed network NBT root')
    const variants = decodePw2NaturalistRegistries(frame.data)
    assert.ok(variants instanceof Map)
    assert.equal(variants.size, 48)
    assert.deepEqual(new Set(variants.keys()), new Set(Object.keys(stockCounts).map(key)))
    let total = 0
    let biomeRefs = 0
    let largestBiomeList = 0
    const fields = { babyTexture: 0, biomes: 0, tooltipKey: 0, itemModel: 0 }
    for (const [kind, count] of Object.entries(stockCounts)) {
      const rows = variants.get(key(kind))
      assert.ok(rows instanceof Map)
      assert.equal(rows.size, count, key(kind))
      total += rows.size
      const names = new Set()
      for (const [id, row] of rows) {
        assert.ok(Number.isInteger(id) && id >= 0, key(kind))
        assert.equal(row.id, id)
        assert.match(row.name, resourceId)
        assert.match(row.texture, resourceId)
        assert.ok(!names.has(row.name), key(kind) + '/' + row.name)
        names.add(row.name)
        for (const field of Object.keys(fields)) if (row[field] !== undefined) fields[field]++
        if (row.biomes !== undefined) {
          assert.ok(Array.isArray(row.biomes), row.name)
          biomeRefs += row.biomes.length
          largestBiomeList = Math.max(largestBiomeList, row.biomes.length)
          assert.equal(new Set(row.biomes).size, row.biomes.length, row.name)
          for (const biome of row.biomes) assert.match(biome, resourceId, row.name)
        }
      }
    }
    assert.equal(total, 99)
    assert.equal(biomeRefs, 190)
    assert.equal(largestBiomeList, 24)
    assert.deepEqual(fields, { babyTexture: 29, biomes: 18, tooltipKey: 3, itemModel: 28 })

    const get = (kind, name) => {
      const row = [...variants.get(key(kind)).values()].find(r => r.name === 'naturalist:' + name)
      assert.ok(row, key(kind) + '/' + name)
      return row
    }
    const alligator = get('alligator', 'alligator')
    assert.equal(alligator.texture, 'naturalist:entity/alligator/alligator')
    assert.equal(alligator.babyTexture, 'naturalist:entity/alligator/alligator_baby')
    assert.equal(alligator.weight, 1)
    assert.equal(alligator.priority, 0)
    assert.equal(alligator.biomes, undefined)

    const glowing = get('anglerfish', 'glow')
    assert.equal(glowing.weight, 0)
    assert.equal(glowing.itemModel, 'naturalist:item/variant/anglerfish_bucket/glow')
    assert.equal(glowing.babyTexture, undefined)

    for (const [name, size, weight] of [['bass', 'small', 10], ['bass_medium', 'medium', 3], ['bass_large', 'large', 1]]) {
      const bass = get('bass', name)
      assert.equal(bass.tooltipKey, 'tooltip.naturalist.bass_' + size)
      assert.equal(bass.weight, weight)
    }

    const bird = get('bird', 'blue_jay')
    assert.equal(bird.weight, 3)
    assert.ok(bird.biomes.includes('minecraft:ice_spikes'))
    const tiger = get('tiger', 'white_tiger')
    assert.equal(tiger.priority, 1)
    assert.ok(tiger.biomes.includes('minecraft:cherry_grove'))
    assert.equal(get('lizard_tail', 'leopard_gecko').texture, 'naturalist:entity/lizard/leopard_gecko_tail')
  })
