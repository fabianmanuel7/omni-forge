'use strict'

const assert = require('node:assert/strict')
const { readFileSync, readdirSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { Reader, integer, str, list } = require('../codecs')
const { readSnapshot } = require('../fml3')
const {
  CATEGORY, SKILL, EMPTY_ARGUMENT_NAMES, readPw2PuffishTemplate, writePw2PuffishTemplate, decodePw2AuditedCommandTree, reencodePw2AuditedCommandTree
} = require('./pw2-audited-command-tree')

const BRIGADIER_INT = 'brigadier:integer'
const EMPTY_ARGUMENT_CLASSES = Object.freeze({
  'backpacked:backpack': 'com.mrcrayfish.backpacked.common.command.arguments.BackpackArgument',
  'creativecore:string_array': 'team.creative.creativecore.common.util.argument.StringArrayArgumentType',
  'curios:slot_type': 'top.theillusivec4.curios.server.command.CurioArgumentType',
  'exposure:color_palette_location': 'io.github.mortuusars.exposure.commands.argument.ColorPaletteArgument',
  'exposure:exposure_look': 'io.github.mortuusars.exposure.commands.argument.ExposureLookArgument',
  'exposure:exposure_size': 'io.github.mortuusars.exposure.commands.argument.SizeMultiplierArgument',
  'exposure:shader_location': 'io.github.mortuusars.exposure.commands.argument.ShaderLocationArgument',
  'exposure:texture_location': 'io.github.mortuusars.exposure.commands.argument.TextureLocationArgument',
  'ftbteams:change_progress': 'dev.ftb.mods.ftbquests.command.ChangeProgressArgument',
  'ftbteams:quest_object': 'dev.ftb.mods.ftbquests.command.QuestObjectArgument',
  'guideme:guide_id': 'guideme.internal.command.GuideIdArgument',
  'guideme:page_anchor': 'guideme.internal.command.PageAnchorArgument',
  'inventorysorter:container_reslocation': 'cpw.mods.inventorysorter.InventorySorterCommand$ContainerResourceLocationArgument',
  'ponder:config_path': 'net.createmod.catnip.net.ConfigPathArgument',
  'securitycraft:single_game_profile': 'net.geforcemods.securitycraft.commands.SingleGameProfileArgument',
  'sereneseasons:season': 'sereneseasons.command.SeasonArgument',
  'sophisticatedbackpacks:backpack_item': 'net.p3pp3rf1y.sophisticatedbackpacks.command.BackpackItemArgumentType',
  'sophisticatedbackpacks:backpack_upgrade_item': 'net.p3pp3rf1y.sophisticatedbackpacks.command.BackpackUpgradeItemArgumentType',
  'sophisticatedbackpacks:backpack_uuid': 'net.p3pp3rf1y.sophisticatedbackpacks.command.BackpackUUIDArgumentType',
  'sophisticatedbackpacks:player_name': 'net.p3pp3rf1y.sophisticatedbackpacks.command.BackpackPlayerArgumentType',
  'sophisticatedbackpacks:template_name': 'net.p3pp3rf1y.sophisticatedbackpacks.command.BackpackTemplateArgumentType'
})
const FILTERS = ['all', 'with_experience', 'with_level']
const fixtures = process.env.OMNI_PW2_POST_LOGIN_FRAME_DIR
const ids = [[CATEGORY, 300], [SKILL, 301], [BRIGADIER_INT, 3]]
const snapshot = (entries = ids) => ({ entries: new Map(entries), aliases: new Map(), overrides: new Map(), blocked: [] })
const node = (flags, children, ...tail) => Buffer.concat([integer(flags), list(children, integer), ...tail])
const intBounds = Buffer.from('03ffffffe1000003e7', 'hex')

function tree ({ category = Buffer.from([2]), skill = str('category'), integerId = 3, rootIndex = 0 } = {}) {
  return Buffer.concat([
    integer(5),
    node(0, [1]),
    node(1, [2], str('omni_skills_probe')),
    node(2, [3], str('category'), integer(300), category),
    node(2, [4], str('skill'), integer(301), skill),
    node(2, [], str('after'), integer(integerId), intBounds),
    integer(rootIndex)
  ])
}

function verifyTree (body, registration, categoryArgumentName = 'category') {
  const result = decodePw2AuditedCommandTree(body, registration)
  assert.equal(result.rootIndex, 0)
  assert.deepEqual(result.nodes.map(n => n.children), [[1], [2], [3], [4], []])
  assert.deepEqual(result.nodes.slice(1).map(n => n.name), ['omni_skills_probe', 'category', 'skill', 'after'])
  assert.deepEqual(result.nodes.slice(2).map(n => [n.parser, n.properties]), [
    [CATEGORY, { filter: 'with_level' }],
    [SKILL, { categoryArgumentName }],
    [BRIGADIER_INT, { min: -31, max: 999 }]
  ])
  assert.deepEqual(result.nodes.slice(2).map(n => n.id), [CATEGORY, SKILL, BRIGADIER_INT].map(k => registration.entries.get(k)))
  assert.deepEqual(reencodePw2AuditedCommandTree(body, registration), body)
}

test('Puffish category and skill templates preserve the next bounded Brigadier integer node', () => {
  verifyTree(tree(), snapshot())
  verifyTree(tree({ skill: str('categoría_𓃰') }), snapshot(), 'categoría_𓃰')
  const shifted = snapshot([[CATEGORY, 301], [SKILL, 302], [BRIGADIER_INT, 3]])
  assert.throws(() => decodePw2AuditedCommandTree(tree(), shifted), /Unaudited/)
})

test('Puffish template readers enforce exact enum and FriendlyByteBuf UTF-8 bounds', () => {
  for (const [ordinal, filter] of FILTERS.entries()) {
    const buffer = Buffer.from([ordinal, 27])
    const r = new Reader(buffer)
    assert.deepEqual(readPw2PuffishTemplate(r, CATEGORY), { filter })
    assert.equal(r.byte(), 27)
    assert.deepEqual(writePw2PuffishTemplate(CATEGORY, { filter }), Buffer.from([ordinal]))
  }
  for (const bad of [Buffer.from([3]), Buffer.from([0x80, 0]), Buffer.from([0xff, 0x80])]) {
    assert.throws(() => readPw2PuffishTemplate(new Reader(bad), CATEGORY))
  }
  for (const categoryArgumentName of ['', 'category', '\uFEFFtype', '𓃰'.repeat(16383) + 'a', '字'.repeat(32767)]) {
    const wire = writePw2PuffishTemplate(SKILL, { categoryArgumentName })
    const r = new Reader(Buffer.concat([wire, Buffer.from([0x66])]))
    assert.deepEqual(readPw2PuffishTemplate(r, SKILL), { categoryArgumentName })
    assert.equal(r.byte(), 0x66)
  }
  for (const bad of [Buffer.from([2, 0xc0, 0x80]), Buffer.from([1, 0xc2]), integer(98302), str('a'.repeat(32768))]) {
    assert.throws(() => readPw2PuffishTemplate(new Reader(bad), SKILL))
  }
  assert.throws(() => writePw2PuffishTemplate(SKILL, { categoryArgumentName: '\uD800' }), /Invalid/)
  assert.throws(() => writePw2PuffishTemplate(CATEGORY, { filter: 'unknown' }), /Unknown/)
  assert.throws(() => readPw2PuffishTemplate(new Reader(Buffer.alloc(0)), 'puffish_skills:unknown'), /Unsupported/)
})

test('Puffish candidate rejects truncated trees, spare bytes, unknown parsers and malformed registry IDs', () => {
  const packet = tree()
  for (let n = 0; n < packet.length; n++) assert.throws(() => decodePw2AuditedCommandTree(packet.subarray(0, n), snapshot()))
  assert.throws(() => decodePw2AuditedCommandTree(Buffer.concat([packet, Buffer.from([0])]), snapshot()), /trailing/)
  assert.throws(() => decodePw2AuditedCommandTree(tree({ integerId: 65 }), snapshot()), /Unaudited/)
  assert.throws(() => decodePw2AuditedCommandTree(tree({ rootIndex: 3 }), snapshot()), /root/)
  assert.throws(() => decodePw2AuditedCommandTree(tree({ rootIndex: 5 }), snapshot()), /VarInt/)
  const duplicate = snapshot([...ids, ['minecraft:hex_color', 300]])
  assert.throws(() => decodePw2AuditedCommandTree(packet, duplicate), /duplicate/)
  const aliases = snapshot()
  aliases.aliases.set(CATEGORY, 'puffish_skills:old')
  assert.throws(() => decodePw2AuditedCommandTree(packet, aliases), /Unexpected/)
  const unfamiliar = snapshot([...ids, ['mypack:another_argument', 500]])
  // Presence in the native registry is not a schema, but cannot stop replay
  // of a captured tree that never references that type.
  verifyTree(packet, unfamiliar)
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

test('original PW2 Puffish writers and Brigadier native tree round-trip with same-boot IDs', { skip: !fixtures }, () => {
  // Flags and command-node shapes in this test come from the original
  // ClientboundCommandsPacket writer, not a reconstructed packet fixture.
  const native = readFileSync(join(fixtures, 'command-arguments-puffish.bin'))
  assert.ok(native.length > 0 && native.length <= 512)
  const nativeSnapshot = actualSnapshot(fixtures)
  verifyTree(native, nativeSnapshot)
  const tsv = readFileSync(join(fixtures, 'command-arguments-puffish.tsv'), 'ascii')
  assert.ok(tsv.length < 4096)
  const [header, ...rows] = tsv.trimEnd().split('\n')
  assert.equal(header, 'name\tid\tcase\thex')
  assert.equal(rows.length, 5)
  const seen = new Set()
  for (const row of rows) {
    const [name, id, sampleCase, hex] = row.split('\t')
    assert.match(hex, /^(?:[0-9a-f]{2})+$/)
    assert.equal(Number(id), nativeSnapshot.entries.get(name))
    const data = Buffer.from(hex, 'hex')
    if (name === CATEGORY) {
      const reader = new Reader(data)
      const props = readPw2PuffishTemplate(reader, name)
      reader.finish()
      assert.ok(FILTERS.includes(props.filter) && !seen.has(props.filter))
      seen.add(props.filter)
      assert.deepEqual(writePw2PuffishTemplate(name, props), data)
    } else if (name === SKILL) {
      const reader = new Reader(data)
      const argument = readPw2PuffishTemplate(reader, name)
      reader.finish()
      assert.equal(argument.categoryArgumentName, 'category')
      assert.equal(sampleCase, 'category')
      assert.deepEqual(writePw2PuffishTemplate(name, argument), data)
    } else {
      assert.equal(name, BRIGADIER_INT)
      assert.equal(sampleCase, 'bounded')
      assert.deepEqual(data, intBounds)
    }
  }
  assert.deepEqual(seen, new Set(FILTERS))
})


function verifySingletonTree (body, stock, parser) {
  const { rootIndex, nodes } = decodePw2AuditedCommandTree(body, stock)
  assert.equal(rootIndex, 0)
  assert.deepEqual(nodes.map(n => n.children), [[1], [2], [3], []])
  assert.deepEqual(nodes.slice(1).map(n => n.name), ['omni_singleton_probe', 'value', 'after'])
  assert.equal(nodes[2].parser, parser)
  assert.equal(nodes[2].id, stock.entries.get(parser))
  assert.equal(nodes[2].properties, undefined)
  assert.equal(nodes[3].parser, BRIGADIER_INT)
  assert.deepEqual(nodes[3].properties, { min: -31, max: 999 })
  assert.deepEqual(reencodePw2AuditedCommandTree(body, stock), body)
}

test('only individually named argument templates have audited zero payload', () => {
  const wire = Buffer.concat([
    integer(4), node(0, [1]), node(1, [2], str('omni_singleton_probe')),
    node(2, [3], str('value'), integer(123)), node(2, [], str('after'), integer(3), intBounds), integer(0)
  ])
  for (const name of EMPTY_ARGUMENT_NAMES) {
    verifySingletonTree(wire, snapshot([[name, 123], [BRIGADIER_INT, 3]]), name)
  }
  assert.throws(() => verifySingletonTree(wire, snapshot([
    ['sophisticatedbackpacks:unverified', 123], [BRIGADIER_INT, 3]
  ]), 'sophisticatedbackpacks:unverified'), /Unaudited/)
})

test('exact native singleton trees retain the following Brigadier bounds', { skip: !fixtures }, () => {
  const stock = actualSnapshot(fixtures)
  const catalog = readFileSync(join(fixtures, 'command-argument-catalog.tsv'), 'ascii')
  assert.ok(catalog.length <= 32768)
  const [header, ...rows] = catalog.trimEnd().split('\n')
  assert.equal(header, 'name\tid\tserializerClass\targumentClasses\tevidence\tfile')
  assert.equal(rows.length, 85)
  const byName = new Map(rows.map(row => {
    const [name, id, type, classes, evidence, file] = row.split('\t')
    return [name, { id: Number(id), type, classes, evidence, file }]
  }))
  assert.equal(byName.size, 85)
  for (const name of EMPTY_ARGUMENT_NAMES) {
    const row = byName.get(name)
    assert.ok(row, name)
    assert.equal(row.id, stock.entries.get(name), name)
    assert.equal(row.type, 'net.minecraft.commands.synchronization.SingletonArgumentInfo', name)
    assert.equal(row.classes, EMPTY_ARGUMENT_CLASSES[name], name)
    assert.equal(row.evidence, 'singleton-native-tree')
    assert.equal(row.file, 'command-singleton-' + row.id + '.bin', name)
    const frame = readFileSync(join(fixtures, row.file))
    assert.ok(frame.length > 0 && frame.length <= 512)
    verifySingletonTree(frame, stock, name)
  }
})
