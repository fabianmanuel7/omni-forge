'use strict'

const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const minecraftData = require('minecraft-data')
const Client = require('minecraft-protocol/src/client')
const { createSerializer, createDeserializer } = require('minecraft-protocol/src/transforms/serializer')
const { readSnapshot } = require('../fml3')
const { Reader, integer, list, str } = require('../codecs')
const { COMMAND_REGISTRY, pw2ColorCommandArgumentTypes, installPw2ColorCommandArguments } = require('./pw2-command-arguments')

const version = '1.20.1'
const team = 'minecraft:team_color'
const hex = 'minecraft:hex_color'
const testInteger = 'brigadier:integer'
const sampleIds = [[team, 170], [hex, 3999], [testInteger, 4]]
const snapshot = (rows = sampleIds) => ({ entries: new Map(rows), aliases: new Map(), overrides: new Map(), blocked: [] })
const client = () => new Client(false, version)
const javaDir = process.env.OMNI_PW2_POST_LOGIN_FRAME_DIR
const packet = body => Buffer.concat([integer(0x10), body]) // 1.20.1 ClientboundCommandsPacket ID.
// Native 88-byte body from Pw2CommandArgumentsProbe, Forge 47.4.20 / PW2
// VanillaBackport 1.2.2. The IDs are evidence for this fixture, not client constants.
const javaGolden = Buffer.from('06000101010102106f6d6e695f636f6465635f70726f6265020103047465616d480201040a61667465725f7465616d0303ffffffe1000003e7020105036865784902000961667465725f6865780303ffffffd6000003ef00', 'hex')

function verifyTree (body, rows) {
  const local = client()
  installPw2ColorCommandArguments(snapshot(rows), local)
  const config = { state: 'play', version, customPackets: local.customPackets }
  const wire = packet(body)
  const { data, metadata } = createDeserializer(config).parsePacketBuffer(wire)
  assert.equal(data.name, 'declare_commands')
  assert.equal(metadata.size, wire.length)
  assert.equal(data.params.rootIndex, 0)
  assert.deepEqual(data.params.nodes.map(node => node.children), [[1], [2], [3], [4], [5], []])
  const details = data.params.nodes.slice(1).map(node => node.extraNodeData)
  assert.deepEqual(details.map(node => node.name), ['omni_codec_probe', 'team', 'after_team', 'hex', 'after_hex'])
  assert.deepEqual(details.slice(1).map(node => node.parser), [team, testInteger, hex, testInteger])
  assert.equal(details[1].properties, undefined)
  assert.equal(details[3].properties, undefined)
  assert.deepEqual(details[2].properties, { flags: { unused: 0, max_present: 1, min_present: 1 }, min: -31, max: 999 })
  assert.deepEqual(details[4].properties, { flags: { unused: 0, max_present: 1, min_present: 1 }, min: -42, max: 1007 })
  assert.deepEqual(createSerializer({ ...config, isServer: true }).createPacketBuffer(data), wire)
}

function fixture () {
  const node = (kind, children, ...tail) => Buffer.concat([Buffer.from([kind]), list(children, integer), ...tail])
  const bounds = (min, max) => {
    const bytes = Buffer.alloc(9)
    bytes[0] = 3
    bytes.writeInt32BE(min, 1)
    bytes.writeInt32BE(max, 5)
    return bytes
  }
  return Buffer.concat([
    integer(6),
    node(0, [1]),
    node(1, [2], str('omni_codec_probe')),
    node(2, [3], str('team'), integer(170)),
    node(2, [4], str('after_team'), integer(4), bounds(-31, 999)),
    node(2, [5], str('hex'), integer(3999)),
    node(2, [], str('after_hex'), integer(4), bounds(-42, 1007)),
    integer(0)
  ])
}

test('the two exact templates consume zero bytes and preserve the next vanilla node', () => {
  const first = pw2ColorCommandArgumentTypes()
  assert.deepEqual([...first], [[team, 'void'], [hex, 'void']])
  first.clear()
  assert.equal(pw2ColorCommandArgumentTypes().size, 2)
  verifyTree(fixture(), sampleIds)
})

test('frozen stock writer golden decodes both bounded vanilla nodes', () => {
  assert.equal(createHash('sha256').update(javaGolden).digest('hex'),
    'cdce9d1ef6fdd42a08adac78150b8ed3bb6b7a9857889ebc0898c2ec483af943')
  verifyTree(javaGolden, [[team, 72], [hex, 73], [testInteger, 3]])
})

test('instances use their own parser IDs without altering shared vanilla protocol data', () => {
  const vanillaNode = minecraftData(version).protocol.types.command_node
  const before = structuredClone(vanillaNode)
  const first = client()
  installPw2ColorCommandArguments(snapshot(sampleIds), first)
  const second = client()
  installPw2ColorCommandArguments(snapshot([[team, 72], [hex, 73], [testInteger, 4]]), second)
  const verify = local => createDeserializer({ state: 'play', version, customPackets: local.customPackets, noErrorLogging: true })
  assert.equal(verify(first).parsePacketBuffer(packet(fixture())).data.params.nodes[2].extraNodeData.parser, team)
  assert.throws(() => verify(second).parsePacketBuffer(packet(fixture())))
  assert.deepEqual(minecraftData(version).protocol.types.command_node, before)
})

test('absent, remapped, duplicate or unaudited command types cannot install', () => {
  const missing = snapshot([[team, 72], [testInteger, 3]])
  const remap = snapshot()
  remap.aliases.set('minecraft:obsolete', hex)
  const duplicate = snapshot([[team, 2], [hex, 2], [testInteger, 3]])
  const reusedVanillaId = snapshot([[team, 4], [hex, 3], [testInteger, 4]])
  const addon = snapshot([...sampleIds, ['backpacked:backpack', 68]])
  const minecraftAddon = snapshot([...sampleIds, ['minecraft:unverified_color', 73]])
  for (const [bad, message] of [
    [missing, /Missing audited/], [remap, /Unexpected PW2/], [duplicate, /duplicate/],
    [reusedVanillaId, /duplicate/], [addon, /Unsupported Forge.*backpacked/],
    [minecraftAddon, /Unsupported Forge.*unverified_color/]
  ]) {
    const local = client()
    assert.throws(() => installPw2ColorCommandArguments(bad, local), message)
    assert.equal(local.customPackets, undefined)
  }
  assert.throws(() => installPw2ColorCommandArguments(snapshot(), { version: '1.20.2' }), /Unexpected PW2/)
})

test('original VanillaBackport serializers and native Forge command-tree writer', { skip: !javaDir }, () => {
  const bytes = readFileSync(join(javaDir, 'command-arguments-vanillabackport.bin'))
  assert.ok(bytes.length > 0 && bytes.length <= 512)
  const tsv = readFileSync(join(javaDir, 'command-arguments-vanillabackport.tsv'), 'ascii')
  assert.match(tsv, /^name\tid\ttemplate_bytes\nminecraft:team_color\t[0-9]+\t0\nminecraft:hex_color\t[0-9]+\t0\nbrigadier:integer\t[0-9]+\t9\n$/)
  const rows = tsv.trimEnd().split('\n').slice(1).map(line => {
    const [name, id] = line.split('\t')
    return [name, Number(id)]
  })
  verifyTree(bytes, rows)
  // If this disposable run also captured LOGIN registry frames, validate
  // that PLAY uses precisely the IDs in the real snapshot. Do not try to
  // register the stock pack's remaining unaudited command types.
  const optional = join(javaDir, 'forge-registry-1.bin')
  try { readFileSync(optional) } catch (err) { if (err.code === 'ENOENT') return; throw err }
  for (let i = 1; i <= 28; i++) {
    const reader = new Reader(readFileSync(join(javaDir, 'forge-registry-' + i + '.bin')))
    assert.equal(reader.count(255), 3)
    if (reader.resource() !== COMMAND_REGISTRY) continue
    assert.equal(reader.bool(), true)
    const actual = readSnapshot(reader)
    assert.deepEqual(rows.map(([name]) => [name, actual.entries.get(name)]), rows)
    assert.throws(() => installPw2ColorCommandArguments(actual, client()), /Unsupported Forge command argument type/)
    return
  }
  assert.fail('The disposable LOGIN frames omit the command registry')
})
