'use strict'

const assert = require('node:assert/strict')
const { readdirSync, readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { test } = require('node:test')
const { Reader, integer } = require('../codecs')
const { readSnapshot } = require('../fml3')
const {
  VILLAGER_PROFESSION, VILLAGER_TYPE, createPw2VillagerRegistryEvidence, projectPw2VillagerData,
  makePw2VillagerProfessionInstaller, installPw2LiveVillagerProfessions, decodePw2VillagerData, encodePw2VillagerData
} = require('./pw2-villager-data')

const typeNames = ['desert', 'jungle', 'plains', 'savanna', 'snow', 'swamp', 'taiga']
  .map(name => 'minecraft:' + name)
const professionNames = [
  'none', 'armorer', 'butcher', 'cartographer', 'cleric', 'farmer', 'fisherman', 'fletcher',
  'leatherworker', 'librarian', 'mason', 'nitwit', 'shepherd', 'toolsmith', 'weaponsmith'
].map(name => 'minecraft:' + name).concat('ae2:fluix_researcher', 'betterarcheology:archeologist', 'wan_ancient_beasts:paleontologist')
const types = new Map(typeNames.map((name, i) => [name, 67 + i * 160]))
const professions = new Map(professionNames.map((name, i) => [name, 11 + i * 93]))
const tsv = entries => Buffer.from('name\tid\n' + [...entries].map(row => row.join('\t') + '\n').join(''), 'ascii')
const snapshot = () => ({ entries: new Map(professions), aliases: new Map(), overrides: new Map(), blocked: [] })
const body = (...values) => Buffer.concat(values.map(integer))
const evidence = () => createPw2VillagerRegistryEvidence(tsv(types), tsv(professions))

test('PW2 villager view binds to entire exact session ID tables instead of hard-coded IDs', () => {
  const input = snapshot()
  const typeBytes = tsv(types)
  const profBytes = tsv(professions)
  const install = makePw2VillagerProfessionInstaller(typeBytes, profBytes)
  const view = install(input)
  assert.equal(view.registry, VILLAGER_PROFESSION)
  assert.equal(view.typeRegistry, VILLAGER_TYPE)
  assert.equal(view.count, 18)
  assert.equal(view.typeCount, 7)
  const type = { name: 'minecraft:swamp', id: types.get('minecraft:swamp') }
  const profession = { name: 'betterarcheology:archeologist', id: professions.get('betterarcheology:archeologist') }
  const packet = body(type.id, profession.id, 5)
  typeBytes.fill(0)
  profBytes.fill(0)
  input.entries.set(profession.name, profession.id + 42)
  const decoded = decodePw2VillagerData(packet, view)
  assert.deepEqual(decoded, { type, profession, level: 5 })
  assert.deepEqual(view.getProfessionByName(profession.name), profession)
  assert.deepEqual(view.getTypeByName(type.name), type)
  assert.ok(Object.isFrozen(view) && Object.isFrozen(decoded) && Object.isFrozen(decoded.type) && Object.isFrozen(decoded.profession))
  assert.deepEqual(encodePw2VillagerData(decoded, view), packet)
  assert.throws(() => install(input), /disagree/)
  const remapped = new Map(professions)
  remapped.set(profession.name, profession.id + 42)
  const anotherView = makePw2VillagerProfessionInstaller(tsv(types), tsv(remapped))(input)
  assert.equal(decodePw2VillagerData(body(type.id, profession.id + 42, 5), anotherView).profession.id, profession.id + 42)
  assert.throws(() => decodePw2VillagerData(packet, anotherView), /Unknown/)
  assert.throws(() => encodePw2VillagerData(decoded, anotherView), /Unbound/)
})

test('PW2 native table evidence rejects malformed rows, duplicate IDs and unsupported remaps', () => {
  const typeBytes = tsv(types)
  const profBytes = tsv(professions)
  const mutate = (source, find, replace) => Buffer.from(source.toString('ascii').replace(find, replace), 'ascii')
  for (const bytes of [
    Buffer.alloc(16385), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), typeBytes]),
    typeBytes.subarray(0, -1), mutate(typeBytes, 'name\tid', 'id\tname'),
    mutate(typeBytes, 'minecraft:taiga', 'lab:taiga'), mutate(typeBytes, 'minecraft:jungle', 'minecraft:desert'),
    mutate(typeBytes, '\t227', '\t67'), mutate(typeBytes, '\t227', '\t0227'),
    mutate(typeBytes, '\t227', '\t2147483648'), mutate(typeBytes, '\t227', '\t227\t'),
    mutate(typeBytes, '\t227', ' \t227')
  ]) assert.throws(() => createPw2VillagerRegistryEvidence(bytes, profBytes), /PW2 native villager/)
  assert.throws(() => createPw2VillagerRegistryEvidence(typeBytes,
    mutate(profBytes, 'betterarcheology:archeologist', 'otherpack:archeologist')), /Missing stock/)
  const validEvidence = evidence()
  assert.throws(() => projectPw2VillagerData(snapshot(), {}), /same-boot/)
  for (const key of ['aliases', 'overrides', 'blocked']) {
    const bad = snapshot()
    if (key === 'blocked') bad[key].push(1)
    else bad[key].set('lab:from', 'lab:to')
    assert.throws(() => projectPw2VillagerData(bad, validEvidence), /remapping/)
  }
  const drift = snapshot()
  drift.entries.delete('betterarcheology:archeologist')
  drift.entries.set('lab:other', professions.get('betterarcheology:archeologist'))
  assert.throws(() => projectPw2VillagerData(drift, validEvidence), /disagree/)
  drift.entries.delete('lab:other')
  assert.throws(() => projectPw2VillagerData(drift, validEvidence), /snapshot/)
})

test('PW2 VillagerData rejects unbound objects, invalid level, bad VarInts, unknown IDs and partial/trailing bodies', () => {
  const view = projectPw2VillagerData(snapshot(), evidence())
  const first = types.get('minecraft:plains')
  const second = professions.get('wan_ancient_beasts:paleontologist')
  const original = body(first, second, 4)
  assert.throws(() => decodePw2VillagerData(original, { ...view }), /bound/)
  for (let end = 0; end < original.length; end++) {
    assert.throws(() => decodePw2VillagerData(original.subarray(0, end), view), /end of packet/)
  }
  assert.throws(() => decodePw2VillagerData(Buffer.concat([original, Buffer.of(0)]), view), /trailing/)
  assert.throws(() => decodePw2VillagerData(body(first, second, 0), view), /level/)
  assert.throws(() => decodePw2VillagerData(body(999999, second, 4), view), /Unknown/)
  assert.throws(() => decodePw2VillagerData(body(first, 999999, 4), view), /Unknown/)
  assert.throws(() => decodePw2VillagerData(Buffer.concat([body(first, second), Buffer.of(0x84, 0)]), view), /VarInt/)
  assert.throws(() => decodePw2VillagerData(Buffer.concat([body(first, second), Buffer.of(0xff, 0xff, 0xff, 0xff, 0x0f)]), view), /VarInt/)
  assert.throws(() => decodePw2VillagerData(Buffer.alloc(16), view), /body size/)
})

test('live profession view uses exact stock names and only connection-local IDs', () => {
  const input = snapshot()
  const known = 'ae2:fluix_researcher'
  const moved = professions.get(known) + 73
  const first = installPw2LiveVillagerProfessions(input)
  input.entries.set(known, moved)
  const second = installPw2LiveVillagerProfessions(input)
  assert.equal(first.count, 18)
  assert.equal(first.registry, VILLAGER_PROFESSION)
  assert.deepEqual(first.getProfessionByName(known), { name: known, id: professions.get(known) })
  assert.deepEqual(second.getProfessionById(moved), { name: known, id: moved })
  assert.equal(first.getProfessionById(moved), undefined)
  assert.equal(second.getProfessionById(professions.get(known)), undefined)
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.getProfessionByName(known)))
  assert.equal(first.getTypeById, undefined)
  assert.throws(() => decodePw2VillagerData(body(0, moved, 1), second), /bound/)
  for (const change of [
    x => x.entries.delete(known),
    x => { x.entries.delete(known); x.entries.set('unknown:machine', moved) },
    x => x.entries.set(known, professions.get('minecraft:none')),
    x => x.entries.set(known, 1 + 0x7fffffff),
    x => x.entries.set(known, '74'),
    x => x.entries.set(known, -1),
    x => x.aliases.set(known, 'minecraft:none'),
    x => x.overrides.set(known, 'none'),
    x => x.blocked.push(moved)
  ]) {
    const altered = snapshot()
    change(altered)
    assert.throws(() => installPw2LiveVillagerProfessions(altered), /PW2 villager profession/)
  }
})

const fixtureDir = process.env.OMNI_PW2_VILLAGER_DIR
function fixture (name, limit) {
  const path = join(fixtureDir, name)
  const stat = statSync(path)
  assert.ok(stat.isFile() && stat.size > 0 && stat.size <= limit, name)
  const bytes = readFileSync(path)
  assert.equal(bytes.length, stat.size)
  return bytes
}

test('all original native stock VillagerData values bind through same-boot Forge and BuiltInRegistries tables',
  { skip: !fixtureDir }, () => {
    const forgeFiles = readdirSync(fixtureDir).filter(name => /^forge-registry-[1-9][0-9]*\.bin$/.test(name))
    assert.equal(forgeFiles.length, 28)
    const professions = []
    for (const file of forgeFiles) {
      const reader = new Reader(fixture(file, 1024 * 1024))
      assert.equal(reader.count(255), 3)
      if (reader.resource() !== VILLAGER_PROFESSION) continue
      assert.equal(reader.bool(), true)
      professions.push(readSnapshot(reader))
    }
    assert.equal(professions.length, 1)
    const view = projectPw2VillagerData(professions[0], createPw2VillagerRegistryEvidence(
      fixture('villager-types.tsv', 16384), fixture('villager-professions.tsv', 16384)
    ))
    const [header, ...manifest] = fixture('villager-data.tsv', 16384).toString('ascii').trimEnd().split('\n')
    assert.equal(header, 'case\tfile\ttype\ttypeId\tprofession\tprofessionId\tlevel')
    assert.equal(manifest.length, 18)
    const seenProfessions = new Set()
    const seenTypes = new Set()
    const seenLevels = new Set()
    for (const line of manifest) {
      const fields = line.split('\t')
      assert.equal(fields.length, 7)
      const [label, file, typeName, typeID, professionName, professionID, level] = fields
      assert.equal(label, 'profession-' + professionID)
      for (const decimal of [typeID, professionID, level]) assert.match(decimal, /^(0|[1-9][0-9]{0,9})$/)
      assert.equal(file, 'villager-data-' + professionID + '.bin')
      assert.ok(!seenProfessions.has(professionName))
      const original = fixture(file, 15)
      const wanted = { type: { name: typeName, id: Number(typeID) },
        profession: { name: professionName, id: Number(professionID) }, level: Number(level) }
      assert.equal(professions[0].entries.get(professionName), wanted.profession.id)
      assert.deepEqual(view.getTypeByName(typeName), wanted.type)
      const decoded = decodePw2VillagerData(original, view)
      assert.deepEqual(decoded, wanted)
      assert.deepEqual(encodePw2VillagerData(decoded, view), original)
      for (let end = 0; end < original.length; end++) assert.throws(() => decodePw2VillagerData(original.subarray(0, end), view))
      assert.throws(() => decodePw2VillagerData(Buffer.concat([original, Buffer.of(0)]), view), /trailing/)
      seenProfessions.add(professionName)
      seenTypes.add(typeName)
      seenLevels.add(Number(level))
    }
    assert.deepEqual(seenProfessions, new Set(professions[0].entries.keys()))
    assert.ok([...seenProfessions].some(name => !name.startsWith('minecraft:')))
    assert.ok(seenTypes.size >= 2)
    assert.deepEqual([...seenLevels].sort((a, b) => a - b), [1, 2, 3, 4, 5])
  })
