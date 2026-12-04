import type { Box } from '../types/scene.ts'
import { yardMapLimits as g } from './words.ts'

export type Point = { x: number; y: number }
export type MapTrack = { fork: Point; entry: [Point, Point, Point]; start?: Point; end: Point; back: [Point, Point, Point] }
type Curve = [Point, Point, Point, Point]

export const plateauStart = (track: MapTrack) => track.start ?? track.entry[2]
export const mergeMark = ({track, verdict}: {track: MapTrack; verdict: string}): Point =>
  verdict === 'clash' ? {x: track.end.x + g.signalInset, y: track.end.y} : track.back[2]
export const mergeSignalBox = (at: Point): Box => ({
  x: at.x - g.mergeSignalBox / 2, y: at.y - g.mergeSignalBox / 2, w: g.mergeSignalBox, h: g.mergeSignalBox,
})

const between = (a: Point, b: Point, t: number) => ({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t})

function splitCurve([a,b,c,d]: Curve, t = .5): [Curve, Curve] {
  const ab = between(a, b, t), bc = between(b, c, t), cd = between(c, d, t)
  const left = between(ab, bc, t), right = between(bc, cd, t), middle = between(left, right, t)
  return [[a, ab, left, middle], [middle, right, cd, d]]
}

/** The turnouts are monotone cubics. Subdivide only where their bounds meet the box. */
export function crossesBox(track: MapTrack, box: Box, outgoingOnly = false): boolean {
  const pad = g.lineClearance, x = box.x - pad, y = box.y - pad, w = box.w + 2 * pad, h = box.h + 2 * pad
  const spanMeets = (a: Point, b: Point) => a.x < x + w && b.x > x &&
    Math.min(a.y, b.y) < y + h && Math.max(a.y, b.y) > y
  const inside = (p: Point) => p.x > x && p.x < x + w && p.y > y && p.y < y + h
  function curveMeets(curve: Curve, depth: number): boolean {
    const [a,,,d] = curve
    if (!spanMeets(a, d)) return false
    if (depth === 0 || inside(a) || inside(d)) return true
    return splitCurve(curve).some(half => curveMeets(half, depth - 1))
  }
  const outgoing = !track.start && curveMeets([track.fork, ...track.entry], g.curveChecks)
  return outgoing || !outgoingOnly && (spanMeets(plateauStart(track), track.end) || curveMeets([track.end, ...track.back], g.curveChecks))
}

function findCrossings(a: Curve, b: Curve, hits: number[], depth: number, from = 0, to = 1) {
  const [p,,,q] = a, [r,,,s] = b
  const left = Math.max(p.x, r.x), right = Math.min(q.x, s.x)
  if (left >= right || Math.min(p.y, q.y) > Math.max(r.y, s.y) || Math.min(r.y, s.y) > Math.max(p.y, q.y)) return
  if (!depth) {
    const yAt = (x: number, from: Point, to: Point) => from.y + (to.y - from.y) * (x - from.x) / (to.x - from.x)
    const first = yAt(left, p, q) - yAt(left, r, s), last = yAt(right, p, q) - yAt(right, r, s)
    if (first !== last && first * last <= 0) {
      const x = left + (right - left) * first / (first - last)
      hits.push(from + (to - from) * (x - p.x) / (q.x - p.x))
    }
  } else if (q.x - p.x > s.x - r.x) {
    const [head, tail] = splitCurve(a), mid = (from + to) / 2
    findCrossings(head, b, hits, depth - 1, from, mid)
    findCrossings(tail, b, hits, depth - 1, mid, to)
  } else {
    for (const half of splitCurve(b)) findCrossings(a, half, hits, depth - 1, from, to)
  }
}

function curveSlice(curve: Curve, from: number, to: number) {
  const head = to === 1 ? curve : splitCurve(curve, to)[0]
  return from === 0 ? head : splitCurve(head, from / to)[1]
}

function curveLength(curve: Curve) {
  let previous = curve[0], length = 0
  for (let i = 1; i <= g.curveChecks; i++) {
    const p = splitCurve(curve, i / g.curveChecks)[0][3]
    length += Math.hypot(p.x - previous.x, p.y - previous.y)
    previous = p
  }
  return length
}

/** Slice the return by distance along its centreline. Overlapping casings share one stroke. */
export function mergeCasings(track: MapTrack, others: {track: MapTrack; includeReturn: boolean}[]): Curve[] {
  const back: Curve = [track.end, ...track.back], hits: number[] = []
  for (const {track: other, includeReturn} of others) {
    const start = plateauStart(other)
    if (!other.start) findCrossings(back, [other.fork, ...other.entry], hits, g.curveChecks)
    findCrossings(back, [start, start, other.end, other.end], hits, g.curveChecks)
    if (includeReturn) findCrossings(back, [other.end, ...other.back], hits, g.curveChecks)
  }
  const limit = (hit: number, edge: number) => {
    const distance = (t: number) => curveLength(curveSlice(back, Math.min(hit,t), Math.max(hit,t)))
    if (distance(edge) <= g.mergeCasingReach) return edge
    let inside = hit, outside = edge
    for (let i = 0; i < g.curveChecks; i++) {
      const mid = (inside + outside) / 2
      if (distance(mid) < g.mergeCasingReach) inside = mid
      else outside = mid
    }
    return (inside + outside) / 2
  }
  const ranges: [number, number][] = []
  for (const hit of hits.sort((a,b) => a - b)) {
    const from = limit(hit, 0), to = limit(hit, 1), last = ranges.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else ranges.push([from,to])
  }
  return ranges.map(([from,to]) => curveSlice(back, from, to))
}
