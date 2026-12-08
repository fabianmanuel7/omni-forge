'use strict'

const { createHash } = require('node:crypto')
const { RESOURCE } = require('./codecs')
const REGISTRY = 'minecraft:entity_type'
const CART = 'lootr:lootr_minecart'
const COUNT = 1216
const NAMES_SHA256 = '73c2ef69724105e8e080651b922905fb2faedb5f1a57bb43bdbda48465e3ebd8'
const owners = new WeakMap()
const installed = new WeakSet()
const claimed = new WeakSet()

// Call from the owner of the accepted Forge snapshot on one connection.
// Never pass a detached atlas as snapshot or a shared/reused session object.
function installPw2WorldEntityTypes (session, snapshot) {
  if (!session || typeof session !== 'object' || installed.has(session) ||
      !(snapshot?.entries instanceof Map) || snapshot.entries.size !== COUNT ||
      !(snapshot.aliases instanceof Map) || snapshot.aliases.size ||
      !(snapshot.overrides instanceof Map) || snapshot.overrides.size ||
      !Array.isArray(snapshot.blocked) || snapshot.blocked.length) {
    throw new Error('Invalid PW2 live entity type owner, snapshot or remappings')
  }
  const byName = new Map()
  const byId = new Map()
  for (const [name, id] of snapshot.entries) {
    if (typeof name !== 'string' || name.length > 256 || /\s/.test(name) || !RESOURCE.test(name) ||
        !Number.isInteger(id) || id < 0 || id > 0x7fffffff || byId.has(id)) {
      throw new Error('Invalid PW2 live entity type row')
    }
    const row = Object.freeze({ name, id })
    byName.set(name, row)
    byId.set(id, row)
  }
  const names = [...byName.keys()].sort().join('\n') + '\n'
  if (!byName.has(CART) || createHash('sha256').update(names, 'ascii').digest('hex') !== NAMES_SHA256) {
    throw new Error('Unexpected PW2 live entity type name set')
  }
  const authority = Object.freeze({ registry: REGISTRY, count: COUNT, getByName: n => byName.get(n), getById: id => byId.get(id) })
  owners.set(authority, session)
  installed.add(session)
  return authority
}

function claimPw2WorldEntityTypes (session, authority) {
  if (!session || owners.get(authority) !== session || claimed.has(authority)) {
    throw new Error('PW2 entity type authority is not unused and from this connection')
  }
  claimed.add(authority)
  return authority
}

module.exports = { installPw2WorldEntityTypes, claimPw2WorldEntityTypes, CART }
