'use strict'

// Backpacked 3.0.9 UnlockTracker$Serializer: named, uncompressed compound
// inside Framework's DataEntry. All twelve stock challenges use CountProgressTracker.
// This is not the separate backpacked:play/5 set of recently unlocked IDs.
const challenges = new Set([
  'bamboo_basket', 'cardboard_box', 'cogwheel', 'end_crystal', 'honey_jar', 'mini_chest',
  'piglin_pack', 'rocket', 'sheep_plush', 'trash_can', 'turtle_shell', 'wandering_bag'
].map(path => 'backpacked:' + path))
const catalog = new Set([...challenges, 'backpacked:classic', 'backpacked:standard', 'backpacked:vintage'])
// Original empty-unlocked capture is 647 bytes of NBT. Add each stock ID
// once, with the 16-bit modified-UTF length used by NBT (ASCII keys only).
const MAX_TRACKER_BYTES = [...catalog].reduce((size, id) => size + 2 + id.length, 647)
const invalid = () => { throw new Error('Invalid PW2 Framework unlock_tracker') }
const i32 = r => r.take(4).readInt32BE()
function ascii (r) {
  const n = r.take(2).readUInt16BE()
  if (n > 32) invalid()
  return r.take(n).toString('latin1')
}

function readProgress (r) {
  if (r.byte() !== 10 || i32(r) !== challenges.size) invalid()
  const entries = []
  const seen = new Set()
  for (let i = 0; i < challenges.size; i++) {
    let id, count
    // Compound fields are unordered; the list itself is also map-derived.
    for (let j = 0; j < 2; j++) {
      const tag = r.byte()
      const name = ascii(r)
      if (tag === 8 && name === 'Id' && id === undefined) {
        id = ascii(r)
        if (!challenges.has(id) || seen.has(id)) invalid()
        seen.add(id)
      } else if (tag === 10 && name === 'Data' && count === undefined) {
        if (r.byte() !== 3 || ascii(r) !== 'Count') invalid()
        count = i32(r)
        if (r.byte() !== 0) invalid()
      } else invalid()
    }
    if (r.byte() !== 0) invalid()
    entries.push(Object.freeze({ id, count }))
  }
  return Object.freeze(entries)
}

function readUnlocked (r) {
  const type = r.byte()
  const count = i32(r)
  if (count < 0 || count > catalog.size || type !== (count ? 8 : 0)) invalid()
  const unlocked = new Set()
  for (let i = 0; i < count; i++) {
    const id = ascii(r)
    if (!catalog.has(id) || unlocked.has(id)) invalid()
    unlocked.add(id)
  }
  return Object.freeze([...unlocked])
}

function readFrameworkTracker (r) {
  const start = r.pos
  if (r.byte() !== 10 || ascii(r) !== '') invalid()
  let progress, unlocked
  for (let i = 0; i < 2; i++) {
    if (r.byte() !== 9) invalid()
    const name = ascii(r)
    if (name === 'ProgressTrackers' && !progress) progress = readProgress(r)
    else if (name === 'UnlockedBackpacks' && !unlocked) unlocked = readUnlocked(r)
    else invalid()
  }
  if (r.byte() !== 0 || r.pos - start > MAX_TRACKER_BYTES) invalid()
  return Object.freeze({ progress, unlocked })
}

module.exports = { MAX_TRACKER_BYTES, readFrameworkTracker }
