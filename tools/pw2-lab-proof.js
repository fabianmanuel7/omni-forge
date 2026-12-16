'use strict'

// A passive witness for a single, isolated 1.20.1 runSession. The caller
// still owns Forge admission, movement, the clean-close/RSS receipt and any
// second connection. Never retain packet buffers or publish IDs/coordinates.
const { performance } = require('node:perf_hooks')

const int32 = n => Number.isInteger(n) && n >= -0x80000000 && n <= 0x7fffffff
const key = (x, z) => x + ',' + z
const chunkOf = p => key(Math.floor(p.x / 16), Math.floor(p.z / 16))
const xyz = p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)
const angles = p => Number.isFinite(p.yaw) && Number.isFinite(p.pitch)

function isLabKick (reason) {
  // Forge 47.4.20 sends a 1.20.1 JSON chat component. Do not accept a
  // substring, duplicate JSON keys, translations or extra children.
  return reason === '{"text":"PW2-LAB-RECONNECT"}' || reason === '"PW2-LAB-RECONNECT"'
}

function longId (id) {
  // The pinned ProtoDef uses a [signed high, signed low] Array subclass.
  if (Array.isArray(id) && id.length === 2 && int32(id[0]) && int32(id[1])) {
    return (BigInt(id[0]) << 32n) | BigInt(id[1] >>> 0)
  }
  if (typeof id === 'bigint' && BigInt.asIntN(64, id) === id) return id
  if (Number.isSafeInteger(id)) return BigInt(id)
}

function createLabProof (client) {
  const original = client.write
  const ownWrite = Object.hasOwn(client, 'write')
  const chunks = new Set()
  const counts = {
    joined: false, chunks: 0, spawnChunk: false,
    teleports: 0, teleportConfirms: 0, positionEchoes: 0,
    movementPackets: 0, horizontalMoves: 0, keepalives: 0, keepaliveReplies: 0,
    keepaliveAfterMove: false, cleanEnd: false, labKick: false, serverClose: false
  }
  let started, ended, lastAlive, lastChallenge, pendingId, pendingAfterMove, target, lastPosition, issue
  let maxGap = 0, kickedAt
  const reject = reason => { issue ??= reason }
  function receive (p, meta) {
    if (meta?.state !== 'play' || ended !== undefined) return
    if (kickedAt !== undefined) return reject('PLAY packet after server kick')
    if (meta.name === 'login') {
      if (counts.joined || !int32(p.entityId) || !p.worldName) return reject('invalid PLAY login')
      counts.joined = true
      return
    }
    if (!counts.joined) return
    switch (meta.name) {
      case 'map_chunk': {
        if (!int32(p.x) || !int32(p.z) || !Buffer.isBuffer(p.chunkData) || !p.chunkData.length) return reject('invalid chunk')
        counts.chunks++
        const id = key(p.x, p.z)
        if (chunks.size >= 512 && !chunks.has(id)) chunks.delete(chunks.values().next().value)
        chunks.add(id)
        if (target) counts.spawnChunk = chunks.has(chunkOf(target))
        break
      }
      case 'unload_chunk':
        chunks.delete(key(p.chunkX, p.chunkZ))
        if (target) counts.spawnChunk = chunks.has(chunkOf(target))
        break
      case 'position': {
        if (!int32(p.teleportId) || p.teleportId < 0 || !xyz(p) || !angles(p) ||
            !Number.isInteger(p.flags) || p.flags < 0 || p.flags > 31 ||
            (p.flags && !lastPosition)) return reject('invalid or unresolved teleport')
        if (counts.teleports !== counts.positionEchoes) return reject('overlapping teleport')
        started ??= performance.now()
        counts.teleports++
        const value = (k, mask) => p[k] + ((p.flags & mask) ? lastPosition[k] : 0)
        target = {
          id: p.teleportId, x: value('x', 1), y: value('y', 2), z: value('z', 4),
          yaw: Math.fround(value('yaw', 8)), pitch: Math.fround(value('pitch', 16))
        }
        counts.spawnChunk = chunks.has(chunkOf(target))
        // A server correction must not certify an earlier displacement.
        counts.horizontalMoves = 0
        counts.keepaliveAfterMove = false
        pendingAfterMove = false
        break
      }
      case 'keep_alive': {
        if (started === undefined) break
        if (pendingId !== undefined) return reject('missed keepalive reply')
        pendingId = longId(p.keepAliveId)
        if (pendingId === undefined) return reject('invalid keepalive')
        const now = performance.now()
        maxGap = Math.max(maxGap, now - (lastChallenge ?? started))
        lastChallenge = now
        pendingAfterMove = counts.horizontalMoves > 0
        counts.keepalives++
        break
      }
      case 'kick_disconnect': {
        // A kick is not an EOF. Observe it before runSession tears down
        // the socket. minecraft-protocol sets _endReason on client.end()
        // even if its argument is undefined.
        if (started === undefined || !isLabKick(p.reason) || client.ended ||
            Object.hasOwn(client, '_endReason') || client.serializer?.writableEnded ||
            client.socket?.destroyed || client.socket?.writableEnded) return reject('unexpected PLAY disconnect')
        kickedAt = performance.now()
        counts.labKick = true
        break
      }
      case 'disconnect':
      case 'respawn':
        reject('interrupted PLAY session')
    }
  }

  function sent (name, p) {
    if (started === undefined || ended !== undefined) return
    if (kickedAt !== undefined) return reject('write after server kick')
    switch (name) {
      case 'teleport_confirm':
        if (counts.teleports === counts.teleportConfirms || p.teleportId !== target.id) return reject('unexpected teleport confirmation')
        counts.teleportConfirms++
        break
      case 'look':
        if (lastPosition && angles(p)) {
          lastPosition.yaw = Math.fround(p.yaw)
          lastPosition.pitch = Math.fround(p.pitch)
        }
        break
      case 'position':
      case 'position_look': {
        const look = name === 'position_look'
        if (counts.teleports !== counts.teleportConfirms || !xyz(p) || (look && !angles(p)) ||
            typeof p.onGround !== 'boolean') return reject('invalid or premature movement')
        if (counts.positionEchoes !== counts.teleports) {
          if (!look || p.onGround || p.x !== target.x || p.y !== target.y || p.z !== target.z ||
              Math.fround(p.yaw) !== target.yaw || Math.fround(p.pitch) !== target.pitch) return reject('missing vanilla position echo')
          counts.positionEchoes++
        } else {
          counts.movementPackets++
          if (counts.spawnChunk && chunks.has(chunkOf(p)) && (p.x !== lastPosition.x || p.z !== lastPosition.z) &&
              Math.hypot(p.x - target.x, p.z - target.z) >= 0.01) counts.horizontalMoves++
        }
        lastPosition = {
          x: p.x, y: p.y, z: p.z,
          yaw: look ? Math.fround(p.yaw) : lastPosition.yaw,
          pitch: look ? Math.fround(p.pitch) : lastPosition.pitch
        }
        break
      }
      case 'keep_alive': {
        if (pendingId === undefined || longId(p.keepAliveId) !== pendingId) return reject('unmatched keepalive reply')
        pendingId = undefined
        counts.keepaliveReplies++
        const now = performance.now()
        maxGap = Math.max(maxGap, now - (lastAlive ?? started))
        lastAlive = now
        if (pendingAfterMove) counts.keepaliveAfterMove = true
      }
    }
  }

  function onPacket (p, meta) {
    try { receive(p, meta) } catch { reject('unreadable inbound evidence') }
  }
  function observeWrite (name, params) {
    const writable = this === client && client.state === 'play' && client.serializer?.writable !== false
    const result = Reflect.apply(original, this, arguments)
    if (writable) {
      try { sent(name, params) } catch { reject('unreadable outbound evidence') }
    }
    return result
  }
  client.prependListener('packet', onPacket)
  client.write = observeWrite
  client.once('end', reason => {
    ended = performance.now()
    counts.cleanEnd = !counts.labKick && reason === 'omni-session-ended'
    counts.serverClose = counts.labKick && reason === 'socketClosed' && !Object.hasOwn(client, '_endReason')
    chunks.clear()
    target = lastPosition = pendingId = undefined
    client.removeListener('packet', onPacket)
    if (client.write === observeWrite) {
      if (ownWrite) client.write = original
      else delete client.write
    }
  })

  function snapshot () {
    // Time spent waiting for TCP cleanup cannot extend a short first run.
    const now = kickedAt ?? ended ?? performance.now()
    const elapsedMs = started === undefined ? 0 : Math.floor(now - started)
    const maxKeepaliveGapMs = Math.ceil(Math.max(maxGap, now - (lastAlive ?? started ?? now), now - (lastChallenge ?? started ?? now)))
    return { ...counts, elapsedMs, maxKeepaliveGapMs, issue: issue ?? null }
  }
  function verify (durationSeconds, serverClose) {
    if (!Number.isInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 900) throw new RangeError('Expected 1–900 seconds')
    // The external console may schedule the lab kick a few ticks early.
    // Allow 5 s at 120 s, never 5 s on a short probe. Normal close is unchanged.
    const tolerance = serverClose ? Math.min(5000, Math.floor(durationSeconds * 1000 / 24)) : 100
    const s = snapshot()
    const reason = issue ||
      (!s.joined && 'no PLAY login') ||
      (!s.teleports || s.teleports !== s.teleportConfirms || s.teleports !== s.positionEchoes ? 'incomplete teleport' : null) ||
      (!s.spawnChunk && 'no spawn chunk') ||
      (!s.horizontalMoves && 'no horizontal movement after echo') ||
      (!s.keepaliveAfterMove || s.keepalives !== s.keepaliveReplies ? 'missing keepalive round-trip' : null) ||
      (s.maxKeepaliveGapMs > 31000 && 'keepalive gap exceeded 31 seconds') ||
      (s.elapsedMs < durationSeconds * 1000 - tolerance && 'session ended early') ||
      (serverClose ? !s.serverClose && 'no verified server kick and close' : !s.cleanEnd && 'no planned session end')
    if (reason) throw new Error('Incomplete PW2 lab evidence: ' + reason)
    return s
  }
  return { snapshot, assertComplete: seconds => verify(seconds, false), assertServerClose: seconds => verify(seconds, true) }
}

module.exports = { createLabProof }
