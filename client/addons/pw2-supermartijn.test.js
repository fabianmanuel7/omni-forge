'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { Reader, str } = require('../codecs')
const { CHANNEL, VERSION, decodePw2ConfigLib, makePw2ConfigLibObserver } = require('./pw2-supermartijn')

const [GOLDEN, NONDEFAULT] = readFileSync(path.join(__dirname, 'pw2-supermartijn-writers.hex'), 'ascii').trim()
  .split('\n').map(line => Buffer.from(line, 'hex'))
const settings = new Map()
const r = new Reader(GOLDEN)
r.byte()
r.string(64)
const countOffset = r.pos
const count = r.take(4).readInt32BE()
for (let i = 0; i < count; i++) {
  const n = r.take(4).readInt32BE()
  const keyPos = r.pos
  const key = r.take(n).toString('ascii')
  const lenPos = r.pos
  const len = r.take(4).readInt32BE()
  settings.set(key, { keyPos, lenPos, valuePos: r.pos })
  r.take(len)
}
r.finish()

function modified (edit) {
  const candidate = Buffer.from(GOLDEN)
  edit(candidate)
  return candidate
}

test('exact Better Archeology schema and original ConfigLib Java writer, all 25 entries', () => {
  assert.equal(CHANNEL, 'supermartijn642configlib:sync_configs')
  assert.equal(VERSION, '1.1.8')
  assert.deepEqual(decodePw2ConfigLib(GOLDEN), {
    config: 'betterarcheology-common.toml',
    entries: 25,
    bytes: 1217,
    sha256: '65095af2c87d3441904a251085fcbcfefcb4d728cb440f0cb82329e9ca94e169'
  })
})

test('reordered config settings and legitimate nondefault values stay valid', () => {
  const lengths = [...settings.values()].map((x, i, rows) =>
    [x.keyPos - 4, i + 1 < rows.length ? rows[i + 1].keyPos - 4 : GOLDEN.length])
  const out = Buffer.concat([GOLDEN.subarray(0, countOffset + 4), ...lengths.reverse().map(([a, b]) => GOLDEN.subarray(a, b))])
  assert.equal(decodePw2ConfigLib(out).entries, 25)
  assert.equal(decodePw2ConfigLib(NONDEFAULT).entries, 25)
  assert.equal(NONDEFAULT.readInt32BE(settings.get('Totems.Growth.growthTotemGrowRadius').valuePos), 50)
  assert.equal(NONDEFAULT.readDoubleBE(settings.get('Artifacts.SoaringWinds.soaringWindsBoost').valuePos), 3)
  assert.equal(NONDEFAULT[settings.get('Fossils.guardianFossilEffectsEnabled').valuePos], 0)
  assert.equal(decodePw2ConfigLib(modified(b => b.writeInt32BE(50, settings.get('Totems.Growth.growthTotemGrowRadius').valuePos))).entries, 25)
})

test('rejects changed identifiers, invalid framing and incomplete inputs without retaining them', () => {
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[0] = 1 })), /message ID/)
  assert.throws(() => decodePw2ConfigLib(Buffer.alloc(2049)), /packet length/)
  assert.throws(() => decodePw2ConfigLib(Buffer.concat([
    GOLDEN.subarray(0, 1), str('\uFEFFbetterarcheology-common.toml'), GOLDEN.subarray(countOffset)
  ])), /identifier/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeInt32BE(-1, countOffset))), /setting count/)
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[settings.get('Fossils.fossilEffectsEnabled').keyPos] = 0xff })), /encoding/i)
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[settings.get('Fossils.fossilEffectsEnabled').keyPos] = 0x5a })), /key/)
  for (let n = 0; n < GOLDEN.length; n++) assert.throws(() => decodePw2ConfigLib(GOLDEN.subarray(0, n)))
  assert.throws(() => decodePw2ConfigLib(Buffer.concat([GOLDEN, Buffer.of(0)])), /trailing/)
})

test('rejects duplicate keys, failed serializers and malformed values', () => {
  const original = settings.get('Fossils.chickenFossilEffectsEnabled')
  const other = settings.get('Fossils.guardianFossilEffectsEnabled')
  const dup = Buffer.concat([GOLDEN.subarray(0, other.keyPos - 4),
    GOLDEN.subarray(original.keyPos - 4, original.valuePos + 1), GOLDEN.subarray(other.valuePos + 1)])
  assert.throws(() => decodePw2ConfigLib(dup), /repeated/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeInt32BE(-1, original.lenPos))), /setting length/)
  assert.throws(() => decodePw2ConfigLib(modified(b => { b[original.valuePos] = 9 })), /boolean/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeInt32BE(51, settings.get('Totems.Growth.growthTotemGrowRadius').valuePos))), /validated range/)
  assert.throws(() => decodePw2ConfigLib(modified(b => b.writeDoubleBE(NaN, settings.get('Totems.Torrent.torrentTotemBoost').valuePos))), /validated range/)
})

test('passive observer emits only frozen metadata; no channel response or config data', () => {
  const calls = []
  const observer = makePw2ConfigLibObserver()
  assert.equal(observer.version, VERSION)
  const client = new Proxy({}, { get: () => assert.fail('Observer must not access the client') })
  assert.equal(observer.play(GOLDEN, client, (...args) => calls.push(args)), undefined)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'pw2_configlib_sync_observed')
  assert.ok(Object.isFrozen(calls[0][1]))
  assert.deepEqual(Object.keys(calls[0][1]), ['config', 'entries', 'bytes', 'sha256'])
})
