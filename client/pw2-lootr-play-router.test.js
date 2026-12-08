'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { PassThrough } = require('node:stream')
const { once } = require('node:events')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const mc = require('minecraft-protocol')
const { integer, str } = require('./codecs')
const { installPw2WorldEntityTypes, CART } = require('./pw2-live-world-entities-authority')
const { CHANNEL } = require('./addons/lootr')
const { attachPw2LootrPlayRouter: attach } = require('./pw2-lootr-play-router')
const enc = mc.createSerializer({ isServer: true, version: '1.20.1', state: 'play' })
const wire = (name, params) => enc.createPacketBuffer({ name, params })
const uid = '90000000-0000-4000-8000-000000000042'
const login = (entityId = 7) => wire('login', {
  entityId, worldName: 'minecraft:overworld', worldType: 'minecraft:overworld',
  isHardcore: false, gameMode: 0, previousGameMode: -1, worldNames: ['minecraft:overworld'],
  dimensionCodec: { type: 'compound', name: '', value: {} }, hashedSeed: [0, 0],
  maxPlayers: 10, viewDistance: 6, simulationDistance: 6, reducedDebugInfo: false,
  enableRespawnScreen: true, isDebug: false, isFlat: false, portalCooldown: 0
})
const custom = (channel, data) => wire('custom_payload', { channel, data })
function model (type, id = 42) {
  const b = Buffer.alloc(53)
  b.writeInt32BE(id); Buffer.from(uid.replaceAll('-', ''), 'hex').copy(b, 4)
  return custom('fml:play', Buffer.concat([integer(0), integer(type), b, Buffer.of(0)]))
}
const tv = (kind, id = 42) => { const b = Buffer.alloc(5); b[0] = kind; b.writeInt32BE(id, 1); return custom(CHANNEL, b) }
const delim = wire('bundle_delimiter', {})
const keep = wire('keep_alive', { keepAliveId: [0, 41] })
function authority (sock, file = path.join(__dirname, 'pw2-live-world-entities-authority.tsv')) {
  const [head,...rows] = readFileSync(file, 'utf8').trimEnd().split('\n')
  assert.equal(head, 'name\tid')
  return installPw2WorldEntityTypes(sock, { entries: new Map(rows.map(row => {
    const [key, n] = row.split('\t'); return [key, Number(n)]
  })), aliases: new Map(), overrides: new Map(), blocked: [] })
}
function transport () {
  const c = new mc.Client(false, '1.20.1', undefined, true)
  const sock = new PassThrough()
  c.setSocket(sock)
  c.state = 'play'
  return { c, sock }
}
function runner (opts = {}) {
  const { c, sock } = transport()
  const type = authority(opts.wrongOwner ? {} : sock, opts.file)
  const receipts = []
  const out = attach(c, type, opts.accept || (() => true), r => receipts.push(r))
  const send = async (...parts) => {
    // The pinned Client consumes length-framed bytes, decodes and emits the
    // genuine four-argument ordered packet event, including delayed bundles.
    sock.write(Buffer.concat(parts.flatMap(buf => [integer(buf.length), buf])))
    await new Promise(resolve => setImmediate(resolve))
  }
  return { c, sock, receipts, out, send, id: type.getByName(CART).id, finish () { out.close(); sock.destroy() } }
}

test('pinned transport: same-owner physical login and bundled PLAY updates, in original order, with no automatic actions', async t => {
  const a = runner({ accept (p, physical) {
    assert.equal(p.entityId, 7); assert.deepEqual(physical.dimensionCodec, Buffer.from('0a000000', 'hex')); return true
  } })
  t.after(() => a.finish())
  a.c.write = () => assert.fail('observer must not send')
  await a.send(login(), delim, model(a.id), tv(0))
  assert.equal(a.out.status, 'observing') // The pinned client still buffers the unfinished bundle.
  assert.equal(a.out.cart(42), undefined)
  assert.deepEqual(a.receipts, [])
  await a.send(tv(1), delim, keep)
  assert.equal(a.out.status, 'observing')
  assert.deepEqual(a.receipts.map(r => [r.uuid, r.opened]), [[uid, true],[uid, false]])
  assert.equal(a.out.cart(42).opened, false)
  await a.send(wire('entity_destroy', { entityIds: [42] }))
  assert.equal(a.out.cart(42), undefined)
  await a.send(tv(0))
  assert.equal(a.out.status, 'invalid-or-unproven')
  assert.equal(a.c.listenerCount('packet'), 0)
})

test('requires actual owner acceptance and exact socket; unsupported traffic or dropout closes only the observer', async t => {
  for (const [opts, frames, reason] of [
    [{ accept: () => false }, [login()], 'login-not-confirmed'],
    [{ wrongOwner: true }, [login()], 'invalid-or-unproven'],
    [{}, [keep], 'missing-physical-login'],
    [{}, [login(), custom('example:other', Buffer.of(1))], 'unsupported-channel'],
    [{}, [login(), wire('update_time', { age: [0, 9], time: [0, 4] })], 'unsupported-packet'],
    [{}, [login(), custom('fml:play', Buffer.of(1))], 'unsupported-channel']
  ]) {
    const a = runner(opts); t.after(() => a.finish())
    await a.send(...frames); assert.equal(a.out.status, reason); assert.deepEqual(a.receipts, [])
    assert.equal(a.sock.destroyed, false)
  }
  const a = runner(); t.after(() => a.finish()); await a.send(login(), model(a.id))
  const end = once(a.c, 'end'); a.sock.destroy(); await end
  assert.equal(a.out.status, 'end'); assert.throws(() => a.out.cart(42))
})

test('pinned parser early flush above 31 bundle children never publishes partial observations', async t => {
  const a = runner(); t.after(() => a.finish())
  await a.send(login(), delim, model(a.id), tv(0), ...Array(30).fill(keep))
  assert.equal(a.c._hasBundlePacket, false)
  assert.equal(a.out.status, 'unsupported-bundle-size')
  assert.deepEqual(a.receipts, [])
  assert.throws(() => a.out.cart(42))
})

const native = process.env.OMNI_PW2_LOOTR_NATIVE_DIR
test('ten original Forge/Lootr/vanilla bodies cross the pinned transport with native authority and honest removal', { skip: !native }, async t => {
  const [header, ...rows] = readFileSync(path.join(native, 'lootr-cart-native.tsv'), 'ascii').trimEnd().split('\n')
  assert.equal(header, 'event\tchannel\tid\tuuid\ttype\thex')
  const a = runner({ file: path.join(native, 'pw2-entity-type-authority.tsv') }); t.after(() => a.finish())
  assert.equal(rows.length, 10)
  const ids = new Set(), uuids = new Set()
  await a.send(login(+rows[0].split('\t')[2] === 7 ? 8 : 7))
  for (let i = 0; i < rows.length; i++) {
    const [event, channel, id, uuid, type, hex] = rows[i].split('\t')
    assert.equal(event, ['spawn','open','close','model','remove'][i % 5])
    assert.equal(+type, a.id); ids.add(id); uuids.add(uuid)
    const bytes = Buffer.from(hex, 'hex')
    await a.send(event === 'remove' ? Buffer.concat([Buffer.of(0x3e), bytes]) :
      Buffer.concat([Buffer.of(0x17), str(channel), bytes]))
    assert.equal(a.out.status, 'observing')
    if (event === 'remove') assert.equal(a.out.cart(+id), undefined)
    else {
      assert.equal(a.out.cart(+id).uuid, uuid)
      assert.equal(a.out.cart(+id).opened, event === 'open')
    }
  }
  assert.equal(ids.size, 1); assert.equal(uuids.size, 2)
  assert.deepEqual(a.receipts.map(r=>r.kind), Array(2).fill(['cart-opened-state','cart-opened-state','section-dirty-request']).flat())
})

test('incomplete physical frame or unhandled bundle member discards pending receipts; state switches tear down wiring', async t => {
  const a = runner(); t.after(() => a.finish())
  await a.send(login(), delim, model(a.id), tv(0), custom('example:other', Buffer.of(1)), delim)
  assert.equal(a.out.status, 'unsupported-channel'); assert.deepEqual(a.receipts, [])
  const b = runner(); t.after(() => b.finish())
  await b.send(login(), model(b.id), Buffer.concat([keep, Buffer.of(1)]))
  assert.equal(b.out.status, 'incomplete-or-unowned-stream')
  const c = runner(); t.after(() => c.finish())
  await c.send(login(), model(c.id)); c.c.state = 'login'
  assert.equal(c.out.status, 'phase-changed'); assert.throws(() => c.out.cart(42))
})

test('private session-owner adapter requests authority only after accepted login, for the captured socket', async t => {
  const {c,sock} = transport(); const conn = Object.freeze({})
  const entityTypes = authority(conn)
  const calls = []
  const out = attach(c, expectedSocket => {
    // Models the calling contract; the actual FML getter has its own tests
    // with real registry data and rejected sockets. Not proof of admission.
    assert.equal(expectedSocket,sock)
    calls.push('owner')
    return Object.freeze({ session: conn, entityTypes })
  }, () => { calls.push('accepted'); return true })
  t.after(() => {out.close(); sock.destroy()})
  const frames = [login(),model(entityTypes.getByName(CART).id),tv(0)]
  sock.write(Buffer.concat(frames.flatMap(b => [integer(b.length),b])))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(calls,['accepted','owner'])
  assert.equal(out.status,'observing'); assert.equal(out.cart(42).opened,true)
})
