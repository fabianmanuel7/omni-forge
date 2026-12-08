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
  return { session, failures, replies, declare, emit }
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
