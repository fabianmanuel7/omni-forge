'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { createDeserializer } = require('minecraft-protocol/src/transforms/serializer')
const { normalize, readPw2PhysicalPlayLogin, runSession } = require('./session')
const { list, str, integer } = require('./codecs')
const { createPw2CandidateProfile } = require('./pw2-candidate-profile')
const { compactStatus } = require('../tests/forge-fixture')
const stock = require('../evidence/prehistoric-world-2-9.3.0.json').inventory

const candidate = createPw2CandidateProfile()
const opts = { host: '127.0.0.1', username: 'PW2OfflineLab', localTest: true, diagnosticJoin: true,
  pw2LiveDatapacks: true, profile: candidate.profile }

test('PW2 live datapack sync is restricted to the isolated stock candidate', async () => {
  assert.equal(normalize(opts).pw2LiveDatapacks, true)
  for (const altered of [{ host: '::1' }, { host: 'example.org' }, { guestAuth: true }, { vanilla: true },
    { pw2LiveDatapacks: 1 }, { localTest: false }, { diagnosticJoin: false }, { profile: {} }]) {
    assert.throws(() => normalize({ ...opts, ...altered }))
  }
  const inventory = { mods: stock.mods.map(([id, marker]) => ({ id, marker: marker ?? undefined })),
    channels: stock.channels.map(([res, version, required]) => ({ res, version, required })) }
  const drift = inventory.mods.find(m => m.marker !== undefined)
  drift.marker += '.changed'
  let constructed = false
  await assert.rejects(runSession(opts, { handlers: candidate.handlers, protocol: {
    async ping () { return { version: { protocol: 763 }, forgeData: { fmlNetworkVersion: 3, d: compactStatus(inventory) } } },
    createClient () { constructed = true }
  } }), { code: 'PW2_STOCK_INVENTORY_MISMATCH' })
  assert.equal(constructed, false)
})

test('original parser emits the full login packet: only its complete unmodified wire field is consumed', () => {
  const world = 'minecraft:overworld'
  const nbt = Buffer.from('0a000000', 'hex')
  const full = Buffer.concat([Buffer.from([0x28, 0, 0, 0, 42, 0, 1, 0xff]), list([world], str), nbt, str(world),
    str(world), Buffer.alloc(8), integer(20), integer(6), integer(5), Buffer.from([0, 1, 0, 0, 0]), integer(0)])
  const parsed = createDeserializer({ state: 'play', version: '1.20.1', noErrorLogging: true }).parsePacketBuffer(full)
  const packet = parsed.data.params
  const wire = { meta: { ...parsed.metadata, name: parsed.data.name, state: 'play' }, raw: parsed.buffer, full: parsed.fullBuffer }
  const projected = readPw2PhysicalPlayLogin(packet, wire)
  assert.deepEqual(projected, { dimensionCodec: nbt })
  assert.notEqual(projected.dimensionCodec, packet.dimensionCodec)
  const trailing = Buffer.concat([full, Buffer.of(0)])
  for (const bad of [undefined, {}, { ...wire, meta: { ...wire.meta, state: 'login' } },
    { ...wire, meta: { ...wire.meta, size: full.length - 1 } },
    { ...wire, raw: trailing.subarray(0, -1), full: trailing },
    { ...wire, full: Buffer.from(full) }, { ...wire, raw: full.subarray(1), full: full.subarray(1) }]) {
    assert.throws(() => readPw2PhysicalPlayLogin(packet, bad), { code: 'INVALID_DATAPACK_REGISTRY' })
  }
  assert.throws(() => readPw2PhysicalPlayLogin({ ...packet, entityId: 43 }, wire), { code: 'INVALID_DATAPACK_REGISTRY' })
})
