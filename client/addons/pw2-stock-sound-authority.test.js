'use strict'

const assert = require('node:assert/strict')
const { readFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { Reader, integer, str } = require('../codecs')
const { SOUND_EVENT, SOUND_EVENT_ROWS } = require('./pw2-stock-sound')
const { makePw2SoundEventInstaller, PW2_SOUND_AUTHORITY_MAX, PW2_SOUND_MANIFEST_MAX,
  PW2_SOUND_BODY_MAX, PW2_SOUND_SPECIMENS } = require('./pw2-stock-sound-authority')

const registered = 'create:cardboard_bonk'
const inline = 'omniforge:synthetic_sound'
const header = 'file\tmode\tholder\tname\tregistryId\twireHolder\tbodyBytes\n'

function stockShape (registeredId) {
  const names = Array.from({ length: SOUND_EVENT_ROWS - 1 }, (_, i) => ['test:s' + String(i).padStart(4, '0'), i + 1])
  const rows = [[registered, registeredId], ...names]
  const authority = Buffer.from('name\tid\n' + rows.map(row => row.join('\t') + '\n').join(''))
  const samples = {}
  let manifest = header
  const xyz = Buffer.alloc(12)
  xyz.writeInt32BE(10, 0)
  xyz.writeInt32BE(516, 4)
  xyz.writeInt32BE(-22, 8)
  const tail = Buffer.alloc(16)
  tail.writeFloatBE(0.75, 0)
  tail.writeFloatBE(1.25, 4)
  tail.writeBigInt64BE(0x0102030405060708n, 8)
  const range = Buffer.alloc(4)
  range.writeFloatBE(12.5)
  for (const holder of ['registered', 'inline']) {
    for (const mode of ['position', 'entity']) {
      const file = `stock-sound-${mode}-${holder}.bin`
      const isRegistered = holder === 'registered'
      const info = isRegistered ? [registered, registeredId, registeredId + 1] : [inline, -1, 0]
      const head = isRegistered ? integer(registeredId + 1) : Buffer.concat([Buffer.of(0), str(inline), Buffer.of(1), range])
      const origin = mode === 'position' ? xyz : integer(4242)
      const body = Buffer.concat([head, Buffer.of(4), origin, tail])
      samples[file] = body
      manifest += [file, mode, holder, ...info, body.length].join('\t') + '\n'
    }
  }
  const snapshot = { entries: new Map(rows), aliases: new Map(), overrides: new Map(), blocked: [] }
  return { authority, manifest: Buffer.from(manifest), samples, snapshot }
}

test('exact sound authority requires every row and the original detached four packet semantics', () => {
  for (const id of [0, 65535, 0x7ffffffe]) {
    const { authority, manifest, samples, snapshot } = stockShape(id)
    const install = makePw2SoundEventInstaller(authority, manifest, samples)
    authority.fill(0)
    manifest.fill(0)
    samples[PW2_SOUND_SPECIMENS[0]].fill(0)
    const view = install(snapshot)
    assert.equal(view.registry, SOUND_EVENT)
    assert.equal(view.count, SOUND_EVENT_ROWS)
    assert.deepEqual(view.getById(id), { id, name: registered })
    assert.deepEqual(view.getByName('test:s5002'), { id: 5003, name: 'test:s5002' })
    assert.ok(Object.isFrozen(view))
  }
  const { authority, manifest, samples, snapshot } = stockShape(0)
  const install = makePw2SoundEventInstaller(authority, manifest, samples)
  const nonWitness = 'test:s5002'
  const old = snapshot.entries.get(nonWitness)
  snapshot.entries.delete(nonWitness)
  snapshot.entries.set('falsified:audio', old)
  assert.throws(() => install(snapshot), /differs from original authority/)
  snapshot.entries.delete('falsified:audio')
  snapshot.entries.set(nonWitness, 6000)
  assert.throws(() => install(snapshot), /differs from original authority/)
  snapshot.entries.set(nonWitness, old)
  snapshot.blocked.push(5004)
  assert.throws(() => install(snapshot), /remapping/)
})

test('sound witness rejects corrupted tables, stale writer manifest and dishonest bodies', () => {
  const { authority, manifest, samples, snapshot } = stockShape(0)
  const make = (a = authority, m = manifest, s = samples) => makePw2SoundEventInstaller(a, m, s)
  const replace = (original, before, after) => Buffer.from(original.toString('latin1').replace(before, after), 'latin1')
  for (const body of [
    authority.subarray(0, authority.length - 1), Buffer.concat([Buffer.from('\uFEFF'), authority]),
    replace(authority, 's0001\t2', 's0001\t1'), replace(authority, 's0001\t2', 's0001\t02'),
    replace(authority, 's0001\t2', 's0000\t2'), replace(authority, 's0001\t2', 's0001\t2147483647'),
    replace(authority, 's0001\t2', 's0001\t2\tmore')
  ]) assert.throws(() => make(body), /authority/)
  assert.throws(() => make(replace(authority, 'name\tid\n', 'name\tid\r\n')), /authority/)
  assert.throws(() => make(undefined, stockShape(4242).manifest), /manifest/)
  assert.throws(() => make(undefined, Buffer.concat([manifest, Buffer.of(32)])), /manifest/)
  const missing = { ...samples }
  delete missing[PW2_SOUND_SPECIMENS[0]]
  assert.throws(() => make(undefined, undefined, missing), /all four/)
  const file = PW2_SOUND_SPECIMENS[0]
  assert.throws(() => make(undefined, undefined, { ...samples, [file]: Buffer.alloc(577) }), /oversized/)
  const wrong = Buffer.from(samples[file])
  wrong.writeFloatBE(0.875, wrong.length - 16)
  assert.throws(() => make(undefined, undefined, { ...samples, [file]: wrong })(snapshot), /differs from original writer/)
  assert.throws(() => make(undefined, undefined, { ...samples, get [file] () { throw new Error('must not call') } }), /Expected original/)
})

function sampleFile (root, file, limit) {
  const path = join(root, file)
  const st = statSync(path)
  assert.ok(st.isFile() && st.size > 0 && st.size <= limit, file)
  return readFileSync(path)
}

const capture = process.env.OMNI_PW2_STOCK_SOUND_DIR
test('stock run frame #17 agrees with 5004 native Forge, BuiltIn and holder IDs plus four writers', { skip: !capture }, () => {
  const { readSnapshot } = require('../fml3')
  const authority = sampleFile(capture, 'stock-sound-authority.tsv', PW2_SOUND_AUTHORITY_MAX)
  const manifest = sampleFile(capture, 'stock-sound.tsv', PW2_SOUND_MANIFEST_MAX)
  const samples = Object.fromEntries(PW2_SOUND_SPECIMENS.map(file =>
    [file, sampleFile(capture, file, PW2_SOUND_BODY_MAX)]))
  const r = new Reader(sampleFile(capture, 'forge-registry-17.bin', 1024 * 1024))
  assert.equal(r.byte(), 3)
  assert.equal(r.resource(), SOUND_EVENT)
  assert.equal(r.bool(), true)
  const snapshot = readSnapshot(r)
  const view = makePw2SoundEventInstaller(authority, manifest, samples)(snapshot)
  assert.equal(view.count, 5004)
  assert.equal(view.getById(snapshot.entries.get(registered)).name, registered)
  assert.equal(view.getByName(inline), undefined)
})
