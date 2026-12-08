'use strict'

const { createHash } = require('node:crypto')
const { RESOURCE } = require('./codecs')
const nameSets = require('../evidence/fixtures/pw2-small-registry-name-sets.json')
const AUGMENTS = 'backpacked:augment_types'
const ENFORCEMENT = 'twilightforest:enforcement'
const AE_KEYS = 'ae2:keytypes'
const MAX_FORGE_ID = 0x7fffffff

// Private pinned names-only authorities. Native historical numeric IDs and
// frame order corroborate the audit but are not used by these installers.
function forRegistry (registry, maxId) {
  const { count, namesSha256 } = nameSets[registry]
  return snapshot => {
    if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== count ||
        !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
        !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
        !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
      throw new Error('Unexpected PW2 ' + registry + ' snapshot or remappings')
    }
    const byName = new Map()
    const byId = new Map()
    for (const [name, id] of snapshot.entries) {
      if (byName.size >= count || typeof name !== 'string' || name.length > 256 ||
          !RESOURCE.test(name) || /\s/.test(name) || byName.has(name) ||
          !Number.isSafeInteger(id) || id < 0 || id > maxId || byId.has(id)) {
        throw new Error('Invalid PW2 ' + registry + ' name or duplicate/invalid numeric ID')
      }
      const entry = Object.freeze({ name, id })
      byName.set(name, entry)
      byId.set(id, entry)
    }
    const names = [...byName.keys()].sort().join('\n') + '\n'
    if (byName.size !== count || createHash('sha256').update(names, 'ascii').digest('hex') !== namesSha256) {
      throw new Error('Unrecognized PW2 ' + registry + ' name set')
    }
    // This is a read-only, session-local identity table, not a Forge channel
    // implementation, restriction evaluator or a detached reader witness.
    return Object.freeze({ registry, count, getByName: name => byName.get(name), getById: id => byId.get(id) })
  }
}
const installPw2LiveMenuTypes = forRegistry('minecraft:menu', MAX_FORGE_ID)
const installPw2LiveAugmentTypes = forRegistry(AUGMENTS, MAX_FORGE_ID)
const installPw2LiveEnforcementTypes = forRegistry(ENFORCEMENT, MAX_FORGE_ID)
// The original audited AE key codec admits a nonnegative signed-byte key ID.
const installPw2LiveAeKeyTypes = forRegistry(AE_KEYS, 0x7f)

module.exports = { installPw2LiveMenuTypes, installPw2LiveAugmentTypes, installPw2LiveEnforcementTypes, installPw2LiveAeKeyTypes }
