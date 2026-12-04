'use strict'

const { Reader, RESOURCE, list, str } = require('../codecs')

const EARLY_REGISTRATION = 'fabric_networking_api_v1:early_registration'
const REGISTER = 'minecraft:register'
const UNREGISTER = 'minecraft:unregister'
const FABRIC_NETWORK_JAR_SHA256 = '4b1738c13e90ac5464ef6b06530dac72422c932985d52b44df83869557f43af5'
const MAX_CHANNELS = 2048
const MAX_CHANNEL_BYTES = 128 * 1024

function checkedChannelList (names) {
  if (!Array.isArray(names) || names.length > MAX_CHANNELS) throw new Error('Invalid Fabric channel list')
  const seen = new Set()
  for (const name of names) {
    if (typeof name !== 'string' || name.length > 512 || !RESOURCE.test(name) || seen.has(name)) {
      throw new Error('Invalid or duplicate Fabric channel identifier')
    }
    seen.add(name)
  }
  return Object.freeze([...seen])
}

function checkPayload (payload) {
  if (!Buffer.isBuffer(payload) || payload.length > MAX_CHANNEL_BYTES) throw new Error('Invalid Fabric registration length')
}

function decodeFabricEarlyRegistration (payload) {
  checkPayload(payload)
  const r = new Reader(payload)
  const names = checkedChannelList(r.list(input => input.resource(), MAX_CHANNELS))
  r.finish()
  return names
}

function encodeFabricEarlyRegistration (names) {
  const encoded = list(checkedChannelList(names), str)
  checkPayload(encoded)
  return encoded
}

function decodeFabricPlayRegistration (payload) {
  checkPayload(payload)
  if (payload.length === 0) return Object.freeze([])
  if (payload.some(value => value > 127)) throw new Error('Fabric play registration must be ASCII')
  return checkedChannelList(payload.toString('ascii').split('\0'))
}

function encodeFabricPlayRegistration (names) {
  const channels = checkedChannelList(names)
  if (!channels.length) return null // original Java emits no PLAY frame for an empty registry
  const encoded = Buffer.from(channels.join('\0'), 'ascii')
  checkPayload(encoded)
  return encoded
}

function createPackFabricNetworkingSession ({ receivers = new Map() } = {}) {
  if (!(receivers instanceof Map)) throw new Error('Expected locally implemented Fabric receiver Map')
  const local = new Map(receivers)
  const supported = checkedChannelList([...local.keys()])
  for (const [name, receive] of local) {
    if (typeof receive !== 'function' || [REGISTER, UNREGISTER, EARLY_REGISTRATION].includes(name)) {
      throw new Error('Fabric receiver must be a real local application handler: ' + name)
    }
  }
  let earlyNotice = null
  let remote = new Set()
  return Object.freeze({
    login (body) {
      if (earlyNotice !== null) throw new Error('Repeated Fabric early registration query')
      const decoded = decodeFabricEarlyRegistration(body)
      const reply = encodeFabricEarlyRegistration(supported)
      earlyNotice = decoded
      remote = new Set(decoded)
      // The outer vanilla login/plugin response belongs to the caller.
      // The remote channel list is never reflected or activated locally.
      return reply
    },
    playRegistration (channel, body) {
      if (channel !== REGISTER && channel !== UNREGISTER) throw new Error('Unknown Fabric play registration channel')
      const next = new Set(remote)
      for (const name of decodeFabricPlayRegistration(body)) {
        if (channel === REGISTER) next.add(name)
        else next.delete(name)
      }
      if (next.size > MAX_CHANNELS) throw new Error('Fabric remote channel limit')
      remote = next
    },
    receivePlay (channel, body, ...context) {
      const receive = local.get(channel)
      if (!receive) throw new Error('No local raw Fabric play handler for ' + channel)
      return receive(body, ...context)
    },
    localPlayRegistration: () => encodeFabricPlayRegistration(supported),
    state: () => ({ earlyNotice, receiveChannels: supported, remoteChannels: [...remote] })
  })
}

module.exports = { EARLY_REGISTRATION, REGISTER, UNREGISTER, FABRIC_NETWORK_JAR_SHA256,
  decodeFabricEarlyRegistration, encodeFabricEarlyRegistration,
  decodeFabricPlayRegistration, encodeFabricPlayRegistration, createPackFabricNetworkingSession }
