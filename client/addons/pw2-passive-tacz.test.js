'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { gzipSync } = require('node:zlib')
const { randomBytes } = require('node:crypto')
const { integer, str, mapPairs, MAX_PACKET } = require('../codecs')
const { createPw2TaCzEntityMappingSession } = require('./pw2-tacz-entity-sync')
const { PART_BYTES } = require('./pw2-tacz-startup')
const { createTaczProjection } = require('./pw2-passive-tacz')

const names = ['shoot_cool_down', 'melee_cool_down', 'reload_state', 'aiming_progress',
  'draw_cool_down', 'is_aiming', 'sprint_time', 'is_bolting', 'throwable_using']
function login (shift = 0) {
  const session = createPw2TaCzEntityMappingSession()
  session.handler.decode(Buffer.concat([Buffer.from([2, 0, 0, 0, 9]), ...names.flatMap((name, i) =>
    [str('minecraft:living_entity'), str('tacz:' + name), integer((i + shift) % 9)])]))
  return session.getMapping()
}
const bytes = (...values) => Buffer.from(values)
const raw = (text, type = 14) => Buffer.concat([bytes(1, type), mapPairs([['demo:one', text]])])

function packets (data, compressed = gzipSync(data), size = data.length) {
  const result = []
  for (let offset = 0; offset < compressed.length; offset += PART_BYTES) {
    const part = compressed.subarray(offset, offset + PART_BYTES)
    result.push(Buffer.concat([bytes(23), Buffer.alloc(16, 1), integer(offset / PART_BYTES),
      integer(compressed.length), integer(size), integer(part.length), part]))
  }
  return result
}

test('only the exact clientbound clock notice has a bodyless ACK and updates monotonic session time', () => {
  const p = createTaczProjection()
  for (const bad of [null, [31], bytes(), bytes(31, 1), bytes(32), bytes(0)]) assert.throws(() => p.read(bad))
  assert.equal(p.baseTimestamp, undefined)
  const first = p.read(bytes(31))
  assert.deepEqual(first, { event: { type: 'tacz-play-clock-notice' }, reply: bytes(32) })
  const before = p.baseTimestamp
  assert.ok(before >= 100000)
  first.reply.fill(0)
  assert.deepEqual(p.read(bytes(31)).reply, bytes(32))
  assert.ok(p.baseTimestamp >= before)
  p.close()
  assert.equal(p.baseTimestamp, undefined)
  assert.throws(() => p.read(bytes(31)), /closed/)
})

test('entity values use this LOGIN mapping, merge partial updates and reject malformed deltas atomically', () => {
  const p = createTaczProjection()
  const initial = bytes(22, 5, 1, 0, 1)
  const m = login(2)
  assert.throws(() => p.read(initial), /LOGIN mapping/)
  assert.deepEqual(p.read(initial, m), { event: { type: 'tacz-entity-data', entries: 1 } })
  initial.fill(0)
  assert.equal(p.entity(5)['tacz:is_bolting'], true)
  assert.throws(() => p.read(bytes(22, 5, 0), login(2)), /Changed/)
  assert.throws(() => p.read(bytes(22, 5, 2, 0, 0, 7, 2), m), /boolean/)
  assert.throws(() => p.read(bytes(22, 5, 2, 0, 0, 5, 127, 192, 0, 0), m), /Nonfinite/)
  assert.equal(p.entity(5)['tacz:is_bolting'], true)
  const event = p.read(bytes(22, 5, 1, 2, 0, 0, 0, 0, 0, 0, 0, 1), m)
  assert.doesNotThrow(() => JSON.stringify(event))
  assert.deepEqual(p.entity(5), { 'tacz:is_bolting': true, 'tacz:shoot_cool_down': 1n })
  assert.ok(Object.isFrozen(p.entity(5)))
  assert.equal(createTaczProjection().entity(5), undefined)
  p.close()
  assert.equal(p.entity(5), undefined)
  assert.throws(() => p.read(bytes(22, 5, 0), m), /closed/)
})

test('bounded entity slots evict the oldest update, not a recently refreshed one', () => {
  const p = createTaczProjection()
  const m = login()
  const update = id => p.read(Buffer.concat([bytes(22), integer(id), bytes(1, 5, 1)]), m)
  for (let i = 0; i < 2048; i++) update(i)
  update(0)
  update(2048)
  assert.equal(p.entity(1), undefined)
  assert.ok(p.entity(0) && p.entity(2048))
})

test('asset snapshots are inert, serializable as counts only, and replaced atomically', () => {
  const p = createTaczProjection()
  const text = '\ufeffthrow new Error("must stay inert")'
  const packet = packets(raw(text))[0]
  const result = p.read(packet)
  packet.fill(0)
  assert.equal(result.reply, undefined)
  assert.equal(result.event.entries, 1)
  assert.equal(result.event.groups, 1)
  assert.equal(p.resource(14, 'demo:one'), text)
  assert.ok(!JSON.stringify(result).includes('inert'))
  const both = Buffer.concat([bytes(2, 0), mapPairs([['demo:one', 'a']]), bytes(14), mapPairs([['demo:one', 'b']])])
  assert.equal(p.read(packets(both)[0]).event.entries, 2)
  assert.equal(p.resource(0, 'demo:one'), 'a')
  assert.equal(p.resource(14, 'demo:one'), 'b')
  assert.equal(p.read(packets(bytes(0))[0]).event.entries, 0)
  assert.equal(p.resource(14, 'demo:one'), undefined)
  p.read(packets(raw('again'))[0])
  p.close()
  assert.equal(p.resource(14, 'demo:one'), undefined)
})

test('malformed asset maps, GZIP stream, declarations and local memory overruns cannot replace prior cache', () => {
  const p = createTaczProjection()
  const good = raw('original')
  p.read(packets(good)[0])
  const invalid = [bytes(16), bytes(1, 15, 0), bytes(2, 0, 0, 0, 0), bytes(0, 0), bytes(1, 0, 127),
    Buffer.concat([bytes(1, 1), mapPairs([['demo:a', ''], ['demo:a', '']])]),
    Buffer.concat([bytes(1, 0, 1), str('demo:a'), bytes(1, 255)]),
    Buffer.concat([bytes(1, 0, 1), str('DEMO:a'), str('invalid')]),
    Buffer.concat([bytes(1, 0), integer(8193)]),
    good.subarray(0, -1)]
  for (const data of invalid) assert.throws(() => p.read(packets(data)[0]))
  const stream = gzipSync(good)
  const corrupted = Buffer.from(stream)
  corrupted[corrupted.length - 6] ^= 255
  for (const frame of [packets(good, corrupted), packets(good, stream.subarray(0, -1)),
    packets(good, stream, good.length - 1), packets(good, stream, good.length + 1),
    packets(good, stream, MAX_PACKET + 1), packets(good, Buffer.concat([stream, bytes(0)]))]) {
    assert.throws(() => p.read(frame[0]))
  }
  assert.equal(p.resource(14, 'demo:one'), 'original')
})

test('incomplete transfers retain no mutable network views and reset on mismatch, replacement and close', () => {
  const p = createTaczProjection()
  const data = randomBytes(PART_BYTES + 1024).toString('base64')
  const [first, second] = packets(raw(data))
  assert.ok(second)
  assert.throws(() => p.read(second), /Out-of-order/)
  assert.equal(p.read(first).event.allPartsObserved, false)
  const mismatch = Buffer.from(second)
  mismatch[1]++
  assert.throws(() => p.read(mismatch), /Out-of-order/)
  assert.throws(() => p.read(second), /Out-of-order/)
  p.read(first)
  p.read(packets(raw('replacement'))[0])
  assert.throws(() => p.read(second), /Out-of-order/)
  p.read(first)
  first.fill(0)
  assert.equal(p.resource(14, 'demo:one'), 'replacement')
  assert.deepEqual(p.read(bytes(31)).reply, bytes(32))
  assert.equal(p.read(second).event.allPartsObserved, true)
  assert.equal(p.resource(14, 'demo:one') === data, true)
  p.close()
  assert.throws(() => p.read(second), /closed/)
})

const startupDir = process.env.OMNI_PW2_TACZ_STARTUP_DIR
const dataDir = process.env.OMNI_PW2_TACZ_DATA_DIR
const native = (dir, file) => require('node:fs').readFileSync(require('node:path').join(dir, file))

test('stock Java notice produces the exact original ACK and a verified empty cache', { skip: !startupDir }, () => {
  const p = createTaczProjection()
  assert.deepEqual(p.read(native(startupDir, 'tacz-clock-notice.bin')).reply, native(startupDir, 'tacz-clock-ack.bin'))
  const { event, reply } = p.read(native(startupDir, 'tacz-assets-empty.bin'))
  assert.equal(event.entries, 0)
  assert.equal(event.groups, 0)
  assert.equal(reply, undefined)
  // Native multipart example exercises GZIP over arbitrary bytes, not a valid cache map.
  assert.equal(p.read(native(startupDir, 'tacz-assets-multipart-0.bin')).event.allPartsObserved, false)
  assert.throws(() => p.read(native(startupDir, 'tacz-assets-multipart-1.bin')))
  p.close()
})

test('same-boot stock LOGIN and PLAY writers apply entity snapshots without a response', { skip: !dataDir }, () => {
  const p = createTaczProjection()
  const session = createPw2TaCzEntityMappingSession()
  session.handler.decode(native(dataDir, 'early-tacz.bin'))
  const m = session.getMapping()
  const full = p.read(native(dataDir, 'tacz-data-entity-full.bin'), m)
  assert.equal(full.reply, undefined)
  assert.equal(full.event.entries, 9)
  assert.equal(p.entity(-123)['tacz:shoot_cool_down'], 9223372036854775807n)
  assert.equal(p.read(native(dataDir, 'tacz-data-entity-subset.bin'), m).event.entries, 1)
  assert.deepEqual(p.entity(42), { 'tacz:is_bolting': true })
  p.close()
})

test('container snapshots use typed ItemStacks and exact VarLong counters with at most 27 rows', () => {
  const p = createTaczProjection()
  const entry = bytes(7, 1, 8, 1, 0, 0x80, 2, 3)
  const frame = (num, row = entry) => Buffer.concat([bytes(38, 4, 50, 1, num), ...Array(num).fill(row)])
  assert.deepEqual(p.read(frame(27)), { event: { type: 'tacz-container', entries: 27 } })
  assert.deepEqual(p.container.rows[0], { id: 7, sample: { item: 8, count: 1, data: null }, count: 256n, remaining: 3n })
  assert.equal(p.container.used, 1n)
  assert.ok(Object.isFrozen(p.container.rows[0].sample))
  const previous = p.container
  const neg = bytes(255, 255, 255, 255, 255, 255, 255, 255, 255, 1)
  for (const bad of [frame(28), bytes(38, 1, 0, 0, 0, 1), Buffer.concat([bytes(38, 0, 1), neg, bytes(0)]),
    frame(1, bytes(0, 0, 1, 1)), frame(1, bytes(0, 1, 0, 1, 0, 1, 1)), frame(1, bytes(0, 1, 3, 0, 0, 1, 1)),
    frame(1, bytes(0, 1, 3, 1, 0, 0, 1)), frame(1, Buffer.concat([bytes(0, 1, 3, 1, 0, 1), neg])),
    frame(1).subarray(0, -1)]) {
    assert.throws(() => p.read(bad))
    assert.equal(p.container, previous)
  }
  assert.equal(p.read(frame(0)).event.entries, 0)
  assert.equal(p.container.rows.length, 0)
  p.close()
  assert.equal(p.container, undefined)
})

test('disconnect and reconnect: ID reuse does not leak mapping, entities, clock, menu, assets or a partial transfer', () => {
  const a = createTaczProjection()
  const b = createTaczProjection()
  const ma = login(2)
  const mb = login(4)
  const update = bytes(22, 5, 1, 0, 1) // key 0: different stock booleans on each LOGIN
  const [first, last] = packets(raw(randomBytes(PART_BYTES + 1024).toString('base64')))
  assert.ok(last)
  a.read(update, ma)
  a.read(bytes(31))
  a.read(bytes(38, 1, 9, 0, 0))
  a.read(packets(raw('old'))[0])
  assert.equal(a.read(first).event.allPartsObserved, false)
  assert.deepEqual(a.entity(5), { 'tacz:is_bolting': true })
  assert.equal(a.resource(14, 'demo:one'), 'old')
  assert.ok(a.container && a.baseTimestamp >= 100000)
  function empty (projection) {
    assert.equal(projection.entity(5), undefined)
    assert.equal(projection.resource(14, 'demo:one'), undefined)
    assert.equal(projection.container, undefined)
    assert.equal(projection.baseTimestamp, undefined)
  }
  empty(b)
  a.close()
  a.close()
  empty(a)
  for (const frame of [update, last, bytes(31), bytes(38, 1, 9, 0, 0)]) assert.throws(() => a.read(frame, ma), /closed/)
  assert.throws(() => b.read(last), /Out-of-order/)
  assert.throws(() => b.read(update), /LOGIN mapping/)
  empty(b)
  b.read(update, mb)
  assert.deepEqual(b.entity(5), { 'tacz:is_aiming': true })
  assert.throws(() => b.read(update, ma), /Changed/)
  assert.deepEqual(b.read(bytes(31)).reply, bytes(32))
  b.read(packets(raw('new'))[0])
  assert.equal(b.resource(14, 'demo:one'), 'new')
  a.close()
  assert.deepEqual(b.entity(5), { 'tacz:is_aiming': true })
  empty(a)
  b.close()
  empty(b)
})
