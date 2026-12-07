'use strict'

const { list, str } = require('../codecs')

// Exact named registrations, checked against the stock mod serializers.
// These five are not inferred from a class name or a shared namespace.
const REMAINING_EMPTY_NAMES = Object.freeze([
  'bookshelf:font',
  'bookshelf:item_output',
  'ftbteams:team',
  'ftbteams:team_property',
  'signpost:waystone'
])
const EMPTY = new Set(REMAINING_EMPTY_NAMES)
const QUARRY = 'quarryplus:config_argument'
const LOWERCASED_ENUM = 'securitycraft:lowercased_enum'
const CONVERSION_MODE = 'net.geforcemods.securitycraft.commands.ConvertCommand$ConversionMode'
const MAX_QUARRY_VALUES = 512

function checkConversionMode (name) {
  // The exact stock ConvertCommand uses this enum. The wire class name
  // is retained as a string; it never triggers resolution or execution.
  if (name !== CONVERSION_MODE) throw new Error('Unaudited SecurityCraft enum')
  return name
}

function readRemainingTemplate (reader, parser, readString) {
  if (EMPTY.has(parser)) return undefined
  if (parser === LOWERCASED_ENUM) {
    return Object.freeze({ enumClass: checkConversionMode(readString(reader)) })
  }
  if (parser === QUARRY) {
    return Object.freeze({ allowedValues: Object.freeze(reader.list(readString, MAX_QUARRY_VALUES)) })
  }
  throw new Error('Unaudited PW2 mixed-tree command parser')
}

function writeRemainingTemplate (parser, properties, writeString) {
  if (EMPTY.has(parser)) return Buffer.alloc(0)
  if (parser === LOWERCASED_ENUM) return str(checkConversionMode(properties?.enumClass))
  if (parser === QUARRY) {
    const values = properties?.allowedValues
    if (!Array.isArray(values) || values.length > MAX_QUARRY_VALUES) throw new Error('Invalid QuarryPlus config values')
    return list(values, writeString)
  }
  throw new Error('Unaudited PW2 mixed-tree command parser')
}

module.exports = {
  REMAINING_EMPTY_NAMES, QUARRY, LOWERCASED_ENUM, CONVERSION_MODE, MAX_QUARRY_VALUES,
  readRemainingTemplate, writeRemainingTemplate
}
