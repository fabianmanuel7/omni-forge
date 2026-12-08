'use strict'

const CHANNEL = 'bountiful:select_bounty'
const VERSION = '1'

// The original client sends only from BountyLongButton#onClickDown. This
// headless profile never drives that screen; it has zero outgoing actions.
// select_bounty is a SERVER message, not a clientbound payload to absorb.
function createPw2BountifulBoardSelectHandler () {
  let closed = false
  return Object.freeze({
    version: VERSION,
    play () {
      if (closed) throw new Error('PW2 Bountiful board session closed')
      throw new Error('Unexpected clientbound PW2 Bountiful board selection')
    },
    disconnect () { closed = true }
  })
}

// Separate detached reader of the *other* original link's canonical output.
// No admission implied: this alone cannot edit a verified real inventory.
function readPw2BountifulCriteria (frame) {
  if (!Buffer.isBuffer(frame) || frame.length < 4 || frame.length > 64 ||
      frame[0] !== 1 || frame[1] !== frame.length - 2) throw new Error('Invalid Bountiful criteria frame')
  const source = frame.toString('latin1', 2)
  const match = /^\{"slot":(0|-?[1-9]\d{0,9}),"objIndex":(0|-?[1-9]\d{0,9})\}$/.exec(source)
  if (!match || match[0].length !== source.length) throw new Error('Invalid Bountiful criteria fields')
  const [slot, objIndex] = [Number(match[1]), Number(match[2])]
  if ((slot | 0) !== slot || (objIndex | 0) !== objIndex) throw new Error('Invalid Bountiful criteria integer')
  return Object.freeze({ slot, objIndex })
}

module.exports = { CHANNEL, VERSION, createPw2BountifulBoardSelectHandler, readPw2BountifulCriteria }
