'use strict'

const { RESOURCE } = require('../codecs')
const { blockPos, decodeRailBody, finiteDouble, i32, signedVarInt, uuid, vec } = require('./create-rail-wire')

const MAX_RECORDS = 16384
const MAX_DIMENSIONS = 512
const MAX_GRAPH_STATES = 4096
const MAX_STATE_NODES = 65536
const MAX_STATE_EDGES = 131072
const SWITCH_STATES = Object.freeze(['normal', 'reverse_left', 'reverse_right'])

function unique (records, key, what) {
  if (new Set(records.map(key)).size !== records.length) throw new Error('Duplicate Create rail ' + what)
  return records
}

function readDimensions (r) {
  const size = i32(r)
  if (size < 0 || size > MAX_DIMENSIONS) throw new Error('Invalid Create rail dimension palette size')
  return unique(Array.from({ length: size }, () => r.resource()), x => x, 'dimension')
}

function nodeLocation (r, dims) {
  const x = signedVarInt(r)
  const y = r.take(2).readInt16BE(0)
  const z = signedVarInt(r)
  const yOffsetPixels = signedVarInt(r)
  const paletteIndex = r.count(MAX_DIMENSIONS - 1)
  if (paletteIndex >= dims.length) throw new Error('Missing Create rail palette index ' + paletteIndex)
  return { x, y, z, yOffsetPixels, dimension: dims[paletteIndex] }
}

function material (r) {
  const value = r.string(512)
  if (value.trim() === '') return 'create:andesite'
  if (!RESOURCE.test(value)) throw new Error('Invalid Create rail material resource')
  return value
}

function curve (r, steamRails) {
  const pair = read => [read(r), read(r)]
  const blockEntityPositions = pair(blockPos)
  const starts = pair(vec)
  const axes = pair(vec)
  const normals = pair(vec)
  const primary = r.bool()
  const hasGirder = r.bool()
  const trackMaterial = material(r)
  const smoothing = r.bool() ? pair(signedVarInt) : null
  const casing = steamRails && r.bool() ? { block: r.resource(), alternate: r.bool() } : null
  return { blockEntityPositions, starts, axes, normals, primary, hasGirder, material: trackMaterial, smoothing, casing }
}

function edgePoint (r, dims, steamRails) {
  const type = r.resource()
  const id = uuid(r)
  const endpoints = [nodeLocation(r, dims), nodeLocation(r, dims)]
  const position = finiteDouble(r)
  const base = { type, id, endpoints, position }
  switch (type) {
    case 'create:signal': {
      const groups = [r.bool() ? uuid(r) : null, r.bool() ? uuid(r) : null]
      // Exact pack Steam 'n' Rails MixinSignalBoundary binary read/write tails.
      const blockEntities = steamRails
        ? [r.list(rr => ({ pos: blockPos(rr), value: rr.bool() }), MAX_RECORDS), r.list(rr => ({ pos: blockPos(rr), value: rr.bool() }), MAX_RECORDS)]
        : null
      return { ...base, groups, blockEntities }
    }
    case 'create:station': {
      const name = r.string(32767)
      const assembling = r.bool()
      const blockEntityPos = r.bool() ? blockPos(r) : null
      const limitEnabled = steamRails ? r.bool() : null
      return { ...base, name, assembling, blockEntityPos, limitEnabled }
    }
    case 'create:observer':
      return { ...base, blockEntityPos: steamRails && r.bool() ? blockPos(r) : null }
  }
  if (steamRails) {
    switch (type) {
      case 'railways:buffer': return base
      case 'railways:coupler': return { ...base, blockEntityPos: r.bool() ? blockPos(r) : null }
      case 'railways:switch': {
        const switchState = SWITCH_STATES[i32(r)]
        if (switchState === undefined) throw new Error('Invalid Create rail switch state')
        return { ...base, switchState, automatic: r.bool(), locked: r.bool(),
          switchPoint: nodeLocation(r, dims), exits: r.list(rr => nodeLocation(rr, dims), MAX_RECORDS) }
      }
    }
  }
  throw new Error('Unimplemented Create rail edge-point type ' + type)
}
const edgeKey = ({ from, to }) => from + ':' + to

function decodeCreateRailGraph (payload, { steamRails = true } = {}) {
  if (steamRails !== true && steamRails !== false) throw new Error('Expected exact rail integration choice')
  return decodeRailBody(payload, 85, r => {
    const graphId = uuid(r)
    const netId = i32(r)
    const deleted = r.bool()
    const fullWipe = r.bool()
    const base = { discriminator: 85, kind: 'rail_graph', graphId, netId, deleted, fullWipe }
    if (deleted) return base
    const dimensions = readDimensions(r)
    const removedNodes = unique(r.list(signedVarInt, MAX_RECORDS), x => x, 'removed node')
    const addedNodes = unique(r.list(rr => ({ id: signedVarInt(rr), location: nodeLocation(rr, dimensions), normal: vec(rr) }), MAX_RECORDS), x => x.id, 'added node')
    const addedEdges = unique(r.list(rr => ({ from: signedVarInt(rr), to: signedVarInt(rr), material: material(rr),
      curve: rr.bool() ? curve(rr, steamRails) : null }), MAX_RECORDS), edgeKey, 'edge')
    const addedEdgePoints = unique(r.list(rr => edgePoint(rr, dimensions, steamRails), MAX_RECORDS), x => x.id, 'edge point')
    const removedEdgePoints = unique(r.list(uuid, MAX_RECORDS), x => x, 'removed edge point')
    const updatedEdgeData = unique(r.list(rr => ({ from: signedVarInt(rr), to: signedVarInt(rr),
      groupType: signedVarInt(rr), ids: rr.list(uuid, MAX_RECORDS) }), MAX_RECORDS), edgeKey, 'edge data')
    const splits = unique(r.list(rr => ({ nodeId: signedVarInt(rr), netId: i32(rr), graphId: uuid(rr) }), MAX_RECORDS), x => x.nodeId, 'split anchor')
    unique(splits, x => x.graphId, 'split UUID')
    unique(splits, x => x.netId, 'split net ID')
    return { ...base, dimensions, removedNodes, addedNodes, addedEdges, addedEdgePoints, removedEdgePoints, updatedEdgeData, splits }
  })
}

const locationKey = n => n.dimension + '/' + n.x + '/' + n.y + '/' + n.z + '/' + n.yOffsetPixels

function splitGraph (primary, splits) {
  if (!splits.length) return [primary]
  const anchors = new Map(splits.map(entry => [entry.nodeId, entry]))
  const neighbors = new Map([...primary.nodes.keys()].map(id => [id, new Set()]))
  for (const { from, to } of primary.edges.values()) {
    neighbors.get(from).add(to)
    neighbors.get(to).add(from)
  }
  const pending = new Set(neighbors.keys())
  const replacement = []
  const ownership = new Map()
  let retainedPrimary = false
  while (pending.size) {
    const first = pending.values().next().value
    const stack = [first]
    const members = new Map()
    let target = null
    pending.delete(first)
    while (stack.length) {
      const id = stack.pop()
      members.set(id, primary.nodes.get(id))
      if (anchors.has(id)) {
        if (target !== null) throw new Error('Ambiguous Create rail split of a single connected component')
        target = anchors.get(id)
        anchors.delete(id)
      }
      for (const neighbor of neighbors.get(id)) {
        if (pending.delete(neighbor)) stack.push(neighbor)
      }
    }
    if (target === null) {
      if (retainedPrimary) throw new Error('Create rail split leaves more than one unassigned component')
      retainedPrimary = true
      target = primary
    }
    const graph = { graphId: target.graphId, netId: target.netId, nodes: members, edges: new Map() }
    for (const id of members.keys()) ownership.set(id, graph)
    replacement.push(graph)
  }
  if (anchors.size || !retainedPrimary) throw new Error('Unresolved Create rail split anchors')
  for (const [key, edge] of primary.edges) ownership.get(edge.from).edges.set(key, edge)
  return replacement
}

// Maintains checksum-relevant geometry and adjacency. Point/UI metadata stays
// in the immutable per-frame event, not an emulated graphical railway world.
function createRailGraphState (options) {
  let graphs = new Map()
  let last = null
  return {
    observe (payload) {
      const packet = decodeCreateRailGraph(payload, options)
      const candidate = new Map(graphs)
      if (packet.deleted) candidate.delete(packet.graphId)
      else {
        const original = packet.fullWipe ? null : graphs.get(packet.graphId)
        if (original && original.netId !== packet.netId) throw new Error('Create rail graph changed its net ID without a wipe')
        const next = { graphId: packet.graphId, netId: packet.netId,
          nodes: new Map(original?.nodes), edges: new Map(original?.edges) }
        const removed = new Set(packet.removedNodes)
        for (const id of removed) next.nodes.delete(id)
        for (const [key, edge] of next.edges) {
          if (removed.has(edge.from) || removed.has(edge.to)) next.edges.delete(key)
        }
        const occupied = new Map([...next.nodes].map(([id, node]) => [locationKey(node.location), id]))
        for (const node of packet.addedNodes) {
          const key = locationKey(node.location)
          const previous = occupied.get(key)
          if (previous !== undefined && previous !== node.id) throw new Error('Conflicting Create rail node location')
          const byId = next.nodes.get(node.id)
          if (byId && locationKey(byId.location) !== key) throw new Error('Conflicting Create rail node ID')
          occupied.set(key, node.id)
          next.nodes.set(node.id, node)
        }
        for (const edge of packet.addedEdges) {
          if (!next.nodes.has(edge.from) || !next.nodes.has(edge.to)) throw new Error('Create rail edge without known endpoints')
          // Adjacency models the actual edge, not graphics or curve details.
          next.edges.set(edgeKey(edge), { from: edge.from, to: edge.to })
        }
        const replacement = splitGraph(next, packet.splits)
        candidate.delete(next.graphId)
        for (const result of replacement) {
          if (candidate.has(result.graphId)) throw new Error('Conflicting retained Create rail graph UUID')
          candidate.set(result.graphId, result)
        }
      }
      let nodes = 0
      let edges = 0
      const uniqueGraphNumbers = new Set()
      if (candidate.size > MAX_GRAPH_STATES) throw new Error('Oversized retained Create rail graphs')
      for (const graph of candidate.values()) {
        if (uniqueGraphNumbers.has(graph.netId)) throw new Error('Duplicate retained Create rail graph net ID')
        uniqueGraphNumbers.add(graph.netId)
        nodes += graph.nodes.size
        edges += graph.edges.size
        if (nodes > MAX_STATE_NODES || edges > MAX_STATE_EDGES) throw new Error('Oversized retained Create rail geometry')
      }
      graphs = candidate
      last = packet
      return packet
    },
    snapshot: () => {
      const rows = new Map()
      for (const graph of graphs.values()) {
        rows.set(graph.netId, new Set(graph.nodes.keys()))
      }
      // The transport has not asserted completion of the authoritative
      // initial graph batch, so this state alone never authorizes repair.
      return { complete: false, graphs: rows, last }
    },
    reset () { graphs.clear(); last = null }
  }
}

module.exports = { decodeCreateRailGraph, createRailGraphState }
