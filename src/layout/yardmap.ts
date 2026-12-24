import type { Actor, Branch, Decision, Yard } from '../../types/yard.ts'
import { branchDim, branchRows, queueLaneFor, verdictOf, type BranchRow } from '../yard-branches.ts'
import type { Box, Scene } from '../../types/scene.ts'
import { answering, bandCard, captionLimits, captionWords, carriageCount, ellipsis, isLeadHat, moveTimes, neonLimits as letters, noDrift, paneRowPx, projectPaneMinHeight, thresholds, words, yardLastSeen, yardMapLimits as g, yardMapWords as w, yardSide } from '../words.ts'
import { titleOf } from '../model.ts'
import { clipCastName, heldOf, isOrchestrator } from '../names.ts'
import { askedByActor, riderAskSince, waitsStopAt } from '../decisions.ts'
import { bandOf, openWaits } from '../tickets.ts'
import { menuOf, pillColumns } from '../answering.ts'
import { orderedOpenWaits, signalTitle } from '../signals.ts'
import { crossesBox, mergeMark, mergeSignalBox, plateauStart, type MapTrack, type Point } from '../yard-track.ts'
import { critterAction, critterArt, sceneBuilder } from './scene.ts'
import { fitLabel, monoScale, neonLettering, neonTitle, restingNeonTitle, roofTagWidth, textAdvance, textWidth } from './text-width.ts'

type Verdict = keyof typeof w.verdict
export { crossesBox, type MapTrack } from '../yard-track.ts'
export type MapSignal = { at: Point; decision?: Decision; title: string; stopAt?: number }
export type MapLabel = { text: string; x: number; y: number; size: number; weight: number; room: number }
type Standing = 'siding' | 'points' | 'queue' | 'release'
export type MapCar = {
  key: string; branch?: Branch; x: number; y: number; w: number; title: string; titleWidth: number
  titleX: number; stage: Standing; id: string; lane: number; narrow: true; reserveSignal: false
  lettering: ReturnType<typeof neonLettering>; rollingTitle: ReturnType<typeof neonTitle>; feetX: number; beam: number
  state: 'work' | 'idle' | 'stop' | 'live'; dim: boolean; hover: string; stopAt?: number
  actor?: Actor; rider?: { feet: Point; art: string[]; tool?: string; running: boolean; outlined: boolean; authored?: true; shared?: true }
}
export type MapSiding = { car: MapCar; track: MapTrack; verdict: Verdict; signal?: MapSignal }
/** Remembered sides in fork order, including sidings temporarily folded by a resize. */
export type SidingOrder = ReadonlyMap<string, -1 | 1>
export type YardMap = Scene & {
  yard: Yard; mid: number; lanes: { cars: MapCar[]; lane: { name: string } }[]
  resorted?: boolean; sidingOrder: SidingOrder
  /** T563: whether the queue's cars grew to their names, and what that was chosen for. */
  way?: 'grown' | 'plain'; wayKey?: string
  sidings: MapSiding[]; queue: MapCar[]; release: MapCar; queueSignal?: MapSignal
  /** Tip identities in order of arrival, including cars behind the overflow count. */
  queueOrder: Map<string, number>
  trunk: MapLabel; legend: (MapLabel & { lane?: number })[]; areas?: MapLabel; key: (MapLabel & { verdict: Verdict })[]
  foot?: MapLabel; overflow?: MapLabel; queueOverflow?: MapLabel; hidden: number; unmanned: number
  topLine?: ReturnType<typeof yardTopLine>
  /** T111 F2: the muted line of a Yard before there is work, and no Release car before the first commit. */
  invite?: MapLabel; noRelease?: true
  /** T96: set on the side form, where main runs down. `flat` is the wide form at the same width, which lays the queue, the release and the labels. */
  side?: { flat: YardMap; rows: SideRow[] }
  native: Scene
}
/** T96: the words beside a side row's car. `asks` stands in for `who` while the branch's question is open. */
export type SideRow = { key: string; title: MapLabel; facts: MapLabel & { verdict: Verdict; word: string }; who?: MapLabel; asks?: MapLabel }

/** The cars drawn: the Release car stands only once there is a commit. */
export const mapCars = (map: Pick<YardMap, 'sidings' | 'queue' | 'release' | 'noRelease'>): MapCar[] =>
  [...map.sidings.map(s => s.car), ...map.queue, ...(map.noRelease ? [] : [map.release])]

const carWidth = g.carWidth
const round = (n: number) => +n.toFixed(2)
const partId = (id: string) => id.replaceAll('%', '%25').replaceAll(':', '%3A')
const overlapsVertically = (a: Box, b: Box) => a.y < b.y + b.h && b.y < a.y + a.h
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && overlapsVertically(a, b)
const carsTooClose = (a: Box, b: Box) => overlaps({ ...a, x: a.x - g.carClearance, w: a.w + 2 * g.carClearance }, b)

/** The trunk name shares its position and type with the title clearance pass. */
function trunkLabel(name: string, mid: number): MapLabel {
  const t = g.trunk, room = g.mainStart - t.roomInset
  // T537: the trunk's letter is the git face's advance (Menlo's on a Mac) where that is wider than `advance`.
  const advance = Math.max(t.advance, textAdvance('0', 'git', 400, 1))
  const size = Math.max(t.minSize, Math.min(t.maxSize, Math.floor(room / (name.length * advance) * 2) / 2))
  const most = Math.floor(room / (size * advance))
  return { text: name.length > most ? name.slice(0, most - 1) + ellipsis : name, x: t.x, y: mid + t.ascent, size, weight: 400, room }
}

type TitleMap = Pick<YardMap, 'width' | 'trunk' | 'sidings' | 'queue' | 'release' | 'noRelease' |
  'queueSignal' | 'legend' | 'areas' | 'key' | 'foot' | 'overflow' | 'queueOverflow' | 'invite'>

/** Fit once against the final seats and the vertically intersecting ink. */
export function yardTitleFits(map: TitleMap) {
  const ink = g.titleInk, cars = mapCars(map)
  const line = (x: number, baseline: number, w: number, size: number): Box =>
    ({ x, y: baseline - size * ink.ascent, w, h: size * (ink.ascent + ink.descent) })
  const box = (x: number, y: number, right: number, bottom: number): Box => ({ x, y, w: right - x, h: bottom - y })
  const obstacles: { bounds: Box; owner?: MapCar }[] = []
  for (const car of cars) {
    obstacles.push({owner:car, bounds:box(car.x, car.y - g.carHeight, car.x + car.w, car.y)})
    const {tag, idX, idY = letters.roofTagBase} = car.lettering
    if (tag) obstacles.push({owner:car, bounds:line(car.x + idX, car.y + idY, roofTagWidth(tag), letters.roofTagSize)})
    if (!car.rider) continue
    const {feet: {x, y}, tool} = car.rider
    obstacles.push({bounds:box(x - ink.riderLeft, y - ink.riderHeight, x + ink.riderRight, y + ink.riderShadow)})
    if (tool) obstacles.push({bounds:box(x + g.tileLeft - ink.tileShadow, y - ink.tileSize,
      x + g.tileLeft + ink.tileSize + ink.tileShadow, y + ink.tileShadow)})
  }
  for (const siding of map.sidings) {
    const {x, y} = mergeMark(siding)
    const bounds = siding.verdict === 'clash' ? box(x - ink.bufferLeft, y - ink.bufferTop, x + ink.bufferRight, y + ink.bufferBottom)
      : box(x - ink.leverLeft, y - ink.leverRise, x + ink.leverRight, y + ink.leverDrop)
    obstacles.push({ bounds })
  }
  for (const signal of [...map.sidings.map(s => s.signal), map.queueSignal]) if (signal) {
    const {x, y} = signal.at
    obstacles.push({bounds:box(x - ink.decisionHalfWidth, y - ink.decisionHeight, x + ink.decisionHalfWidth, y)})
  }
  const {trunk} = map
  obstacles.push({bounds:line(trunk.x, trunk.y, roofTagWidth(trunk.text) * trunk.size / letters.roofTagSize, trunk.size)})
  for (const label of [...map.legend, ...map.key, map.areas, map.overflow, map.foot, map.queueOverflow, map.invite]) if (label?.text)
    obstacles.push({bounds:line(label.x, label.y, label.room, label.size)})
  const titles = cars.filter(car => car.title).map(car =>
    ({ car, bounds: line(car.x + car.titleX, car.y + letters.titleBase, car.titleWidth, letters.titleSize) }))
  return new Map(titles.map(({car, bounds}) => {
    const start = bounds.x
    let end = map.width - g.mainEnd
    for (const other of titles) if (other.car !== car && other.bounds.x > start && overlapsVertically(bounds, other.bounds))
      end = Math.min(end, other.bounds.x - g.titleClearance)
    // T563: on main a resting name stays inside its own car; a siding's still runs over free track (T198).
    const onMain = car.stage === 'queue' || car.stage === 'release'
    // A lever that grazes the tail of a car on main starts left of its name: no cut clears it, so it must not blank the name.
    for (const {owner, bounds: obstacle} of obstacles) if (owner !== car && obstacle.x + obstacle.w > start && overlapsVertically(bounds, obstacle) &&
      !(onMain && obstacle.x <= start))
      end = Math.min(end, obstacle.x - g.titleClearance)
    if (!onMain) return [car, neonTitle(car.title, car.titleWidth, end - start)] as const
    return [car, restingNeonTitle(car.title, car.titleWidth, Math.min(end, car.x + car.w - g.titleRight) - start)] as const
  }))
}

function shortTitle(title: string) {
  const chars = [...title.trim()]
  return chars.length <= g.titleChars ? title.trim() : chars.slice(0, g.titleChars).join('').trimEnd() + ellipsis
}

const roofProfile = (actor: Actor) => actor.look === 'plain' ? undefined : actor.look ?? (actor.kind === 'agent' ? undefined : heldOf(actor))
function carFor(key: string, x: number, y: number, lane: number, stage: Standing, title: string, hover: string,
  id = '', actor?: Actor, dim = false, state: MapCar['state'] = 'idle', branch?: Branch, width: number = carWidth): MapCar {
  const titleWidth = textAdvance(title, 'words', letters.titleWeight, letters.titleSize)
  const job = { title, titleWidth, titleX: g.titleInset, id, narrow: true as const, reserveSignal: false as const }
  // T167: heldShift leaves numberAir px beyond the heldReach of the asking poses while the ticket number still fits from the unshifted seat.
  const place = Math.min(g.feet.max, Math.max(g.feet.min, g.feet.base + roofTagWidth(id)))
  const feet = place + (actor && roofProfile(actor) ? g.heldShift : 0)
  const lettering = { ...neonLettering(job, width, actor ? place : Infinity, g.titleRight), idY: letters.roofTagBase }
  return { ...job, key, x, y, lane, stage, hover, w: width, beam: 13, feetX: x + feet,
    lettering, rollingTitle: { text: lettering.text, length: lettering.length }, state, dim, actor, branch }
}

/** Y12: the flat limits the hull, even if the title needs more room. */
const hullFor = (track: MapTrack) =>
  Math.min(g.hullMax, Math.max(carWidth, Math.floor(track.end.x - track.entry[2].x - g.hullInset)))

function placeBranch(row: BranchRow, track: MapTrack, now: number, cap: (a: Actor) => boolean, limit = Infinity): MapSiding {
  const { branch, ticket, actor, decision, mergeWait, paired, lane, stopAt } = row
  const verdict = verdictOf(branch), tip = track.back[2]
  const curvedStop = mergeWait && verdict !== 'clash' && !paired
  const at = curvedStop ? tip : track.end
  const title = shortTitle(ticket?.title ?? titleOf(branch.name))
  const needed = Math.ceil(textAdvance(title, 'words', letters.titleWeight, letters.titleSize)) + g.titleInset + g.titleRight
  const hull = Math.min(hullFor(track), limit, Math.max(carWidth, needed))
  const x = round(at.x - hull - g.signalGap)
  const dim = branchDim(row,now)
  const state = verdict === 'clash' ? 'stop' : !dim && actor?.status === 'working' && !mergeWait ? 'work' : 'idle'
  const questions = signalTitle(row.waits)
  const hover = [branch.name, ticket?.id, ticket?.title, w.ahead(branch.ahead), w.behind(branch.behind), w.verdict[verdict],
    actor && clipCastName(actor,g.riderTitleChars), dim && actor?.seenAt ? yardLastSeen(now - actor.seenAt) : undefined, questions]
    .filter(Boolean).join(words.separator)
  const car = carFor(branch.name, x, at.y, lane, mergeWait ? 'points' : 'siding',
    title, hover, ticket?.id, actor, dim, state, branch, hull)
  if (actor) {
    const look = actor.status === 'waiting-on-you' ? 'stopped' : dim || actor.status === 'idle' || actor.status === 'failed' ? 'idle' : actor.status
    const age = Math.max(0, now - (actor.statusSince ?? actor.seenAt ?? now)) / thresholds.minuteMs
    const art = critterArt(look, age, cap(actor), roofProfile(actor))
    const tool = actor.codexPose === undefined ? actor.doing?.tool : undefined
    car.rider = {
      feet: {x: car.feetX, y: car.y - g.feet.roof},
      art: [art.body, isLeadHat(art.hat) && art.hat, art.leftArm, art.rightArm, art.face, !isLeadHat(art.hat) && art.hat, art.held].filter(Boolean) as string[],
      tool, running: !!actor.doing && look === 'working', outlined: actor.kind === 'this-chat',
    }
  }
  car.stopAt = stopAt
  // T357: a silent built branch gets the same steady amber signal, with no decision, so it cannot be pressed.
  const signal = decision || row.silent
    ? { at: {x: at.x - g.signalInset, y: curvedStop ? at.y : at.y - g.feet.roof}, ...(decision ? {decision} : {}), title: decision ? questions : w.nobodySignal, stopAt }
    : undefined
  return { track, car, verdict, signal }
}

function geometry(x: number, y: number, mid: number, length: number, scale: number): MapTrack {
  const width = g.entry * scale, end = round(x + length), tip = round(end + g.return * scale)
  const targetY = mid + Math.sign(y - mid) * g.pointsGap
  return {
    fork: {x, y: mid}, entry: [{x: round(x + width * .46), y: mid}, {x: round(x + width * .53), y}, {x: round(x + width), y}],
    end: {x: end, y}, back: [{x: round(end + 21 * scale), y}, {x: round(tip - 18 * scale), y: targetY}, {x: tip, y: targetY}],
  }
}

function carBox(car: Pick<MapCar, 'x' | 'y' | 'w' | 'rider'>): Box {
  const top = car.rider ? g.carHeadroom : g.carHeight + 5
  return { x: car.x, y: car.y - top, w: car.w + g.signalGap, h: top + 6 }
}

/** M4: on a level, opposing ramps cross whenever their open horizontal spans overlap. */
function cutAfter(siding: MapSiding, other: MapSiding): number | undefined {
  const {track} = siding, back = other.track
  if (track.end.y !== back.end.y) return
  const mark = mergeMark(other), box = mergeSignalBox(mark)
  const crosses = track.fork.x < back.back[2].x && track.entry[2].x > back.end.x
  if (crosses || crossesBox({...track, start: undefined}, box, true))
    return round(mark.x + g.cutAfterSignal)
}

/** Place oldest first, using more of the available track when the fleet is sparse.
 * A level can be reused after its return, provided the new fork clears the points. */
function sidingsFor(rows: BranchRow[], width: number, height: number, right: number, lowerRight: number, queueSeats: {x: number; w: number}[],
  now: number, cap: (a: Actor) => boolean, before?: YardMap, order?: SidingOrder): {sidings: MapSiding[]; mid: number; resorted?: true} {
  let mid = before?.mid ?? height / 2
  const first = g.mainStart + g.carGap
  const scale = (width - g.endSpace) / (g.referenceWidth - g.endSpace)
  const offsetAt = (level: number, side: number) => {
    const room = height / 2 - (side < 0 ? g.legendTop + g.carHeadroom : g.legendBottom + g.railClearance)
    const firstLevel = Math.min(g.firstLevel.base + (height - projectPaneMinHeight) * g.firstLevel.perPx, room * g.firstLevel.share)
    return round(mid + side * (firstLevel + (room - firstLevel) * (level - 1) / (g.levels - 1)))
  }
  const floors = [-1, 1].map(side => Array.from({length: g.levels}, (_, i) =>
    [offsetAt(i + 1, side), offsetAt(i + 1, -side)]).flat())
  if (before && before.height !== height) {
    // The shared Tickets height can change on the same poll as an arrival.
    // Keep occupied levels, fitting any remaining levels into the new space.
    const kept = [...new Set(before.sidings.map(s => s.track.end.y))]
    for (const side of [-1,1]) {
      const onSide = (y: number) => Math.sign(y-mid) === side
      const levels = [...new Set([...kept.filter(onSide), ...floors[0].filter(onSide)])].slice(0,g.levels)
      for (const grid of floors) {
        let index = 0
        for (const [i,y] of grid.entries()) if (onSide(y)) grid[i] = levels[index++]
      }
    }
  }
  const lengths = rows.map(row => Math.max(carWidth + g.signalGap + scale * g.entry + g.carGap,
    Math.min(g.longestBranch, g.branchLength + g.lengthPerCommit * row.branch.ahead) * scale))
  const upperMark = (s: MapSiding) => Math.min(carBox(s.car).y, s.track.end.y - g.railClearance,
    s.signal ? s.signal.at.y - g.signalHeight : Infinity)
  const lowerMark = (s: MapSiding) => Math.max(s.car.y, s.track.end.y) + g.railClearance
  const spareBelow = (top:number, bottom:number) => height - g.legendBottom - bottom - (top - g.legendTop)
  const rightAt = (y: number) => y > mid ? Math.min(right, lowerRight) : right
  const tier = round(offsetAt(g.levels, 1) - offsetAt(1, 1))
  const sideOf = (track: MapTrack) => track.end.y < mid ? -1 : 1
  const rowIndices = new Map(rows.map((row, i) => [row.branch.name, i]))
  const ranks = new Map([...(order?.keys() ?? [])].map((name, i) => [name, i]))
  const rankOf = (name: string) => ranks.get(name) ?? Infinity
  const forkBlocked = (track: MapTrack, other: MapTrack) =>
    (track.fork.x >= other.end.x - g.railClearance && track.fork.x < other.back[2].x + g.junctionClearance ||
      track.end.y === other.end.y && track.fork.x < other.back[2].x + g.railClearance && other.fork.x < track.fork.x)
  const trackBlocked = (track: MapTrack, other: MapTrack, cut: number | undefined, otherCut: number | undefined) =>
    Math.abs(track.fork.x - other.fork.x) < g.junctionClearance ||
    cut === undefined && forkBlocked(track, other) || otherCut === undefined && forkBlocked(other, track) ||
    Math.abs(other.back[2].x - track.back[2].x) < g.junctionClearance ||
    // M5: measure the flats left after M4, using the full tier already used for shared track.
    sideOf(track) === sideOf(other) && round(Math.abs(track.end.y - other.end.y)) < tier &&
      other.end.x + g.carClearance > plateauStart(track).x && track.end.x + g.carClearance > plateauStart(other).x
  const carBlocked = (siding: MapSiding, other: MapSiding) => {
    const box = carBox(siding.car), neighbor = carBox(other.car)
    return carsTooClose(box, neighbor) || crossesBox(other.track, box) || crossesBox(siding.track, neighbor)
  }
  // M6: keep other rails and car ink outside both the turnout and any decision signal.
  const signalBlocked = (siding: MapSiding, other: MapSiding) =>
    [mergeMark(siding), ...(siding.signal ? [siding.signal.at] : [])].some(at => {
      const box = mergeSignalBox(at)
      return crossesBox(other.track, box) || overlaps(carBox(other.car), box)
    })
  function fitTrack(siding: MapSiding, occupied: MapSiding[], neighbors = occupied, allowCuts = true) {
    const start = allowCuts ? Math.max(-Infinity, ...neighbors.filter(other => other !== siding).map(other => cutAfter(siding, other) ?? -Infinity)) : -Infinity
    if (start > siding.car.x) return
    if (start !== -Infinity) siding.track.start = {x: start, y: siding.track.end.y}
    if (occupied.some(other => {
      const otherCut = allowCuts || other.track.start ? cutAfter(other, siding) : undefined
      return (otherCut ?? -Infinity) > (other.track.start?.x ?? -Infinity) ||
        trackBlocked(siding.track, other.track, allowCuts ? cutAfter(siding, other) : undefined, otherCut) ||
        signalBlocked(siding, other) || signalBlocked(other, siding) || carBlocked(siding, other)
    })) return
    return siding
  }
  function freeAt(i: number, start: number, occupied: MapSiding[], balance = false, keepOrder = true, allowCuts = false) {
    const name = rows[i].branch.name, preferred = order?.get(name), rank = rankOf(name)
    let end = Infinity
    if (keepOrder && preferred !== undefined) for (const s of occupied) {
      const other = rankOf(s.car.key)
      if (other < rank) start = Math.max(start, s.track.fork.x + g.junctionClearance)
      if (other > rank && other !== Infinity) end = Math.min(end, s.track.fork.x - g.junctionClearance)
    }
    const onSide = (side?: number) => freeOn(i, start, end, occupied, balance, allowCuts, side) ??
      freeOn(i, start, end, occupied, balance, allowCuts, side, carWidth)
    return preferred === undefined ? onSide() : onSide(preferred) ?? onSide(-preferred)
  }

  function freeOn(i: number, start: number, end: number, occupied: MapSiding[], balance: boolean, allowCuts: boolean, side?: number, limit?: number) {
    const top = Math.min(mid - g.carHeight, ...occupied.map(upperMark))
    const bottom = Math.max(mid + g.railClearance, ...occupied.map(lowerMark))
    const junctions = balance ? occupied.flatMap(({track}) => [track.fork.x, track.back[2].x]) : []
    let best: MapSiding | undefined
    let bestGap = -Infinity, balanced = false
    for (let x = start; x <= end && x + lengths[i] + g.return * scale <= right; x += g.railClearance) {
      let cut: MapSiding | undefined
      for (const y of floors[i % floors.length]) {
        if (side !== undefined && Math.sign(y - mid) !== side) continue
        if (balanced && best && y !== best.track.end.y) continue
        if (y - g.carHeadroom < g.legendTop || y + g.railClearance > height - g.legendBottom) continue
        const track = geometry(x, y, mid, lengths[i], scale)
        if (y > mid && track.back[2].x > lowerRight) continue
        if (!allowCuts && !occupied.some(other => other.track.start) &&
          occupied.some(other => trackBlocked(track, other.track, undefined, undefined))) continue
        const siding = fitTrack(placeBranch(rows[i], track, now, cap, limit), occupied, occupied, allowCuts)
        if (!siding) continue
        if (!balance) {
          if (!track.start) return siding
          cut ??= siding
          continue
        }
        const fitsBalance = spareBelow(Math.min(top, upperMark(siding)), Math.max(bottom, lowerMark(siding))) <= g.verticalSlack
        if (!junctions.length) {
          if (fitsBalance) return siding
          best ??= siding
          continue
        }
        // Keep the level the old first-fit scan would choose, then spread on that level.
        if (fitsBalance && !balanced) {
          balanced = true
          best = undefined
          bestGap = -Infinity
        }
        if (best && y !== best.track.end.y) continue
        const tip = track.back[2].x
        const gap = round(Math.min(x - first, rightAt(y) - tip,
          ...junctions.map(point => Math.min(Math.abs(x - point), Math.abs(tip - point)))))
        if (gap > bestGap) {
          best = siding
          bestGap = gap
        }
      }
      if (cut) return cut
    }
    return best
  }

  // Row identity is the ref name. A surviving turnout stays pinned while its
  // car fits, regardless of ticket order, tip recency, or other forks.
  const prior = new Map(before?.sidings.map(s => [s.car.key, s]))
  const needsSiding = (row: BranchRow) => !!(row.actor || row.decision)
  const missesRiderOrSignal = (sidings: MapSiding[], fresh: MapSiding[]) => fresh.some(({car, signal}) =>
    (car.rider || signal) && !sidings.some(s => s.car.key === car.key))
  let fresh: ReturnType<typeof sidingsFor> | undefined
  const freshPlan = () => fresh ??= sidingsFor(rows, width, height, right, lowerRight, queueSeats, now, cap)
  const contains = (sidings: MapSiding[], name: string) => sidings.some(s => s.car.key === name)
  const cuts = (sidings: MapSiding[]) => sidings.filter(s => s.track.start).length
  const savesRamps = (sidings: MapSiding[], alternative: MapSiding[]) =>
    alternative.length === sidings.length && cuts(alternative) < cuts(sidings) &&
    sidings.every(s => contains(alternative, s.car.key))
  const pinned: MapSiding[] = []
  if (before) {
    // Queue growth reserves the main line here. A standing return can keep its
    // coordinates when its car and return rail still clear the queue.
    const queueRoom = carBox({ x: right, y: mid, w: width - right })
    const queueBoxes = queueSeats.map(({x, w}) => carBox({ x, y: mid, w }))
    const blockedByQueue = (siding: MapSiding) => carsTooClose(carBox(siding.car), queueRoom) ||
      queueBoxes.some(box => crossesBox(siding.track, box))
    const newcomers: number[] = []
    const displaced: number[] = []
    const standing: { i: number; old: MapSiding; siding: MapSiding; changed: boolean }[] = []
    const active = new Set(rows.map(row => row.branch.name))
    const survivors = [...prior.values()].filter(s => active.has(s.car.key))
    const oldRight = (before.queue.at(-1)?.x ?? before.queueSignal?.at.x ?? before.release.x) - g.junctionClearance
    const vacancy = survivors.length < prior.size || height > before.height || right > oldRight
    const waiting = before.hidden && !vacancy
      ? new Map(branchRows(before.yard).filter(row => row.active).map(row => [row.branch.name, row]))
      : undefined
    for (const [i, row] of rows.entries()) {
      const old = prior.get(row.branch.name)
      if (!old) {
        // On a quiet refresh, a folded branch waits for space, a rider or a question.
        const folded = waiting?.get(row.branch.name)
        if (!folded || needsSiding(row) && (!needsSiding(folded) ||
          row.actor?.status === 'waiting-on-you' && folded.actor?.status !== row.actor.status ||
          row.decision?.id !== folded.decision?.id)) newcomers.push(i)
        continue
      }
      const {fork,end} = old.track
      const track = geometry(fork.x, end.y, mid, end.x - fork.x, scale)
      const sameTitle = old.car.title === shortTitle(row.ticket?.title ?? titleOf(row.branch.name))
      const siding = placeBranch(row, track, now, cap, sameTitle ? old.car.w : undefined)
      const box = carBox(siding.car), was = carBox(old.car)
      standing.push({ i, old, siding, changed: box.x !== was.x || box.y !== was.y || box.w !== was.w || box.h !== was.h })
    }
    // Reserve unchanged boxes before a car approaches its points or gains a rider.
    standing.sort((a, b) => Number(a.changed) - Number(b.changed))
    let kept = standing
    for (;;) {
      pinned.length = 0
      const neighbors = kept.map(({siding}) => siding)
      for (const {track} of neighbors) delete track.start
      const remaining = kept.filter(({i, siding}) => {
        if (!fitTrack(siding, pinned, neighbors) || blockedByQueue(siding)) {
          displaced.push(i)
          return false
        }
        pinned.push(siding)
        return true
      })
      if (remaining.length === kept.length) break
      kept = remaining
    }
    for (const [index, {i, old, siding}] of kept.entries()) {
      const row = rows[i]
      if (old.car.branch!.ahead === row.branch.ahead) continue
      // Grow only within the slot and the space left by neighboring car boxes.
      const {fork, end, back} = siding.track
      const tip = back[2].x, box = carBox(siding.car)
      let limit = rightAt(end.y)
      for (const other of pinned) {
        if (other === siding) continue
        const {track} = other, neighbor = carBox(other.car)
        if (track.fork.x >= tip + g.junctionClearance) limit = Math.min(limit, track.fork.x - g.junctionClearance)
        if (track.back[2].x >= tip + g.junctionClearance) limit = Math.min(limit, track.back[2].x - g.junctionClearance)
        if (neighbor.x >= box.x && overlapsVertically(box, neighbor))
          limit = Math.min(limit, tip + (neighbor.x - box.x - box.w - g.carClearance))
      }
      const oldLength = end.x - fork.x
      const length = Math.min(lengths[i], limit - g.return * scale - fork.x)
      // A curved return can hit a neighbor before reaching the straight-line limit.
      for (let next = length; next > oldLength; next -= g.railClearance) {
        const updated = fitTrack(placeBranch(row, geometry(fork.x, end.y, mid, next, scale), now, cap), pinned.filter(other => other !== siding))
        if (!updated || blockedByQueue(updated)) continue
        pinned[index] = updated
        break
      }
    }
    let full = false
    for (const i of [...displaced, ...newcomers]) {
      const siding = freeAt(i, first, pinned, true)
      if (siding) {
        pinned.push(siding)
        continue
      }
      // A small shuffle can give the arrival a full ramp without a Yard-wide repack.
      const repaired = pinned.some((standing, index) => {
        if (pinned.some(other => other !== standing && other.track.start && cutAfter(other, standing) === other.track.start.x)) return false
        const available = pinned.filter(s => s !== standing)
        const arriving = freeAt(i, first, available)
        if (!arriving) return false
        const replacement = freeAt(rowIndices.get(standing.car.key)!, first, [...available, arriving])
        if (!replacement) return false
        pinned[index] = replacement
        pinned.push(arriving)
        return true
      })
      if (repaired) continue
      const cut = freeAt(i, first, pinned, true, true, true)
      if (cut) pinned.push(cut)
      else full = true
    }
    pinned.sort((a, b) => a.track.fork.x - b.track.fork.x)
    if (!full) {
      if ((newcomers.length || displaced.length) && (cuts(pinned) || pinned.length < rows.length)) {
        const fresh = freshPlan()
        if (savesRamps(pinned, fresh.sidings) || missesRiderOrSignal(pinned, fresh.sidings) ||
            fresh.sidings.length > pinned.length && pinned.every(({car}) => contains(fresh.sidings, car.key)))
          return {...fresh, resorted:true}
      }
      return {sidings:pinned, mid}
    }
  }

  const byRank = (a: number, b: number) => rankOf(rows[a].branch.name) - rankOf(rows[b].branch.name)
  const indices = [...rows.keys()]
  const standing = indices.filter(i => order?.has(rows[i].branch.name)).sort(byRank)
  const newcomers = indices.filter(i => !order?.has(rows[i].branch.name))
  const stride = Math.max(g.junctionClearance, Math.floor((right - first - (lengths.at(-1) ?? 0) - g.return * scale) / Math.max(1, rows.length - 1)))
  function pack(allowCuts: boolean) {
    let best: MapSiding[] = []
    for (let spacing = stride; spacing >= g.junctionClearance; spacing = Math.max(g.junctionClearance, spacing - g.carGap)) {
      const out: MapSiding[] = []
      let start = first
      for (const i of standing.length ? standing : indices) {
        const found = freeAt(i, start, out, false, true, allowCuts)
        if (!found) {
          if (standing.length) continue
          break
        }
        out.push(found)
        start = found.track.fork.x + spacing
      }
      if (standing.length) for (const i of newcomers) {
        const found = freeAt(i, first, out, true, true, allowCuts)
        if (found) out.push(found)
      }
      out.sort((a, b) => a.track.fork.x - b.track.fork.x)
      if (out.length >= best.length) best = out
      if (out.length === rows.length || spacing === g.junctionClearance) break
    }
    return best
  }
  let best = pack(false)
  const narrowed = (sidings: MapSiding[]) => sidings.filter(({car, track}) => car.w < hullFor(track) && car.rollingTitle.text !== car.title).length
  if (best.length < rows.length || (!order?.size || before) && narrowed(best)) {
    const cut = pack(true)
    // Use shortened leads where they keep work visible or leave room for a full title.
    if (cut.length > best.length || cut.length === best.length && narrowed(cut) < narrowed(best)) best = cut
  }
  if (prior.size) {
    if (best.length === rows.length) {
      if (cuts(best) && savesRamps(best, freshPlan().sidings)) return {...freshPlan(), resorted:true}
      return {sidings:best, mid, resorted:true}
    }
    const moved = best.filter(s => {
      const was = prior.get(s.car.key)
      return !was || was.track.fork.x !== s.track.fork.x || was.track.end.y !== s.track.end.y
    })
    const keepsPinned = (sidings: MapSiding[]) => pinned.every(s => contains(sidings, s.car.key))
    const modest = best.length > pinned.length && moved.length <= moveTimes.burstLimit && keepsPinned(best)
    const standing = modest ? best : pinned
    // Pinning and remembered sides can fragment the line. An open question or
    // a rider that fits in the fresh plan gets its siding even in a full Yard.
    const fresh = freshPlan()
    if (savesRamps(standing, fresh.sidings) || (fresh.sidings.length > standing.length && keepsPinned(fresh.sidings)) || missesRiderOrSignal(standing, fresh.sidings))
      return {...fresh, resorted:true}
    return {sidings:standing, mid, ...(modest ? {resorted:true as const} : {})}
  }
  if (before) return {sidings:best, mid}
  if (order?.size && best.length < rows.length) {
    const fresh = freshPlan()
    if (fresh.sidings.length > best.length || missesRiderOrSignal(best, fresh.sidings)) {
      const reflowed: MapSiding[] = []
      let start = first
      // Try the fresh fork order with the remembered sides before dropping
      // those preferences. The fresh positions provide the starting spacing.
      for (const [index, {car, track}] of fresh.sidings.entries()) {
        const i = rowIndices.get(car.key)!
        const found = freeAt(i, start, reflowed, false, false, !!track.start)
        if (!found) break
        reflowed.push(found)
        const nextFork = fresh.sidings[index + 1]?.track.fork.x ?? Infinity
        start = found.track.fork.x + nextFork - track.fork.x
      }
      if (reflowed.length < fresh.sidings.length) return fresh
      best = reflowed
    }
  }

  // Centre the occupied ink between the legend and the foot, including roofs
  // and the signal head above its post. Keep this origin for the open tab.
  const top = Math.min(mid - g.carHeight, ...best.map(upperMark))
  const bottom = Math.max(mid + g.railClearance, ...best.map(lowerMark))
  // Recentring leaves the clearances that the pinned-layout path requires on the next read.
  const levels = best.map(({track}) => track.end.y)
  const headroom = Math.ceil(g.legendTop + g.carHeadroom - Math.min(...levels))
  const footroom = Math.floor(height - g.legendBottom - g.railClearance - Math.max(...levels))
  const shift = Math.max(headroom, Math.min(footroom, Math.round(spareBelow(top,bottom) / 2)))
  mid += shift
  const byName = new Map(rows.map(row => [row.branch.name, row]))
  const sidings = best.map(s => {
    const {fork, end, start} = s.track
    const track = geometry(fork.x, end.y + shift, mid, end.x - fork.x, scale)
    if (start) track.start = {x: start.x, y: track.end.y}
    return placeBranch(byName.get(s.car.key)!, track, now, cap, s.car.w)
  })
  return {sidings, mid}
}

type LegendItem = { name: string; version?: string; lane: number; pinned?: boolean }
type LegendEntry = { text: string; lane?: number }

/** Y13: one row of area pills. Versions drop first (all together), then the trailing areas fold into "+N"; a pinned item (No lane) stays last and never carries a version. */
export function fitLegend(items: LegendItem[], limit: number, x: number = g.legend.x): LegendEntry[] {
  const {dotGap, step, end, size} = g.legend
  const fits = (list: LegendEntry[]) => {
    const room = list.reduce((sum, {text}, i) => sum + textWidth(text, 'words', 600, size) + (i ? step : 0), 0)
    return x + room + dotGap + end <= limit
  }
  const entries = (list: LegendItem[], versions: boolean): LegendEntry[] =>
    list.map(i => ({lane: i.lane, text: versions && !i.pinned ? w.liveChip(i.name, i.version) : i.name}))
  for (const versions of [true, false]) { const all = entries(items, versions); if (fits(all)) return all }
  const named = items.filter(i => !i.pinned), pinned = entries(items.filter(i => i.pinned), false)
  let out: LegendEntry[] = []
  for (let hidden = 1; hidden <= named.length; hidden++) {
    out = [...entries(named.slice(0, named.length - hidden), false), {text: w.moreLive(hidden)}, ...pinned]
    if (fits(out)) return out
  }
  return fits(pinned) ? pinned : []
}

function yardLegend(yard: Yard, showNoLane: boolean, limit: number) {
  const {x: left, y, size, dotGap, step, headingGap} = g.legend
  const multi = yard.lanes.length > 1
  const items: LegendItem[] = yard.lanes.map((l, lane) => ({name: l.name, version: multi ? l.live?.version : undefined, lane}))
  items.push({name: w.noLane, lane: yard.lanes.length, pinned: true})
  const headingRoom = textWidth(w.areas, 'words', 400, size), start = left + headingRoom + headingGap
  const full = fitLegend(items, Infinity), headed = fitLegend(items, limit, start)
  const areas = (multi || (showNoLane && yard.lanes.length > 0)) && headed.length === full.length &&
    headed.every((item, i) => item.text === full[i]?.text)
    ? {text: w.areas, x: left, y, size, weight: 400, room: headingRoom} : undefined
  const legend: YardMap['legend'] = []
  let x = areas ? start : left
  for (const {text, lane} of areas ? headed : fitLegend(items, limit)) {
    if (lane === yard.lanes.length && !showNoLane) continue
    const room = textWidth(text, 'words', 600, size)
    legend.push({text, lane, x: x + dotGap, y, size, weight: 600, room})
    x += room + step
  }
  return {areas, legend}
}

const graphemes = new Intl.Segmenter(undefined, {granularity: 'grapheme'})
export type YardPill = {x: number; y: number; w: number; label: string}
type QuestionPill = YardPill & ({decision: string} | {next: number; decision?: string})
type YardQuestion = Pick<Decision, 'id' | 'title'>
export type YardPillInputs = {
  cell: number; columns: number; waiting?: readonly YardQuestion[]; page?: number; snap?: string; note?: boolean
}

/** A shared plan for the top ink and the native buttons that press it. */
export function yardTopLine(map: Pick<YardMap, 'yard' | 'width' | 'areas' | 'legend' | 'overflow'>,
  controls?: YardPillInputs) {
  const {cell, waiting = menuOf(map.yard), snap: camera} = controls ?? {}
  let page = controls?.page ?? 0
  const legendGap = 24, textGap = 12, maxWidth = 240
  const {font, gap: padding, right: inset} = captionLimits
  const onGrid = (px: number) => cell === undefined ? px : Math.round(px / cell) * cell
  const gap = onGrid(8)
  const measure = (label: string, size: number = font) => textWidth(label, 'words', 400, size)
  const widthOf = (label: string) => cell === undefined ? measure(label) + padding : pillColumns(label, cell) * cell
  const maxColumns = cell === undefined ? 0 : Math.floor(maxWidth / cell)
  const right = (controls ? controls.columns * controls.cell : map.width) - onGrid(inset)
  const snapWidth = camera === undefined ? 0 : widthOf(camera)
  const snap = camera === undefined ? undefined : {x: right - snapWidth, y: 0, w: snapWidth, label: camera}
  const end = snap ? snap.x - gap : right
  let {areas, legend, overflow} = map
  const legendEnd = () => Math.max(0, ...[areas, ...legend].map(l => l ? l.x + l.room : 0))
  const countWidth = (count: number) => widthOf(bandCard.more(count))
  // A full legend can give back space using its existing fit when the only way into the questions is the count pill.
  const minimum = waiting.length ? countWidth(waiting.length) : 0
  const legendRight = waiting.length ? end - legendGap - minimum : snap?.x ?? right
  if ((snap || waiting.length) && legendEnd() > legendRight) {
    ({areas, legend} = yardLegend(map.yard, legend.some(l => l.lane === map.yard.lanes.length), legendRight + g.legend.end))
  }
  const start = legendEnd() + legendGap
  const candidates = waiting.map(({id: decision, title: asked}) => {
    const title = asked.trim() || noDrift.question
    let label = title
    if (cell === undefined) label = fitLabel(title, maxWidth - padding, font, 400)
    else {
      // T376: cut between graphemes, so a joined emoji is never split.
      const chars = Array.from(graphemes.segment(title), one => one.segment)
      let limit = Math.min(chars.length, maxColumns)
      while (limit > 0 && pillColumns(chars.slice(0, limit).join(''), cell) > maxColumns) limit--
      if (chars.length > limit) {
        label = limit > 0 ? chars.slice(0, limit - 1).join('').trimEnd() + ellipsis : ''
      }
    }
    return {decision, label, w: widthOf(label)}
  })
  const fullWidth = candidates.reduce((sum, one) => sum + one.w + (sum ? gap : 0), 0)
  if (fullWidth <= end - start || page >= waiting.length) page = 0
  const shown = []
  let used = 0
  for (const one of candidates.slice(page)) {
    const width = used + (used ? gap : 0) + one.w
    const rest = waiting.length - shown.length - 1
    if (width + (rest ? gap + countWidth(rest) : 0) > end - start) break
    shown.push(one)
    used = width
  }
  const hidden = waiting.length - shown.length
  const more = hidden ? {label: bandCard.more(hidden), w: countWidth(hidden), next: (page + (shown.length || 1)) % waiting.length,
    ...(shown.length ? {} : {decision: waiting[page].id})} : undefined
  if (more) used += (used ? gap : 0) + more.w
  // T376: a narrow pane keeps the first pill (or the lone +N) on-screen.
  let x = Math.max(0, end - used)
  const questions: QuestionPill[] = [...shown, ...(more ? [more] : [])].map(pill => {
    const placed = {...pill, x, y: 0}
    x += pill.w + gap
    return placed
  })
  const labelRight = (questions[0]?.x ?? snap?.x ?? right) - textGap
  if (overflow && (questions.length || snap)) {
    const x = labelRight - overflow.room
    overflow = x >= start ? {...overflow, x} : undefined
  }
  const size = g.legend.size, room = measure(answering.menu, size)
  const menu = waiting.length && !overflow && labelRight - room >= start
    ? {text: answering.menu, x: labelRight - room, y: 14, size, weight: 400, room} : undefined
  return {areas, legend, overflow, snap, questions, menu, right, cell}
}

function rememberSidings(active: BranchRow[], sidings: MapSiding[], mid: number, prior?: SidingOrder): SidingOrder {
  const names = new Set(active.map(row => row.branch.name))
  const order = [...prior ?? []].filter(([name]) => names.has(name))
  const remembered = new Set(order.map(([name]) => name))
  // Insert the new forks in screen order, leaving folded forks in their old order.
  let index = order.length
  for (const {car, track} of [...sidings].reverse()) {
    if (remembered.has(car.key)) index = order.findIndex(([name]) => name === car.key)
    else order.splice(index, 0, [car.key, track.end.y < mid ? -1 : 1])
  }
  return new Map(order)
}

const forkedAt = ({branch}: BranchRow) => branch.mergeBaseAt ?? branch.cutAt ?? branch.updatedAt ?? Infinity
const oldestFirst = (rows: BranchRow[]) => rows.filter(r => r.active).sort((a, b) =>
  forkedAt(a) - forkedAt(b) || a.branch.name.localeCompare(b.branch.name))

/** T154: a rider whose open question is counted by the band leaves its dashed outline on the car. */
function outlineAskers(yard: Yard, sidings: MapSiding[]) {
  const band = bandOf(yard, Infinity), asking = new Set(band.kind === 'busy' ? band.rows.filter(r => !r.isGit).map(r => r.askedBy) : [])
  for (const s of sidings) if (s.car.rider && s.car.actor && asking.has(s.car.actor.id)) s.car.rider.outlined = true
}

/** The count of branches the picture has no place for, at the right end of the legend row. */
function moreLabel(hidden: number, width: number): MapLabel | undefined {
  if (!hidden) return
  const {x, y, size, reserveCount} = g.legend
  const text = fitLabel(w.more(hidden), textWidth(w.more(reserveCount), 'words', 400, size), size, 400)
  const room = textWidth(text, 'words', 400, size)
  return { text, x: width - x - room, y, size, weight: 400, room }
}

/** T96: the Yard for a tall, narrow pane. Main runs down the left edge and every branch is one row off it, oldest on top.
 * The wide form at the same width lays the queue, the release, the legend and the foot, so both forms agree on them;
 * its main becomes the last stretch along the bottom. With `room`, the rows that fit are kept and the rest are counted. */
const sideBelow = g.legendBottom + g.railClearance
const sideMid = (rows: number) => yardSide.firstRow + rows * yardSide.pitch + yardSide.bottomGap
export const sideYardOneBranchRows = Math.ceil((sideMid(1) + sideBelow) / paneRowPx)
/** T96: the rows the side form shows of `count` branches, the y of main's last stretch under them, and the picture's height. */
function sideFit(count: number, room?: number) {
  const available = room === undefined ? Infinity : Math.floor(room / paneRowPx) * paneRowPx
  // In a short pane the single branch can share some of the space above the bottom stretch.
  const firstBranchClearance = yardSide.firstRow + g.carHeight + g.railClearance
  const most = Math.max(Number(available >= firstBranchClearance + sideBelow), Math.floor((available - sideMid(0) - sideBelow) / yardSide.pitch))
  const rows = Math.min(count, most)
  const mid = rows === 1 ? Math.min(sideMid(1), available - sideBelow) : sideMid(rows)
  const height = Math.max(Math.min(projectPaneMinHeight, available), Math.ceil((mid + sideBelow) / paneRowPx) * paneRowPx)
  return { rows, mid, height }
}
export const sideYardHeight = (yard: Yard, room?: number) => sideFit(oldestFirst(branchRows(yard)).length, room).height

const queueCountLabel = (waiting: number, signalX: number, mid: number): MapLabel =>
  ({text: carriageCount(waiting), x: signalX - 9, y: mid + 19, size: 11, weight: 400, room: 26})

export function sideYardMap(yard: Yard, width: number, room?: number, before?: YardMap, remembered?: SidingOrder): YardMap {
  // T563: the side form's queue keeps its plain cars.
  const s = yardSide, flat = layoutYardMap(yard, width, projectPaneMinHeight, before?.side?.flat ?? before, remembered, false)
  const active = oldestFirst(branchRows(yard)), {rows: most, mid, height} = sideFit(active.length, room)
  const waits = openWaits(yard.decisions)
  const ranked = active.map(row => {
    const { actor } = row
    // A question filed against the chat still holds its rider, even with no signal on this branch.
    if (actor?.status === 'waiting-on-you') {
      const since = Math.max(...waits.filter(wait => askedByActor(wait, actor)).map(wait => wait.since))
      return { row, rank: 0, since: Number.isFinite(since) ? since : actor.statusSince ?? -Infinity }
    }
    if (row.decision) return { row, rank: 1, since: Math.max(...row.waits.map(wait => wait.since)) }
    return { row, rank: actor && !branchDim(row, yard.at) ? 2 : 3, since: -Infinity }
  })
  const kept = new Set(ranked.sort((a, b) => a.rank - b.rank || b.since - a.since).slice(0, most).map(({row}) => row))
  const shown = active.filter(row => kept.has(row))
  const endX = s.carX + carWidth + g.signalGap, textX = endX + s.textGap, textRoom = width - textX - s.textInset
  const rows: SideRow[] = []
  const sidings = shown.map((row, i) => {
    const x = s.trunkX, y = s.firstRow + i * s.pitch, end = {x: endX, y}
    // A stub: the return is its own end, so the track neither loops nor joins main again.
    const track: MapTrack = { fork: {x, y: y - s.rise}, entry: [{x, y: round(y - s.rise / 4)}, {x: x + s.bend / 3, y}, {x: x + s.bend, y}], end, back: [end, end, end] }
    const siding = placeBranch(row, track, yard.at, actor => isOrchestrator(yard, actor), carWidth)
    if (siding.signal) siding.signal.at = end
    const label = (text: string, up: number, size: number, weight = 400): MapLabel =>
      ({ text: fitLabel(text, textRoom, size, weight), x: textX, y: y - up, size, weight, room: textRoom })
    const { branch, ticket, actor } = row, verdict = siding.verdict
    // shortcut: the git face is taken as factsAdvance of its size a letter; measure it if the line is ever fitted to the pixel.
    // T537: on a Mac the git face (Menlo) is wider by monoScale().
    const fits = (line: string) => line.length * s.factsSize * s.factsAdvance * monoScale() <= textRoom
    const counts = s.facts(branch.ahead, branch.behind)
    const combinedWord = fits(counts + w.key[verdict]) ? w.key[verdict] : fits(counts + w.shortKey[verdict]) ? w.shortKey[verdict] : ''
    const word = combinedWord || (verdict === 'clash' ? w.shortKey.clash : '')
    const countsOnly = counts.slice(0, -words.separator.length)
    const facts = combinedWord ? counts : word ? '' : fits(countsOnly) ? countsOnly : s.ahead(branch.ahead).slice(0, -words.separator.length)
    const who = actor && [clipCastName(actor, g.riderTitleChars), actor.doing?.label].filter(Boolean).join(words.separator)
    rows.push({ key: siding.car.key, title: label(ticket?.title ?? titleOf(branch.name), s.titleUp, s.titleSize, s.titleWeight),
      facts: { ...label('', s.factsUp, s.factsSize), text: facts, verdict, word },
      ...(who ? {who: label(who, 0, s.whoSize)} : {}), ...(siding.signal?.decision ? {asks: label(s.waits(siding.signal.title), 0, s.whoSize)} : {}) })
    return siding
  })
  outlineAskers(yard, sidings)
  const dy = mid - flat.mid
  const down = <T extends { y: number }>(at: T): T => ({ ...at, y: at.y + dy })
  const lower = (car: MapCar): MapCar => ({ ...down(car), rider: car.rider && { ...car.rider, feet: down(car.rider.feet) } })
  // A queue car needs the stretch right of the bend; one that would stand on the bend is counted instead.
  const queue = flat.queue.filter(car => car.x >= s.trunkX + s.bend).map(lower)
  const waiting = (yard.unreleased?.length ?? 0) - queue.length
  const signalX = width - g.releaseInset - g.queueGap
  let queueOverflow = waiting > 0 ? queueCountLabel(waiting, signalX, mid) : undefined
  if (queueOverflow && queueOverflow.y + queueOverflow.size * g.titleInk.descent > height - g.legendBottom) {
    const seat = queue.pop()
    const { size, weight } = queueOverflow
    const text = carriageCount(waiting + Number(seat !== undefined)), room = textWidth(text, 'words', weight, size)
    const x = seat ? seat.x + (seat.w - room) / 2 : queueOverflow.x
    queueOverflow = { text, x, y: mid - (g.carHeight - size) / 2, size, weight, room }
  }
  const footRight = width - captionLimits.right - captionLimits.pillWidth - captionLimits.gap
  const map = { yard, width, height, mid, sidings, queue, release: lower(flat.release), queueOrder: flat.queueOrder,
    queueSignal: flat.queueSignal && { ...flat.queueSignal, at: down(flat.queueSignal.at) },
    trunk: { ...flat.trunk, x: s.trunkX + s.labelGap, y: s.trunkTop - s.labelRise }, legend: flat.legend, areas: flat.areas, key: [],
    foot: flat.foot && { ...flat.foot, x: footRight - flat.foot.room, y: height - s.footUp },
    overflow: moreLabel(active.length - shown.length, width), queueOverflow, hidden: active.length - shown.length, unmanned: flat.unmanned,
    sidingOrder: flat.sidingOrder, side: { flat, rows },
    ...(flat.invite ? {invite: down(flat.invite)} : {}), ...(flat.noRelease ? {noRelease: true as const} : {}) }
  for (const [car, fit] of yardTitleFits(map)) car.lettering = { ...car.lettering, ...fit }
  return yardMapInteraction(map)
}

export function layoutYardMap(yard: Yard, width: number, height: number, before?: YardMap, remembered?: SidingOrder,
  grows = true): YardMap {
  const releaseX = width - g.releaseInset
  const cap = (a: Actor) => isOrchestrator(yard, a)
  const rows = branchRows(yard)
  const active = oldestFirst(rows)
  const lowerRight = Infinity
  const releaseVersion = yard.lanes.length === 1 ? yard.lanes[0].live?.version || undefined : undefined
  const previous = before?.yard.repo.name === yard.repo.name && before.yard.at <= yard.at ? before : undefined
  const order = previous?.sidingOrder ?? remembered
  const stable = previous?.width === width &&
    previous.sidings.every(s => s.track.end.y - g.carHeadroom >= g.legendTop && s.track.end.y + g.railClearance <= height - g.legendBottom &&
      (s.track.end.y < previous.mid || s.track.back[2].x <= lowerRight)) ? previous : undefined
  // Git supplies the tip's commit date. It orders simultaneous observations,
  // but even an old commit joins the back when its merge is first observed.
  type Tip = NonNullable<Yard['unreleased']>[number]
  const tipKey = (tip: Tip) => `${tip.sha}:${tip.branch}`
  const priorOrder = stable?.queueOrder
  const position = (tip: Tip) => priorOrder?.get(tipKey(tip)) ?? priorOrder?.size ?? 0
  const queued = [...yard.unreleased ?? []].sort((a, b) =>
    position(a) - position(b) || a.at - b.at || a.branch.localeCompare(b.branch))
  const queueOrder = new Map(queued.map((tip, index) => [tipKey(tip), index]))
  const signalX = releaseX - g.queueGap
  const visibleQueue = queued.slice(0, g.queue)
  const count = visibleQueue.length
  const tickets = (yard.tickets?.list ?? []).filter(t => t.state !== 'dropped')
  const queuedTicket = (tip: Tip) => tickets.find(t => t.branch === tip.branch)
  const queueLanes = new Map(visibleQueue.map(tip => [tip, queueLaneFor(yard, tip, rows, queuedTicket(tip))]))
  const lanesInQueue = new Set(queueLanes.values())
  const [queueAsk] = orderedOpenWaits(yard.decisions.filter(d => {
    if (d.asks !== 'release') return false
    const ticket = d.ticket === undefined ? undefined : tickets.find(t => t.id === d.ticket)
    const branch = ticket?.branch ?? d.on.work
    const lane = d.on.lane ?? ticket?.lane
    if (d.ticket !== undefined && !ticket?.branch) return false
    if (!count) return branch === undefined && (lane === undefined || yard.lanes.some(l => l.id === lane))
    if (branch === undefined && lane === undefined) return lanesInQueue.size === 1
    return visibleQueue.some(tip => (branch === undefined || branch === tip.branch) && (lane === undefined || lane === queueLanes.get(tip)))
  }), yard.actors)
  const queueTitle = (tip: Tip) => {
    const ticket = queuedTicket(tip)
    return ticket ? shortTitle(ticket.title) : titleOf(tip.branch)
  }
  // T563: a grown queue car holds its name. The queue stands back from its signal by the widths it has.
  const seatsFor = (way: 'grown' | 'plain') => {
    let seatEnd = signalX - g.signalGap
    return visibleQueue.map(tip => {
      const needed = Math.ceil(textAdvance(queueTitle(tip), 'words', letters.titleWeight, letters.titleSize)) + g.titleInset + g.titleRight
      const w = way === 'grown' ? Math.min(g.hullMax, Math.max(carWidth, needed)) : carWidth
      const x = seatEnd - w
      seatEnd = x - g.queueGap
      return {x, w}
    })
  }
  const lay = (way: 'grown' | 'plain') => {
    const seats = seatsFor(way)
    const right = (seats.at(-1)?.x ?? (queueAsk ? signalX : releaseX)) - g.junctionClearance
    const plan = sidingsFor(active, width, height, right, lowerRight, seats, yard.at, cap, stable, order)
    return {way, seats, ...plan}
  }
  // T563: the queue grows only when that hides no more branches than plain cars would.
  const grownSeats = seatsFor('grown')
  const choose = () => {
    if (!grows || grownSeats.every(seat => seat.w === carWidth)) return lay('plain')
    const grown = lay('grown')
    if (grown.sidings.length === active.length) return grown
    const plain = lay('plain')
    return grown.sidings.length >= plain.sidings.length ? grown : plain
  }
  // A standing Yard keeps its way until its width, its branches or its queue change.
  const wayKey = JSON.stringify([width, active.map(row => row.branch.name).sort(), grownSeats.map((seat, i) => [tipKey(visibleQueue[i]), seat.w])])
  const {way, seats, sidings, mid, resorted} = stable?.way && stable.wayKey === wayKey ? lay(stable.way) : choose()
  const sidingOrder = rememberSidings(active, sidings, mid, order)
  outlineAskers(yard, sidings)
  const releaseLabels = yard.lanes.length > 1 ? yard.lanes.map(lane => w.liveChip(lane.name, lane.live?.version)).join(words.separator) : ''
  const release = carFor('release', releaseX, mid, yard.lanes.length, 'release', releaseVersion ?? w.release,
    releaseLabels ? [w.release, releaseLabels].join(words.separator) : [w.release, releaseVersion].filter(Boolean).join(' '),
    '', undefined, false, 'live')
  const queue = visibleQueue.map((q, i) => {
    const ticket = queuedTicket(q)
    const lane = yard.lanes.findIndex(l => l.id === queueLanes.get(q))
    return carFor(q.branch, seats[i].x, mid,
      lane < 0 ? yard.lanes.length : lane, 'queue', queueTitle(q),
      [q.branch, ticket?.id, ticket?.title, w.queued].filter(Boolean).join(words.separator), ticket?.id,
      undefined, false, 'idle', undefined, seats[i].w)
  })
  const queueSignal = queue.length || queueAsk
    ? { at: {x: signalX, y: mid}, decision: queueAsk, title: queueAsk?.title ?? w.releaseSignal,
        stopAt: waitsStopAt([queueAsk], yard.actors) }
    : undefined
  const hidden = active.length - sidings.length
  const queuedRefs = queued.filter(q => rows.some(row => row.branch.name === q.branch) || yard.branchCount !== undefined).length
  const unmanned = Math.max(0, (yard.branchCount ?? rows.length + yard.lanes.reduce((n, l) => n + (l.staleBranchCount ?? 0) + (l.parkedBranchCount ?? 0), 0)) - active.length - queuedRefs)
  const {x: legendX, size: legendSize, reserveCount} = g.legend
  const reserve = textWidth(w.more(reserveCount), 'words', 400, legendSize)
  const overflow = moreLabel(hidden, width)
  const showNoLane = active.some(row => row.lane === yard.lanes.length) || queue.some(car => car.lane === yard.lanes.length)
  const {legend, areas} = yardLegend(yard, showNoLane, width - legendX - reserve)
  // The right end of the foot is fixed: count, four keys, then the native Log/Back pill.
  const y = height - g.footInset
  const keyRight = width - captionLimits.right - captionLimits.pillWidth - captionLimits.gap
  const keys = Object.entries(w.key) as [Verdict, string][]
  const captionRoom = textWidth(captionWords.empty, 'words', 400, captionLimits.font)
  const keyRoom = keys.reduce((sum,[,text]) => sum + textWidth(text, 'words', 400, 11) + g.keyRoom + captionLimits.gap, 0)
  const countRoom = keyRight - keyRoom - g.keyRoom - captionRoom - captionLimits.gap
  const older = unmanned ? w.older(unmanned) : ''
  const footText = !unmanned || textWidth(older, 'words', 400, 12) <= countRoom ? older : w.olderShort(unmanned)
  const footRoom = textWidth(footText, 'words', 400, 12)
  const shortKeys = footRoom > countRoom
  let x = keyRight
  const key = keys.reverse().map(([verdict, full]) => {
    const text = shortKeys ? w.shortKey[verdict] : full, room = textWidth(text, 'words', 400, 11)
    x -= room
    const label = { verdict, text, x, y, size: 11, weight: 400, room }
    x -= g.keyRoom + captionLimits.gap
    return label
  }).reverse()
  const foot = !unmanned ? undefined : {text: footText, x: x - footRoom, y, size: 12, weight: 400, room: footRoom}
  const excess = queued.length - queue.length
  const queueOverflow = excess ? queueCountLabel(excess, signalX, mid) : undefined
  release.stopAt = queueSignal?.stopAt
  // T111 F2: before there is work, no Release car before the first commit, no merge key before the first branch, and one muted line.
  const hasBranch = rows.length > 0 || queued.length > 0 || unmanned > 0 || (yard.branchCount ?? 0) > 0
  const inviteText = yard.repo.isUnborn ? w.noCommits : hasBranch ? undefined : w.noBranches
  // The caption's size and colour, so the invitation reads as the caption does.
  const inviteRoom = inviteText === undefined ? 0 : textWidth(inviteText, 'words', 400, captionLimits.font)
  const invite = inviteText === undefined ? undefined : {text: inviteText, x: Math.round((width - inviteRoom) / 2), y: mid - 16, size: captionLimits.font, weight: 400, room: inviteRoom}
  const trunk = trunkLabel(yard.repo.trunk || w.main, mid)
  const map = { yard, width, height, mid, sidings, queue, release, queueOrder, queueSignal, trunk, legend, areas, key: hasBranch ? key : [], foot, overflow, queueOverflow, hidden, unmanned, resorted, sidingOrder, way, wayKey,
    ...(invite ? {invite} : {}), ...(yard.repo.isUnborn ? {noRelease: true as const} : {}) }
  for (const [car, fit] of yardTitleFits(map)) car.lettering = { ...car.lettering, ...fit }
  return yardMapInteraction(map)
}

export function yardMapInteraction(map: Omit<YardMap, 'parts' | 'lanes' | 'native' | 'topLine'>): YardMap {
  const b = sceneBuilder(map.width, map.height), native = sceneBuilder(map.width, map.height)
  const cars = mapCars(map)
  const questions = new Map(map.sidings.map(({car, signal}) => [car, signal?.decision]))
  const releaseId = 'yard-release'
  for (const car of cars) {
    const key = partId(car.key)
    const group = b.group(car.stage === 'release' ? releaseId : 'car:' + key, car.stage === 'release' ? 'station' : 'train', car.state, car.hover, () => {
      b.rect(car.x, car.y - g.carHeight, car.w, g.carHeight, 0, 'car-plate').id = 'nameplate:car:' + key
    })
    if (car.stage !== 'release') group.data!.stage = car.stage
    if (car.rider && car.actor && !car.rider.outlined) {
      const { feet, art } = car.rider, actor = car.actor
      const look = actor.status === 'waiting-on-you' ? 'stopped' : car.dim || actor.status === 'failed' || actor.status === 'idle' ? 'idle' : actor.status
      const age = Math.max(0, map.yard.at - (actor.statusSince ?? actor.seenAt ?? map.yard.at)) / thresholds.minuteMs
      const id = 'critter:' + key
      const rider = native.group(id, 'critter', look, car.key, () => {
        for (const part of art) native.use(part, feet.x - 11, feet.y - 16, undefined, undefined, 'cast',
          {x:0, y:0, transform:`translate(${feet.x - 11} ${feet.y - 16}) scale(2)`})
      })
      // T116: a rider holding its role's thing does not raise its arm to wave; it still taps and sits.
      const held = roofProfile(actor)
      const shared = actor.moveSince !== undefined && (actor.kind === 'agent' || look === 'working')
      const action = shared ? actor.move : actor.kind === 'agent' ? undefined : critterAction(look, age, actor.doing, actor.activity)
      const askSince = held === undefined || shared ? undefined : riderAskSince(questions.get(car), actor)
      if (askSince !== undefined || action === 'typing' && art.some(isLeadHat)) car.rider.authored = true
      if (shared) car.rider.shared = true
      rider.data = {...rider.data, actor:actor.id, action: (!shared && held !== undefined && action === 'waving' ? null : action) ?? '', scale: 2, roof: true,
        ...(shared ? {moveSince:actor.moveSince!} : {}),
        ...(actor.codexPose === undefined ? {} : {codexAction:actor.codexPose.action, codexSince:actor.codexPose.since}),
        ...(askSince === undefined ? {} : {askSince, askHeld:held})}
    }
  }
  for (const [signal, key] of [...map.sidings.map(s => [s.signal, s.car.key] as const), [map.queueSignal, undefined] as const]) {
    if (!signal) continue
    const { at, decision } = signal
    // The silent amber lamp (T357): hover word only. No decision, so no pill presses it.
    if (!decision && key === undefined) continue
    const id = decision ? 'signal:' + partId(decision.id) : 'signal:nobody:' + partId(key!)
    if (b.scene.parts.some(part => part.id === id)) continue
    const state = decision?.answer ? 'answered' : 'waiting'
    b.group(id, 'signal', state, signal.title, () => {
      const head = b.use('sig-head', at.x, at.y)
      head.box = {x: at.x - 5, y: at.y - 20, w: 10, h: 20}
      b.circle(at.x, at.y - 14.5, 2.6, 'signal-upper', {state}).id = id + ':upper'
      b.circle(at.x, at.y - 6, 2.6, 'signal-lower', {state})
    })
  }
  return { ...map, topLine: map.side ? undefined : yardTopLine(map),
    parts: b.scene.parts, native: native.scene, lanes: [{cars, lane: {name: map.yard.repo.trunk || w.main}}] }
}

export function yardMapLines(map: YardMap): string[] {
  return [map.yard.repo.trunk || w.main, ...map.sidings.map(s => s.car.hover), ...map.queue.map(car => car.hover),
    ...(map.yard.lanes.length > 1 ? [map.release.hover] : []),
    ...(map.hidden ? [w.more(map.hidden)] : []), ...(map.unmanned ? [w.noCrew(map.unmanned)] : [])]
}
