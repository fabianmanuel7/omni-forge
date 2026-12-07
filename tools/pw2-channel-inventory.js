#!/usr/bin/env node
'use strict'

const { createHash } = require('node:crypto')
const { readFileSync, constants, openSync, closeSync, fstatSync, readSync } = require('node:fs')
const { TextDecoder } = require('node:util')
const { fingerprint } = require('./prehistoric-status')
const status = require('../evidence/prehistoric-world-2-9.3.0.json')

const MAX_BYTES = 512 * 1024

function readInventory (path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = fstatSync(fd)
    if (!info.isFile() || info.size < 1 || info.size > MAX_BYTES) throw new Error('Invalid channel inventory file size')
    const bytes = Buffer.allocUnsafe(info.size + 1)
    let offset = 0; let got
    while (offset < bytes.length && (got = readSync(fd, bytes, offset, bytes.length - offset, null))) offset += got
    if (offset !== info.size) throw new Error('Channel inventory size changed during read')
    return bytes.subarray(0, offset)
  } finally {
    closeSync(fd)
  }
}

function summarizeInventory (channelBytes, packetBytes, observed) {
  if (fingerprint(status.inventory) !== status.statusSha256) throw new Error('STATUS inventory failed its integrity check')
  const advertised = new Map(status.inventory.channels.map(([name, version, allowedAbsent]) => [name, { version, allowedAbsent }]))
  const statusDifferences = []
  for (const [name, expected] of advertised) {
    const row = observed.get(name)
    if (!row) statusDifferences.push({ name, kind: 'not-observed' })
    else if (row.nativeVersion !== expected.version || row.absence !== (expected.allowedAbsent ? 'accepted' : 'rejected')) {
      statusDifferences.push({ name, kind: 'metadata-differs', ...expected, nativeVersion: row.nativeVersion, nativeAbsence: row.absence })
    }
  }
  const required = status.inventory.channels.filter(([, , allowedAbsent]) => allowedAbsent === false)
    .map(([name, version]) => {
      const registration = observed.get(name)
      return registration
        ? { name, version, ...registration }
        : { name, version, observation: 'not-observed', messages: [] }
    })
  return {
    scope: 'Registration metadata from a disposable stock dedicated server; not a login, packet behavior or client admission test.',
    formatVersion: 1,
    statusSha256: status.statusSha256,
    nativeChannelsSha256: createHash('sha256').update(channelBytes).digest('hex'),
    nativePacketsSha256: createHash('sha256').update(packetBytes).digest('hex'),
    registeredChannels: observed.size,
    registeredChannelsNotInStatus: [...observed.keys()].filter(name => !advertised.has(name)),
    statusDifferences,
    requiredChannels: required.length,
    requiredSimpleChannels: required.filter(x => x.observation === 'simple-channel').length,
    requiredRegisteredOnly: required.filter(x => x.observation === 'registered-only').length,
    requiredNotObserved: required.filter(x => x.observation === 'not-observed').length,
    requiredMessages: required.reduce((total, x) => total + x.messages.length, 0),
    requiredDistinctMessageClasses: new Set(required.flatMap(x => x.messages.map(m => m.messageClass))).size,
    requiredDeclaredLoginChannels: required.filter(x => x.messages.some(m => m.direction.startsWith('LOGIN_'))).map(x => x.name),
    requiredUnspecifiedDirections: required.reduce((total, x) => total + x.messages.filter(m => m.direction === 'unspecified').length, 0),
    channels: required
  }
}

const RESOURCE = /^[a-z0-9_.-]{1,128}:[a-z0-9_./-]{1,192}$/
const VERSION = /^[^\x00-\x20\x7f]{1,128}$/u
const JAVA_CLASS = /^[\w$]+(?:\.[\w$]+)*$/
const DIRECTIONS = new Set(['LOGIN_TO_SERVER', 'LOGIN_TO_CLIENT', 'PLAY_TO_SERVER', 'PLAY_TO_CLIENT', 'unspecified'])

function rows (bytes, header, maxRows) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > MAX_BYTES) throw new Error('Invalid channel inventory size')
  const data = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  if (!data.startsWith(header + '\n') || !data.endsWith('\n')) throw new Error('Invalid channel inventory header')
  const lines = data.slice(header.length + 1, -1).split('\n')
  if (lines.length > maxRows || lines.some(line => !line || line.length > 2048)) throw new Error('Invalid channel inventory rows')
  return lines.map(line => line.split('\t'))
}

function integer (s, min, max) {
  if (!/^(?:0|-?[1-9][0-9]{0,9})$/.test(s) || Number(s) < min || Number(s) > max) throw new Error('Invalid registered channel ID or count')
  return Number(s)
}

function parseInventory (channelBytes, packetBytes) {
  const map = new Map()
  const sizes = new Map()
  for (const row of rows(channelBytes, 'channel\tversion\tabsentFromClient\tstockRegistration\tobservedIds', 4096)) {
    const [name, nativeVersion, absence, kind, count] = row
    if (row.length !== 5 || !RESOURCE.test(name) || !VERSION.test(nativeVersion) || !['accepted', 'rejected', 'not-advertised'].includes(absence) ||
        !['simple', 'unobserved'].includes(kind) || map.has(name)) throw new Error('Invalid or repeated channel metadata')
    if (kind === 'unobserved' && count !== '-') throw new Error('Unobserved channel has a claimed message count')
    map.set(name, { nativeVersion, absence, observation: kind === 'simple' ? 'simple-channel' : 'registered-only', messages: [] })
    if (kind === 'simple') sizes.set(name, integer(count, 0, 256))
  }
  for (const row of rows(packetBytes, 'channel\twireId\tregisteredId\tmessageClass\tdeclaredDirection\twriterPresent\treaderPresent', 8192)) {
    const [name, wire, registered, messageClass, direction, writer, reader] = row
    if (row.length !== 7 || !sizes.has(name) || !JAVA_CLASS.test(messageClass) || messageClass.length > 512 ||
        !DIRECTIONS.has(direction) || !['true', 'false'].includes(writer) || !['true', 'false'].includes(reader)) throw new Error('Invalid message metadata')
    const wireId = integer(wire, 0, 255)
    const registeredId = integer(registered, -2147483648, 2147483647)
    const output = map.get(name).messages
    if (wireId !== (registeredId & 255) || output.some(x => x.wireId === wireId) || output.length >= sizes.get(name)) {
      throw new Error('Unexpected or repeated message ID')
    }
    output.push({ wireId, registeredId, messageClass, direction, writerPresent: writer === 'true', readerPresent: reader === 'true' })
  }
  for (const [name, size] of sizes) {
    const { messages } = map.get(name)
    if (messages.length !== size) throw new Error('Incomplete message metadata')
    messages.sort((a, b) => a.wireId - b.wireId)
  }
  return map
}

function buildReport (channelBytes, packetBytes) {
  return summarizeInventory(channelBytes, packetBytes, parseInventory(channelBytes, packetBytes))
}

if (require.main === module) {
  try {
    if (process.argv.length !== 4) throw new Error('Usage: node tools/pw2-channel-inventory.js CHANNELS_TSV PACKETS_TSV')
    const report = buildReport(readInventory(process.argv[2]), readInventory(process.argv[3]))
    process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  } catch (error) {
    process.stderr.write(error.message + '\n')
    process.exitCode = 1
  }
}

module.exports = { buildReport, parseInventory }
