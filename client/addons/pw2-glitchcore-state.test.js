'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { str } = require('../codecs')
const { createGlitchCoreConfigHandler } = require('./pw2-glitchcore')

const frame = (kind, text) => Buffer.concat([Buffer.of(1), str('sereneseasons/' + kind + '.toml'), str(text)])
const crops = '[general]\nseasonal_crops = true\ncrop_tooltips = false\nout_of_season_crop_behavior = 1\nunderground_fertility_level = -12\n'
const names = ['EARLY', 'MID', 'LATE'].flatMap(k => ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'].map(p => k + '_' + p))
function calendar () {
  const header = '[weather_settings]\ngenerate_snow_ice = true\nchange_weather_frequency = false\n' +
    '[time_settings]\nday_duration = 41\nsub_season_duration = 2\nstarting_sub_season = 7\nprogress_season_while_offline = true\n' +
    '[aesthetic_settings]\nchange_grass_color = false\nchange_foliage_color = true\nchange_birch_color = true\n' +
    '[dimension_settings]\nwhitelisted_dimensions = ["minecraft:overworld", "test:extra"]\n'
  const rows = names.map((season, i) => '[[season_properties]]\nseason = "' + season + '"\n' +
    'melt_percent = 0.75\nmelt_rolls = ' + i + '\nbiome_temp_adjustment = -0.1\nmin_rain_time = 30\nmax_rain_time = 90\n' +
    'min_thunder_time = -1\nmax_thunder_time = -1\ngrass_colour = 0\ngrass_saturation = 0.4\n' +
    'foliage_colour = 16777215\nfoliage_saturation = -1.0\nbirch_color = 17\n')
  return header + rows.join('\n')
}

const noWrite = { write () { assert.fail('unexpected config reply') } }
const noop = () => {}
test('two typed config slots per session, readonly, replace-on-success and reset; no wire reply', () => {
  const h = createGlitchCoreConfigHandler()
  const events = []
  const report = (event, meta) => events.push([event, meta])
  h.play(frame('seasons', calendar()), noWrite, report)
  h.play(frame('fertility', crops), noWrite, report)
  assert.equal(createGlitchCoreConfigHandler().getConfig('seasons'), null)
  const s = h.getConfig('seasons')
  assert.equal(s.season_properties.LATE_WINTER.melt_rolls, 11)
  assert.equal(s.season_properties.MID_SPRING.biome_temp_adjustment, Math.fround(-0.1))
  assert.deepEqual(s.dimension_settings.whitelisted_dimensions, ['minecraft:overworld', 'test:extra'])
  assert.throws(() => { s.season_properties.EARLY_WINTER = {} }, TypeError)
  assert.throws(() => { s.dimension_settings.whitelisted_dimensions.pop() }, TypeError)
  assert.throws(() => { s.season_properties.EARLY_WINTER.season = 'oops' }, TypeError)
  const before = h.getConfig('fertility')
  assert.equal(before.general.underground_fertility_level, -12)
  for (const changed of [
    crops.replace('behavior = 1', 'behavior = 3'), crops.replace('crops = true', 'crops = 1'),
    crops.replace('-12', '-2033'), crops + 'unknown = 1', crops.replace('crop_tooltips', 'constructor'),
    crops.replace('seasonal_crops', 'crop_tooltips'), crops.replace('crop_tooltips = false', ''), crops + '[general]\n'
  ]) {
    assert.throws(() => h.play(frame('fertility', changed), noWrite, report), /Unsupported Serene/)
    assert.strictEqual(h.getConfig('fertility'), before)
  }
  h.play(frame('fertility', crops.replace('-12', '13')), noWrite, report)
  assert.equal(h.getConfig('fertility').general.underground_fertility_level, 13)
  assert.strictEqual(h.getConfig('seasons'), s)
  assert.equal(events.length, 3)
  for (const [event, meta] of events) {
    assert.equal(event, 'pw2_glitchcore_config_applied')
    assert.deepEqual(Object.keys(meta).sort(), ['bytes', 'config', 'sha256'])
  }
  h.reset()
  assert.equal(h.getConfig('seasons'), null)
  assert.equal(h.getConfig('fertility'), null)
})

test('calendar rejects incomplete and duplicate periods, unsupported keys, invalid ranges and oversized arrays', () => {
  const base = calendar()
  for (const text of [
    base.replace('MID_WINTER', 'LATE_AUTUMN'), base.slice(0, base.lastIndexOf('[[season_properties]]')),
    base.replace('LATE_AUTUMN', 'BAD'), base.replace('16777215', '16777216'), base.replace('melt_percent = 0.75', 'melt_percent = 101'),
    base.replace('0.75', 'NaN'), base.replace('min_rain_time = 30', 'min_rain_time = 100'), base.replace('41', '19'),
    base.replace('test:extra', 'Wrong:Case'), base.replace('["minecraft:overworld", "test:extra"]', JSON.stringify(Array(65).fill('m:d'))),
    base.replace('melt_rolls = 0', '__proto__ = 0'), base.replace('[time_settings]', '[constructor]'),
    base.replace('biome_temp_adjustment = -0.1', 'biome_temp_adjustment = -11'), base + '\n'.repeat(1025)
  ]) {
    const h = createGlitchCoreConfigHandler()
    assert.throws(() => h.play(frame('seasons', text), noWrite, noop), /Unsupported Serene/)
    assert.equal(h.getConfig('seasons'), null)
  }
})

// Cross-language oracle: independent original loaded Java fields vs. JS state.
// Ordered field names and IEEE float bit words, never host float formatting.
const aliases = { generate_snow_ice: 'generateSnowAndIce', melt_percent: 'meltChance' }
const camel = key => aliases[key] || key.replace(/_([a-z])/g, (_, c) => c.toUpperCase())
function stateHash (state) {
  const cells = new Map()
  const tmp = Buffer.alloc(4)
  for (const [section, table] of Object.entries(state)) {
    if (section === 'season_properties') {
      for (const [name, row] of Object.entries(table)) {
        for (const [key, value] of Object.entries(row)) {
          if (key === 'season') continue
          const isFloat = ['melt_percent', 'biome_temp_adjustment', 'grass_saturation', 'foliage_saturation'].includes(key)
          if (isFloat) tmp.writeFloatBE(value)
          cells.set(name + '.' + camel(key), isFloat ? tmp.readInt32BE() : value)
        }
      }
    } else {
      for (const [key, value] of Object.entries(table)) {
        if (key === 'whitelisted_dimensions') value.forEach((id, i) => cells.set('dimension.' + i, id))
        else cells.set(camel(key), value)
      }
    }
  }
  return createHash('sha256').update([...cells.keys()].sort().map(k => k + '=' + cells.get(k) + '\n').join('')).digest('hex')
}
const native = process.env.OMNI_PW2_GLITCHCORE_FRAMES
test('optional registered SimpleChannel writer: two exact configs load in one session', { skip: !native }, () => {
  const h = createGlitchCoreConfigHandler()
  for (const label of ['fertility', 'seasons']) {
    h.play(readFileSync(join(native, 'glitchcore-config-' + label + '.bin')), noWrite, (event, meta) => {
      assert.equal(event, 'pw2_glitchcore_config_applied')
      assert.equal(meta.config, label)
    })
    assert.ok(h.getConfig(label))
  }
  assert.equal(Object.keys(h.getConfig('seasons').season_properties).length, 12)
})
test('optional exact native value oracle: all loaded scalar fields, dimensions and 12 season records', {
  skip: !native || process.env.OMNI_PW2_GLITCHCORE_ORACLE !== '1'
}, () => {
  const h = createGlitchCoreConfigHandler()
  for (const label of ['fertility', 'seasons']) {
    const prefix = join(native, 'glitchcore-config-' + label)
    h.play(readFileSync(prefix + '.bin'), noWrite, noop)
    assert.equal(stateHash(h.getConfig(label)), readFileSync(prefix + '.sha256', 'utf8').trim())
  }
})
