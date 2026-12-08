'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { Reader } = require('../client/codecs')
const { createPw2SmallServerConfigs } = require('../client/addons/pw2-small-server-configs')
const { verifyPw2StockForgeConfigQueue, PW2_CONFIG_QUEUE_MAX_AUTHORITY, PW2_CONFIG_QUEUE_MAX_SUMMARY,
  PW2_CONFIG_QUEUE_MAX_BODIES } = require('../client/pw2-stock-forge-config-queue')

const dig = bytes => createHash('sha256').update(bytes).digest('hex')
const [charge, lost, xp] = ['charginggadgets-server.toml', 'lost_aether_content-server.toml', 'xptome-server.toml']
const elevator = 'elevatorid-server.toml'
const toms = 'toms_storage-server.toml'
const corpse = 'corpse-server.toml'
const quarry = 'quarryplus-server.toml'
const sorter = 'inventorysorter-server.toml'
const corpseDoc = (age, skeleton, time, force, flag) => `death_storage_duration=${age}
[corpse]
skeleton_time=${skeleton}
lie_on_face=${flag}
show_equipment=${!flag}
fall_into_void=${flag}
lava_damage=${!flag}
[corpse.despawn]
force_time=${force}
time=${time}
[corpse.access]
skeleton=${flag}
only_owner=${!flag}`
const lrt = 'lrtactical-server.toml'
const lrtDoc = (d, c, f, m) => '[melee]\nmelee_max_target=' + m + '\n["flash shield"]\nflash_shield_cooldown=' + c +
  '\nflash_shield_max_durability=' + d + '\n[throwable]\nflash_shield_cooldown=' + f
const tomsKeys = ['inventoryConnectorRange', 'onlyTrimsConnect', 'invCableConnectorMaxScanSize',
  'wirelessReach', 'advWirelessRange', 'wirelessTermBeaconLvl', 'wirelessTermBeaconLvlDim', 'invLinkBeaconLvl',
  'invLinkBeaconLvlDim', 'invDupScanSize']
const tomsDoc = values => tomsKeys.map((k, i) => k + '=' + values[i]).join('\n')
const elevatorDoc = (range, points) => '[General]\nsameColor=true\nrange=' + range +
  '\nprecisionTarget=false\nmobSpawn=true\nresetPitchNormal=true\nresetPitchDirectional=false\nuseXP=true\nXPPointsAmount=' + points
const BASE = 'com/electronwill/night-config'
const PINNED = [
  [BASE + '/core/3.6.4/core-3.6.4.jar', '1bc71c67b54ba9c8e5030b3ddaef7dee16ae43fee6850368f76b0cffef819700'],
  [BASE + '/toml/3.6.4/toml-3.6.4.jar', '3cb3d0ef3352e204cda68215fbe41afdc7f56425ef4fd8e84006964a656117d4']
]
function read (f, max) {
  const s = fs.statSync(f)
  if (!s.isFile() || s.size < 1 || s.size > max) throw Error('Invalid fixture size')
  return fs.readFileSync(f)
}
function changed () {
  return [
    [sorter, '[blacklists]\ncontainerBlacklist=["","example.Menu","example.Menu"]\nslotBlacklist=["é","mod:slot"]'],
    [quarry, 'unworkableDimensions=[]'],
    [quarry, 'unworkableDimensions=["minecraft:the_nether","overworld","overworld", ]'],
    [quarry, "unworkableDimensions = [\n 'mod-id:custom/zone', # preserved order\n 'mod-id:custom/zone',\n 'minecraft:overworld'\n]"],
    [charge, '# changed\r\n[general]\r\nchargerMaxEnergy=0\r\n'],
    [charge, '[general]\nchargerMaxEnergy=+2_147_483_647'],
    [elevator, elevatorDoc('3', '1')],
    [elevator, elevatorDoc('4_064', '2147483647')],
    [toms, tomsDoc([4, false, 16, 4, 16, -1, -1, -1, -1, 0])],
    [toms, tomsDoc([256, true, 2147483647, 64, 512, 4, 4, 4, 4, 2147483647])],
    [toms, tomsDoc([17, false, 130, 9, 190, 0, 1, 2, 3, 42])],
    [corpse, corpseDoc('-1', '0', '20', '-1', false)],
    [corpse, corpseDoc('+2147483647', '2147483647', '2_147_483_647', '2147483647', true)],
    [corpse, corpseDoc('12', '31', '23', '0', false)],
    [lrt, lrtDoc('1', '20', '0.01', '1')],
    [lrt, lrtDoc('32767', '32767', '2e0', '512')],
    [lrt, lrtDoc('420', '50', '0.874_125', '24')],
    [lost, '["Animal Tweaks"]\nmutation_animal_sounds=false\nmutation_wing_colors=true'],
    ...[['1', '0.0'], ['2147483647', '1E0'], ['215', '0.12_5'], ['7', '-0.0']].map(([max, percentage]) =>
      [xp, 'retrieve_xp_orbs=true\nstore_until_previous_level=true\nretrieve_until_next_level=false\n' +
        'retrieval_percentage=' + percentage + '\nmax_xp=' + max])
  ].map(([name, s]) => [name, Buffer.from(s)])
}
function projectionDigest (values) {
  const entries = []
  function visit (path, value) {
    for (const [k, v] of Object.entries(value)) {
      const key = path + k
      if (key === 'unworkableDimensions' && Array.isArray(v)) entries.push(key + '=L:' + JSON.stringify(v))
      else if (['blacklists.containerBlacklist', 'blacklists.slotBlacklist'].includes(key) && Array.isArray(v)) {
        entries.push(key + '=S:' + v.length + ':' + v.map(s => Buffer.from(s).toString('hex')).join(','))
      } else if (v && typeof v === 'object') visit(key + '.', v)
      else if (typeof v === 'boolean') entries.push(key + '=B:' + (v ? '1' : '0'))
      else if (key === 'retrieval_percentage' || key === 'throwable.flash_shield_cooldown') {
        const b = Buffer.alloc(8)
        b.writeDoubleBE(v)
        entries.push(key + '=D:' + b.toString('hex'))
      } else if (Number.isInteger(v)) entries.push(key + '=I:' + String(v))
      else throw Error('Unexpected projection type')
    }
  }
  visit('', values)
  return dig(entries.sort().join('\n') + '\n')
}

function verify (queueDir, stockLibraries, java) {
  const tsv = read(path.join(queueDir, 'forge-config-queue.tsv'), PW2_CONFIG_QUEUE_MAX_AUTHORITY)
  const summary = read(path.join(queueDir, 'forge-config-queue-summary.tsv'), PW2_CONFIG_QUEUE_MAX_SUMMARY)
  const bodies = read(path.join(queueDir, 'forge-config-queue-data.bin'), PW2_CONFIG_QUEUE_MAX_BODIES)
  const { receipts } = verifyPw2StockForgeConfigQueue(tsv, summary, bodies)
  const handlers = createPw2SmallServerConfigs().handlers.configurationFiles
  let at = 0
  const docs = []
  for (const { name, bodyBytes } of receipts) {
    const bytes = bodies.subarray(at, at + bodyBytes)
    at += bodyBytes
    if (!Object.hasOwn(handlers, name)) continue
    const r = new Reader(bytes)
    if (r.count(255) !== 4 || r.string(128) !== name) throw Error('Not the named native record')
    docs.push([name, r.bytes(8192)])
    r.finish()
  }
  if (docs.length !== Object.keys(handlers).length) throw Error('Missing native config')
  const changedDocs = changed()
  compareDocs([...docs, ...changedDocs], stockLibraries, java)
  const holderDigest = read(path.join(queueDir, 'toms-config-loaded.sha256'), 65)
  const tomsProjection = handlers[toms].load(docs.find(([name]) => name === toms)[1])
  if (!holderDigest.equals(Buffer.from(projectionDigest(tomsProjection.loaded) + '\n', 'ascii'))) {
    throw Error('Original loaded Tom’s Simple Storage view does not match the decoded SERVER document')
  }
  const lrtDigest = read(path.join(queueDir, 'lrt-config-loaded.sha256'), 65)
  const lrtValues = handlers[lrt].load(docs.find(([name]) => name === lrt)[1])
  if (!lrtDigest.equals(Buffer.from(projectionDigest(lrtValues) + '\n', 'ascii'))) {
    throw Error('Original loaded LRT SERVER holders do not match the decoded document')
  }
  const corpseDigest = read(path.join(queueDir, 'corpse-config-loaded.sha256'), 65)
  const corpseValues = handlers[corpse].load(docs.find(([name]) => name === corpse)[1])
  if (!corpseDigest.equals(Buffer.from(projectionDigest(corpseValues) + '\n', 'ascii'))) {
    throw Error('Original loaded Corpse SERVER holders do not match the decoded document')
  }
  const quarryDigest = read(path.join(queueDir, 'quarryplus-config-loaded.sha256'), 65)
  const quarryValues = handlers[quarry].load(docs.find(([name]) => name === quarry)[1])
  if (!quarryDigest.equals(Buffer.from(projectionDigest(quarryValues) + '\n', 'ascii'))) {
    throw Error('Original loaded QuarryPlus SERVER holder does not match the decoded document')
  }
  return { stockDocuments: docs.length, changedDocuments: changedDocs.length, allFieldsMatchNightConfig: true,
    stockTomsLoadedFieldsMatch: true, stockLrtLoadedFieldsMatch: true, stockCorpseLoadedFieldsMatch: true, stockQuarryPlusLoadedFieldsMatch: true }
}
function compareDocs (docs, stockLibraries, java) {
  const handlers = createPw2SmallServerConfigs().handlers.configurationFiles
  const size = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b }
  const input = Buffer.concat([size(docs.length), ...docs.flatMap(([, b]) => [size(b.length), b])])
  const expected = docs.map(([name, bytes]) => {
    const value = handlers[name].load(bytes)
    return projectionDigest(name === toms ? value.document : name === sorter ? { blacklists: value } : value)
  })
  const cp = PINNED.map(([rel, sha]) => {
    const jar = path.resolve(stockLibraries, rel)
    if (dig(read(jar, 1024 * 1024)) !== sha) throw Error('Wrong NightConfig library')
    return jar
  }).join(path.delimiter)
  const run = spawnSync(java, ['-Xmx96m', '-cp', cp, path.join(__dirname, 'fixtures/pw2-post-login/Pw2SmallServerConfigProbe.java')],
    { input, timeout: 30000, maxBuffer: 4096 })
  if (run.error || run.status !== 0 || run.stdout.toString('ascii') !== expected.join('\n') + '\n') {
    throw Error('Native config type/value comparison failed')
  }
}

if (require.main === module) {
  const [queueDir, stockLibraries, java = 'java'] = process.argv.slice(2)
  if (!queueDir || !stockLibraries) throw Error('Usage: node tools/pw2-small-server-config-crossread.js <native-queue-dir> <stock-libraries-dir> [jdk-java]')
  console.log(JSON.stringify(verify(queueDir, stockLibraries, java)))
}
module.exports = { verify, compareDocs, changed }
