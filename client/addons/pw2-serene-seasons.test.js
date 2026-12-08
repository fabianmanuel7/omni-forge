'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createHash } = require('node:crypto')
const { closeSync, constants, fstatSync, openSync, readSync } = require('node:fs')
const { join } = require('node:path')
const { integer } = require('../codecs')
const bytes = b => Buffer.concat([integer(b.length), b])
const { CHANNEL, VERSION, NATIVE_FILES, MANIFEST_MAX, MAX_FRAME, decodePw2SereneSeasons,
  verifyPw2SereneSeasonsNativeCapture, createPw2SereneSeasonsSession,
  createPw2LiveSereneSeasonsHandler } = require('./pw2-serene-seasons')

const OVER = 'minecraft:overworld'
const NETHER = 'minecraft:the_nether'
const MIN = -2147483648
const MAX = 2147483647
const cases = [[OVER, MIN], [NETHER, MAX], [OVER, 0]]
function makeFrame (d, ticks) {
  const buf = Buffer.alloc(4)
  buf.writeInt32BE(ticks)
  return Buffer.concat([Buffer.of(1), bytes(Buffer.isBuffer(d) ? d : Buffer.from(d)), buf])
}
const paper = Object.fromEntries(cases.map(([d, t], i) => [NATIVE_FILES[i], makeFrame(d, t)]))
function unitManifest (packets) {
  const rows = cases.map(([d, t], i) => {
    const f = NATIVE_FILES[i]; const p = packets[f]
    return [CHANNEL, VERSION, 1, 'unspecified', f, d, t, p.length, createHash('sha256').update(p).digest('hex')].join('\t')
  })
  return Buffer.from(['channel\tversion\tid\tregisteredDirection\tfile\tdimension\tticks\tbytes\tsha256', ...rows, ''].join('\n'))
}
const manifest = unitManifest(paper)

test('Serene Seasons decoder preserves signed BE32 bounds, zero and a modded dimension', () => {
  for (const [dimension, ticks] of [...cases, ['aether:sky/sub_world', -42]]) {
    assert.deepEqual(decodePw2SereneSeasons(makeFrame(dimension, ticks)), { dimension, ticks })
  }
  const longest = 'x:' + 'a'.repeat(32765)
  const frame = makeFrame(longest, -1)
  assert.equal(frame.length, MAX_FRAME)
  assert.equal(decodePw2SereneSeasons(frame).dimension, longest)
})

test('Serene Seasons rejects wrong IDs, malformed lengths/locations, signed tick truncation and trailing bytes', () => {
  const p = paper[NATIVE_FILES[0]]
  for (let i = 0; i < p.length; i++) assert.throws(() => decodePw2SereneSeasons(p.subarray(0, i)))
  const bad = [new Uint8Array(p), Buffer.concat([Buffer.of(2), p.subarray(1)]),
    Buffer.concat([Buffer.of(0x81, 0), p.subarray(1)]), Buffer.concat([Buffer.of(1, 0x93, 0), p.subarray(2)]),
    Buffer.concat([p, Buffer.of(0)]), Buffer.alloc(MAX_FRAME + 1),
    ...['', 'overworld', ':one', 'a:', 'A:a', 'x:A', 'x:y:z', 'x:y\n', 'x:\u0000', 'x:y🎲', '\ufeff' + OVER,
      Buffer.from([0x78, 0x3a, 0xff]), Buffer.from([0x78, 0x3a, 0xc1, 0xa1])].map(d => makeFrame(d, 1))]
  for (const malformed of bad) assert.throws(() => decodePw2SereneSeasons(malformed))
})

test('Serene Seasons receipt checks the stock discriminator, registration, semantic fields, census and hashes', () => {
  const verify = verifyPw2SereneSeasonsNativeCapture
  const proof = verify(manifest, paper)
  assert.deepEqual(proof.registeredIds, [1])
  assert.equal(proof.responses, 0)
  assert.throws(() => createPw2SereneSeasonsSession({ ...proof }), /verified/)
  assert.throws(() => verify(Buffer.alloc(MANIFEST_MAX + 1), paper), /manifest/)
  assert.throws(() => verify(Buffer.concat([manifest, Buffer.of(0xff)]), paper), /manifest/)
  assert.throws(() => verify(manifest.subarray(0, -1), paper), /census/)
  assert.throws(() => verify(manifest, { ...paper, other: Buffer.alloc(0) }), /census/)
  for (const [from, to] of [['\t1\t1\t', '\t1\t0\t'], ['unspecified', 'PLAY_TO_SERVER'], [CHANNEL, 'other:main']]) {
    assert.throws(() => verify(Buffer.from(manifest.toString().replace(from, to)), paper), /registration/)
  }
  const f = NATIVE_FILES[0]
  const wrong = { ...paper, [f]: makeFrame(OVER, 7) }
  assert.throws(() => verify(manifest, wrong), /hash/)
  assert.throws(() => verify(unitManifest(wrong), wrong), /reader/)
  assert.throws(() => verify(manifest, { ...paper, get [f] () { assert.fail('Getter executed') } }), /hash/)
})

function exercise (proof, packets) {
  const lifecycle = new EventEmitter()
  const a = createPw2SereneSeasonsSession(proof, lifecycle)
  const b = createPw2SereneSeasonsSession(proof)
  const absent = { dimension: null, ticks: null }
  const reports = []
  const inaccessible = new Proxy({}, { get: () => assert.fail('Serene Seasons must not touch the client') })
  const play = p => a.handler.play(p, inaccessible, (...args) => reports.push(args))
  const [oMin, nMax, oZero] = NATIVE_FILES.map(f => packets[f])
  assert.equal(play(oMin), undefined)
  assert.deepEqual(a.getState(), absent)
  a.setCurrentDimension(OVER)
  play(oMin); play(nMax)
  assert.deepEqual(a.getState(), { dimension: OVER, ticks: MIN })
  assert.throws(() => play(oZero.subarray(0, -1)))
  assert.throws(() => a.setCurrentDimension('bad scope'))
  assert.deepEqual(a.getState(), { dimension: OVER, ticks: MIN })
  a.setCurrentDimension(NETHER)
  assert.deepEqual(a.getState(), { dimension: NETHER, ticks: null })
  play(nMax); a.setCurrentDimension(NETHER)
  assert.deepEqual(a.getState(), { dimension: NETHER, ticks: MAX })
  a.setCurrentDimension(OVER)
  assert.deepEqual(a.getState(), { dimension: OVER, ticks: null })
  play(oZero)
  assert.deepEqual(a.getState(), { dimension: OVER, ticks: 0 })
  assert.deepEqual(b.getState(), absent)
  assert.deepEqual(reports.map(([e, r]) => [e, r.applied]), [false, true, false, true, true].map(v => ['pw2_serene_seasons_sync', v]))
  lifecycle.emit('end')
  assert.deepEqual(a.getState(), absent)
  assert.throws(() => play(oZero), /closed/)
  assert.equal(lifecycle.listenerCount('end'), 0)
  b.setCurrentDimension(NETHER); b.setCurrentDimension(null); b.disconnect()
  assert.deepEqual(b.getState(), absent)
  assert.throws(() => b.setCurrentDimension(OVER), /closed/)
}
test('season update requires an existing player in the matching dimension, isolates state and clears it on end', () => {
  exercise(verifyPw2SereneSeasonsNativeCapture(manifest, paper), paper)
})

test('live handler receives only the player dimension state, does not write, and forgets it on reconnect', () => {
  const a = createPw2LiveSereneSeasonsHandler()
  const b = createPw2LiveSereneSeasonsHandler()
  const reports = []
  const dispatch = (handler, frame) => assert.equal(handler.play(frame, null, (_, event) => reports.push(event)), undefined)
  const absent = { dimension: null, ticks: null }
  const [oMin, nMax, oZero] = NATIVE_FILES.map(f => paper[f])
  dispatch(a, oMin)
  assert.deepEqual(a.getState(), absent)
  a.setCurrentDimension(OVER)
  dispatch(a, oMin)
  assert.deepEqual(a.getState(), { dimension: OVER, ticks: MIN })
  dispatch(a, nMax)
  assert.deepEqual(a.getState(), { dimension: OVER, ticks: MIN })
  a.setCurrentDimension(NETHER)
  assert.deepEqual(a.getState(), { dimension: NETHER, ticks: null })
  dispatch(a, nMax)
  assert.throws(() => a.play(Buffer.concat([nMax, Buffer.of(0)]), null, () => assert.fail('malformed dispatch reported')))
  assert.deepEqual(a.getState(), { dimension: NETHER, ticks: MAX })
  a.disconnect()
  a.disconnect()
  assert.deepEqual(a.getState(), absent)
  assert.throws(() => dispatch(a, oZero), /closed/)
  b.setCurrentDimension(OVER)
  assert.deepEqual(b.getState(), { dimension: OVER, ticks: null })
  dispatch(b, oZero)
  assert.deepEqual(b.getState(), { dimension: OVER, ticks: 0 })
  assert.deepEqual(reports.map(r => r.applied), [false, true, false, true, true])
})

const dir = process.env.OMNI_PW2_SERENE_SEASONS_NATIVE_DIR
function readBounded (name, max) {
  const fd = openSync(join(dir, name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = fstatSync(fd)
    assert.ok(stat.isFile() && stat.size > 0 && stat.size <= max)
    const buffer = Buffer.alloc(stat.size + 1)
    let used = 0
    while (used < buffer.length) {
      const n = readSync(fd, buffer, used, buffer.length - used, null)
      if (!n) break
      used += n
    }
    assert.equal(used, stat.size)
    return buffer.subarray(0, used)
  } finally { closeSync(fd) }
}

test('fresh Serene Seasons stock registration, writer and reader agree with the isolated projection', { skip: !dir }, () => {
  const packets = Object.fromEntries(NATIVE_FILES.map(f => [f, readBounded(f, 64)]))
  const proof = verifyPw2SereneSeasonsNativeCapture(readBounded('serene-seasons-native-manifest.tsv', MANIFEST_MAX), packets)
  exercise(proof, packets)
})
