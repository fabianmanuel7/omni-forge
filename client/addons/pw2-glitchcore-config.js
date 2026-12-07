'use strict'

// Deliberately NOT a TOML implementation. Accept the bounded, complete PW2
// NightConfig writer shape only; no text is executed, cached, logged, or saved.
const { RESOURCE } = require('../codecs')
const bad = () => { throw new Error('Unsupported Serene Seasons config structure or value') }
const MAX_I = 0x7fffffff
const MIN_I = -0x80000000
const number = (min, max, fractional = false) => raw => {
  if (!(fractional ? /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/ : /^-?(?:0|[1-9]\d*)$/).test(raw)) bad()
  const n = fractional ? Math.fround(Number(raw)) : Number(raw)
  if (!Number.isFinite(n) || n < min || n > max) bad()
  return n
}
const bool = raw => raw === 'true' ? true : raw === 'false' ? false : bad()
const i32 = number(MIN_I, MAX_I)
const color = number(0, 0xffffff)
const float = number(-Infinity, Infinity, true)
const dimList = raw => {
  // The writer emits JSON-compatible quoted canonical resource locations in
  // flat arrays. Validate tokens before parsing; never parse arbitrary JSON.
  if (raw === '[]') return Object.freeze([])
  if (!/^\["[a-z0-9_./:-]+"(?:, *"[a-z0-9_./:-]+")*\]$/.test(raw)) bad()
  const ids = JSON.parse(raw)
  if (ids.length > 64 || ids.some(id => id.length > 256 || !RESOURCE.test(id))) bad()
  return Object.freeze(ids)
}
const period = new Set(['EARLY', 'MID', 'LATE'].flatMap(t => ['SPRING', 'SUMMER', 'AUTUMN', 'WINTER'].map(s => t + '_' + s)))
const prop = {
  season: raw => raw.startsWith('"') && raw.endsWith('"') && period.has(raw.slice(1, -1)) ? raw.slice(1, -1) : bad(),
  melt_percent: number(0, 100, true), melt_rolls: number(0, MAX_I), biome_temp_adjustment: number(-10, 10, true),
  min_rain_time: i32, max_rain_time: i32, min_thunder_time: i32, max_thunder_time: i32,
  grass_colour: color, grass_saturation: float, foliage_colour: color, foliage_saturation: float, birch_color: color
}
const schemas = {
  fertility: {
    general: { seasonal_crops: bool, crop_tooltips: bool, out_of_season_crop_behavior: number(0, 2), underground_fertility_level: number(-2032, MAX_I) }
  },
  seasons: {
    weather_settings: { generate_snow_ice: bool, change_weather_frequency: bool },
    time_settings: { day_duration: number(20, MAX_I), sub_season_duration: number(1, MAX_I), starting_sub_season: number(0, 12), progress_season_while_offline: bool },
    aesthetic_settings: { change_grass_color: bool, change_foliage_color: bool, change_birch_color: bool },
    dimension_settings: { whitelisted_dimensions: dimList }
  }
}

function parseStockConfig (kind, text) {
  if (!Object.hasOwn(schemas, kind) || typeof text !== 'string' || Buffer.byteLength(text) > 65536) bad()
  const schema = schemas[kind]
  const result = Object.create(null)
  const bySeason = Object.create(null)
  const seen = new Set()
  let dest, fields, row = false
  function close () {
    if (!dest) return
    if (Object.keys(dest).length !== Object.keys(fields).length) bad()
    if (row) {
      if (Object.hasOwn(bySeason, dest.season) || dest.min_rain_time > dest.max_rain_time || dest.min_thunder_time > dest.max_thunder_time) bad()
      bySeason[dest.season] = dest
    }
    Object.freeze(dest)
  }
  // Bound line count up front through the frame byte limit as well as a tight
  // count for this fixed schema. No trimming unsupported control characters.
  const lines = text.split(/\r?\n/)
  if (lines.length > 1024) bad()
  for (const raw of lines) {
    if (raw.length > 4096 || /[\x00-\x08\x0a-\x1f\x7f]/.test(raw)) bad()
    const line = raw.replace(/^[ \t]+|[ \t]+$/g, '')
    if (!line || line.startsWith('#')) continue
    if (line === '[[season_properties]]' || /^\[[a-z_]+\]$/.test(line)) {
      close()
      row = line === '[[season_properties]]'
      dest = Object.create(null)
      if (row) {
        if (kind !== 'seasons' || Object.keys(bySeason).length >= 12) bad()
        fields = prop
      } else {
        const section = line.slice(1, -1)
        if (!Object.hasOwn(schema, section) || seen.has(section)) bad()
        seen.add(section)
        result[section] = dest
        fields = schema[section]
      }
    } else {
      const match = /^([a-z_]+)[ \t]*=[ \t]*(.+)$/.exec(line)
      if (!dest || !match || !Object.hasOwn(fields, match[1]) || Object.hasOwn(dest, match[1])) bad()
      dest[match[1]] = fields[match[1]](match[2])
    }
  }
  close()
  if (seen.size !== Object.keys(schema).length) bad()
  if (kind === 'seasons') {
    if (Object.keys(bySeason).length !== period.size) bad()
    result.season_properties = Object.freeze(bySeason)
  }
  return Object.freeze(result)
}

module.exports = { parseStockConfig }
