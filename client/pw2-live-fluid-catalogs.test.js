'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createHash } = require('node:crypto')
const { EventEmitter } = require('node:events')
const { installPw2LiveFluidCatalog: install } = require('./pw2-live-fluid-catalogs')
const { attachFml3, readSnapshot } = require('./fml3')
const { buildPolicy } = require('./policy')
const { Reader, integer, str, list, wrap } = require('./codecs')
const pins = require('../evidence/fixtures/pw2-fluid-catalog-pins.json')
const digest = data => createHash('sha256').update(data).digest('hex')
const { rows } = require('../evidence/pw2-registry-tail-native-recheck.json')
const independently = require('../evidence/pw2-registry-recheck.json')
const { datapackRegistries } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const ordered = ['minecraft:command_argument_type', 'aether:moa_type', 'minecraft:villager_profession',
  'minecraft:item', 'minecraft:potion', 'lrtactical:melee_type', 'minecraft:block_entity_type', 'forge:display_contexts',
  'backpacked:augment_types', 'minecraft:stat_type', 'twilightforest:enforcement', 'minecraft:menu', 'ae2:keytypes',
  ...Object.keys(pins)]
const catalog = 'minecraft:fluid'
const names = readFileSync(join(__dirname, '../evidence/fixtures/pw2-live-fluid-sample-names.txt'), 'ascii').trimEnd().split('\n')
const snapshot = (pairs) => ({ entries: new Map(pairs), aliases: new Map(), overrides: new Map(), blocked: [] })
const originals = names.map((key, i) => [key, i])

test('all eight identity pins are exact contiguous empty-remap native inventories, not generic handlers', () => {
  assert.equal(Object.keys(pins).length, 8)
  for (const [i, registry] of Object.keys(pins).entries()) {
    const r = rows[i]
    assert.equal(r.registry, registry)
    assert.equal(r.ordinal, 14 + i)
    assert.deepEqual(pins[registry], { ordinal: r.ordinal, count: r.count, namesSha256: r.namesSha256 })
    assert.equal(independently.registries[registry], r.count)
    assert.equal(independently.registrySha256[registry], r.canonicalRowsSha256)
    assert.deepEqual([r.matchesEarlierNativeRows, r.aliases, r.overrides, r.blocked], [true, [], [], []])
  }
  for (const outside of ['minecraft:block', 'forge:entity_data_serializers', 'constructor', '__proto__']) {
    assert.throws(() => install(outside, snapshot([])), /Unknown/)
  }
})

test('minecraft:fluid keeps sparse current IDs isolated between sessions, not historical IDs', () => {
  const other = install(catalog, snapshot(originals))
  const changed = originals.map(([key, i]) => [key, 0x7fffffff - 31 * i]).reverse()
  const mutable = snapshot(changed)
  const view = install(catalog, mutable)
  mutable.entries.clear()
  assert.equal(view.registry, catalog)
  assert.equal(view.count, 52)
  assert.ok(Object.isFrozen(view))
  for (const [name, id] of changed) {
    assert.deepEqual(view.getByName(name), { name, id })
    assert.deepEqual(view.getById(id), { name, id })
    assert.ok(Object.isFrozen(view.getById(id)))
    assert.equal(other.getById(id), undefined)
    assert.notEqual(other.getByName(name).id, id)
  }
  assert.equal(view.getById('0'), undefined)
  assert.equal(view.getById(0), undefined)
  assert.equal(view.getByName('minecraft:unknown'), undefined)
})

test('missing tables, remaps, changed names and invalid or duplicate IDs fail closed', () => {
  const valid = snapshot(originals)
  for (const wrong of [null, snapshot(originals.slice(1)), { ...valid, aliases: new Map([['a:b', 'a:c']]) },
    { ...valid, overrides: new Map([['a:b', 'a']]) }, { ...valid, blocked: [4] }]) {
    assert.throws(() => install(catalog, wrong), /snapshot or remappings/)
  }
  for (const wrong of ['arbitrary:key', 'bad:trailing\n', 'BAD:key']) {
    assert.throws(() => install(catalog, snapshot([[wrong, 0], ...originals.slice(1)])), /name set|resource name/)
  }
  for (const id of [-1, 1, 0.5, '0', 0x80000000, NaN]) {
    assert.throws(() => install(catalog, snapshot([[names[0], id], ...originals.slice(1)])), /numeric ID/)
  }
})

const previous = {
  localDatapackBatch: require('./addons/pw2-datapack-batch').PW2_DATAPACK_BATCH,
  liveSessionCommands: require('./addons/pw2-session-commands').PW2_SESSION_COMMANDS,
  liveMoaInstaller: require('./addons/pw2-moa-types').installPw2LiveMoaTypes,
  liveVillagerProfessionInstaller: require('./addons/pw2-villager-data').installPw2LiveVillagerProfessions,
  liveItemInstaller: require('./addons/pw2-item-inventory').installPw2LiveItems,
  livePotionInstaller: require('./addons/pw2-potion-data').installPw2LivePotions,
  liveMeleeTypeInstaller: require('./addons/pw2-lrt-melee').installPw2LiveMeleeType,
  liveBlockEntityInstaller: require('./pw2-live-block-entities').installPw2LiveBlockEntities,
  liveSmallRegistries: true, liveMenus: true, liveFluidCatalogs: true
}
function fixture (extra = {}) {
  const replies = []; const failures = []
  const client = Object.assign(new EventEmitter(), { version: '1.20.1', omniLoopbackDiagnostic: true, setSocket () {},
    write (event, value) { assert.equal(event, 'login_plugin_response'); replies.push(value) } })
  const session = attachFml3(client, { policy: buildPolicy(), inventory: { channels: new Map() },
    report () {}, onFailure: err => failures.push(err), ...previous, ...extra })
  const emit = (messageId, payload) => client.emit('login_plugin_request',
    { messageId, channel: 'fml:loginwrapper', data: wrap('fml:handshake', payload) })
  const declare = keys => emit(0, Buffer.concat([integer(1), integer(0), integer(0), list(keys, str), list(datapackRegistries, str)]))
  return { client, session, failures, replies, declare, emit }
}
test('live catalog identities require exact prior opt-ins, declared names, registry order, no competing installers', () => {
  for (const variant of [{ liveMenus: undefined }, { liveFluidCatalogs: false }, { localFluidRegistryEvidence: {} },
    { localParticleTypeRegistryEvidence: {} }, { localFluidTypeRegistryReplay: {} },
    { policy: buildPolicy({ registries: { [catalog]: 'custom' } }, { registries: { [catalog]: { version: 'custom', install () {} } } }) }]) {
    assert.throws(() => fixture(variant), /exclusive stock loopback PW2 fluid and catalog/)
  }
  const unopened = fixture()
  unopened.declare([...ordered, 'minecraft:block'])
  unopened.emit(1, Buffer.concat([integer(3), str('minecraft:block'), integer(0)]))
  assert.equal(unopened.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(unopened.replies.length, 1)
  for (const name of Object.keys(pins)) {
    const missing = fixture()
    missing.declare(ordered.filter(key => key !== name))
    assert.match(missing.failures[0].message, new RegExp('does not advertise ' + name))
    assert.equal(missing.replies.length, 0)
    const early = fixture()
    early.declare(ordered)
    assert.deepEqual(early.failures, [])
    early.emit(1, Buffer.concat([integer(3), str(name), integer(1), Buffer.alloc(4)]))
    assert.equal(early.failures[0].code, 'INVALID_FML_SEQUENCE')
    assert.equal(early.replies.length, 1)
    assert.equal(early.session.getLiveCatalogRegistry(name), undefined)
  }
})

const level = process.env.OMNI_PW2_SMALL_REGISTRY_LEVEL_DAT
test('five persisted stock registries independently recover exact names and active IDs', { skip: !level }, async () => {
  const { parse, simplify } = require('prismarine-nbt')
  const { statSync } = require('node:fs')
  const st = statSync(level)
  assert.ok(st.isFile() && st.size > 0 && st.size <= 2 * 1024 * 1024)
  const { Registries } = simplify((await parse(readFileSync(level))).parsed).fml
  for (const key of ['minecraft:fluid', 'aether:advancement_sound_override', 'minecraft:sound_event',
    'twilightforest:tiny_bird_variant', 'minecraft:painting_variant']) {
    const { ids, aliases, overrides, blocked } = Registries[key]
    assert.deepEqual([aliases, overrides, blocked], [[], [], []])
    const view = install(key, snapshot(ids.map(({ K, V }) => [K, V])))
    assert.equal(view.count, pins[key].count)
    for (const { K, V } of ids) assert.deepEqual(view.getByName(K), { name: K, id: V })
  }
})

const dir = process.env.OMNI_PW2_LIVE_MENU_DIR
test('same-boot registry frames #1–21 publish only current IDs; #22 remains unsupported', { skip: !dir }, () => {
  const f = fixture()
  f.declare([...ordered, 'minecraft:block'])
  for (const [i, name] of ordered.entries()) {
    const frame = readFileSync(join(dir, 'forge-registry-' + (i + 1) + '.bin'))
    f.emit(i + 1, frame)
    assert.deepEqual(f.failures, [], name)
    assert.equal(f.replies.length, i + 2)
    if (!pins[name]) continue
    const r = new Reader(frame)
    assert.deepEqual([r.count(), r.resource(), r.bool()], [3, name, true])
    const actual = readSnapshot(r)
    assert.equal(digest([...actual.entries.keys()].sort().join('\n') + '\n'), pins[name].namesSha256)
    const view = f.session.getLiveCatalogRegistry(name)
    assert.equal(view.count, pins[name].count)
    for (const [key, id] of actual.entries) assert.deepEqual(view.getById(id), { name: key, id })
    assert.equal(f.session.getLiveSmallRegistry(name), undefined)
  }
  f.emit(22, readFileSync(join(dir, 'forge-registry-22.bin')))
  assert.equal(f.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(f.replies.length, 22)
  assert.equal(f.session.getLiveCatalogRegistry('minecraft:block'), undefined)
})

const { installPw2LiveTailCatalog: installTail } = require('./pw2-live-fluid-catalogs')
const tailPins = require('../evidence/fixtures/pw2-tail-catalog-pins.json')
const allOrdered = [...ordered, ...Object.keys(tailPins)]
const block = 'minecraft:block'
const oldBasket = 'farmersdelight:basket'
const bambooBasket = 'farmersdelight:bamboo_basket'
const tailFixture = (overrides = {}) => fixture({ liveTailCatalogs: true, ...overrides })

test('seven disjoint tail identity pins match stock replay and independent evidence', () => {
  assert.equal(allOrdered.length, 28)
  for (const [idx, key] of Object.keys(tailPins).entries()) {
    const row = rows[idx + 8]
    assert.equal(row.registry, key)
    assert.equal(row.ordinal, 22 + idx)
    assert.deepEqual(tailPins[key], { ordinal: row.ordinal, count: row.count, namesSha256: row.namesSha256 })
    assert.equal(independently.registries[key], row.count)
    assert.deepEqual([row.overrides, row.blocked], [[], []])
    if (key === block) {
      assert.equal(row.matchesIndependentStockBlockAtlasNames, true)
      assert.deepEqual(row.aliases, [[oldBasket, bambooBasket]])
    } else {
      assert.equal(independently.registrySha256[key], row.canonicalRowsSha256)
      assert.deepEqual(row.aliases, [])
    }
  }
  for (const key of [catalog, '__proto__', 'constructor', 'other:registry']) {
    assert.throws(() => installTail(key, snapshot([])), /Unknown/)
  }
})

test('pinned independent atlas identifies every block, but only this session supplies IDs and its one alias', () => {
  const atlas = require('./addons/pw2-block-name-atlas').loadPw2BlockNameAtlas()
  const blockNames = [...atlas.values()].map(row => row.name)
  assert.equal(blockNames.length, 14696)
  assert.equal(digest(blockNames.slice().sort().join('\n') + '\n'), tailPins[block].namesSha256)
  function blockSnapshot (offset) {
    const s = snapshot(blockNames.map((key, i) => [key, key === 'minecraft:air' ? 0 : offset - 2 * i]))
    s.aliases.set(oldBasket, bambooBasket)
    return s
  }
  const live = blockSnapshot(100000)
  const another = blockSnapshot(2100000000)
  const one = installTail(block, live)
  const two = installTail(block, another)
  for (const [key, id] of live.entries) {
    assert.deepEqual(one.getById(id), { id, name: key })
    assert.equal(two.getByName(key).id, another.entries.get(key))
  }
  const basketId = live.entries.get(bambooBasket)
  assert.deepEqual(one.getByName(oldBasket), undefined)
  assert.deepEqual(one.resolveName(oldBasket), { name: bambooBasket, id: basketId })
  assert.deepEqual(one.getById(basketId), one.getByName(bambooBasket))
  assert.deepEqual(Object.keys(one).sort(), ['alias', 'count', 'getById', 'getByName', 'registry', 'resolveName'])
  for (const bad of [new Map(), new Map([[oldBasket, 'minecraft:air']]), new Map([[bambooBasket, oldBasket]]),
    new Map([...live.aliases, ['other:key', bambooBasket]])]) {
    assert.throws(() => installTail(block, { ...live, aliases: bad }), /alias/)
  }
  for (const bad of [{ ...live, blocked: [7] }, { ...live, overrides: new Map([[bambooBasket, 'x']]) },
    { ...live, entries: new Map([...live.entries].slice(1)) }]) {
    assert.throws(() => installTail(block, bad))
  }
  const spoof = new Map(live.entries)
  spoof.set('other:key', spoof.get('minecraft:stone')); spoof.delete('minecraft:stone')
  assert.throws(() => installTail(block, { ...live, entries: spoof }), /name set/)
  live.entries.clear(); live.aliases.clear()
  assert.deepEqual(one.resolveName(oldBasket), { name: bambooBasket, id: basketId })
})

test('all 28 declarations, predecessor opt-ins, original order and no competing tail installer required', () => {
  for (const overrides of [{ liveFluidCatalogs: undefined }, { liveTailCatalogs: false }, { localBlockCatalogRegistryEvidence: {} },
    { localEntityTypeRegistryEvidence: {} }, { localThrowableTypeRegistryEvidence: {} },
    { policy: buildPolicy({ registries: { [block]: 'custom' } }, { registries: { [block]: { version: 'custom', install () {} } } }) }]) {
    assert.throws(() => tailFixture(overrides), /exclusive stock loopback PW2 tail/)
  }
  for (const key of Object.keys(tailPins)) {
    const missing = tailFixture()
    missing.declare(allOrdered.filter(k => k !== key))
    assert.equal(missing.failures[0].code, 'UNSUPPORTED_REGISTRY')
    assert.equal(missing.replies.length, 0)
    const early = tailFixture()
    early.declare(allOrdered)
    early.emit(1, Buffer.concat([integer(3), str(key), integer(0)]))
    assert.equal(early.failures[0].code, 'INVALID_FML_SEQUENCE')
    assert.equal(early.replies.length, 1)
    assert.equal(early.session.getLiveCatalogRegistry(key), undefined)
  }
  const prematureConfig = tailFixture()
  prematureConfig.declare(allOrdered)
  prematureConfig.emit(4, Buffer.concat([integer(4), str('forge-server.toml'), integer(0)]))
  assert.equal(prematureConfig.failures[0].code, 'INVALID_FML_SEQUENCE')
  assert.equal(prematureConfig.replies.length, 1)
  const extra = tailFixture()
  extra.declare([...allOrdered, 'other:ghost'])
  assert.equal(extra.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(extra.replies.length, 0)
})

test('six persisted registry tables independently resolve every same-world ID, including the basket alias', { skip: !level }, async () => {
  const { parse, simplify } = require('prismarine-nbt')
  const fs = require('node:fs')
  const st = fs.statSync(level)
  assert.ok(st.isFile() && st.size > 0 && st.size <= 2 * 1024 * 1024)
  const { Registries } = simplify((await parse(fs.readFileSync(level))).parsed).fml
  // forge:entity_data_serializers is network-only and must not be fabricated here.
  assert.equal(Registries['forge:entity_data_serializers'], undefined)
  const table = pairs => new Map(pairs.map(({ K, V }) => [K, V]))
  for (const key of Object.keys(tailPins).filter(k => k !== 'forge:entity_data_serializers')) {
    const { ids, aliases, overrides, blocked } = Registries[key]
    const view = installTail(key, { entries: table(ids), aliases: table(aliases), overrides: table(overrides), blocked })
    assert.equal(view.count, tailPins[key].count)
    for (const { K, V } of ids) {
      assert.equal(view.getByName(K)?.id, V)
      assert.equal(view.getById(V)?.name, K)
    }
    if (key === block) assert.equal(view.resolveName(oldBasket)?.id, table(ids).get(bambooBasket))
  }
})

const tailDir = process.env.OMNI_PW2_LIVE_TAIL_DIR
test('28 original same-boot queue frames: exact lookups and ACK only after installation; missing or damaged frame gets no ACK', { skip: !tailDir }, () => {
  const frames = allOrdered.map((_, i) => readFileSync(join(tailDir, 'forge-registry-' + (i + 1) + '.bin')))
  const f = tailFixture()
  f.declare(allOrdered)
  for (const [index, name] of allOrdered.entries()) {
    f.emit(index + 4, frames[index])
    assert.deepEqual(f.failures, [], name)
    assert.equal(f.replies.length, index + 2)
    if (index < 21) continue
    const r = new Reader(frames[index])
    assert.deepEqual([r.count(), r.resource(), r.bool()], [3, name, true])
    const original = readSnapshot(r)
    const view = f.session.getLiveCatalogRegistry(name)
    assert.equal(view.count, original.entries.size)
    assert.equal(f.session.getLiveSmallRegistry(name), undefined)
    for (const [key, id] of original.entries) {
      assert.equal(view.getById(id)?.name, key)
      assert.equal(view.getByName(key)?.id, id)
    }
    if (name === block) assert.equal(view.resolveName(oldBasket).id, original.entries.get(bambooBasket))
  }
  for (const [idx, bad] of [[21, frames[21].subarray(0, -1)],
    [22, Buffer.concat([integer(3), str(allOrdered[22]), integer(0)])], [27, frames[26]]]) {
    const before = tailFixture()
    before.declare(allOrdered)
    frames.slice(0, idx).forEach((frame, i) => before.emit(i + 4, frame))
    assert.deepEqual(before.failures, [])
    before.emit(idx + 4, bad)
    assert.equal(before.failures.length, 1)
    assert.equal(before.replies.length, idx + 1)
    assert.equal(before.session.getLiveCatalogRegistry(allOrdered[idx]), undefined)
  }
})

test('only canonical exact PW2 config parsers can be attached to the tail login phase', () => {
  const { normalize } = require('./session')
  const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
  assert.throws(() => normalize({ pw2LiveSmallServerConfigs: true }), { code: 'INVALID_PW2_SERVER_CONFIG_MODE' })
  const { profile, handlers } = createPw2CandidateProfile({ liveSmallServerConfigs: true })
  const name = 'xptome-server.toml'
  const fake = { ...handlers, configurationFiles: { ...handlers.configurationFiles,
    [name]: { ...handlers.configurationFiles[name], load () { return Object.freeze({}) } } } }
  assert.throws(() => buildPolicy(profile, fake), { code: 'HANDLER_MISSING' })
  const { loginOnly, ...testProfile } = profile
  const policy = buildPolicy(testProfile, { configurationFiles: handlers.configurationFiles })
  assert.throws(() => tailFixture({ policy }), /Missing PW2 typed server config opt-in/)
  assert.throws(() => fixture({ policy, liveSmallServerConfigs: true }), /exclusive stock loopback PW2 typed server config/)
  const early = tailFixture({ policy, liveSmallServerConfigs: true })
  early.declare(allOrdered)
  early.emit(3, Buffer.concat([integer(4), str(name), integer(0)]))
  assert.equal(early.failures[0].code, 'INVALID_FML_SEQUENCE')
  assert.equal(early.replies.length, 1)
  assert.equal(early.session.getLiveServerConfiguration(name), undefined)
})

test('compact entity authority handoff is inaccessible before genuine ordered replay and valid PLAY', { skip: !tailDir }, () => {
  const { proto } = require('prismarine-nbt')
  const { syntheticCodec } = require('./addons/pw2-datapack-test-fixture')
  const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
  const { claimPw2WorldEntityTypes, bindPw2CompactWorldEntityTypes } = require('./pw2-live-world-entities-authority')
  const code = { code: 'INVALID_PW2_ENTITY_OWNER' }
  const { loginOnly, ...profile } = createPw2CandidateProfile().profile
  const f = tailFixture({ policy: buildPolicy(profile) })
  const socket = Object.freeze({})
  f.client.socket = socket
  const plain = tailFixture()
  const login = { dimensionCodec: proto.createPacketBuffer('nbt', { ...syntheticCodec(), name: '' }) }
  const readRegistry = (_, i) => readFileSync(join(tailDir, 'forge-registry-' + (i + 1) + '.bin'))
  assert.throws(() => f.session.takePw2PlayEntityOwner(), code)
  for (const lab of [f, plain]) {
    lab.client.socket ??= Object.freeze({})
    lab.declare(allOrdered)
    allOrdered.map(readRegistry).forEach((frame, i) => lab.emit(i + 4, frame))
    assert.deepEqual(lab.failures, [])
    assert.throws(() => lab.session.takePw2PlayEntityOwner(), code)
    lab.client.state = 'play'
    lab.session.validatePlayStart(login)
  }
  assert.throws(() => plain.session.takePw2PlayEntityOwner(), code)
  const entityCatalog = f.session.getLiveCatalogRegistry('minecraft:entity_type')
  assert.throws(() => f.session.takePw2PlayEntityOwner({}), code)
  f.client.socket = Object.freeze({})
  assert.throws(() => f.session.takePw2PlayEntityOwner(f.client.socket), code)
  f.client.socket = socket
  const owner = f.session.takePw2PlayEntityOwner(socket)
  assert.ok(Object.isFrozen(owner) && Object.isFrozen(owner.session))
  assert.equal(owner.entityTypes.getByName, entityCatalog.getByName)
  assert.equal(owner.entityTypes.getById, entityCatalog.getById)
  assert.throws(() => bindPw2CompactWorldEntityTypes({}, { ...entityCatalog }), /original compact/)
  assert.throws(() => claimPw2WorldEntityTypes({}, owner.entityTypes), /from this connection/)
  assert.equal(claimPw2WorldEntityTypes(owner.session, owner.entityTypes), owner.entityTypes)
  assert.throws(() => claimPw2WorldEntityTypes(owner.session, owner.entityTypes), /unused/)
  assert.throws(() => f.session.takePw2PlayEntityOwner(), code)

  const ended = tailFixture({ policy: buildPolicy(profile) })
  const endedSocket = Object.freeze({})
  ended.client.socket = endedSocket
  ended.declare(allOrdered)
  allOrdered.map(readRegistry).forEach((frame, i) => ended.emit(i + 4, frame))
  ended.client.state = 'play'
  ended.session.validatePlayStart(login)
  ended.client.emit('end')
  assert.throws(() => ended.session.takePw2PlayEntityOwner(endedSocket), code)
})

const configDir = process.env.OMNI_PW2_LIVE_CONFIG_DIR
test('exact native config frames after 28 originals install typed per-session state; other files and duplicates are not ACKed',
  { skip: !configDir }, () => {
    const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
    const { verifyPw2StockForgeConfigQueue } = require('./pw2-stock-forge-config-queue')
    const { profile, handlers } = createPw2CandidateProfile({ liveSmallServerConfigs: true })
    const { loginOnly, ...testProfile } = profile
    const policy = buildPolicy(testProfile, { configurationFiles: handlers.configurationFiles })
    const read = name => readFileSync(join(configDir, name))
    const bodies = read('forge-config-queue-data.bin')
    const witness = verifyPw2StockForgeConfigQueue(read('forge-config-queue.tsv'), read('forge-config-queue-summary.tsv'), bodies)
    assert.equal(witness.frames, 36)
    const frames = new Map()
    let start = 0
    for (const { name, bodyBytes } of witness.receipts) {
      frames.set(name, bodies.subarray(start, start + bodyBytes))
      start += bodyBytes
    }
    const f = tailFixture({ policy, liveSmallServerConfigs: true })
    f.declare(allOrdered)
    allOrdered.forEach((_, i) => f.emit(i + 4, read('forge-registry-' + (i + 1) + '.bin')))
    assert.deepEqual(f.failures, [])
    assert.equal(f.replies.length, 29)
    const names = [...policy.configurationFiles.keys()].reverse()
    names.forEach((name, index) => {
      const frame = frames.get(name)
      const r = new Reader(frame)
      assert.equal(r.count(), 4)
      assert.equal(r.string(1024), name)
      const original = r.bytes()
      r.finish()
      f.emit(32 + index, frame)
      assert.deepEqual(f.failures, [])
      assert.equal(f.replies.length, 30 + index)
      const view = f.session.getLiveServerConfiguration(name)
      assert.deepEqual(view, policy.configurationFiles.get(name).load(original))
      assert.ok(Object.isFrozen(view))
    })
    f.emit(32 + names.length, frames.get(names[0]))
    assert.equal(f.failures[0].code, 'INVALID_FML_SEQUENCE')
    assert.equal(f.replies.length, 29 + names.length)
    f.session.clearLiveServerConfigurations()
    for (const name of names) assert.equal(f.session.getLiveServerConfiguration(name), undefined)
    const unknown = tailFixture({ policy, liveSmallServerConfigs: true })
    unknown.declare(allOrdered)
    allOrdered.forEach((_, i) => unknown.emit(i + 4, read('forge-registry-' + (i + 1) + '.bin')))
    const unknownName = [...frames.keys()].find(name => name !== 'forge-server.toml' && !policy.configurationFiles.has(name))
    unknown.emit(32, frames.get(unknownName))
    assert.equal(unknown.failures[0].code, 'UNSUPPORTED_FORGE_CONFIGURATION')
    assert.equal(unknown.replies.length, 29)
    assert.equal(unknown.session.getLiveServerConfiguration(unknownName), undefined)

    const badSorter = tailFixture({ policy, liveSmallServerConfigs: true })
    badSorter.declare(allOrdered)
    allOrdered.forEach((_, i) => badSorter.emit(i + 4, read('forge-registry-' + (i + 1) + '.bin')))
    const sorter = 'inventorysorter-server.toml'
    const malformed = Buffer.from('[blacklists]\ncontainerBlacklist=[]\nslotBlacklist=[12]\n')
    badSorter.emit(32, Buffer.concat([integer(4), str(sorter), integer(malformed.length), malformed]))
    assert.equal(badSorter.failures.length, 1)
    assert.equal(badSorter.replies.length, 29)
    assert.equal(badSorter.session.getLiveServerConfiguration(sorter), undefined)
    assert.equal(policy.channels.has('inventorysorter:net'), false)
  })

test('no-input sorter requires the stock config and an exact, exclusive candidate; interactive callbacks cannot reach a socket', async () => {
  const { runSession } = require('./session')
  const { createPw2CandidateProfile: create } = require('./pw2-candidate-profile')
  const name = 'inventorysorter:net'
  const conf = 'inventorysorter-server.toml'
  assert.equal(create().profile.channels?.[name], undefined)
  assert.equal(create({ liveSmallServerConfigs: true }).profile.channels?.[name], undefined)
  assert.throws(() => create({ liveInventorySorterPassive: true }), /typed stock/)
  assert.throws(() => create({ liveInventorySorterPassive: 1 }), /boolean/)
  const saved = create({ liveSmallServerConfigs: true, liveInventorySorterPassive: true })
  const { profile, handlers } = saved
  assert.equal(profile.channels[name], '1')
  for (const wrong of [{ ...profile, identity: 'forge-core' }, { ...profile, configurationFiles: {} }]) {
    assert.throws(() => buildPolicy(wrong, handlers), { code: 'PROFILE_INVALID' })
  }
  for (const [p, h] of [
    [{ ...profile, channels: { [name]: '2' } }, handlers],
    [profile, { ...handlers, channels: { [name]: { version: '1', play () {} } } }],
    [profile, { ...handlers, configurationFiles: { ...handlers.configurationFiles, [conf]: { version: '23.0.11', load () {} } } }]
  ]) assert.throws(() => buildPolicy(p, h), { code: 'HANDLER_MISSING' })
  const options = { profile, username: 'PW2Test', localTest: true, diagnosticJoin: true,
    pw2LiveDatapacks: true, pw2LiveCommands: true, pw2LiveMoa: true, pw2LiveVillagerProfessions: true, pw2LiveItems: true,
    pw2LivePotions: true, pw2LiveLrtMelee: true, pw2LiveBlockEntities: true, pw2LiveSmallRegistries: true, pw2LiveMenus: true,
    pw2LiveFluidCatalogs: true, pw2LiveTailCatalogs: true, pw2LiveSmallServerConfigs: true }
  const deps = { handlers, protocol: { ping () { assert.fail('Unexpected ping') } } }
  for (const input of ['onPw2CraftingActions', 'onPw2FarmersActions']) {
    await assert.rejects(runSession({ ...options, [input]: () => {} }, deps), { code: 'INVALID_PW2_SORTER_MODE' })
  }
  await assert.rejects(runSession({ ...options, host: '192.0.2.1' }, deps), { code: 'LOCAL_ONLY_AUTH' })
})

test('no-input sorter rejects a changed ModList, early serverbound frame, missing configs and shadow listeners', () => {
  const { createPw2CandidateProfile: create } = require('./pw2-candidate-profile')
  const name = 'inventorysorter:net'
  const { profile, handlers } = create({ liveSmallServerConfigs: true, liveInventorySorterPassive: true })
  const { loginOnly, ...testProfile } = profile
  const build = () => buildPolicy(testProfile, { channels: handlers.channels, configurationFiles: handlers.configurationFiles })
  const base = () => ({ policy: build(), liveSmallServerConfigs: true, inventory: { channels: new Map([[name, { version: '1' }]]) } })
  assert.throws(() => tailFixture({ ...base(), liveSmallServerConfigs: undefined }), /requires typed stock/)
  for (const lane of ['localPlayObservers', 'localLoginExtensions']) {
    assert.throws(() => tailFixture({ ...base(), [lane]: new Map([[name, () => {}]]) }), /exclusive stock loopback/)
  }
  const missing = tailFixture(base())
  missing.declare(allOrdered)
  assert.equal(missing.failures[0].code, 'NEGOTIATION_INVENTORY_CHANGED')
  assert.equal(missing.replies.length, 0)
  const f = tailFixture(base())
  f.emit(0, Buffer.concat([integer(1), integer(0), integer(1), str(name), str('1'), list(allOrdered, str), list(datapackRegistries, str)]))
  assert.deepEqual(f.failures, [])
  assert.equal(f.replies.length, 1)
  f.client.emit('custom_payload', { channel: name, data: Buffer.from('010000000000', 'hex') })
  assert.equal(f.failures[0].code, 'INVALID_PW2_RECEIVER_PHASE')
  assert.equal(f.replies.length, 1)
})
