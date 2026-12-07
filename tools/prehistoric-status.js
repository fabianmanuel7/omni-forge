#!/usr/bin/env node
'use strict'

// Status only: never sends a login handshake, player identity, or mod list.
const { createRequire } = require('node:module')
const { createHash } = require('node:crypto')
const { isIP, createConnection } = require('node:net')
const { parseArgs } = require('node:util')
const { decodePackedStatus } = require('./status-inventory')
const { CORE } = require('../client/policy')

const PACK = 'Prehistoric World 2 9.3.0'
const PROTOCOL = 763
const FML = 3
const USAGE = 'Usage: node tools/prehistoric-status.js --host HOST [--port PORT] [--details]'

function parseEndpoint (args) {
  const { values } = parseArgs({ args, options: {
    host: { type: 'string' }, port: { type: 'string' }, details: { type: 'boolean' }, help: { type: 'boolean' }
  } })
  if (values.help) return null
  const host = values.host
  if (!host || (!isIP(host) && (host.length > 253 || !host.split('.').every(
    label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)
  )))) throw new Error('Provide a hostname or an IP with --host; do not include a URL or port.')
  const port = values.port === undefined ? undefined : Number(values.port)
  if (port !== undefined && (!/^\d{1,5}$/.test(values.port) || port < 1 || port > 65535)) {
    throw new Error('Port must be an integer from 1 to 65535.')
  }
  return { host, port, details: values.details === true }
}

function canonicalInventory (inventory) {
  const by = (key) => (a, b) => a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0
  const channels = [...inventory.channels].sort(by('name')).map(c => [c.name, c.version, c.required])
  const mods = [...inventory.mods].sort(by('id')).map(m => [m.id, m.version])
  return { mods, channels }
}

function fingerprint ({ mods, channels }) {
  return createHash('sha256').update(JSON.stringify([PROTOCOL, FML, mods, channels])).digest('hex')
}

function differences (expected, observed) {
  const previous = new Map(expected.map(([name, ...spec]) => [name, JSON.stringify(spec)]))
  const added = []; const changed = []
  for (const [name, ...spec] of observed) {
    if (!previous.has(name)) added.push(name)
    else if (previous.get(name) !== JSON.stringify(spec)) changed.push(name)
    previous.delete(name)
  }
  return { added, removed: [...previous.keys()], changed }
}

function parseStatus (response) {
  if (response?.version?.protocol !== PROTOCOL) throw new Error('Expected Minecraft 1.20.1 protocol 763.')
  const fml = response.forgeData
  if (fml?.fmlNetworkVersion !== FML) throw new Error('Expected Forge FML3 status.')
  const inventory = decodePackedStatus(fml.d)
  if (inventory.truncated) throw new Error('Incomplete Forge inventory; pack match and coverage are unknown.')
  return inventory
}

function inspect (response, baseline, details = false) {
  const inventory = parseStatus(response)
  const normalized = canonicalInventory(inventory)
  const observedSha256 = fingerprint(normalized)
  if (fingerprint(baseline.inventory) !== baseline.statusSha256) {
    throw new Error('The local reference inventory failed its integrity check.')
  }
  const required = inventory.channels.filter(c => c.required === false)
  const missing = required.filter(c => !Object.hasOwn(CORE, c.name) || CORE[c.name] !== c.version)
  const result = {
    mode: 'status-only',
    expectedPack: PACK,
    inventoryMatchesLocalFixture: observedSha256 === baseline.statusSha256,
    joinVerified: false,
    protocol: PROTOCOL,
    fml: FML,
    advertisedModIds: inventory.mods.length,
    channels: inventory.channels.length,
    requiredChannels: required.length,
    requiredChannelsMissingInCoreClient: missing.length,
    statusSha256: observedSha256
  }
  if (details) {
    result.missing = missing.map(({ name, version }) => ({ name, version }))
      .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
    result.inventoryDifferences = {
      modIds: differences(baseline.inventory.mods, normalized.mods),
      channels: differences(baseline.inventory.channels, normalized.channels)
    }
  }
  return result
}

async function main (args) {
  const endpoint = parseEndpoint(args)
  if (!endpoint) { console.log(USAGE); return }
  const port = endpoint.port ?? 25565
  const target = endpoint.port === undefined && !isIP(endpoint.host)
    ? await require('../client/endpoint').resolveEndpoint(endpoint.host, port, { srv: true })
    : { host: endpoint.host, port }
  const options = {
    host: endpoint.host, port, version: '1.20.1', closeTimeout: 5000, noPongTimeout: 1500,
    connect (client) { client.setSocket(createConnection(target)) }
  }
  const requireClient = createRequire(require.resolve('../client/package.json'))
  const response = await requireClient('minecraft-protocol/src/ping')(options)
  const result = inspect(response, require('../evidence/prehistoric-world-2-9.3.0.json'), endpoint.details)
  console.log(JSON.stringify(result, null, 2))
  if (!result.inventoryMatchesLocalFixture) process.exitCode = 2
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(JSON.stringify({ mode: 'status-only', joinVerified: false, error: error.message }))
    process.exitCode = 1
  })
}

module.exports = { parseEndpoint, parseStatus, canonicalInventory, fingerprint, inspect }
