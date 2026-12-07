'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const nbt = require('prismarine-nbt')
const { datapackRegistries: advertised } = require('../evidence/fixtures/pw2-stock-login-requirements.json')
const { decodePw2DatapackSet } = require('../client/addons/pw2-datapack-set')

const lab = process.env.OMNI_PW2_REMAP_FRAMES_B
const maximum = 1024 * 1024

function parseFullNbt (bytes) {
  if (bytes.length < 4 || bytes.length > maximum) throw new Error('Invalid full codec size')
  const frame = nbt.proto.parsePacketBuffer('nbt', bytes)
  if (frame.metadata.size !== bytes.length) throw new Error('Unexpected trailing full codec data')
  // The parser can infer compound ends at EOF. Verify the exact canonical
  // stock fixture with its encoder too; this is not in the session hot path.
  if (!nbt.proto.createPacketBuffer('nbt', frame.data).equals(bytes)) throw new Error('Malformed full codec encoding')
  return frame.data
}

function visitObjects (value, visit, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object' || seen.has(value)) return
  seen.add(value)
  visit(value)
  if (ArrayBuffer.isView(value)) return
  for (const child of value instanceof Map ? value.values() : Object.values(value)) visitObjects(child, visit, seen)
}

test('one stock Forge full dimension codec supplies all 56 detached PW2 mod registries', { skip: !lab }, () => {
  const file = path.join(lab, 'full-dimension-codec.nbt')
  const size = fs.statSync(file).size
  assert.ok(size >= 4 && size < maximum)
  const bytes = fs.readFileSync(file)
  assert.equal(bytes.length, size)
  assert.throws(() => parseFullNbt(Buffer.concat([bytes, Buffer.of(0)])), /trailing/)
  assert.throws(() => parseFullNbt(bytes.subarray(0, -1)), /malformed|trailing|read error/i)
  const codec = parseFullNbt(bytes)
  const projected = decodePw2DatapackSet(codec, advertised)

  assert.equal(Object.keys(codec.value).length, 62)
  assert.deepEqual(new Set(projected.keys()), new Set(advertised))
  let total = 0
  let naturalist = 0
  for (const [key, { byId, byName }] of projected) {
    const wire = codec.value[key].value.value.value.value
    assert.equal(byId.size, wire.length, key)
    assert.equal(byName.size, wire.length, key)
    for (const { id, name } of wire) {
      const row = byId.get(id.value)
      assert.ok(row, key)
      assert.equal(row.id, id.value, key)
      assert.equal(row.name, name.value, key)
      assert.equal(byName.get(name.value), row, key)
    }
    total += wire.length
    if (key.startsWith('naturalist:')) naturalist += wire.length
  }
  assert.equal(total, 339)
  assert.equal(naturalist, 99)
  const inputObjects = new WeakSet()
  visitObjects(codec, object => inputObjects.add(object))
  visitObjects(projected, object => assert.ok(!inputObjects.has(object), 'projection must not hold raw NBT objects'))
})
