'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const nbt = require('prismarine-nbt')
const { PAINTINGS, RESTRICTIONS, decodePw2TwilightDatapackRegistries } = require('../client/addons/pw2-twilight-datapack')

const lab = process.env.OMNI_PW2_DATAPACK_FRAMES

test('the original Forge writer sends two paintings and nine progression definitions from stock PW2 Twilight',
  { skip: !lab }, () => {
    const file = path.join(lab, 'twilight-registries.nbt')
    const stat = fs.statSync(file)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size < 16384)
    const bytes = fs.readFileSync(file)
    const parsed = nbt.proto.parsePacketBuffer('nbt', bytes)
    assert.equal(parsed.metadata.size, bytes.length)
    const regs = decodePw2TwilightDatapackRegistries(parsed.data)
    const paintings = regs.get(PAINTINGS)
    const restrictions = regs.get(RESTRICTIONS)
    assert.equal(paintings.byName.size, 2)
    assert.equal(restrictions.byName.size, 9)
    for (const reg of [paintings, restrictions]) {
      assert.equal(reg.byId.size, reg.byName.size)
      for (const [name, row] of reg.byName) {
        assert.equal(row.name, name)
        assert.equal(reg.byId.get(row.id), row)
      }
    }

    const { width, height, layers } = paintings.byName.get('twilightforest:darkness').definition
    assert.equal(width, 64)
    assert.equal(height, 32)
    assert.deepEqual(layers.map(x => [x.path, x.fullbright]),
      [['background', true], ['sky', true], ['terrain', false], ['gems', true], ['gems', true], ['lightning', true]])
    assert.deepEqual(layers[1].parallax, { type: 'view_angle', width: 128, height: 32, multiplier: Math.fround(0.01) })
    assert.deepEqual(layers[1].opacityModifier, { type: 'sine_time', multiplier: Math.fround(0.03), invert: false })
    assert.deepEqual(layers[4].opacityModifier, { type: 'day_time', multiplier: 2, invert: true })
    const lucid = paintings.byName.get('twilightforest:lucid_lands').definition
    assert.equal(lucid.width, 32)
    assert.deepEqual(lucid.layers.map(x => x.path), ['background', 'clouds', 'volcanic_lands', 'agate_jungle', 'crystal_plains'])
    assert.deepEqual(lucid.layers[4].parallax, { type: 'view_angle', width: 58, height: 32, multiplier: Math.fround(0.025) })

    const plateau = restrictions.byName.get('twilightforest:final_plateau').definition
    assert.deepEqual(plateau, {
      enforcement: 'twilightforest:acid_rain', multiplier: 1.5, advancements: ['twilightforest:progress_troll'],
      structure: 'twilightforest:final_castle', toast: { item: 'twilightforest:lamp_of_cinders', count: 1, damage: 0 }
    })
    const swamp = restrictions.byName.get('twilightforest:swamp').definition
    assert.deepEqual(swamp, {
      enforcement: 'twilightforest:hunger', multiplier: 1, advancements: ['twilightforest:progress_lich'],
      structure: 'twilightforest:labyrinth', toast: { item: 'twilightforest:lich_tower_miniature_structure', count: 1 }
    })
    assert.deepEqual([...restrictions.byName.values()].filter(r => r.definition.toast.damage !== undefined)
      .map(r => r.name).sort(), ['twilightforest:final_plateau', 'twilightforest:thornlands'])
    for (const { definition } of restrictions.byName.values()) {
      assert.equal(definition.advancements.length, 1)
      assert.equal(definition.toast.count, 1)
      assert.match(definition.structure, /^twilightforest:/)
    }
  })
