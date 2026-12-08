'use strict'

// Detached, not an fml:play handler. Never calls a factory or installs a menu.
const { createHash } = require('node:crypto')
const { Reader } = require('./codecs')
const { installPw2LiveMenuTypes } = require('./pw2-live-small-registries')
const MAX_PREFIXED_EXTRA = 32600 // NetworkHooks.openScreen checks prefix + bytes.
const MAX_TITLE = 2048 // intentionally smaller than the vanilla component codec
const MAX_FRAME = 1 + 5 + 1 + 2 + MAX_TITLE + MAX_PREFIXED_EXTRA
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const owners = new WeakSet()
const digest = b => createHash('sha256').update(b).digest('hex')
function invalid (what) { throw new Error('Invalid PW2 Forge OpenContainer ' + what) }

// Only single, canonical text/translation properties. Never interpret events,
// rendered text or translations. Unknown richer components are not generic success.
function titleKind (b) {
  const raw = utf8.decode(b)
  const v = JSON.parse(raw)
  if (v === null || typeof v !== 'object' || Array.isArray(v)) invalid('title')
  const keys = Object.keys(v)
  const key = keys[0]
  if (keys.length !== 1 || (key !== 'text' && key !== 'translate') ||
      typeof v[key] !== 'string' || /[\u0000-\u001f\u007f]/u.test(v[key]) ||
      /[\ud800-\udfff]/u.test(v[key]) ||
      (key === 'translate' && !/^[a-z0-9_.:-]{1,256}$/.test(v[key])) ||
      JSON.stringify({ [key]: v[key] }) !== raw) invalid('title form')
  return key
}

// Owner must supply this same connection's accepted Forge menu snapshot; these
// bytes alone cannot authenticate a socket or establish that it reached PLAY.
function createPw2OpenContainerWitness (owner, snapshot) {
  if (!owner || typeof owner !== 'object' || owners.has(owner)) invalid('owner')
  let view = installPw2LiveMenuTypes(snapshot)
  owners.add(owner)
  return Object.freeze({
    observe (sourceOwner, frame) {
      if (!view || sourceOwner !== owner) invalid('connection')
      if (!Buffer.isBuffer(frame) || frame.length > MAX_FRAME) invalid('frame')
      const r = new Reader(frame)
      if (r.byte() !== 1) invalid('discriminator')
      const typeId = r.count(0x7fffffff)
      const row = view.getById(typeId)
      if (!row || view.getByName(row.name) !== row) invalid('menu type')
      const windowId = r.count(100)
      if (!windowId) invalid('window ID')
      const title = r.bytes(MAX_TITLE)
      const kind = titleKind(title)
      const start = r.pos
      const extra = r.bytes(MAX_PREFIXED_EXTRA)
      if (r.pos - start > MAX_PREFIXED_EXTRA) invalid('producer additional-data bound')
      r.finish()
      return Object.freeze({ menu: row.name, typeId, windowId, titleKind: kind, titleBytes: title.length,
        titleSha256: digest(title), extraBytes: extra.length, extraSha256: digest(extra) })
    },
    close () { view = null }
  })
}
module.exports = { createPw2OpenContainerWitness }
