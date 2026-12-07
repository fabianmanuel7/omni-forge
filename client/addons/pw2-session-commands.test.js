'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PW2_SESSION_COMMANDS } = require('./pw2-session-commands')
const { CONVERSION_MODE } = require('./pw2-remaining-command-templates')
const { readSnapshot } = require('../fml3')
const { Reader, integer, str, list } = require('../codecs')
const names = fs.readFileSync(path.join(__dirname, '../../evidence/fixtures/pw2-native-command-arguments.tsv'), 'ascii')
  .trimEnd().split('\n').slice(1).map(row => row.split('\t')[0])
const snapshot = (offset = 0) => ({ entries: new Map(names.map((n, i) => [n, offset + 3001 * (85 - i)])),
  aliases: new Map(), overrides: new Map(), blocked: [] })
const r = (flags, children, ...body) => Buffer.concat([integer(flags), list(children, integer), ...body])
const bytes = (...parts) => Buffer.concat(parts)
const argument = (id, properties, name = 'arg') => r(2, [], str(name), integer(id), properties)
const tree = (...args) => bytes(integer(1 + args.length), r(0, args.map((_, i) => i + 1)), ...args, integer(0))
const fixtures = process.env.OMNI_PW2_POST_LOGIN_FRAME_DIR
const read = n => fs.readFileSync(path.join(fixtures, n))
const native = () => {
  for (const f of fs.readdirSync(fixtures).filter(x => /^forge-registry-[0-9]+\.bin$/.test(x))) {
    const r = new Reader(read(f))
    assert.equal(r.count(255), 3)
    if (r.resource() !== 'minecraft:command_argument_type') continue
    assert.equal(r.bool(), true)
    return readSnapshot(r)
  }
  assert.fail('Same-boot command registry is missing')
}

test('85 exact typed names, detached per-session sparse IDs; unknown registries fail closed', () => {
  const raw = snapshot()
  const id = raw.entries.get('minecraft:hex_color')
  const first = PW2_SESSION_COMMANDS.install(raw)
  const other = PW2_SESSION_COMMANDS.install(snapshot(1))
  assert.ok(Object.isFrozen(first))
  assert.equal(first.count, 85)
  raw.entries.clear()
  assert.equal(first.getById(id), 'minecraft:hex_color')
  assert.equal(other.getByName('minecraft:hex_color'), id + 1)
  const packet = tree(argument(id, Buffer.alloc(0)))
  const decoded = first.decodeTree(packet)
  assert.deepEqual(first.encodeTree(decoded), packet)
  assert.throws(() => other.encodeTree(decoded), /this PW2 session/)
  assert.throws(() => other.decodeTree(packet), /Unregistered/)
  assert.throws(() => first.encodeTree({ ...decoded }))
  for (const mutate of [
    s => s.entries.delete(names[10]),
    s => { s.entries.delete(names[8]); s.entries.set('mine:missing', 1) },
    s => s.entries.set(names[2], s.entries.get(names[3])),
    s => s.entries.set(names[0], -1),
    s => s.aliases.set('a:b', names[3]),
    s => s.overrides.set(names[3], 'example'),
    s => s.blocked.push(1)
  ]) {
    const s = snapshot()
    mutate(s)
    assert.throws(() => PW2_SESSION_COMMANDS.install(s))
  }
})

test('all 85 template names round-trip; bounded typed fields and canonical flags are required', () => {
  const binding = PW2_SESSION_COMMANDS.install(snapshot())
  const wire = new Map(Object.entries({
    'brigadier:integer': Buffer.from('03ffffffe1000003e7', 'hex'),
    'brigadier:float': Buffer.from('03bf80000040000000', 'hex'),
    'brigadier:double': Buffer.from('023ff0000000000000', 'hex'),
    'brigadier:long': Buffer.from('0380000000000000007fffffffffffffff', 'hex'),
    'brigadier:string': integer(2),
    'minecraft:entity': integer(3), 'minecraft:score_holder': integer(1), 'minecraft:time': Buffer.from('00000104', 'hex'),
    'forge:enum': str('example.Outer$Inner'),
    'minecraft:resource': str('minecraft:biome'), 'minecraft:resource_or_tag': str('minecraft:item'),
    'minecraft:resource_or_tag_key': str('minecraft:enchantment'), 'minecraft:resource_key': str('minecraft:block'),
    'puffish_skills:category': integer(2), 'puffish_skills:skill': str('category'), 'quarryplus:config_argument': list(['A', 'B'], str),
    'securitycraft:lowercased_enum': str(CONVERSION_MODE)
  }))
  const packet = tree(...names.map((n, i) => argument(binding.getByName(n), wire.get(n) || Buffer.alloc(0), 'arg' + i)))
  const decoded = binding.decodeTree(packet)
  assert.deepEqual(decoded.nodes.slice(1).map(n => n.parser), names)
  assert.deepEqual(binding.encodeTree(decoded), packet)
  const props = n => decoded.nodes.find(node => node.parser === n).properties
  assert.equal(props('brigadier:long').min, -9223372036854775808n)
  assert.equal(props('brigadier:long').max, 9223372036854775807n)
  assert.ok(Object.isFrozen(props('brigadier:float').flags))
  assert.equal(props('brigadier:string').mode, 'GREEDY_PHRASE')
  assert.equal(props('minecraft:time').min, 260)
  for (let flags = 0; flags < 4; flags++) {
    const wire = tree(argument(binding.getByName('minecraft:entity'), integer(flags)))
    const typed = binding.decodeTree(wire)
    assert.deepEqual(typed.nodes[1].properties, { single: !!(flags & 1), playersOnly: !!(flags & 2) })
    assert.deepEqual(binding.encodeTree(typed), wire)
  }
  assert.equal(props('minecraft:resource_key').registry, 'minecraft:block')
  for (const [parser, hex] of [['brigadier:float','04'], ['brigadier:double','017ff8000000000000'],['brigadier:integer','04'],
    ['brigadier:long','0300000000000000020000000000000001'], ['brigadier:string','8000'], ['brigadier:string','03'],
    ['minecraft:entity','04'], ['minecraft:score_holder','02'], ['minecraft:time','0000'], ['minecraft:resource','0161'],
    ['forge:enum','012f'], ['securitycraft:lowercased_enum','076578616d706c65']]) {
    assert.throws(() => binding.decodeTree(tree(argument(binding.getByName(parser), Buffer.from(hex,'hex')))), parser)
  }
})

test('invalid or ambiguous graph, truncated and trailing frames fail; redirect to root remains allowed', () => {
  const binding = PW2_SESSION_COMMANDS.install(snapshot())
  const ok = bytes(integer(2), r(0, [1]), r(9, [], integer(0), str('again')), integer(0))
  const good = binding.decodeTree(ok)
  assert.equal(good.nodes[1].redirect, 0)
  assert.deepEqual(binding.encodeTree(good), ok)
  for (const body of [
    bytes(integer(2), r(0, []), r(1, [], str('x')), integer(0)),
    bytes(integer(2), r(0, [1]), r(9, [], integer(1), str('x')), integer(0)),
    bytes(integer(3), r(0, [1]), r(1, [2], str('x')), r(1, [1], str('y')), integer(0)),
    tree(r(0, [])), ok.subarray(0, -1), bytes(ok, Buffer.from([0])), integer(16385)
  ]) assert.throws(() => binding.decodeTree(body))
})

test('same-boot 85-entry Forge binding reproduces every focused native command tree byte-for-byte', { skip: !fixtures }, () => {
  const binding = PW2_SESSION_COMMANDS.install(native())
  const files = fs.readdirSync(fixtures).filter(n => /^(?:command-singleton-[0-9]+|command-arguments-(?:puffish|vanillabackport)|remaining-command-[a-z-]+)\.bin$/.test(n))
  assert.ok(files.length >= 60)
  const referenced = new Set()
  for (const file of files) {
    const original = read(file)
    const parsed = binding.decodeTree(original)
    for (const n of parsed.nodes) {
      if (!n.parser) continue
      assert.equal(binding.getById(n.id), n.parser)
      referenced.add(n.parser)
    }
    assert.deepEqual(binding.encodeTree(parsed), original, file)
  }
  for (const key of ['puffish_skills:category', 'puffish_skills:skill', 'securitycraft:lowercased_enum',
    'quarryplus:config_argument', 'minecraft:nbt_tag', 'minecraft:hex_color','brigadier:integer']) assert.ok(referenced.has(key), key)
})

test('same-boot full stock unfiltered dispatcher round-trips natively and in bound JS tree', {
  skip: process.env.OMNI_PW2_FULL_COMMAND_TREE !== '1'
}, () => {
  assert.ok(fixtures)
  const binding = PW2_SESSION_COMMANDS.install(native())
  const original = read('stock-command-tree.bin')
  const rows = read('stock-command-tree.tsv').toString('ascii').trimEnd().split('\n')
  assert.equal(rows[0], 'bodyBytes\tnodes\trootChildren\tnativeReaderRemaining')
  const [length, count, rootChildren, remaining] = rows[1].split('\t').map(Number)
  const parsed = binding.decodeTree(original)
  assert.equal(original.length, length)
  assert.equal(remaining, 0)
  assert.equal(parsed.nodes.length, count)
  assert.equal(parsed.nodes[parsed.rootIndex].children.length, rootChildren)
  assert.ok(rootChildren >= 25)
  assert.deepEqual(binding.encodeTree(parsed), original)
})
