import { CELL } from './answering.ts'
import { labelFactsControls } from './facts-row.ts'
import { neonTicketGrid, type TicketScene } from './layout/tickets.ts'
import { textWidth } from './layout/text-width.ts'
import { layoutYardMap } from './layout/yardmap.ts'
import { lowerTicketRail, planTicketCard, ticketCardRailOffset, ticketDetailsOf } from './ticket-details.ts'
import type { TicketClock } from './draw/index.ts'
import { yardMapMoves } from './draw/yard-moves.ts'
import type { Ticket, TicketStage, TicketWorkers } from '../types/tickets.ts'
import type { Actor, Branch, Decision, Yard } from '../types/yard.ts'
import { poses, type DrawnAction } from './draw/poses.ts'
import { roleArt } from './draw/role-art.ts'
import type { Held } from './names.ts'
import { extraProfile } from './profile.ts'
import { captionLimits, deployTotalMs, deployWait, motionTimes, offBoardHeld, poseSecondMs, raisedTools, replayLayout as sizing, replayWords as words,
  ticketCard, ticketFold, ticketReplay, ticketTab, yardMapLimits } from './words.ts'

type Group = 'people' | 'cars' | 'signals' | 'pane'
export type ReplayPicture = keyof typeof words.pictures
export type ReplayCrop = { x: number; y: number; w: number; h: number }
type Move =
  | { kind: 'standing'; role?: Held }
  | { kind: 'action'; action: DrawnAction }
  | { kind: 'asking'; role: Held }
  | { kind: 'profile'; name: string }
  | { kind: 'director' | 'cheer' | 'sweep' }
  | { kind: 'picture'; picture: ReplayPicture }

type Caption = { name: string; who: string; where: string }
export type ReplayStep = Caption & { group: Group; move: Move }

// These picture moves have no enumeration in their renderers. Each row supplies
// a small scene for an existing move; the people above them come from the art tables.
const pictures = [
  ['drive', 'cars', words.car, words.places.ticket],
  ['arrival', 'cars', words.train, words.places.yard],
  ['commit', 'cars', words.train, words.places.yard],
  ['merge', 'cars', words.train, words.places.yard],
  ['release', 'cars', words.train, words.places.yard],
  ['helperIn', 'cars', words.helper, words.places.ticket],
  ['helperOut', 'cars', words.helper, words.places.ticket],
  ['signalIn', 'signals', words.signal, words.places.yard],
  ['signalOut', 'signals', words.signal, words.places.yard],
  ['deployCrate', 'signals', words.director, words.places.band],
  ['deployTick', 'signals', words.director, words.places.band],
  ['compact', 'pane', words.pane, words.places.ticket],
  ['full', 'pane', words.pane, words.places.ticket],
  ['card', 'pane', words.car, words.places.ticket],
] as const satisfies readonly (readonly [ReplayPicture, Group, string, string])[]

export function replayWalk(actions: object = poses().actions, drawnRoles: object = roleArt): ReplayStep[] {
  // T237, T329: the walk stays as it was; the Conductor, the Foreman and the Scribe gain no steps here.
  const roles = (Object.keys(raisedTools) as Held[]).filter(role => !offBoardHeld.includes(role))
  const bespoke = Object.keys(drawnRoles)
  const step = (move: Move, name: string, who: string, where: string): ReplayStep =>
    ({ group: 'people', move, name, who, where })
  return [
    ...[undefined, ...roles].map(role => step({ kind: 'standing', role }, words.standing,
      role === undefined ? words.anyChat : words.title(role), words.places.standing)),
    ...[...new Set([...Object.keys(actions), ...bespoke])].map(action => step({ kind: 'action', action: action as DrawnAction },
      words.roleActions[action] ?? words.title(action), Object.hasOwn(drawnRoles, action) ? words.title(action) : words.anyChat, words.places.action)),
    // With the optional role profile present, every one of its moves, the one no state plays included.
    ...Object.keys(extraProfile?.frames ?? {}).map(name => step({ kind: 'profile', name }, words.title(name), extraProfile!.label, words.places.action)),
    step({ kind: 'sweep' }, words.sweep, words.janitor, words.places.action),
    ...roles.map(role => step({ kind: 'asking', role }, words.asking, words.title(role), words.places.asking)),
    step({ kind: 'director' }, words.action, words.director, words.places.director),
    step({ kind: 'cheer' }, words.cheer, words.anyChat, words.places.cheer),
    ...pictures.map(([picture, group, who, where]): ReplayStep =>
      ({ group, move: { kind: 'picture', picture }, name: words.pictures[picture], who, where })),
  ]
}

export const replaySteps = replayWalk()
export type ReplayVisit = { index: number; at: number }
export type ReplayControl = keyof typeof words.buttons

export function replayVisit(index: number, at: number): ReplayVisit {
  return { index: ((index % replaySteps.length) + replaySteps.length) % replaySteps.length, at }
}

export function changeReplay(visit: ReplayVisit, control: Exclude<ReplayControl, 'hide'>, at: number): ReplayVisit {
  return replayVisit(visit.index + (control === 'back' ? -1 : control === 'next' ? 1 : 0), at)
}

export function replayCaption(index: number, steps: readonly ReplayStep[] = replaySteps) {
  const { name, who, where } = steps[index]
  return { description: words.caption(name, who, where), count: words.count(index + 1, steps.length) }
}

export const replayTicketId = words.sample.ticketId
const lane = 'release', branch = words.sample.branch, session = 'replay'

/** One ticket, one siding, and an optional rooftop rider, all in normal Yard data. */
export function replayYard(at: number, stage: TicketStage, workers?: TicketWorkers): Yard {
  const ticket: Ticket = {
    id: replayTicketId, title: words.sample.ticket, lane, branch, stage, stageSince: at,
    state: 'open', faults: [], addedBy: { session }, addedAt: at, workers,
  }
  const tip: Branch = { name: branch, sha: 'replay-tip', ahead: 1, behind: 0, updatedAt: at, uncommitted: 0, merge: 'clean' }
  return {
    at, repo: { name: words.sample.yard, trunk: words.sample.trunk, localBehindRemote: 0 },
    lanes: [{ id: lane, name: words.sample.lane, live: { isObserved: true, version: words.sample.version } }],
    work: [{ id: branch, lane, title: ticket.title, stage: 'building', branches: [tip], helpers: [], isYours: false }],
    actors: [], decisions: [], answers: [], clashes: [], unknowns: [],
    tickets: { isOn: true, list: [ticket], withoutTicket: 0 },
  }
}

export function replayHelper(at: number, leaving: boolean): TicketWorkers {
  const { dropMs } = ticketReplay
  const actor: Actor = { id: session, name: words.helper, kind: 'agent', status: 'working', seenAt: at, look: 'developer' }
  return {
    rider: { actor }, waiting: [],
    replay: leaving ? { from: at - dropMs, seatedAt: at, leaveAt: at } : { from: at, seatedAt: at + dropMs },
  }
}

export function replaySignal(at: number): Decision {
  return { id: session, title: words.sample.ask, on: { work: branch }, ticket: replayTicketId,
    asks: 'answer', since: at, isBlocking: true, source: 'filed' }
}

const clockAt = (now: number, changedAt: number) => ({ now, changedAt, seconds: (now - changedAt) / poseSecondMs })

export function loopTime(start: number, now: number, duration: number) {
  const period = duration + sizing.holdMs
  const at = start + Math.floor(Math.max(0, now - start) / period) * period
  return { at, nextAt: at + period }
}

export function replayPictureDuration(move: ReplayPicture) {
  switch (move) {
    case 'drive': return motionTimes.roll
    case 'helperIn': return ticketReplay.dropMs
    case 'helperOut': return ticketReplay.hopMs
    case 'compact': case 'full': return ticketFold.durationMs
    case 'card': return sizing.beforePressMs + ticketCard.railSlideMs
    case 'arrival': return yardMapLimits.arrivalMs
    case 'commit': return yardMapLimits.commitMs
    case 'merge': return yardMapLimits.mergeMs
    case 'release': return yardMapLimits.releaseMs
    case 'signalIn': case 'signalOut': return yardMapLimits.signalMs
    case 'deployCrate': return deployWait.raiseMs + deployWait.riseMs + deployWait.squaresMs
    case 'deployTick': return deployTotalMs
  }
}

function ticketScene(yard: ReturnType<typeof replayYard>, folded = false): TicketScene {
  const scene = neonTicketGrid(yard, sizing.ticketWidth, yard.at, undefined, undefined, folded)
  if (Array.isArray(scene)) throw new Error('Replay ticket scene requires a board')
  return scene
}

type TicketMove = Extract<ReplayPicture, 'drive' | 'helperIn' | 'helperOut' | 'compact' | 'full' | 'card'>
export function replayTicketScene(move: TicketMove, start: number, now: number) {
  const folding = move === 'compact' || move === 'full'
  const helper = move === 'helperIn' || move === 'helperOut'
  const duration = replayPictureDuration(move)
  const { at, nextAt } = loopTime(start, now, duration)
  const yard = replayYard(at, move === 'drive' ? 'mock-up' : 'idea',
    helper ? replayHelper(at, move === 'helperOut') : undefined)
  if (move === 'card') {
    const sample = yard.tickets!.list[0]
    sample.title = words.sample.cardTitle
    delete sample.branch
    const pressAt = at + sizing.beforePressMs
    const pressed = now >= pressAt
    return { nextAt: pressed ? nextAt : pressAt, ...replayCardScene(yard, ticketScene(yard), clockAt(now, pressAt), pressed) }
  }
  const scene = ticketScene(yard, move === 'compact')
  if (move === 'drive') scene.headers = []
  const previous = folding ? ticketScene(yard, move === 'full') : move === 'drive' ? ticketScene(replayYard(at, 'idea')) : undefined
  const clock: TicketClock = { ...clockAt(now, at), before: previous }
  const shown = move === 'helperOut' && now >= at + duration ? ticketScene(replayYard(at, 'idea')) : scene
  return { nextAt, scene: shown, clock }
}

function replayCardScene(yard: ReturnType<typeof replayYard>, base: TicketScene, clock: TicketClock, pressed: boolean) {
  const [first] = base.lanes
  const offset = ticketCardRailOffset(base, first, first.cars[0])
  const scene = lowerTicketRail(base, first.id, offset)
  const [lane] = scene.lanes
  const [car] = lane.cars
  const selected = { ...car, selected: true, race: car.race && { ...car.race, titleY: undefined } }
  const drawing = { ...scene, lanes: [{ ...lane, cars: [selected] }] }
  const railSlides = new Map([[lane.index, { at: clock.changedAt!, from: 0, to: offset }]])
  const band = { top: lane.top, bottom: lane.top + lane.height, lane: lane.index, tickets: [car.id] }
  const picture = {
    width: scene.width, height: scene.height, inset: 0, scene, selectedBand: band,
    foot: scene.height - captionLimits.height,
    cardTarget: { car, cars: lane.cars, labelLanes: [lane], shift: 0, railOffset: offset, folded: false },
  }
  const facts = ticketDetailsOf(yard.tickets!.list[0], yard.at)
  const plan = planTicketCard(picture, facts, labelFactsControls([{ label: ticketTab.hide }]), CELL)
  if (!plan) throw new Error('Replay ticket card requires a visible card')
  return { scene: pressed ? drawing : base, clock: pressed ? { ...clock, railSlides } : undefined,
    card: pressed ? { picture, plan, lane } : undefined }
}

type YardMove = Extract<ReplayPicture, 'arrival' | 'commit' | 'merge' | 'release' | 'signalIn' | 'signalOut'>

export function replayYardScene(move: YardMove, start: number, now: number) {
  const duration = replayPictureDuration(move)
  const { at, nextAt } = loopTime(start, now, duration)
  const before = replayYard(at, 'building'), after = replayYard(at, 'building')
  // T357: a helper chat works the sample siding (it rides no car), so the siding shows no "Waiting on nobody" signal.
  const crew: Actor = { id: 'chat:replay', kind: 'chat', name: words.helper, session: 'replay-chat', parent: session, status: 'working', branch, seenAt: at }
  before.actors = after.actors = [crew]
  const [work] = before.work
  const queued = { branch: work.id, sha: work.branches[0].sha!, at }
  switch (move) {
    case 'arrival': before.work = []; break
    case 'commit':
      after.work[0].branches[0].ahead += words.sample.commitBatch
      after.work[0].branches[0].sha = undefined
      break
    case 'merge': after.work = []; after.unreleased = [queued]; break
    case 'release':
      before.work = []; after.work = []; before.unreleased = [queued]
      after.lanes[0].live!.version = words.sample.releaseVersion
      break
    case 'signalIn': after.decisions = [replaySignal(at)]; break
    case 'signalOut': before.decisions = [replaySignal(at)]; break
  }
  const width = move === 'commit' ? yardMapLimits.referenceWidth : sizing.yardWidth
  const old = layoutYardMap(before, width, sizing.yardHeight)
  const map = layoutYardMap(after, width, sizing.yardHeight, old)
  const transfers = yardMapMoves(map, old)
  const kind = move === 'signalIn' || move === 'signalOut' ? 'signal' : move
  const transfer = transfers.find(one => one.kind === kind)
  if (!transfer) throw new Error(`Replay yard did not produce ${kind}`)
  const moving = transfers.filter(one => one === transfer || (move === 'release' && one.kind === 'version'))
  const clock = { ...clockAt(now, at), before: old, transfers: moving.map(one => ({ ...one, before: old, elapsed: now - at, ratio: 1 })) }
  return { nextAt, map, clock }
}

export function captionLines(description: string, width: number) {
  const lines: string[] = []
  let line = ''
  for (const word of description.split(' ')) {
    const joined = line ? `${line} ${word}` : word
    if (line && textWidth(joined, 'words', 400, sizing.font) > width) {
      lines.push(line)
      line = word
    } else line = joined
  }
  return [...lines, line]
}
