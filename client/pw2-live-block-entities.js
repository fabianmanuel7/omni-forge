'use strict'

const { createHash } = require('node:crypto')
const { RESOURCE } = require('./codecs')
const { count, namesSha256 } = require('../evidence/fixtures/pw2-block-entity-name-set.json')
const registry = 'minecraft:block_entity_type'

// Identifiers belong to this socket, not to the capture that established the
// stock names. This view is not branded for the detached NBT specimen reader.
function installPw2LiveBlockEntities (snapshot) {
  if (!(snapshot?.entries instanceof Map) || snapshot.entries.size !== count ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Unexpected PW2 block entity snapshot or remappings')
  }
  const names = []
  const byId = new Map()
  const byName = new Map()
  for (const [name, id] of snapshot.entries) {
    if (typeof name !== 'string' || name.length > 256 || !RESOURCE.test(name) || /\s/.test(name) ||
        !Number.isSafeInteger(id) || id < 0 || id > 0x7fffffff || byId.has(id)) {
      throw new Error('Invalid PW2 block entity name or duplicate/invalid numeric ID')
    }
    const row = Object.freeze({ id, name })
    byId.set(id, row)
    byName.set(name, row)
    names.push(name)
  }
  if (createHash('sha256').update(names.sort().join('\n') + '\n', 'ascii').digest('hex') !== namesSha256) {
    throw new Error('Unrecognized PW2 block entity name set')
  }
  return Object.freeze({ registry, count, getById: id => byId.get(id), getByName: name => byName.get(name) })
}

module.exports = { installPw2LiveBlockEntities }
