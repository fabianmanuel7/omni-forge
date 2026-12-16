'use strict'

const { Reader, RESOURCE } = require('../codecs')
const { createPackArchitecturyAdapter } = require('./pack-architectury-network')
const { packFtbStartupReceivers } = require('./pack-ftb-startup')
const { createKubeJsNetworkReaders } = require('./pack-kubejs-network')
const { createFtbLibraryNetworkReaders } = require('./pack-ftblibrary-network')
const { FTB_QUEST_GRAPH_ID, readPackFtbQuestGraph } = require('./pack-ftb-quest-graph')

// Architectury 9.2.14: UUID.nameUUIDFromBytes(binary class name, UTF-8),
// no dashes. Only the S2C subset of Artifacts 9.5.20 NetworkHandler.
const ARTIFACTS = 'artifacts:networking_channel/'
function artifactRule (r, bool) {
  const name = r.bytes(128).toString('latin1')
  if (!/^artifacts\.[a-z][A-Za-z0-9]*\.[a-z][A-Za-z0-9]*$/.test(name)) throw new Error('Invalid Artifacts game rule')
  // The mod also transmits scaled DoubleValue rules in the integer packet.
  const value = bool ? r.bool() : r.take(4).readInt32BE()
  return { kind: 'artifacts_rule', name, value }
}

function artifactSound (r) {
  const sound = r.resource()
  const volume = r.take(4).readFloatBE()
  const pitch = r.take(4).readFloatBE()
  const seed = r.take(8).readBigInt64BE()
  if (!Number.isFinite(volume) || !Number.isFinite(pitch)) throw new Error('Non-finite Artifacts sound')
  return { kind: 'artifacts_player_sound', sound, volume, pitch, seed }
}

function compact (read) {
  return r => {
    const event = read(r)
    // A headless client does not need to retain player histories, icons
    // or the quest graph. The underlying readers validate the whole frame.
    return { kind: event.kind }
  }
}

function createPw2Architectury ({ itemName = () => undefined } = {}) {
  const ftb = [...packFtbStartupReceivers(), ...createFtbLibraryNetworkReaders({ itemName }),
    [FTB_QUEST_GRAPH_ID, r => readPackFtbQuestGraph(r, { entityVis: true })]]
  let adapter = createPackArchitecturyAdapter({
    inbound: new Map([
      ...ftb.map(([id, read]) => [id, compact(read)]),
      ...createKubeJsNetworkReaders(),
      ['octolib:config_sync', r => require('./pw2-passive-octo').readOcto(r)],
      [ARTIFACTS + '42a7ad70b1cc371599a0eff744096b8a', r => artifactRule(r, true)],
      [ARTIFACTS + '74a5e841822a3a87854ae896a33430d6', r => artifactRule(r, false)],
      [ARTIFACTS + 'ea038224ea783d40b2863f52239e2604', () => ({ kind: 'artifacts_chorus_totem' })],
      [ARTIFACTS + '97ad64b7ecaf33209991c4f031501a58', artifactSound]
    ])
  })
  return Object.freeze({
    play (packet, client, report) {
      if (!adapter) throw new Error('PW2 Architectury receiver closed')
      // Do not let a UTF-8 BOM turn an invalid identifier into a known one.
      if (!RESOURCE.test(new Reader(packet).bytes(512).toString('latin1'))) throw new Error('Invalid PW2 Architectury identifier')
      return adapter.handler.play(packet, client, report)
    },
    close () { adapter = null }
  })
}

module.exports = { createPw2Architectury }
