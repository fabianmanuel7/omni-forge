'use strict'

const { Reader, integer, str, list, RESOURCE } = require('../codecs')
const { readRemainingTemplate, writeRemainingTemplate } = require('./pw2-remaining-command-templates')

const PUFFISH_VERSION = '0.19.2'
const PUFFISH_JAR_SHA256 = 'b5df0b2d3561486076bdfa9318cf143d05b3eab0ccb93a009b396eee1312ca8d'
const CATEGORY = 'puffish_skills:category'
const SKILL = 'puffish_skills:skill'
const BRIGADIER_INT = 'brigadier:integer'
// Only exact JAR registrations whose native zero-byte template and adjacent
// mixed tree have been independently validated. No namespace wildcard.
const EMPTY_ARGUMENT_NAMES = Object.freeze([
  'backpacked:backpack',
  'creativecore:string_array',
  'curios:slot_type',
  'exposure:color_palette_location',
  'exposure:exposure_look',
  'exposure:exposure_size',
  'exposure:shader_location',
  'exposure:texture_location',
  'ftbteams:change_progress',
  'ftbteams:quest_object',
  'guideme:guide_id',
  'guideme:page_anchor',
  'inventorysorter:container_reslocation',
  'ponder:config_path',
  'securitycraft:single_game_profile',
  'sereneseasons:season',
  'sophisticatedbackpacks:backpack_item',
  'sophisticatedbackpacks:backpack_upgrade_item',
  'sophisticatedbackpacks:backpack_uuid',
  'sophisticatedbackpacks:player_name',
  'sophisticatedbackpacks:template_name'
])
const EMPTY_ARGUMENTS = new Set(EMPTY_ARGUMENT_NAMES)
const FILTERS = Object.freeze(['all', 'with_experience', 'with_level'])
const MAX_JAVA_UTF16 = 32767
const MAX_JAVA_UTF8 = 3 * MAX_JAVA_UTF16
const MAX_NODES = 4096
const MAX_CHILD_REFS = 16384
const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

function readString (reader) {
  const value = text.decode(reader.bytes(MAX_JAVA_UTF8))
  if (value.length > MAX_JAVA_UTF16) throw new Error('Oversized PW2 command string')
  return value
}

function writeString (value) {
  if (typeof value !== 'string' || value.length > MAX_JAVA_UTF16 || !value.isWellFormed()) {
    throw new Error('Invalid PW2 command string')
  }
  return str(value)
}

// The ordinal or category name is the argument template, not the literal
// argument a player enters. No command execution is implemented here.
function readPw2PuffishTemplate (reader, parser) {
  if (parser === CATEGORY) return Object.freeze({ filter: FILTERS[reader.count(FILTERS.length - 1)] })
  if (parser === SKILL) return Object.freeze({ categoryArgumentName: readString(reader) })
  throw new Error('Unsupported PW2 Puffish parser')
}

function writePw2PuffishTemplate (parser, props) {
  if (parser === CATEGORY) {
    const ordinal = FILTERS.indexOf(props?.filter)
    if (ordinal < 0) throw new Error('Unknown Puffish category filter')
    return integer(ordinal)
  }
  if (parser === SKILL) return writeString(props?.categoryArgumentName)
  throw new Error('Unsupported PW2 Puffish parser')
}

function commandRegistrations (snapshot) {
  if (!(snapshot?.entries instanceof Map) || !(snapshot.aliases instanceof Map) ||
      !(snapshot.overrides instanceof Map) || !Array.isArray(snapshot.blocked) ||
      snapshot.aliases.size || snapshot.overrides.size || snapshot.blocked.length ||
      snapshot.entries.size < 1 || snapshot.entries.size > 512) throw new Error('Unexpected PW2 command registry snapshot')
  const ids = new Map()
  for (const [name, id] of snapshot.entries) {
    if (typeof name !== 'string' || name.length > 256 || !RESOURCE.test(name) || /\s/.test(name) ||
        !Number.isInteger(id) || id < 0 || id > 0x7fffffff || ids.has(id)) {
      throw new Error('Invalid or duplicate PW2 command argument')
    }
    ids.set(id, name)
  }
  return ids
}

function readInteger (reader) {
  const flags = reader.byte()
  if (flags > 3) throw new Error('Invalid Brigadier integer flags')
  const min = flags & 1 ? reader.take(4).readInt32BE() : undefined
  const max = flags & 2 ? reader.take(4).readInt32BE() : undefined
  if (min !== undefined && max !== undefined && min > max) throw new Error('Inverted Brigadier integer range')
  return Object.freeze({ min, max })
}

function writeInteger ({ min, max }) {
  const ints = [min, max].filter(n => n !== undefined)
  const buf = Buffer.alloc(1 + 4 * ints.length)
  buf[0] = Number(min !== undefined) + 2 * Number(max !== undefined)
  ints.forEach((n, i) => buf.writeInt32BE(n, 1 + 4 * i))
  return buf
}

function parseTemplate (reader, parser) {
  if (parser === BRIGADIER_INT) return readInteger(reader)
  if (parser === CATEGORY || parser === SKILL) return readPw2PuffishTemplate(reader, parser)
  if (EMPTY_ARGUMENTS.has(parser)) return undefined
  return readRemainingTemplate(reader, parser, readString)
}

// Offline candidate for original command-tree fixture frames. This is not an
// installer or a complete command tree codec. The caller must supply the
// registry from this same server session; a capture's IDs are not constants.
function decodePw2AuditedCommandTree (bytes, snapshot) {
  return decodeWithCommandReaders(bytes, commandRegistrations(snapshot), parseTemplate)
}

// Both entry points share the same bounded framing parser; the offline
// subset retains its old named-template rules.
function decodeWithCommandReaders (bytes, names, readTemplate, maxNodes = MAX_NODES, maxRefs = MAX_CHILD_REFS) {
  const reader = new Reader(bytes)
  const count = reader.count(maxNodes)
  if (!count) throw new Error('Empty PW2 command tree')
  const nodes = []
  let edges = 0
  for (let i = 0; i < count; i++) {
    const flags = reader.byte()
    const kind = flags & 3
    if (flags > 31 || kind === 3 || ((flags & 16) && kind !== 2)) throw new Error('Invalid PW2 command node flags')
    const children = reader.list(r => r.count(count - 1), Math.min(count, maxRefs - edges))
    edges += children.length
    if (children.length !== new Set(children).size || children.includes(i)) throw new Error('Invalid PW2 command children')
    const redirect = flags & 8 ? reader.count(count - 1) : undefined
    const name = kind ? readString(reader) : undefined
    let id, parser, properties, suggestion
    if (kind === 2) {
      id = reader.count(0x7fffffff)
      parser = names.get(id)
      properties = readTemplate(reader, parser)
      if (flags & 16) {
        suggestion = text.decode(reader.bytes(512))
        if (!RESOURCE.test(suggestion) || /\s/.test(suggestion)) throw new Error('Invalid PW2 command suggestion location')
      }
    }
    nodes.push(Object.freeze({ flags, children: Object.freeze(children), redirect, name, id, parser, properties, suggestion }))
  }
  const rootIndex = reader.count(count - 1)
  reader.finish()
  if ((nodes[rootIndex].flags & 3) !== 0) throw new Error('Invalid PW2 command root')
  return Object.freeze({ rootIndex, nodes: Object.freeze(nodes) })
}

function reencodePw2AuditedCommandTree (bytes, snapshot) {
  return encodeWithCommandWriter(decodePw2AuditedCommandTree(bytes, snapshot), writeAuditedTemplate)
}

function writeAuditedTemplate (parser, props) {
  if (parser === BRIGADIER_INT) return writeInteger(props)
  if (parser === CATEGORY || parser === SKILL) return writePw2PuffishTemplate(parser, props)
  return EMPTY_ARGUMENTS.has(parser) ? Buffer.alloc(0) : writeRemainingTemplate(parser, props, writeString)
}

function encodeWithCommandWriter ({ nodes, rootIndex }, writeTemplate) {
  const result = [integer(nodes.length)]
  for (const node of nodes) {
    result.push(integer(node.flags), list(node.children, integer))
    if (node.redirect !== undefined) result.push(integer(node.redirect))
    if (node.name !== undefined) result.push(writeString(node.name))
    if (node.parser !== undefined) {
      result.push(integer(node.id))
      result.push(writeTemplate(node.parser, node.properties))
    }
    if (node.suggestion !== undefined) result.push(str(node.suggestion))
  }
  result.push(integer(rootIndex))
  return Buffer.concat(result)
}

module.exports = {
  PUFFISH_VERSION, PUFFISH_JAR_SHA256, CATEGORY, SKILL, EMPTY_ARGUMENT_NAMES,
  commandRegistrations, readString, writeString, decodeWithCommandReaders, encodeWithCommandWriter,
  readAuditedTemplate: parseTemplate, writeAuditedTemplate,
  readPw2PuffishTemplate, writePw2PuffishTemplate, decodePw2AuditedCommandTree, reencodePw2AuditedCommandTree
}
