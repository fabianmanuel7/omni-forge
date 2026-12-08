'use strict'

// Exact PW2 9.3.0 factory observations for vanilla AddEntity only. A name alone
// cannot establish a recipient: the world owner additionally checks the
// observed packet, one-shot session registry and current spawn identity.
function lostAetherAnimalKind (name) {
  switch (name) {
    case 'aether:flying_cow':
    case 'aether:phyg':
      return 'lost-aether-wing-holder'
    case 'aether:moa':
    case 'minecraft:cow':
      return 'lost-aether-animal-without-wing-holder'
    default:
      return undefined
  }
}

function validateLostAetherAnimalSpawn (p) {
  if (p.objectData !== 0 ||
      ![p.pitch, p.yaw, p.headPitch].every(n => Number.isInteger(n) && n >= -128 && n <= 127) ||
      ![p.velocity?.x, p.velocity?.y, p.velocity?.z].every(n => Number.isInteger(n) && Math.abs(n) <= 31200)) {
    throw new Error('PW2 Lost Aether: unexpected vanilla animal spawn body')
  }
}

module.exports = { lostAetherAnimalKind, validateLostAetherAnimalSpawn }
