'use strict'

const { Reader } = require('./codecs')

// Only the exact PLAY 763 vanilla OpenScreen frame provides positive
// evidence for Easy Magic. A phase change or opaque UI frame can invalidate
// a view, but neither can establish a current OpenScreen.
function readPw2PhysicalOpenScreen (packet, meta, raw, full) {
  if (meta?.name !== 'open_window' || meta.state !== 'play' || !Buffer.isBuffer(raw) || !Buffer.isBuffer(full) ||
      meta.size !== raw.length || raw.length !== full.length || raw.buffer !== full.buffer || raw.byteOffset !== full.byteOffset) {
    throw new Error('Expected one complete 1.20.1 OpenScreen frame')
  }
  const reader = new Reader(raw)
  if (reader.byte() !== 0x30) throw new Error('Unexpected 1.20.1 OpenScreen packet ID')
  const windowId = reader.count(100)
  const inventoryType = reader.count(0x7fffffff)
  const title = reader.string(262144)
  reader.finish()
  if (windowId < 1 || windowId !== packet?.windowId || inventoryType !== packet.inventoryType || title !== packet.windowTitle) {
    throw new Error('OpenScreen does not match its original packet')
  }
  // The original reader deserializes a Component. Reject malformed JSON
  // before arming the menu, without interpreting or retaining UI text.
  let component
  try { component = JSON.parse(title) } catch { throw new Error('Invalid 1.20.1 OpenScreen title component') }
  if (component === null || (typeof component !== 'string' && typeof component !== 'object') ||
      (Array.isArray(component) && component.length === 0)) throw new Error('Invalid 1.20.1 OpenScreen title component')
  return { windowId, inventoryType }
}

module.exports = { readPw2PhysicalOpenScreen }
