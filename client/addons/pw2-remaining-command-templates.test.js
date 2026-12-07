'use strict'

const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { Reader, integer, list, str } = require('../codecs')
const { readSnapshot } = require('../fml3')
const { decodePw2AuditedCommandTree, reencodePw2AuditedCommandTree } = require('./pw2-audited-command-tree')
const {
  REMAINING_EMPTY_NAMES, QUARRY, LOWERCASED_ENUM, CONVERSION_MODE, MAX_QUARRY_VALUES, writeRemainingTemplate
} = require('./pw2-remaining-command-templates')

const BRIGADIER_INT = 'brigadier:integer'
const intBounds = Buffer.from('03ffffffe1000003e7', 'hex')
const cases = new Map([
  ['font', ['bookshelf:font', undefined]],
  ['item-output', ['bookshelf:item_output', undefined]],
  ['team', ['ftbteams:team', undefined]],
  ['team-property', ['ftbteams:team_property', undefined]],
  ['waystone', ['signpost:waystone', undefined]],
  ['quarry-empty', [QUARRY, { allowedValues: [] }]],
  ['quarry-list', [QUARRY, { allowedValues: ['fast', 'fósil', 'slow'] }]],
  ['conversion-mode', [LOWERCASED_ENUM, { enumClass: CONVERSION_MODE }]]
])

const node = (flags, children, ...tail) => Buffer.concat([integer(flags), list(children, integer), ...tail])
function memoryTree (properties, id = 128) {
  return Buffer.concat([
    integer(4), node(0, [1]), node(1, [2], str('omni_remaining_probe')),
    node(2, [3], str('value'), integer(id), properties),
    node(2, [], str('after'), integer(3), intBounds), integer(0)
  ])
}
function snapshot (parser, id = 128) {
  return { entries: new Map([[parser, id], [BRIGADIER_INT, 3]]), aliases: new Map(), overrides: new Map(), blocked: [] }
}

function verifyTree (frame, stock, parser, properties) {
  const { rootIndex, nodes } = decodePw2AuditedCommandTree(frame, stock)
  assert.equal(rootIndex, 0)
  assert.deepEqual(nodes.map(n => n.children), [[1], [2], [3], []])
  assert.deepEqual(nodes.slice(1).map(n => n.name), ['omni_remaining_probe', 'value', 'after'])
  assert.equal(nodes[2].parser, parser)
  assert.equal(nodes[2].id, stock.entries.get(parser))
  assert.deepEqual(nodes[2].properties, properties)
  assert.equal(nodes[3].parser, BRIGADIER_INT)
  assert.equal(nodes[3].id, stock.entries.get(BRIGADIER_INT))
  assert.deepEqual(nodes[3].properties, { min: -31, max: 999 })
  assert.deepEqual(reencodePw2AuditedCommandTree(frame, stock), frame)
}

test('seven exact command templates preserve an adjacent Brigadier integer and do not pin IDs', () => {
  assert.equal(new Set([...cases.values()].map(([name]) => name)).size, 7)
  assert.deepEqual([...cases.values()].filter(([, props]) => props === undefined).map(([name]) => name), REMAINING_EMPTY_NAMES)
  for (const [parser, properties] of cases.values()) {
    const template = writeRemainingTemplate(parser, properties, str)
    verifyTree(memoryTree(template), snapshot(parser), parser, properties)
    verifyTree(memoryTree(template, 511), snapshot(parser, 511), parser, properties)
    assert.throws(() => decodePw2AuditedCommandTree(memoryTree(template), snapshot(parser, 511)), /Unaudited/)
  }
  assert.throws(() => decodePw2AuditedCommandTree(memoryTree(Buffer.alloc(0)), snapshot('bookshelf:other')), /Unaudited/)
})

test('last command template budget, UTF-8 and enum checks fail before decoding a neighbouring argument', () => {
  const invalidQuarry = [
    integer(MAX_QUARRY_VALUES + 1),
    Buffer.from([0x80, 0]),
    Buffer.from([1, 2, 0xc0, 0x80]),
    Buffer.concat([integer(1), str('a'.repeat(32768))])
  ]
  for (const template of invalidQuarry) assert.throws(() => decodePw2AuditedCommandTree(memoryTree(template), snapshot(QUARRY)))

  const duplicated = { allowedValues: ['fast', 'fast', '', '\uFEFFfósil'] }
  verifyTree(memoryTree(writeRemainingTemplate(QUARRY, duplicated, str)), snapshot(QUARRY), QUARRY, duplicated)
  assert.throws(() => writeRemainingTemplate(QUARRY, { allowedValues: Array(MAX_QUARRY_VALUES + 1).fill('a') }, str), /Invalid/)
  for (const name of ['', 'java.lang.Runtime', CONVERSION_MODE + '\n', CONVERSION_MODE + '2']) {
    assert.throws(() => decodePw2AuditedCommandTree(memoryTree(str(name)), snapshot(LOWERCASED_ENUM)), /Unaudited SecurityCraft/)
    assert.throws(() => writeRemainingTemplate(LOWERCASED_ENUM, { enumClass: name }, str), /Unaudited SecurityCraft/)
  }
  for (const [parser, properties] of cases.values()) {
    const frame = memoryTree(writeRemainingTemplate(parser, properties, str))
    for (let n = 0; n < frame.length; n++) {
      assert.throws(() => decodePw2AuditedCommandTree(frame.subarray(0, n), snapshot(parser)))
    }
    assert.throws(() => decodePw2AuditedCommandTree(Buffer.concat([frame, Buffer.from([0])]), snapshot(parser)), /trailing/)
  }
})

function actualSnapshot (dir) {
  const candidates = readdirSync(dir).filter(name => /^forge-registry-[0-9]+\.bin$/.test(name))
  assert.ok(candidates.length, 'Expected same-boot Forge registry frames')
  for (const name of candidates) {
    const reader = new Reader(readFileSync(join(dir, name)))
    assert.equal(reader.count(255), 3)
    if (reader.resource() !== 'minecraft:command_argument_type') continue
    assert.equal(reader.bool(), true)
    return readSnapshot(reader)
  }
  assert.fail('No same-boot command snapshot')
}

const fixtures = process.env.OMNI_PW2_REMAINING_COMMANDS_DIR
test('original Forge remaining command writers round-trip all seven same-boot IDs and preserve each integer suffix', { skip: !fixtures }, () => {
  const stock = actualSnapshot(fixtures)
  assert.equal(stock.entries.size, 85)
  const catalog = readFileSync(join(__dirname, '../../evidence/fixtures/pw2-native-command-arguments.tsv'), 'ascii')
  const stockClasses = new Map(catalog.trimEnd().split('\n').slice(1).map(line => {
    const [name, , serializer, impl] = line.split('\t')
    return [name, [serializer, impl]]
  }))
  const manifest = readFileSync(join(fixtures, 'remaining-commands.tsv'), 'ascii')
  assert.ok(manifest.length <= 32768)
  const [header, ...rows] = manifest.trimEnd().split('\n')
  assert.equal(header, 'name\tid\tcase\tserializerClass\targumentClass\ttemplateHex\tfile')
  assert.equal(rows.length, cases.size)
  const seen = new Set()
  for (const row of rows) {
    const columns = row.split('\t')
    assert.equal(columns.length, 7)
    const [name, id, sample, type, impl, hex, file] = columns
    assert.ok(cases.has(sample) && !seen.has(sample))
    seen.add(sample)
    const [parser, properties] = cases.get(sample)
    assert.equal(parser, name)
    assert.match(id, /^(0|[1-9][0-9]*)$/)
    assert.equal(Number(id), stock.entries.get(parser))
    assert.deepEqual([type, impl], stockClasses.get(parser))
    assert.equal(file, 'remaining-command-' + sample + '.bin')
    const template = writeRemainingTemplate(parser, properties, str)
    assert.equal(hex, template.length ? template.toString('hex') : '-')
    const frame = readFileSync(join(fixtures, file))
    assert.ok(frame.length > 0 && frame.length <= 512)
    verifyTree(frame, stock, parser, properties)
  }
})
