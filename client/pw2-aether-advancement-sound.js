'use strict'

const PW2_AETHER_ADVANCEMENT_SOUND_REGISTRY = 'aether:advancement_sound_override'
const PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY = 1024
const PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES = 4096
const ROOT = 'aether:enter_aether'
const SILENCE = 'minecraft:intentionally_empty'
const OVERRIDES = Object.freeze({
  'aether:bronze_dungeon': Object.freeze({ priority: 10, sound: 'aether:ui.toast.aether_bronze' }),
  'aether:empty': Object.freeze({ priority: 10, sound: SILENCE }),
  'aether:general': Object.freeze({ priority: 0, sound: 'aether:ui.toast.aether_general' }),
  'aether:gold_dungeon': Object.freeze({ priority: 10, sound: 'aether:ui.toast.aether_gold' }),
  'aether:silver_dungeon': Object.freeze({ priority: 10, sound: 'aether:ui.toast.aether_silver' })
})
const PATH_OVERRIDES = Object.freeze({
  bronze_dungeon: 'aether:bronze_dungeon',
  enter_aether: 'aether:empty',
  gold_dungeon: 'aether:gold_dungeon',
  silver_dungeon: 'aether:silver_dungeon'
})
const CASES = Object.freeze({
  'aether:enter_aether': 'aether:empty',
  'aether:blue_aercloud': 'aether:general',
  'aether:bronze_dungeon': 'aether:bronze_dungeon',
  'aether:silver_dungeon': 'aether:silver_dungeon',
  'aether:gold_dungeon': 'aether:gold_dungeon',
  'minecraft:story/root': null,
  'fixture:bronze_dungeon': 'aether:bronze_dungeon',
  'fixture:enter_aether': 'aether:empty'
})
const PW2_AETHER_ADVANCEMENT_SOUND_NAMES = Object.freeze(Object.keys(OVERRIDES))
const PW2_AETHER_ADVANCEMENT_SOUND_CASES = Object.freeze(Object.keys(CASES))

function fail (message) {
  throw new Error('Invalid PW2 Aether advancement sound proof: ' + message)
}

function rows (buffer, max, header, names, width, source) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > max) fail(source + ' size')
  const lines = buffer.toString('latin1').split('\n')
  if (lines.shift() !== header || lines.pop() !== '' || lines.length !== names.length) fail(source + ' table')
  return lines.map((line, index) => {
    const row = line.split('\t')
    if (row.length !== width || row[0] !== names[index]) fail(source + ' row name or order')
    return row
  })
}

function validName (name) {
  return typeof name === 'string' && name.length <= 256 && /^[a-z0-9_.-]+:[a-z0-9_/.\-]+(?![\s\S])/.test(name)
}

function readId (id) {
  if (!/^(0|[1-9][0-9]{0,9})(?![\s\S])/.test(id) || Number(id) > 0x7fffffff) fail('override ID')
  return Number(id)
}

function checkedParents (name, parents) {
  if (!validName(name) || !Array.isArray(parents) || parents.length > 64) fail('advancement ancestry bounds')
  const seen = new Set([name])
  for (const parent of parents) {
    if (!validName(parent) || seen.has(parent)) fail('invalid or cyclic advancement ancestry')
    seen.add(parent)
  }
  return seen
}

// The stock override table has one complete-ID ancestry predicate (including
// the advancement itself) at priority 0, and four mutually exclusive path-only
// predicates at priority 10. This is a detached projection, not a toast, sound,
// progression consumer, general-purpose Forge registry implementation, or login.
function makePw2AetherAdvancementSoundInstaller (authorityTsv, casesTsv) {
  const byName = new Map()
  const byId = new Map()
  for (const [name, rawId, priority, sound] of rows(authorityTsv, PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY,
    'override\tid\tpriority\tsound', PW2_AETHER_ADVANCEMENT_SOUND_NAMES, 4, 'native authority')) {
    const expected = OVERRIDES[name]
    const id = readId(rawId)
    if (byId.has(id) || String(expected.priority) !== priority || expected.sound !== sound) {
      fail('native override identity, priority or sound mismatch: ' + name)
    }
    const record = Object.freeze({ name, id, priority: expected.priority, sound, intentionalSilence: sound === SILENCE })
    byName.set(name, record)
    byId.set(id, record)
  }

  function select (name, parents) {
    const ancestors = checkedParents(name, parents)
    const path = name.slice(name.indexOf(':') + 1)
    if (Object.hasOwn(PATH_OVERRIDES, path)) return byName.get(PATH_OVERRIDES[path])
    return ancestors.has(ROOT) ? byName.get('aether:general') : null
  }

  const cases = new Map()
  for (const [advancement, rawParents, winner, sound] of rows(casesTsv, PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES,
    'advancement\tparents\twinner\tsound', PW2_AETHER_ADVANCEMENT_SOUND_CASES, 4, 'native selectors')) {
    const parents = Object.freeze(rawParents === '-' ? [] : rawParents.split(','))
    const selected = select(advancement, parents)
    // Require a real precedence case rather than an unconditional path shortcut
    // accidentally passing isolated, parentless dungeon samples.
    if ((advancement === 'aether:blue_aercloud' || advancement.endsWith('_dungeon') && advancement.startsWith('aether:')) &&
        !parents.includes(ROOT)) fail('missing stock Aether ancestry: ' + advancement)
    if ((advancement.startsWith('fixture:') || advancement === 'minecraft:story/root') && parents.length) {
      fail('expected parentless native selector: ' + advancement)
    }
    if ((selected?.name ?? null) !== CASES[advancement] || (selected?.name ?? '-') !== winner ||
        (selected?.sound ?? '-') !== sound) fail('original selector disagrees for ' + advancement)
    cases.set(advancement, Object.freeze({ advancement, parents, selected }))
  }
  // When a case's ancestors include another audited advancement, both
  // records must describe the same tail of the native advancement graph.
  for (const { advancement, parents } of cases.values()) {
    for (const [index, parent] of parents.entries()) {
      const tail = cases.get(parent)?.parents
      if (tail && (tail.length !== parents.length - index - 1 ||
          tail.some((name, position) => name !== parents[index + position + 1]))) {
        fail('inconsistent native ancestry: ' + advancement)
      }
    }
  }

  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== byName.size ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) fail('expected full snapshot without remaps')
    for (const [name, record] of byName) {
      if (snapshot.entries.get(name) !== record.id) fail('snapshot differs from native authority: ' + name)
    }
    return Object.freeze({
      registry: PW2_AETHER_ADVANCEMENT_SOUND_REGISTRY,
      count: byName.size,
      caseCount: cases.size,
      getByName: name => byName.get(name),
      getById: id => byId.get(id),
      getCase: name => cases.get(name),
      select
    })
  }
}

module.exports = {
  PW2_AETHER_ADVANCEMENT_SOUND_REGISTRY,
  PW2_AETHER_ADVANCEMENT_SOUND_NAMES,
  PW2_AETHER_ADVANCEMENT_SOUND_CASES,
  PW2_AETHER_ADVANCEMENT_SOUND_MAX_AUTHORITY,
  PW2_AETHER_ADVANCEMENT_SOUND_MAX_CASES,
  makePw2AetherAdvancementSoundInstaller
}
