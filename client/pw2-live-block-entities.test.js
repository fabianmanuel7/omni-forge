'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { EventEmitter } = require('node:events')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { installPw2LiveBlockEntities: install } = require('./pw2-live-block-entities')
const { decodePw2BlockEntitySpecimen } = require('./pw2-block-entity-data')
const { normalize } = require('./session')
const { attachFml3 } = require('./fml3')
const { integer, str, list, wrap } = require('./codecs')
const { buildPolicy } = require('./policy')
const { datapackRegistries } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const name = 'minecraft:block_entity_type'
const keys = ['minecraft:command_argument_type', 'aether:moa_type', 'minecraft:villager_profession',
  'minecraft:item', 'minecraft:potion', 'lrtactical:melee_type', name]
const snapshot = rows => ({ entries: new Map(rows), aliases: new Map(), overrides: new Map(), blocked: [] })

test('live block entities refuse changed identities, invalid IDs and remaps even at the correct count', () => {
  const rows = Array.from({ length: 667 }, (_, i) => ['test:id' + i, i])
  const original = snapshot(rows)
  assert.throws(() => install(original), /name set/)
  for (const changed of [undefined, snapshot(rows.slice(1)), { ...original, aliases: new Map([['a:b', 'c:d']]) },
    { ...original, overrides: new Map([['a:b', 'test']]) }, { ...original, blocked: [0] }]) {
    assert.throws(() => install(changed), /snapshot or remappings/)
  }
  for (const pair of [['test:first', 3], ['test:first', -1], ['test:first', 2 ** 31], ['test:first', '1'],
    ['test:first', 1.5], ['test:trailing\n', 0], ['invalid', 0]]) {
    assert.throws(() => install(snapshot([pair, ...rows.slice(1)])), /invalid numeric ID/)
  }
  assert.throws(() => normalize({ pw2LiveBlockEntities: true }), { code: 'INVALID_PW2_BLOCK_ENTITY_MODE' })
})

const opts = {
  localDatapackBatch: require('./addons/pw2-datapack-batch').PW2_DATAPACK_BATCH,
  liveSessionCommands: require('./addons/pw2-session-commands').PW2_SESSION_COMMANDS,
  liveMoaInstaller: require('./addons/pw2-moa-types').installPw2LiveMoaTypes,
  liveVillagerProfessionInstaller: require('./addons/pw2-villager-data').installPw2LiveVillagerProfessions,
  liveItemInstaller: require('./addons/pw2-item-inventory').installPw2LiveItems,
  livePotionInstaller: require('./addons/pw2-potion-data').installPw2LivePotions,
  liveMeleeTypeInstaller: require('./addons/pw2-lrt-melee').installPw2LiveMeleeType,
  liveBlockEntityInstaller: install
}
function fixture (extra = {}) {
  const replies = []; const failures = []
  const peer = Object.assign(new EventEmitter(), { version: '1.20.1', omniLoopbackDiagnostic: true, setSocket () {},
    write (event, packet) { assert.equal(event, 'login_plugin_response'); replies.push(packet) } })
  const session = attachFml3(peer, { policy: buildPolicy(), inventory: { channels: new Map() },
    report () {}, onFailure: err => failures.push(err), ...opts, ...extra })
  const emit = (messageId, payload) => peer.emit('login_plugin_request',
    { messageId, channel: 'fml:loginwrapper', data: wrap('fml:handshake', payload) })
  return { session, failures, replies, emit }
}
const modlist = keys => Buffer.concat([integer(1), integer(0), integer(0), list(keys, str), list(datapackRegistries, str)])
test('missing declaration, out-of-order frame and overlapping handlers do not publish or acknowledge block entities', () => {
  for (const extra of [{ liveMeleeTypeInstaller: undefined }, { liveBlockEntityInstaller: () => {} },
    { localBlockEntityRegistryEvidence: {} },
    { policy: buildPolicy({ registries: { [name]: 'custom' } },
      { registries: { [name]: { version: 'custom', install () {} } } }) }]) {
    assert.throws(() => fixture(extra), /exclusive stock loopback PW2 block entity/)
  }
  const missing = fixture()
  missing.emit(0, modlist(keys.slice(0, -1)))
  assert.equal(missing.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(missing.replies.length, 0)
  const early = fixture()
  early.emit(0, modlist(keys))
  assert.deepEqual(early.failures, [])
  early.emit(1, Buffer.concat([integer(3), str(name), integer(1), Buffer.alloc(4)]))
  assert.equal(early.failures[0].code, 'INVALID_FML_SEQUENCE')
  assert.equal(early.replies.length, 1)
  assert.equal(early.session.getLiveBlockEntityRegistry(), undefined)
  assert.equal(early.session.getLocalBlockEntityRegistry(), undefined)
})

const dir = process.env.OMNI_PW2_BLOCK_ENTITY_DIR
test('original stock keys can move on reconnect; each view retains its own IDs and never authorizes NBT', { skip: !dir }, () => {
  const rows = readFileSync(join(dir, 'block-entity-type-authority.tsv'), 'ascii').trimEnd().split('\n').slice(1)
    .map(s => { const [id, key, builtIn] = s.split('\t'); assert.equal(id, builtIn); return [key, Number(id)] })
  const previous = install(snapshot(rows))
  const newRows = rows.map(([key], i) => [key, 0x7fffffff - i]).reverse()
  const changed = snapshot(newRows)
  const current = install(changed)
  changed.entries.clear()
  for (const [key, id] of newRows) {
    assert.ok(Object.isFrozen(current.getById(id)))
    assert.equal(current.getById(id), current.getByName(key))
    assert.notEqual(previous.getByName(key).id, id)
    assert.equal(previous.getById(id), undefined)
  }
  assert.equal(current.count, 667)
  assert.ok(Object.isFrozen(current))
  assert.throws(() => decodePw2BlockEntitySpecimen(Buffer.from([0]), 'data', current), /Expected installed PW2/)
})

test('live small registries require block identities, declarations and the exact preceding snapshot order', () => {
  const small = ['backpacked:augment_types', 'twilightforest:enforcement', 'ae2:keytypes']
  const extra = { liveSmallRegistries: true }
  assert.throws(() => normalize({ pw2LiveSmallRegistries: true }), { code: 'INVALID_PW2_SMALL_REGISTRY_MODE' })
  assert.throws(() => fixture({ ...extra, liveBlockEntityInstaller: undefined }), /exclusive stock loopback PW2 small registry/)
  assert.throws(() => fixture({ ...extra, localAeKeyRegistryEvidence: {} }), /exclusive stock loopback PW2 small registry/)
  const missing = fixture(extra)
  missing.emit(0, modlist([...keys, ...small.slice(1)]))
  assert.match(missing.failures[0].message, /does not advertise backpacked:augment_types/)
  assert.equal(missing.replies.length, 0)
  for (const name of small) {
    const early = fixture(extra)
    early.emit(0, modlist([...keys, ...small]))
    assert.equal(early.failures.length, 0)
    early.emit(1, Buffer.concat([integer(3), str(name), integer(1), Buffer.alloc(4)]))
    assert.equal(early.failures[0].code, 'INVALID_FML_SEQUENCE')
    assert.equal(early.replies.length, 1)
    assert.equal(early.session.getLiveSmallRegistry(name), undefined)
  }
})

test('live menu identities need the ordered small registry lane, a full declaration and no overlapping readers', () => {
  const menu = 'minecraft:menu'
  const small = ['backpacked:augment_types', 'twilightforest:enforcement', 'ae2:keytypes']
  const extra = { liveSmallRegistries: true, liveMenus: true }
  for (const change of [{ liveSmallRegistries: undefined }, { liveMenus: false }, { localMenuRegistryEvidence: {} },
    { policy: buildPolicy({ registries: { [menu]: 'custom' } },
      { registries: { [menu]: { version: 'custom', install () {} } } }) }]) {
    assert.throws(() => fixture({ ...extra, ...change }), /exclusive stock loopback PW2 menu identity/)
  }
  const missing = fixture(extra)
  missing.emit(0, modlist([...keys, ...small]))
  assert.match(missing.failures[0].message, /does not advertise minecraft:menu/)
  assert.equal(missing.replies.length, 0)
  const early = fixture(extra)
  early.emit(0, modlist([...keys, ...small, menu]))
  assert.equal(early.failures.length, 0)
  early.emit(1, Buffer.concat([integer(3), str(menu), integer(1), Buffer.alloc(4)]))
  assert.equal(early.failures[0].code, 'INVALID_FML_SEQUENCE')
  assert.equal(early.replies.length, 1)
  assert.equal(early.session.getLiveMenuRegistry(), undefined)
  assert.equal(early.session.getLocalMenuRegistry(), undefined)
})

const menuDir = process.env.OMNI_PW2_LIVE_MENU_DIR
test('same native boot: separate live installers consume original Forge registry frames 1–13 in order', { skip: !menuDir }, () => {
  const prefix = [...keys, 'forge:display_contexts', 'backpacked:augment_types', 'minecraft:stat_type',
    'twilightforest:enforcement', 'minecraft:menu', 'ae2:keytypes']
  const f = fixture({ liveSmallRegistries: true, liveMenus: true })
  f.emit(0, modlist(prefix))
  assert.deepEqual(f.failures, [])
  prefix.forEach((name, i) => {
    const frame = readFileSync(join(menuDir, 'forge-registry-' + (i + 1) + '.bin'))
    assert.ok(frame.length > 0 && frame.length <= 1024 * 1024)
    f.emit(i + 1, frame)
    assert.deepEqual(f.failures, [], name)
    assert.equal(f.replies.length, i + 2, name)
  })
  // Substitute a single key while retaining size and frame position: the FML
  // core must not acknowledge it or publish a partial table for later IDs.
  const invalid = fixture({ liveSmallRegistries: true, liveMenus: true })
  invalid.emit(0, modlist(prefix))
  for (let i = 1; i <= 11; i++) invalid.emit(i, readFileSync(join(menuDir, 'forge-registry-' + i + '.bin')))
  assert.deepEqual(invalid.failures, [])
  const changed = readFileSync(join(menuDir, 'forge-registry-12.bin'))
  const key = Buffer.from('minecraft:generic_9x1')
  const offset = changed.indexOf(key)
  assert.ok(offset >= 0)
  changed[offset + key.length - 1] = 0x30
  const before = invalid.replies.length
  invalid.emit(12, changed)
  assert.equal(invalid.failures[0].code, 'UNSUPPORTED_REGISTRY')
  assert.equal(invalid.replies.length, before)
  assert.equal(invalid.session.getLiveMenuRegistry(), undefined)

  const menu = f.session.getLiveMenuRegistry()
  assert.equal(menu?.count, 257)
  assert.equal(menu?.registry, 'minecraft:menu')
  assert.equal(f.session.getLiveSmallRegistry('ae2:keytypes')?.count, 2)
  assert.equal(f.session.getLocalMenuRegistry(), undefined)
  assert.equal(f.session.getLocalAeKeyRegistry(), undefined)
  const { verifyPw2NativeMenuTypes, makePw2MenuTypeInstaller } = require('./pw2-menu-types')
  const { Reader } = require('./codecs')
  const { readSnapshot } = require('./fml3')
  const authority = readFileSync(join(menuDir, 'menu-types-authority.tsv'))
  const samples = readFileSync(join(menuDir, 'menu-types-samples.tsv'))
  const bodies = readFileSync(join(menuDir, 'menu-types-bodies.bin'))
  const frame = new Reader(readFileSync(join(menuDir, 'forge-registry-12.bin')))
  assert.equal(frame.count(), 3); assert.equal(frame.resource(), 'minecraft:menu'); assert.equal(frame.bool(), true)
  const original = makePw2MenuTypeInstaller(authority)(readSnapshot(frame))
  const native = verifyPw2NativeMenuTypes(samples, bodies, original)
  assert.equal(native.length, 257)
  assert.throws(() => verifyPw2NativeMenuTypes(samples, bodies, menu), /Expected installed PW2 menu type view/)
  for (const row of authority.toString('ascii').trimEnd().split('\n').slice(1)) {
    const [name, id] = row.split('\t')
    assert.deepEqual(menu.getByName(name), original.getById(Number(id)))
    assert.equal(menu.getById(Number(id)), menu.getByName(name))
  }
})
