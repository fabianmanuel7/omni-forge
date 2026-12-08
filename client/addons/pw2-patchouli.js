'use strict'

const { CHANNEL, CHANNEL_VERSION: VERSION, MOD_SHA256, decodePatchouliClientbound } = require('./patchouli')
const entries = Object.freeze(require('./pw2-patchouli-catalog.json'))
const BOOK = 'unusual_prehistory:paleopedia'

// Headless projection of S2C display requests, NOT an unlocked or rendered GUI.
// Entry visibility depends on the player's advancement state; never infer it
// from receipt of an OpenBook packet and never execute embedded page actions.
// Fixed installed resource identity catalog, scoped to the unmodified PW2 pack.
function createPw2LivePatchouliHandler () {
  let closed = false
  let generation = 0
  let request = null
  return Object.freeze({
    version: VERSION,
    play (frame, _client, report = () => {}) {
      if (closed) throw new Error('PW2 Patchouli session closed')
      const message = decodePatchouliClientbound(frame)
      if (message.kind === 'reload') {
        // A reload rebuilds local contents/locks. No old GUI/lock assumption
        // survives. The installed mod resource identities are immutable.
        generation++
        request = null
        report('pw2_patchouli_reloaded', { generation })
        return
      }
      // ClientBookRegistry.displayBookGui checks BookRegistry.books.get before
      // doing anything. Do not retain unknown wire names.
      if (message.book !== BOOK) return
      if (message.entry !== null && !Object.hasOwn(entries, message.entry)) {
        // Original setTopEntry dereferences the looked-up BookEntry. Never
        // accept a non-existent entry as a successful window/selection change.
        throw new Error('Unknown entry in stock PW2 Patchouli book')
      }
      request = Object.freeze({
        book: BOOK, entry: message.entry, page: message.page,
        advancement: message.entry === null ? null : entries[message.entry],
        generation
      })
      report('pw2_patchouli_open_requested', request)
    },
    state: () => Object.freeze({ generation, request }),
    disconnect () { closed = true; request = null; generation = 0 }
  })
}

module.exports = { BOOK, CHANNEL, VERSION, MOD_SHA256, createPw2LivePatchouliHandler }
