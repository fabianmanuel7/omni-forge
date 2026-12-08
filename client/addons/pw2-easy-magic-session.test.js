'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { createSerializer, createDeserializer } = require('minecraft-protocol')
const { proto } = require('prismarine-nbt')
const { createPw2CandidateProfile } = require('../pw2-candidate-profile')
const { readSnapshot } = require('../fml3')
const { runSession } = require('../session')
const { Reader, integer, str, list, mapPairs, wrap } = require('../codecs')
const { compactStatus } = require('../../tests/forge-fixture')
const { syntheticCodec } = require('./pw2-datapack-test-fixture')
const { CHANNEL, VERSION } = require('./pw2-easy-magic')

const stock = require('../../evidence/prehistoric-world-2-9.3.0.json').inventory
const early = require('../../evidence/fixtures/pw2-stock-early-login.json')
const { datapackRegistries } = require('../../evidence/fixtures/pw2-stock-login-requirements.json')
const packed = compactStatus({ mods: stock.mods.map(([id, marker]) => ({ id, marker: marker ?? undefined })),
  channels: stock.channels.map(([res, version, required]) => ({ res, version, required })) })
const opts = { host: '127.0.0.1', username: 'PW2OfflineLab', localTest: true, diagnosticJoin: true, duration: 2, timeout: 3,
  pw2LiveDatapacks: true, pw2LiveCommands: true, pw2LiveMoa: true, pw2LiveVillagerProfessions: true,
  pw2LiveItems: true, pw2LivePotions: true, pw2LiveLrtMelee: true, pw2LiveBlockEntities: true,
  pw2LiveSmallRegistries: true, pw2LiveMenus: true, pw2LiveFluidCatalogs: true, pw2LiveTailCatalogs: true }
const parser = createDeserializer({ state: 'play', isServer: false, version: '1.20.1' })
const writer = createSerializer({ state: 'play', isServer: true, version: '1.20.1' })
const menu = 'easymagic:enchanting'
const dir = process.env.OMNI_PW2_EASY_MAGIC_NATIVE_DIR

test('native captured Forge registries and codec through production runSession and physical PLAY OpenScreen only',
  { skip: !dir }, async () => {
    const read = name => readFileSync(join(dir, name))
    const registries = []
    const registryBodies = []
    for (let i = 1; i <= 28; i++) {
      const frame = read('forge-registry-' + i + '.bin')
      const r = new Reader(frame)
      assert.equal(r.count(), 3)
      registries.push(r.resource())
      registryBodies.push(frame)
    }
    const native = read('easy-magic-native.txt').toString('ascii')
    const choice = Buffer.from(/^OMNI_PW2_EASY_MAGIC choices ([a-f0-9]+)$/m.exec(native)[1], 'hex')
    const capacity = Buffer.from(/^OMNI_PW2_EASY_MAGIC modded ([a-f0-9]+)$/m.exec(native)[1], 'hex')
    const currentId = choice.readInt8(1)
    assert.equal(currentId, capacity.readInt8(1))
    const enchanting = new Reader(registryBodies[registries.indexOf('minecraft:enchantment')])
    assert.equal(enchanting.count(), 3)
    assert.equal(enchanting.resource(), 'minecraft:enchantment')
    assert.equal(enchanting.bool(), true)
    const enchantmentSnapshot = readSnapshot(enchanting)
    enchanting.finish()
    const enchantmentAuthority = read('enchantment-authority.tsv').toString('ascii').trimEnd().split('\n').map(row => {
      const [id, name] = row.split('\t')
      return [name, Number(id)]
    })
    assert.equal(enchantmentAuthority.length, 140)
    for (const [name, id] of enchantmentAuthority) assert.equal(enchantmentSnapshot.entries.get(name), id)
    assert.deepEqual([enchantmentSnapshot.aliases.size, enchantmentSnapshot.overrides.size, enchantmentSnapshot.blocked.length], [0, 0, 0])
    for (const match of native.matchAll(/^OMNI_PW2_EASY_MAGIC_ID ([a-z:_]+) ([0-9]+)$/gm)) {
      assert.equal(enchantmentSnapshot.entries.get(match[1]), Number(match[2]))
    }

    const menuAuthority = read('menu-types-authority.tsv').toString('ascii').trimEnd().split('\n').slice(1).map(row => row.split('\t'))
    assert.equal(menuAuthority.length, 257)
    const type = Number(menuAuthority.find(([name]) => name === menu)[1])
    const nativeMenuManifest = read('menu-types-samples.tsv').toString('ascii').trimEnd().split('\n').slice(1)
    const nativeMenus = read('menu-types-bodies.bin')
    let offset = 0
    let originalMenu
    for (const row of nativeMenuManifest) {
      const [name,,,, bytes] = row.split('\t')
      if (name === menu) originalMenu = nativeMenus.subarray(offset, offset + Number(bytes))
      offset += Number(bytes)
    }
    assert.equal(offset, nativeMenus.length)
    assert.ok(originalMenu?.length)
    const nativeMenuWire = Buffer.concat([Buffer.of(0x30), originalMenu])
    assert.equal(parser.parsePacketBuffer(nativeMenuWire).data.params.inventoryType, type)

    const { profile, handlers } = createPw2CandidateProfile({ liveEasyMagic: true })
    const writes = []; const reports = []
    const client = Object.assign(new EventEmitter(), {
      username: opts.username, state: 'login', version: '1.20.1',
      setSocket () { assert.fail('This native replay does not open any socket') },
      write (name, packet) { writes.push({ name, packet }) }
    })
    const running = runSession({ ...opts, profile, report (event, fields) { reports.push({ event, ...fields }) } }, {
      handlers,
      protocol: {
        async ping () { return { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, d: packed } } },
        createClient () { return client }
      }
    })
    // Attach rejection observer before synchronous injections.
    const disposition = running.then(() => null, err => err)
    const emit = (messageId, name, body) => client.emit('login_plugin_request',
      { messageId, channel: 'fml:loginwrapper', data: wrap(name, body) })
    function physical (wire) {
      const n = parser.parsePacketBuffer(wire)
      client.emit('packet', n.data.params, { ...n.metadata, name: n.data.name, state: 'play' }, n.buffer, n.fullBuffer)
      client.emit(n.data.name, n.data.params)
    }
    function send (name, params) { physical(writer.createPacketBuffer({ name, params })) }
    const emitHints = data => send('custom_payload', { channel: CHANNEL, data })
    const observed = () => reports.filter(r => r.event === 'pw2_easy_magic_hints_observed').map(r => r.offers)
    await new Promise(resolve => setImmediate(resolve))
    try {
      emit(0, 'tacz:handshake', Buffer.from(early.mappingHex, 'hex'))
      emit(1, 'tacztweaks:handshake', Buffer.from(early.tweaksHex, 'hex'))
      emit(2, 'fml:handshake', Buffer.concat([integer(1), list([], str),
        mapPairs([...Object.entries(profile.loginOnly), [CHANNEL, VERSION]]), list(registries, str), list(datapackRegistries, str)]))
      registryBodies.forEach((body, i) => emit(3 + i, 'fml:handshake', body))
      assert.deepEqual(writes.filter(x => x.name === 'login_plugin_response').map(x => x.packet.messageId),
        [0, ...Array.from({ length: 29 }, (_, i) => i + 2)])
      const world = 'minecraft:overworld'
      const nbt = proto.createPacketBuffer('nbt', { ...syntheticCodec(), name: '' })
      const login = Buffer.concat([Buffer.of(0x28, 0, 0, 0, 42, 0, 1, 0xff), list([world], str), nbt,
        str(world), str(world), Buffer.alloc(8), integer(20), integer(6), integer(5), Buffer.of(0, 1, 0, 0, 0), integer(0)])
      client.state = 'play'
      physical(login)
      assert.equal(reports.filter(r => r.event === 'join_game').length, 1)

      // A named event with an identical type and window is not physical proof.
      const open = { windowId: currentId, inventoryType: type, windowTitle: JSON.stringify({ translate: 'container.enchant' }) }
      client.emit('open_window', open)
      emitHints(choice)
      assert.deepEqual(observed(), [])
      physical(nativeMenuWire)
      if (parser.parsePacketBuffer(nativeMenuWire).data.params.windowId !== currentId) {
        emitHints(choice)
        assert.deepEqual(observed(), [])
      }
      send('open_window', open)
      emitHints(choice); emitHints(capacity)
      assert.deepEqual(observed(), [[2, 0, 1], [0, 1, 0]])
      send('close_window', { windowId: currentId })
      emitHints(choice)
      assert.deepEqual(observed(), [[2, 0, 1], [0, 1, 0]])
      assert.equal(writes.filter(x => x.name === 'custom_payload').length, 0)
    } finally {
      client.emit('end')
      const result = await disposition
      assert.equal(result?.code, 'CONNECTION_ENDED', result?.stack)
    }
  })
