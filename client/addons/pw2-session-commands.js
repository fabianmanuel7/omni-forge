'use strict'

const { createHash } = require('node:crypto')
const { ProtoDef } = require('protodef')
const { installCommandRegistryEntries } = require('minecraft-protocol-forge/src/client/commandRegistry')
const { RESOURCE, integer } = require('../codecs')
const {
  commandRegistrations, readString, writeString, decodeWithCommandReaders, encodeWithCommandWriter,
  readAuditedTemplate, writeAuditedTemplate, CATEGORY, SKILL, EMPTY_ARGUMENT_NAMES
} = require('./pw2-audited-command-tree')
const { REMAINING_EMPTY_NAMES, QUARRY, LOWERCASED_ENUM } = require('./pw2-remaining-command-templates')
const { pw2ColorCommandArgumentTypes } = require('./pw2-command-arguments')

// Sorted *names*, each followed by LF, from pw2-native-command-arguments.tsv.
// IDs in the evidence catalog are deliberately not part of this identity.
const NAME_DIGEST = '6ad7eb7057b4164a1fd171a5e98c9c512174512d0bacaf39b73ad543fdb86d57'
const EXTENSIONS = new Set([...EMPTY_ARGUMENT_NAMES, ...REMAINING_EMPTY_NAMES, CATEGORY, SKILL, QUARRY, LOWERCASED_ENUM])
const RESOURCE_PROPERTIES = new Set(['minecraft:resource', 'minecraft:resource_key',
  'minecraft:resource_or_tag', 'minecraft:resource_or_tag_key'])
const NUMERICS = new Set(['brigadier:float', 'brigadier:double', 'brigadier:long'])
const FIXED = new Set([...NUMERICS, 'minecraft:entity', 'minecraft:score_holder', 'minecraft:time'])
const MAX_NODES = 16384
const MAX_REFS = 65536

// Values here are tiny, known shapes from the pinned fixed-width readers,
// not recursive, client-controlled objects. Convert ProtoDef longs to bigint.
function frozenFixed (v) {
  if (v === undefined || typeof v !== 'object') return v
  if (Array.isArray(v)) {
    const n = v.valueOf()
    if (typeof n !== 'bigint') throw new Error('Unexpected PW2 fixed-width value')
    return n
  }
  return Object.freeze(Object.fromEntries(Object.entries(v).map(([k, value]) => [k, frozenFixed(value)])))
}

function checkGraph (tree) {
  // Brigadier supports redirects back towards an ancestor. Validate child
  // edges and redirect edges separately; a mixed-edge cycle is not an error.
  const nodes = tree.nodes
  if (nodes.filter(n => (n.flags & 3) === 0).length !== 1 || nodes[tree.rootIndex].flags !== 0) throw new Error('Unexpected PW2 command root')
  for (const redirects of [false, true]) {
    const incoming = new Uint32Array(nodes.length)
    const visitEdges = (node, cb) => {
      if (!redirects) node.children.forEach(cb)
      else if (node.redirect !== undefined) cb(node.redirect)
    }
    nodes.forEach(n => visitEdges(n, i => { incoming[i]++ }))
    const queue = []
    incoming.forEach((n, i) => { if (!n) queue.push(i) })
    for (let i = 0; i < queue.length; i++) {
      visitEdges(nodes[queue[i]], n => { if (!--incoming[n]) queue.push(n) })
    }
    if (queue.length !== nodes.length) throw new Error('Cyclic PW2 command graph')
  }
  const reachable = new Set([tree.rootIndex])
  for (const index of reachable) {
    const n = nodes[index]
    n.children.forEach(i => reachable.add(i))
    if (n.redirect !== undefined) reachable.add(n.redirect)
  }
  if (reachable.size !== nodes.length) throw new Error('Unreachable PW2 command nodes')
}

function install (snapshot) {
  const ids = commandRegistrations(snapshot)
  if (ids.size !== 85 || createHash('sha256').update([...ids.values()].sort().join('\n') + '\n').digest('hex') !== NAME_DIGEST) {
    throw new Error('Expected exact PW2 9.3.0 command registry names')
  }
  const names = new Map([...ids].map(([id, name]) => [name, id]))
  const colors = pw2ColorCommandArgumentTypes()
  const local = { version: '1.20.1' }
  // The dependency deep-copies the pinned vanilla command_node and adds
  // Forge's named serializers. No protocol/socket client is modified here.
  installCommandRegistryEntries(local, [...names].filter(([n]) => !EXTENSIONS.has(n) && !colors.has(n))
    .map(([key, value]) => ({ key, value })))
  const fields = local.customPackets['1.20'].types.forge_command_node[1]
    .find(f => f.name === 'extraNodeData').type[1].fields[2][1]
    .find(f => f.name === 'properties').type[1].fields
  // The pinned dependency recognizes minecraft:nbt_tag but omits its
  // explicit properties switch arm. The exact vanilla singleton was verified
  // with the original Java writer; never interpret an absent arm as void.
  fields['minecraft:nbt_tag'] = 'void'
  for (const [n, shape] of colors) fields[n] = shape
  for (const n of names.keys()) {
    if (EXTENSIONS.has(n)) continue
    if (!Object.hasOwn(fields, n) || (fields[n] !== 'void' && !(FIXED.has(n) ||
        RESOURCE_PROPERTIES.has(n) || ['brigadier:string', 'brigadier:integer', 'forge:enum'].includes(n)))) {
      throw new Error('Missing PW2 named argument codec: ' + n)
    }
  }
  const protocol = new ProtoDef(false)
  const modes = fields['brigadier:string'][1].mappings
  function read (r, name) {
    if (!names.has(name)) throw new Error('Unregistered PW2 command parser')
    if (EXTENSIONS.has(name) || name === 'brigadier:integer') return readAuditedTemplate(r, name)
    if (fields[name] === 'void') return undefined
    if (name === 'brigadier:string') return Object.freeze({ mode: modes[r.count(2)] })
    if (RESOURCE_PROPERTIES.has(name)) {
      const registry = readString(r)
      if (!RESOURCE.test(registry) || /\s/.test(registry)) throw new Error('Invalid registry in PW2 argument template')
      return Object.freeze({ registry })
    }
    if (name === 'forge:enum') {
      const enumClass = readString(r)
      // Symbolic class name only: no class loading, command execution or enum lookup.
      if (!/^[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*$/.test(enumClass) || /\s/.test(enumClass)) {
        throw new Error('Invalid Forge enum descriptor')
      }
      return Object.freeze({ enumClass })
    }
    if (!FIXED.has(name)) throw new Error('Unsupported PW2 argument template')
    const { value, size } = protocol.read(r.buffer, r.pos, fields[name], {})
    r.take(size)
    if (value.unused || value.flags?.unused) throw new Error('Reserved PW2 argument flags')
    if (NUMERICS.has(name)) {
      if ([value.min, value.max].some(n => typeof n === 'number' && !Number.isFinite(n)) ||
          (value.min !== undefined && value.max !== undefined && value.min > value.max)) throw new Error('Invalid PW2 argument bounds')
    }
    // EntityArgument.Info's stock JSON writer spells these fields 'amount'
    // (single/multiple) and 'type' (players/entities): bit 0 is cardinality,
    // not the 'onlyAllowEntities' implied by minecraft-data's field label.
    if (name === 'minecraft:entity') return Object.freeze({ single: !!value.onlyAllowEntities, playersOnly: !!value.onlyAllowPlayers })
    return frozenFixed(value)
  }
  function write (name, properties) {
    if (EXTENSIONS.has(name) || name === 'brigadier:integer') return writeAuditedTemplate(name, properties)
    if (fields[name] === 'void') return Buffer.alloc(0)
    if (name === 'brigadier:string') return integer(Number(Object.keys(modes).find(k => modes[k] === properties.mode)))
    if (RESOURCE_PROPERTIES.has(name)) return writeString(properties.registry)
    if (name === 'forge:enum') return writeString(properties.enumClass)
    if (!FIXED.has(name)) throw new Error('Unsupported PW2 argument template')
    const value = name === 'minecraft:entity'
      ? { unused: 0, onlyAllowEntities: Number(properties.single), onlyAllowPlayers: Number(properties.playersOnly) }
      : { ...properties }
    return protocol.createPacketBuffer(fields[name], value)
  }
  const owned = new WeakSet()
  return Object.freeze({
    count: ids.size,
    getById: id => ids.get(id),
    getByName: name => names.get(name),
    decodeTree (bytes) {
      const tree = decodeWithCommandReaders(bytes, ids, read, MAX_NODES, MAX_REFS)
      checkGraph(tree)
      owned.add(tree)
      return tree
    },
    encodeTree (tree) {
      if (!owned.has(tree)) throw new Error('Expected a command tree decoded by this PW2 session')
      return encodeWithCommandWriter(tree, write)
    }
  })
}

module.exports = { PW2_SESSION_COMMANDS: Object.freeze({ install }) }
