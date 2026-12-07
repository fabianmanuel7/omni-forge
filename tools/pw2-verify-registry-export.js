#!/usr/bin/env node
'use strict'

const { createHash } = require('node:crypto')
const { createReadStream, readFileSync, statSync } = require('node:fs')
const { resolve, join } = require('node:path')
const { TextDecoder } = require('node:util')
const { RESOURCE } = require('../client/codecs')
const { canonicalInventory, fingerprint } = require('./prehistoric-status')
const reference = require('../evidence/prehistoric-world-2-9.3.0.json')

const REQUIRED = ['minecraft:block', 'minecraft:item', 'minecraft:entity_type', 'minecraft:particle_type', 'minecraft:recipe_serializer']
const FILES = Object.freeze({
  registry: 'pw2-forge-registries.tsv', metadata: 'pw2-forge-registry-metadata.tsv',
  states: 'pw2-block-states.tsv', counts: 'pw2-registry-counts.tsv'
})
const TEXT = new TextDecoder('utf-8', { fatal: true })
const MAX_BYTES = 16 * 1024 * 1024
const MAX_STATES_BYTES = 512 * 1024 * 1024
const plain = (a, b) => a < b ? -1 : a > b ? 1 : 0

function invalid (reason) { throw new Error('Invalid PW2 registry export: ' + reason) }

function rows (data) {
  const str = TEXT.decode(data)
  if (!str.length) return []
  if (!str.endsWith('\n')) invalid('missing final line ending')
  return str.slice(0, -1).split('\n').map(line => line.split('\t'))
}

function id (s) {
  if (!/^(0|[1-9][0-9]{0,9})$/.test(s) || Number(s) > 0x7fffffff) invalid('invalid numeric ID')
  return Number(s)
}

function prepareVerification (files) {
  const registries = new Map()
  const metadata = { alias: 0, override: 0, blocked: 0 }
  for (const columns of rows(files.registry)) {
    const [key, numeric, name] = columns
    if (columns.length !== 3 || !RESOURCE.test(key) || !RESOURCE.test(name)) invalid('invalid registry row')
    if (!registries.has(key)) registries.set(key, { ids: new Set(), names: new Set() })
    const reg = registries.get(key)
    const n = id(numeric)
    if (reg.ids.has(n) || reg.names.has(name)) invalid('duplicate registry ID or name in ' + key)
    reg.ids.add(n); reg.names.add(name)
  }
  if (REQUIRED.some(key => !registries.has(key))) invalid('a major registry is missing')
  const rawCounts = new Map()
  for (const columns of rows(files.counts)) {
    const [key, count] = columns
    if (columns.length !== 2 || !(key === 'block_states' || RESOURCE.test(key)) ||
        rawCounts.has(key)) invalid('invalid count row')
    rawCounts.set(key, id(count))
  }
  if ([...registries].some(([key, reg]) => rawCounts.get(key) !== reg.ids.size)) invalid('registry counts differ')
  for (const [key, n] of rawCounts) {
    if (key !== 'block_states' && n !== (registries.get(key)?.ids.size ?? 0)) invalid('unexpected registry count')
  }
  for (const columns of rows(files.metadata)) {
    const [key, kind, a, b] = columns
    if (!rawCounts.has(key) || key === 'block_states') invalid('unknown metadata registry')
    if (kind === 'blocked' && columns.length === 3) id(a)
    else if (!(kind === 'alias' && columns.length === 4 && RESOURCE.test(a) && RESOURCE.test(b)) &&
             !(kind === 'override' && columns.length === 4 && RESOURCE.test(a) && b.length > 0)) invalid('invalid metadata row')
    metadata[kind]++
  }
  const allBlocks = registries.get('minecraft:block').names
  const stateBlocks = new Set()
  let last = -1
  let count = 0
  function acceptState (columns) {
    const [numeric, name, props] = columns
    if (columns.length !== 3 || !allBlocks.has(name)) invalid('unknown block or incomplete state row')
    const n = id(numeric)
    if (n <= last || (count === 0 && (n !== 0 || name !== 'minecraft:air'))) invalid('unexpected block state ID order')
    if (props) {
      const names = new Set()
      for (const value of props.split(',')) {
        const match = /^([a-z0-9_]+)=([a-z0-9_.-]+)$/.exec(value)
        if (!match || names.has(match[1])) invalid('invalid or duplicate block property')
        names.add(match[1])
      }
    }
    last = n; count++; stateBlocks.add(name)
  }
  function finish (statesDigest) {
    if (!count || rawCounts.get('block_states') !== count) invalid('block state count differs')
    const sha256 = Object.fromEntries(Object.entries(FILES).map(([key, name]) => [name,
      key === 'states' ? statesDigest : createHash('sha256').update(files[key]).digest('hex')]))
    return {
      source: 'Prehistoric World 2 9.3.0 dedicated loopback fixture; no login',
      registries: Object.fromEntries([...rawCounts].filter(([key]) => key !== 'block_states').sort(([a], [b]) => plain(a, b))),
      blockStates: { count, maxId: last, distinctBlocks: stateBlocks.size },
      metadata,
      sha256
    }
  }
  return { acceptState, finish }
}

function verify (files) {
  const { acceptState, finish } = prepareVerification(files)
  for (const cols of rows(files.states)) acceptState(cols)
  return finish(createHash('sha256').update(files.states).digest('hex'))
}

async function verifyDisk (dir) {
  const { acceptState, finish } = prepareVerification(load(dir))
  const states = join(dir, FILES.states)
  const stat = statSync(states)
  if (!stat.isFile() || stat.size > MAX_STATES_BYTES) invalid('block states are not a bounded regular file')
  const hash = createHash('sha256')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let tail = ''
  let size = 0
  for await (const chunk of createReadStream(states)) {
    size += chunk.length
    if (size > MAX_STATES_BYTES) invalid('block state file exceeded its size limit')
    hash.update(chunk)
    const text = tail + decoder.decode(chunk, { stream: true })
    let start = 0; let end
    while ((end = text.indexOf('\n', start)) !== -1) {
      if (end - start > 8192) invalid('oversized block state row')
      acceptState(text.slice(start, end).split('\t'))
      start = end + 1
    }
    tail = text.slice(start)
    if (tail.length > 8192) invalid('oversized block state row')
  }
  if (tail + decoder.decode()) invalid('missing final line ending')
  return finish(hash.digest('hex'))
}

function verifyInstrumentedStatus (status) {
  const probeId = 'omni_pw2_registry_probe'
  if (status.protocol !== 763 || status.fml !== 3 || status.truncated !== false ||
      !Array.isArray(status.mods) || !Array.isArray(status.channels) ||
      status.modCount !== status.mods.length) invalid('unexpected instrumented Forge status')
  const probe = status.mods.filter(mod => mod.id === probeId)
  if (probe.length !== 1 || probe[0].version !== '1') invalid('instrumentation mod missing or unknown')
  const originalMods = status.mods.filter(mod => mod.id !== probeId)
  const original = canonicalInventory({ mods: originalMods, channels: status.channels })
  if (fingerprint(original) !== reference.statusSha256) invalid('instrumented status differs beyond the probe mod ID')
  return { advertisedMods: status.mods.length, originalAdvertisedMods: originalMods.length,
    channels: status.channels.length, originalInventoryMatches: true }
}

function load (dir) {
  return Object.fromEntries(Object.entries(FILES).filter(([key]) => key !== 'states').map(([key, name]) => {
    const path = join(dir, name)
    const stat = statSync(path)
    if (!stat.isFile() || stat.size > MAX_BYTES) invalid(name + ' is not a bounded regular file')
    return [key, readFileSync(path)]
  }))
}

async function main () {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: node tools/pw2-verify-registry-export.js RESULTS_SUBDIRECTORY')
    const dir = resolve(process.argv[2])
    const statusFile = join(dir, 'inventory.json')
    if (statSync(statusFile).size > 1024 * 1024) invalid('excessive status size')
    const status = verifyInstrumentedStatus(JSON.parse(readFileSync(statusFile, 'utf8')))
    console.log(JSON.stringify({ ...await verifyDisk(dir), status }, null, 2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
if (require.main === module) main()
module.exports = { verify, verifyDisk, verifyInstrumentedStatus }
