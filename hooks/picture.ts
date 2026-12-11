import type { Actor, Yard, YardEvent } from '../types/yard.ts'
import type { Box, Scene } from '../types/scene.ts'
import type { CrewChat, CrewContext, Stop } from '../types/crew.ts'
import { chooseLayout, narrowText } from '../src/layout/index.ts'
import { sideYardHeight, yardMapInteraction, yardMapLines, yardTopLine, type SidingOrder, type YardMap, type YardPillInputs } from '../src/layout/yardmap.ts'
import { yardPaneLayout } from '../src/layout/yard-pane.ts'
import { draw, drawTicketsOff, ticketWriter, sourceBudget, type TicketRailSlide } from '../src/draw/index.ts'
import { yardMapWriter } from '../src/draw/yardmap.ts'
import { liveYard, pendingPress, ticketMovesBetween } from './live.ts'
import { drawHover } from '../src/draw/hover.ts'
import { carSpotBox, CELL, sidingCountSpot } from '../src/answering.ts'
import { burstTimes, emptyScore, enqueue, queueEvents, nextCueAt, cueAt, cueSession, showCues, OLD_NEWS_MS, visibleStart, visitsRoof, type Cue, type MoveFact, type MoveFits, type Reading } from '../src/draw/playlist.ts'
import { onYardRoof, projectYardMoves, yardMapMoves } from '../src/draw/yard-moves.ts'
import { readNoticeLines, yardEvents } from '../src/model.ts'
import { waitKey } from '../src/decisions.ts'
import { openWaits, orchestratorName } from '../src/tickets.ts'
import { captionFits, captionLimits, clip, crewLimits, crewWords, ellipsis, isBurst, logWords, mod, motionTimes, moveTimes, paneRowPx, projectPaneMinHeight, raceCar, tabEntry, ticketCard, ticketFold, ticketLane, ticketList, ticketPaneRoom, ticketTab, ticketWelcome, words, yardSide } from '../src/words.ts'
import { emptyCaption, seatFoot, type CaptionLine } from '../src/caption.ts'
import { grown, neonTicketGrid, projectPaneHeight, sideTicketGrid, TICKET_GRID_MIN, ticketBoardLeft, ticketHeaders, ticketLaneScene, ticketLines, ticketWaitFor, ticketWelcomeCopy, type TicketScene } from '../src/layout/tickets.ts'
import type { TicketPicture, TicketPictureBand } from '../src/ticket-details.ts'
import { TICKET_STAGES } from '../types/tickets.ts'
import { ticketLanePartId, ticketPartId } from '../src/ticket-geometry.ts'
import { colors } from '../src/draw/looks.ts'
import { stepLength } from '../src/draw/motion.ts'
import { crewFooter, crewLayout, crewNamesRead, crewOf, unmannedWords } from '../src/layout/crew.ts'
import { lookTurn } from '../src/layout/scene.ts'
import { crewHover, drawCrew, seekCrewFades, seekCrewTravel } from '../src/draw/crew.ts'
import { advanceLoops } from '../src/draw/life.ts'
import { seekOneShots } from '../src/draw/moves.ts'
import { rowOf, type LogEntry } from '../src/sharedlog.ts'
import { lightsOn, type Lamp } from '../src/draw/entry.ts'
import { createTicketReplay } from '../src/ticket-replay.ts'
import { createHelperHops } from '../src/helper-hops.ts'
import { raceSignalBox } from '../src/ticket-geometry.ts'
import { lowerTicketRail, planTicketCard, ticketCardRailOffset, type TicketAnswerSheet, type TicketCardInput } from './ticket-details.ts'

export type { TicketPicture } from '../src/ticket-details.ts'
type PanePicture = { source: string; alt: string; width: number; height: number; scene: Scene; hover: string }
export type Drawn = { paneHeight: number } & (
  /** `nextAt`: when the next change in the playlist starts, so the pane is drawn again then. */
  | ({ kind: 'svg'; nextAt?: number } & Partial<Pick<ReturnType<typeof yardMapWriter>, 'pills' | 'copies'>> & PanePicture)
  | { kind: 'words'; lines: string[]; nextAt?: number }
)
type TicketDrawn = Extract<Drawn, {kind:'words'}> |
  (({kind:'svg'; fittedCardTitle?:string} & TicketPicture | {kind:'stack'; pictures:TicketPicture[]}) &
    {paneHeight:number; nextAt?:number; answerSheet?:TicketAnswerSheet; tall?:boolean})

/** The row the pane's text is laid on, in px (answering.ts `CELL`). */
const ROW = paneRowPx

const paneSizes = new WeakMap<Yard, { slot: number; height: number }>()
function paneHeightFor(yard: Yard, slot: number): number {
  let size = paneSizes.get(yard)
  if (size?.slot !== slot) paneSizes.set(yard, size = { slot, height: projectPaneHeight(yard, slot) })
  return size.height
}

/**
 * The picture a whole number of rows tall (0.9.5). A picture of any other height sits in a box of whole rows with a few pixels
 * of slack, and where the host puts the slack (centred, as an `Svg` given a box of another shape is) moves the whole picture
 * whenever the height changes. With no slack there is nothing to move: the extra is ground, drawn below the content.
 */
const wholes = new WeakMap<Scene, Scene>()
export function wholeRows(scene: Scene): Scene {
  let whole = wholes.get(scene)
  if (whole === undefined) wholes.set(scene, (whole = grown(scene, Math.ceil(scene.height / ROW) * ROW)))
  return whole
}

export function slotWidth(bodyColumns: number, pixelsPerColumn: number): number {
  const pixels = Number.isFinite(pixelsPerColumn) && pixelsPerColumn > 0 ? pixelsPerColumn : 8.46
  return Math.floor(bodyColumns * pixels)
}

function refreshLoops<T extends { source: string }>(picture: T, elapsed: number): T | undefined {
  const source = advanceLoops(picture.source, elapsed)
  return source === picture.source ? picture : source.length < sourceBudget ? { ...picture, source } : undefined
}

function refreshTicketLoops(drawn: TicketDrawn, elapsed: number): TicketDrawn | undefined {
  if (drawn.kind === 'words') return drawn
  if (drawn.kind === 'svg') return refreshLoops(drawn, elapsed)
  const pictures = drawn.pictures.map(p => refreshLoops(p, elapsed))
  if (!pictures.every(p => p !== undefined)) return undefined
  return pictures.some((p, i) => p !== drawn.pictures[i]) ? { ...drawn, pictures } : drawn
}

const CREW='oh-my-clawd-crew'
/** T492: the "+N more" the picture or the words end on, the chats it hides (waiting first) and, in a picture, where its words stand. */
type CrewMore = { text: string; chats: CrewChat[]; box?: Box }
const waitingFirst = (chats: CrewChat[]) => [...chats.filter(c => c.state === 'waiting'), ...chats.filter(c => c.state !== 'waiting')]
type CrewPicture = { chats: CrewChat[]; paneHeight: number; more?: CrewMore } & (
  | { kind: 'svg'; source: string; hover:string; width: number; height: number; stops: Stop[]; nextAt?: number }
  | { kind: 'words'; lines: string[]; nextAt?: never }
)
type CrewSvg = Extract<CrewPicture,{kind:'svg'}>

/** The plain Crew picture and its clocks, where its stops stood, and where its rails ran (T112). */
let crewFrame: { sig: string; trips:string; flight:string; width:number; at: number; paintedAt:number; travelAt?:number; repo: string; picture: CrewSvg; chats: Map<string,CrewChat>
  places: Map<string,string>; rails: Map<string,string>; until: number } | undefined
export function resetCrewMotion() { crewFrame = undefined }

export function crewPaneFor(yard: Yard, slot: number, contexts?: ReadonlyMap<string, CrewContext>, now?: number, stillAt = yard.at): CrewPicture {
  // A still draw of the same snapshot must keep the seat changes Tickets has already observed.
  const at = now ?? (reduced && replayFrame?.yard === yard && !replayFrame.motion ? Math.max(stillAt, replayFrame.at) : stillAt)
  const replay = now !== undefined || reduced ? replayForTickets(yard, at, now !== undefined) : undefined
  const flight = now !== undefined || reduced ? helperHops.frame(at) : undefined
  const replayDue = helperHops.usesReplay() ? replay?.nextAt : undefined
  const flightKey = JSON.stringify([flight?.active?.actor.id, flight?.active?.at, flight?.phase, flight?.nextAt, replayDue, [...flight?.onBar ?? []]])
  const withEntry = (picture: CrewSvg) => {
    if (flight?.active || now === undefined || !entries.has(CREW)) return picture
    const { source, stops, width, height } = picture
    const lamps = stops.map(stop => ({key:stop.chat.id, x:stop.x, y:stop.y}))
    const lit = entered(CREW, source, 'data-chat', lamps, width, height, now)
    return lit === source ? picture : { ...picture, source:lit }
  }
  const crew = crewOf(yard, contexts, flight?.home)
  // H9: Crew reserves only the bar; its own rows grow it. No tab keeps the six-lane Tickets height.
  const paneHeight = projectPaneMinHeight
  const layout = slot >= crewLimits.minWidth ? crewLayout(crew, slot, paneHeight) : undefined
  // T492: a picture that would cut a chat's name to a few letters gives way to the words list, where every name is whole.
  if (layout !== undefined && crewNamesRead(layout)) {
    if (now !== undefined) hearPane(yard,now)
    const prior = now !== undefined && crewFrame?.repo === yard.repo.name && now >= crewFrame.at && now - crewFrame.at <= moveTimes.drawnAgo ? crewFrame : undefined
    // T154: a question leaving or an answer returning plays here as on Tickets and the Yard, in the same cue.
    const stops = [...(layout.root ? [layout.root] : []), ...layout.lines.flatMap(line => 'stops' in line ? line.stops : [])]
    const discard = now === undefined ? undefined : discardPresentation()
    const trips = now === undefined ? [] : drawnCues(now,c => (c.move === 'leap' || c.move === 'landing') &&
      stops.some(stop => stop.chat.session === cueSession(c)))
    const sig = now === undefined ? '' : JSON.stringify([layout,crew.gone,crew.staleBranches,trips.map(c => c.event.id),flightKey])
    // Keep the still (M1) or a travel still in flight (M4).
    if (prior?.width === slot && prior.flight === flightKey && (now! < prior.until && JSON.stringify(trips.map(c => c.event.id)) === prior.trips || prior.until === 0 && prior.sig === sig) && !stops.some(({chat}) => {
      const old = prior.chats.get(chat.id)
      return old && JSON.stringify([old.move,old.moveSince,old.held,old.helperActors]) !==
        JSON.stringify([chat.move,chat.moveSince,chat.held,chat.helperActors])
    })) {
      const elapsed = now! - prior.paintedAt
      const loops = advanceLoops(prior.picture.source, elapsed)
      const advanced = trips.length ? seekOneShots(loops,elapsed) : seekCrewFades(loops,elapsed)
      const source = prior.travelAt === undefined ? advanced : seekCrewTravel(advanced, now! - prior.travelAt)
      if (source.length <= sourceBudget) {
        prior.at = now!
        return withEntry(source === prior.picture.source ? prior.picture : { ...prior.picture, source })
      }
    }
    const out = { places:new Map<string,string>(), rails:new Map<string,string>() }
    const travelAt = now !== undefined && prior && prior.width !== slot ? now : yard.at
    const elapsed = now === undefined ? 0 : now-travelAt
    const travel = elapsed >= 0 && elapsed < moveTimes.crewTravel
    const crewClock = now === undefined ? flight && { now:at, still:true as const, helperHop:flight }
      : {now,cues:trips,before:prior?.chats,elapsed,places:travel ? prior?.places : undefined,rails:travel ? prior?.rails : undefined,out,helperHop:flight}
    const source = drawCrew(crew, layout, crewClock)
    const moved = !!prior && ([...out.places].some(([key,at]) => prior.places.get(key) !== undefined && prior.places.get(key) !== at)
      || [...out.rails].some(([key,d]) => prior.rails.get(key) !== undefined && prior.rails.get(key) !== d))
    const until = Math.max(moved && travel ? travelAt + moveTimes.crewTravel : 0,...trips.map(c => c.end))
    const hover = crewHover(layout, flight?.onBar)
    if (source.length <= sourceBudget && hover.length <= sourceBudget) {
      const nextAt = Math.min(until > 0 ? until : Infinity, flight?.nextAt ?? Infinity, replayDue ?? Infinity)
      const shown = new Set(stops.map(stop => stop.chat.id)), hidden = waitingFirst(crew.chats.filter(chat => !shown.has(chat.id)))
      // The row a press takes over words on this baseline, as a stop's (register.tsx).
      const note = layout.lines.find(line => line.kind === 'note'), footer = crewFooter(crew, layout), row = (baseline: number) => (Math.round(baseline / paneRowPx) - 1) * paneRowPx
      const box = !layout.more || !hidden.length ? undefined : note ? { x: note.x - 4, y: row(note.labels[0]!.y), w: note.end - note.x + 4, h: paneRowPx }
        : footer.more && { x: footer.more.x, y: row(footer.y + 4), w: footer.more.w, h: paneRowPx }
      const picture: CrewSvg = {
        kind: 'svg', source, hover, width: layout.width, height: layout.height, paneHeight, chats: crew.chats,
        stops, ...(box ? { more: { text: crewWords.moreRows(layout.more), chats: hidden, box } } : {}),
        ...(Number.isFinite(nextAt) ? { nextAt } : {}),
      }
      if (now !== undefined) crewFrame = {sig,flight:flightKey,width:slot,at:now,paintedAt:now,travelAt:moved && travel ? travelAt : undefined,repo:yard.repo.name,picture,chats:new Map(crew.chats.map(c => [c.id,c])),
        places:out.places,rails:out.rails,until,trips:JSON.stringify(trips.map(c => c.event.id))}
      else resetCrewMotion()
      return withEntry(picture)
    }
    discard?.()
  }
  resetCrewMotion()
  const chats = crew.chats.slice(0, crewLimits.rows)
  const branches = crew.unmanned.slice(0, crewLimits.rows - chats.length)
  const more = crew.chats.length + crew.unmanned.length - chats.length - branches.length
  const hidden = waitingFirst(crew.chats.slice(chats.length))
  return {
    kind: 'words', chats, paneHeight, ...(more && hidden.length ? { more: { text: crewWords.moreRows(more), chats: hidden } } : {}),
    lines: [
      ...branches.map(branch => [branch.branch, ...unmannedWords(branch)].join(words.separator)),
      ...(crew.chats.length || crew.unmanned.length ? [] : [crewWords.empty]),
      crewWords.gone(crew.gone),
      ...(crew.staleBranches ? [crewWords.unmanned(crew.staleBranches)] : []),
      ...(more ? [crewWords.moreRows(more)] : []),
    ],
  }
}

export function logPaneFor(yard: Yard, slot: number, entries: readonly LogEntry[], now = yard.at) {
  const lines = entries.length === 0 ? [yard.tickets?.isOn ? logWords.empty : ticketList.off]
    : [logWords.head(entries.length), ...entries.toReversed().map(entry => rowOf(entry, now))]
  return { lines, paneHeight:paneHeightFor(yard,slot) }
}

/**
 * One tab's beat playlist (Slice 3): the Yards it has heard of, each laid out once for the tab's
 * width (and pressed car), and each scene's hover layer (DESIGN §6 rule 5: kept with its scene).
 */
type Tab = { key: string; scenes: Map<Yard, YardMap>; hovers: WeakMap<Scene, string> }
const newTab = (): Tab => ({ key: '', scenes: new Map(), hovers: new WeakMap() })
const yardTab = newTab(), ticketsTab = newTab()
const ticketReplay = createTicketReplay()
let helperHops = createHelperHops()
let replayFrame: { yard: Yard; at: number; motion: boolean; value: ReturnType<typeof ticketReplay.read> } | undefined
export function resetTicketReplay() {
  ticketReplay.reset()
  helperHops = createHelperHops()
  replayFrame = undefined
}

export function replayForTickets(yard: Yard, now: number, motion: boolean) {
  const previous = replayFrame
  if (previous?.yard.repo.name === yard.repo.name) {
    if (yard.at < previous.yard.at && now >= previous.at) yard = previous.yard
    if (yard === previous.yard && previous.motion === motion && now === previous.at) return previous.value
    if (motion && previous.motion && now >= previous.at) {
      // The replay already knows when a seat changes. Read each elapsed deadline
      // at that time so mounting a pane late cannot restart a crossing.
      let due = previous.value.nextAt
      while (due !== undefined && due < now) {
        const value = ticketReplay.read(previous.yard, due, true)
        helperHops.observe(previous.yard, value.workers, due, true)
        due = value.nextAt
      }
    } else if (now < previous.at) helperHops = createHelperHops()
  } else helperHops = createHelperHops()
  const value = ticketReplay.read(yard, now, motion)
  helperHops.observe(yard, value.workers, now, motion)
  replayFrame = { yard, at: now, motion, value }
  return value
}
let score=emptyScore()
const firstCueDraw = new Set<string>()
const drawnCues = (now:number, fits:(cue:Cue)=>boolean, transfers?:MoveFits) => showCues(score,now,firstCueDraw,fits,transfers)
const cueHistory = () => [...score.settled,...score.cues]
/** A picture that falls back to words has not shown these moves. */
function discardPresentation() {
  const {cues,settled,presented} = score
  return () => {
    Object.assign(score,{cues,settled,presented})
    for (const id of firstCueDraw) if (!presented.has(id)) firstCueDraw.delete(id)
  }
}
export const activeCue=(now:number) => cueAt(score,now)
/** Every move the score holds, for tests that name what was queued (T392). */
export const queuedCues=() => [...score.settled,...score.cues]
export const activeHelperCrossing = (now: number) => helperHops.frame(now).active
export function nextMotionWake(now:number) {
  if (reduced) return
  const cue = nextCueAt(score,now)
  const helper = helperHops.frame(now).nextAt
  const due = Math.min(...[cue, helper, ...[...mounted.values()].map(frame => frame.drawn.nextAt)]
    .filter((at): at is number => at !== undefined && at > now))
  return Number.isFinite(due) ? due : undefined
}
export function motionClock(now:number) {
  const yard=score.previous, session=yard?.actors.find(a => a.kind==='this-chat')?.session
  const cues = reduced ? [] : drawnCues(now,c => c.move==='leap' || c.move==='landing' ||
    c.event.kind==='newcomer' && c.event.parent===session)
  return {cue:cues[0],eventCount:score.eventCount,pending:session ? visibleStart(score.pending.get(session),now) : undefined,
    arrivals:score.cues.filter(c => c.move==='leap' && score.presented.has(c.event.id) && now<c.end),
    walkAt:score.cues.find(c=>c.move==='walk' && score.presented.has(c.event.id) && now<c.end)?.at}
}
let notifyMove:(()=>void)|undefined
let reduced=false
export function watchMotion(notify:(()=>void)|undefined,motion=true) {
  notifyMove=notify; reduced=!motion
  if (reduced) {
    score={...score,cues:[],settled:[],readings:[],presented:new Map()}
    firstCueDraw.clear()
    touched.clear(); mounted.clear(); resetCrewMotion()
    entries.clear(); ticketRails = undefined
    helperHops = createHelperHops()
    replayFrame = undefined
  }
}
export function paneTime(motion:boolean,now:number) { return motion ? now : undefined }
const awaitingCompose=new Map<string,NonNullable<Yard['events']>[number]>()
export function hearCalls(yard:Yard|undefined,log:readonly LogEntry[],now:number) {
  if (!yard) return
  const own=yard.actors.find(a=>a.kind==='this-chat')?.session
  // watchCall appends its shared-log entry after composing the tool's heartbeat.
  // Hear that entry before a long tool call returns.
  for (const event of yardEvents(yard,yard,[],log,own)) {
    if (event.at<=now && now-event.at<=OLD_NEWS_MS && (event.kind==='helper' || event.kind==='start-card')) awaitingCompose.set(event.id,event)
  }
  hearMotion(yard,now)
}

/** A poll can fold several recorded stage moves into one final ticket. Recover
 * intermediate destinations only when the last ledger move agrees with the board. */
function recordedStages(before:Yard|undefined,yard:Yard): MoveFact[] {
  if (!before?.tickets || !yard.tickets || yard !== liveYard()) return []
  const previous = new Map(before.tickets.list.map(ticket => [ticket.id,ticket]))
  const rows = Map.groupBy(ticketMovesBetween(before.at,yard.at),row => row.id)
  return yard.tickets.list.flatMap(ticket => {
    const old = previous.get(ticket.id), history = rows.get(ticket.id)
    if (!old || !history || history.length < 2 || history.at(-1)?.at !== ticket.stageSince) return []
    if (history.at(-1)?.stage !== ticket.stage) return []
    let previousStage = old.stage
    return history.flatMap((row,index) => {
      const stage = row.stage
      if (stage === previousStage) return []
      previousStage = stage
      if (index === history.length-1 && yard.events?.some(e => e.kind === 'live' && e.ticket === ticket.id && e.at === row.at)) return []
      return [{kind:'ticket-stage',id:`tk:moved:${ticket.id}:${row.at}:${index}`,ticket:ticket.id,branch:ticket.branch,at:row.at,stage} satisfies MoveFact]
    })
  })
}

/** File polls can see event-only changes which the legacy scene fingerprint omits. */
export function hearMotion(yard:Yard,now:number):boolean {
  let previous=score.previous
  if (previous && (previous.repo.name!==yard.repo.name || yard.at<previous.at)) {
    score=emptyScore(); awaitingCompose.clear()
    firstCueDraw.clear()
    touched.clear()
    mounted.clear()
    yardTab.scenes.clear()
    yardEpoch=ticketEpoch=undefined
    resetCrewMotion()
    previous=undefined
  }
  const observed = yard
  for (const e of yard.events ?? []) awaitingCompose.delete(e.id)
  if (awaitingCompose.size) yard={...yard,events:[...(yard.events ?? []),...awaitingCompose.values()]}
  if (score.previous===yard && !(yard.events ?? []).some(e => e.at<=now && !score.seen.has(e.id))) return false
  const prior=score.cues.at(-1), count=score.eventCount
  const from=previous
  const maps=new Map<Yard,YardMap>()
  const mapOf=(snapshot:Yard) => {
    let map=maps.get(snapshot)
    if (!map) maps.set(snapshot,map=yardPaneLayout(snapshot,moveTimes.referenceWidth,projectPaneMinHeight))
    return map
  }
  score=queueEvents(score,yard,now,event => {
    const oldTicket=from?.actors.find(a => a.session===event.session)?.ticket
    const stand=(snapshot:Yard|undefined,id:string|undefined) => {
      if (!snapshot || !id) return undefined
      const grid=neonTicketGrid(snapshot,moveTimes.referenceWidth,snapshot.at)
      return !Array.isArray(grid) ? grid.lanes.flatMap(l => l.cars).find(c => c.id===id) : undefined
    }
    const a=stand(from,oldTicket), b=stand(yard,event.ticket)
    return a && b ? Math.hypot(a.feetX-b.feetX,a.y-b.y) : 0
  },reduced,(cue,time = c => c) => {
    if (!from || !visitsRoof(cue) || !score.readings.some(r => r.events.some(e => e.at < cue.event.at &&
      (e.branch !== undefined || e.ticket !== undefined)))) return
    const projected=presentedYard(mapOf(from),now,mapOf,undefined,time)
    const ends=projected.transfers.filter(m => m.event.at !== cue.event.at &&
      (onYardRoof(cue,m.to) || onYardRoof(cue,m.from))).map(m => m.end)
    const ticketEnd = cue.ticket === undefined ? undefined : ticketsAt(from,now,
      snapshot => neonTicketGrid(snapshot,moveTimes.referenceWidth,snapshot.at),true,time).ends.get(cue.ticket)
    return Math.max(cue.event.at,ticketEnd ?? cue.event.at,...ends)
  },recordedStages(previous,observed))
  const present = new Set(score.cues.map(c => c.event.id))
  for (const id of firstCueDraw) if (!present.has(id)) firstCueDraw.delete(id)
  const changed=score.cues.at(-1)!==prior || score.eventCount!==count
  if (changed) void Promise.resolve(notifyMove?.()).catch(() => {})
  return changed
}

/**
 * Remember the latest observation until a tab can paint it.
 */
export function heard(yard: Yard, now: number): void {
  hearMotion(yard,now)
  replayForTickets(yard,now,!reduced)
}

function hearPane(yard:Yard, now:number) {
  // A render awaiting the engine clock can resume after a fresher poll.
  if (score.previous?.repo.name === yard.repo.name && yard.at < score.previous.at) return
  hearMotion(yard,now)
}

function hoverOf(tab: Tab, scene: Scene, height=scene.height): string {
  if (height !== scene.height) return hoverOf(tab, { ...scene, height })
  let hover = tab.hovers.get(scene)
  if (hover === undefined) tab.hovers.set(scene, (hover = tab === ticketsTab ? drawHover(scene, false, true) : drawHover(scene)))
  return hover
}

type Mounted = { key:string; yard:Yard; cueKey?:string; transitionAt?:number; foldBefore?:TicketScene; foldAt?:number; drawn:TicketDrawn; until:number; lockUntil:number; at:number; still?:string
  caption:CaptionLine; ticketScene?:TicketScene; moveKey?:string; ticketSelection?:string
  paintTickets?:(at:number|undefined, selected:string|undefined, held:string|undefined, sheet:boolean, card?:TicketCardInput) => TicketDrawn }
const mounted=new Map<Tab,Mounted>()
/** When each tab was last asked for a picture, drawn or held: M3 lets a move start only from a picture this tab showed a moment ago. */
const touched=new Map<Tab,number>()
/** The host requests the shown tab's renderer, including a quick return within one tick. */
let visiblePane:string|undefined
function visibleTab() {
  return visiblePane==='oh-my-clawd' ? yardTab : visiblePane==='oh-my-clawd-tickets' ? ticketsTab : undefined
}
export function mayShareProjectSeats(id:string) {
  const previous=visiblePane?.replace(/^log:/,'')
  // T163: Crew's seat sits beside the project panes too; shown seats alternate renders, and each flip must not replay Lights on.
  return previous!==undefined && previous!==id && TABS.includes(previous) && TABS.includes(id)
}
/** E1 "Lights on" (T112): the tab the person just switched to, from which side, and when its first picture was drawn. */
const YARD_TAB='oh-my-clawd'
const TABS=[YARD_TAB,'oh-my-clawd-tickets','oh-my-clawd-crew']
const entries=new Map<string,{fromLeft:boolean; at?:number}>()
function entryAt(pane:string, now:number) {
  const entry = entries.get(pane)
  if (!entry) return
  entry.at ??= now
  if (now-entry.at>=tabEntry.ms || now<entry.at) { entries.delete(pane); return }
  return {elapsed:now-entry.at,fromLeft:entry.fromLeft}
}
/** The picture with its entry while the entry lasts. Motion off, a stack of lane pictures or a picture past the size rule (S1) keeps the plain cut. */
function entered(pane:string, source:string, attr:string, lamps:Lamp[], width:number, height:number, now:number|undefined) {
  const entry=now === undefined ? undefined : entryAt(pane,now)
  if (!entry) return source
  const lit=lightsOn(source,attr,lamps,width,height,entry.elapsed,entry.fromLeft)
  return (pane === TICKETS_TAB ? lit.length < sourceBudget : lit.length <= sourceBudget) ? lit : source
}
export function enterPane(id:string, bothShown = false) {
  if (id===visiblePane) return
  const from=visiblePane?.replace(/^log:/,'')
  if (!bothShown && from!==undefined && from!==id && TABS.includes(from) && TABS.includes(id)) entries.set(id,{fromLeft:TABS.indexOf(from)<TABS.indexOf(id)})
  const leaving = visibleTab()
  // Crew sits in its own seat beside the project panes: entering it hides neither, so their touches stay.
  if (leaving && !bothShown && id!=='oh-my-clawd-crew') touched.delete(leaving)
  visiblePane=id
  const behindLog=id==='log:oh-my-clawd' ? yardTab : id==='log:oh-my-clawd-tickets' ? ticketsTab : undefined
  const tab=behindLog ?? visibleTab()
  // Yard and Tickets shown side by side flip this id on every render; wiping the touch each flip made every draw a fresh still (no motion, no cache).
  if (tab && (behindLog || !bothShown)) {
    touched.delete(tab)
    if (tab === yardTab) {
      last = undefined
    }
  }
  if (id==='oh-my-clawd-crew' && !bothShown) resetCrewMotion()
}
function touch(tab:Tab,now:number|undefined) {
  if (now===undefined) return false
  const last=touched.get(tab)
  touched.set(tab,now)
  const fresh=last===undefined || now<last
  if (fresh) mounted.delete(tab)
  return fresh
}
/** The same still again is the same picture (M1): a new Yard that lays out and clocks the same is not drawn again. */
function stillOf(tab:Tab,key:string,scene:unknown,nextAt:number|undefined,now:number,lockUntil:number) {
  // Only a picture with no move left in it is a still.
  if (lockUntil>now) return {sig:undefined,same:undefined}
  // The Yard map carries its input model as well as its drawing. Only drawn marks
  // and their titles should cause a still to be re-issued on a heartbeat.
  const sig=JSON.stringify([key,scene,nextAt], (name,value) => {
    if (name==='yard' || name==='seenAt' || tab === ticketsTab && name==='at') return undefined
    if (tab === yardTab) {
      // The snapshot also carries git bookkeeping, queue history and actor
      // heartbeats. Their drawn consequences already live on the car and pose.
      if (name==='queueOrder' || name==='sidingOrder' || name==='resorted' || name==='branch') return undefined
      if (name==='actor' && typeof value === 'object') return [value.id,value.status]
      if (name==='decision' && typeof value === 'object') return [value.id,value.since,value.answer?.is]
    }
    return value
  }), m=mounted.get(tab)
  return {sig,same:m?.still===sig ? m : undefined}
}
function captionChange(tab:Tab,yard:Yard,caption:CaptionLine,now:number|undefined) {
  const prior=mounted.get(tab)
  if (now===undefined || prior?.yard.repo.name!==yard.repo.name || prior.caption.key===caption.key)
    return {burst:false,fade:false,end:0}
  const burst=isBurst(caption.count)
  const fade=!burst && caption.dimAt!==undefined && now<caption.dimAt
  return {burst,fade,end:fade ? now+captionLimits.fadeMs : 0}
}
type Lay = (of:Yard)=>TicketScene|string[]
type TicketRun = {yard:Yard; before:Yard; at:number; end:number; id:string; event:MoveFact}
const ticketTransfer = (e:YardEvent) => e.ticket !== undefined &&
  ['ticket-stage','live','arrival','departure','approach'].includes(e.kind)
function ticketStep(id:string, after:TicketScene|string[], before:TicketScene|string[]) {
  if (Array.isArray(after) || Array.isArray(before)) return 0
  const visible = (scene:TicketScene) => scene.lanes.some(lane => lane.cars.some(car => car.id === id))
  return visible(after) || visible(before) ? stepLength(after,before) : 0
}

function ticketDestination(yard:Yard, event:MoveFact): Yard {
  const {tickets} = yard, {stage} = event
  if (!tickets || stage === undefined) return yard
  const ticket = tickets.list.find(ticket => ticket.id === event.ticket)
  if (!ticket || ticket.stage === stage && ticket.stageSince === event.at) return yard
  return {...yard,tickets:{...tickets,list:tickets.list.map(old => old === ticket ?
    {...old,stage,stageSince:event.at} : old)}}
}

function ticketsAt(yard:Yard, now:number, lay:Lay, planned=false, time=(c:Cue) => c) {
  const rows = new Map<string,TicketRun[]>()
  const cues = cueHistory().map(time)
  for (const {before, yard:after, events} of score.readings) {
    if (!before) continue
    const bursts = burstTimes(events)
    const lastStage = new Map<string,Yard>()
    for (const e of events.filter(ticketTransfer)) {
      const id = e.ticket!
      const destination = ticketDestination(after,e)
      const origin = lastStage.get(id) ?? before
      if (e.stage !== undefined) lastStage.set(id,destination)
      const leaving = !after.tickets?.list.some(t => t.id===id)
      const row = leaving ? [] : rows.get(id) ?? []
      if (bursts.has(e.at)) {
        rows.set(id,row.filter(run => run.at <= e.at && run.end > e.at))
        continue
      }
      const presented = score.presented.get(e.id)
      if (presented === undefined && (!planned || now-e.at>moveTimes.lateMs)) continue
      const start = presented ?? e.at
      const active = row.findLast(run => run.at <= start && start < run.end)
      const source = active?.yard ?? origin
      const length = ticketStep(id,lay(destination),lay(source))
      if (!length) {
        if (active) rows.set(id,row.filter(run => run.at <= start))
        continue
      }
      const at = leaving ? start : Math.max(start,...cues.flatMap(c => c.event === e ? [c.at] :
        c.ticket === id && c.event.at < e.at && c.at <= start ? [c.end] : []))
      enqueue(row,{yard:destination,before:source,at,end:at+length,id,event:e},(run,at) => ({...run,at,end:at+length}),start)
      rows.set(id,row)
    }
  }
  const active:TicketRun[] = [], endpoints = new Map<string,Yard>(), waits:number[] = []
  for (const [id,row] of rows) {
    const playing = row.findLast(r => r.at<=now), waiting = row.find(r => r.at>now)
    if (waiting) waits.push(waiting.at)
    if (playing && now<playing.end) active.push(playing)
    if (waiting || playing && now<playing.end) endpoints.set(id,playing?.yard ?? waiting!.before)
  }
  const shown = ticketEndpoints(yard,endpoints)
  const groups = Map.groupBy(active,run => run.at)
  const motions = [...groups].map(([at,runs]) => {
    const origins = new Map(runs.map(r => [r.id,r.before]))
    const uniform = active.length === runs.length && runs.every(r => r.before===runs[0].before && r.yard===runs[0].yard) &&
      [...endpoints.keys()].every(id => origins.has(id))
    const source = uniform ? runs[0].before : ticketEndpoints(shown,origins)
    const before = lay(source)
    return Array.isArray(before) ? undefined : {before,at,end:Math.max(...runs.map(r => r.end)),events:runs.map(r => r.event.id)}
  }).filter(m => m !== undefined)
  const next = Math.min(...waits)
  return {yard:shown, motions, ends:new Map(active.map(run => [run.id,run.end])), nextAt:Number.isFinite(next) ? next : undefined}
}

function ticketEndpoints(yard:Yard, endpoints:ReadonlyMap<string,Yard>):Yard {
  if (!yard.tickets || !endpoints.size) return yard
  const list = new Map(yard.tickets.list.map(t => [t.id,t]))
  for (const [id,from] of endpoints) {
    const ticket = from.tickets?.list.find(t => t.id===id)
    if (ticket) list.set(id,ticket)
    else list.delete(id)
  }
  return {...yard,tickets:{...yard.tickets,list:[...list.values()]}}
}
let last: { yard: Yard; key:string; drawn: Drawn } | undefined
let yardEpoch:number|undefined
let yardLayout:YardMap|undefined
/** T96: the height the side Yard was last laid for; a pane made taller or shorter starts at the current reading, like a resize. */
let yardRoom:number|undefined
let yardSidings: { repo: string; at: number; order: SidingOrder } | undefined

function refreshYard({ drawn, at }: Mounted, now: number): Drawn | undefined {
  if (drawn.kind === 'stack') return undefined
  if (drawn.kind === 'words') return drawn
  const elapsed = now - at
  const source = seekOneShots(advanceLoops(drawn.source, elapsed), elapsed)
  return source === drawn.source ? drawn : source.length < sourceBudget ? { ...drawn, source } : undefined
}

/** The Yard projector reads timestamps from its input facts. Give it a
 * presentation view, then return transfers with their original event identity. */
function presentedYard(map:YardMap,now:number,lay:(yard:Yard)=>YardMap,transfers=new Map<Reading,Set<YardEvent>>(),time=(c:Cue) => c) {
  const view = new Map<YardEvent,YardEvent>(), originals = new Map<YardEvent,YardEvent>()
  const readings = score.readings.map(reading => ({...reading,events:reading.events.map(event => {
    const at = score.presented.get(event.id)
    if (at === undefined || at === event.at || !yardTransferEvents(reading,lay,transfers).has(event)) return event
    const timed = {...event,at}
    view.set(event,timed)
    originals.set(timed,event)
    return timed
  })}))
  const cues = cueHistory().map(time).map(cue => view.has(cue.event) ? {...cue,event:view.get(cue.event)!} : cue)
  const projection = projectYardMoves(readings,map,now,lay,new Map(),cues,false)
  return {...projection,transfers:projection.transfers.map(transfer =>
    originals.has(transfer.event) ? {...transfer,event:originals.get(transfer.event)!} : transfer)}
}

/** Ask the projector which facts this width can turn into transfers, including
 * ones queued behind another transfer in the same reading. */
function yardTransferEvents(reading:Reading,lay:(yard:Yard)=>YardMap,transfers:Map<Reading,Set<YardEvent>>) {
  const known = transfers.get(reading)
  if (known) return known
  const visible = new Set<YardEvent>()
  transfers.set(reading,visible)
  if (!reading.before) return visible
  const map = lay(reading.yard)
  let at:number|undefined = Math.min(...reading.events.map(e => e.at))
  while (at !== undefined) {
    const projection = projectYardMoves([reading],map,at,lay,new Map(),[],false)
    for (const {event} of projection.transfers) visible.add(event)
    at = projection.nextStart
  }
  return visible
}

/**
 * With motion on, keep the mounted arrangement while its loops advance on redraw.
 * With motion off, draw the current Yard as a still.
 */
export function paneFor(yard: Yard, slot: number, now?: number, caption:CaptionLine=emptyCaption, room?: number, pills?: YardPillInputs): Drawn {
  // T96: under the side width main runs down, and the picture is as tall as its rows, kept within the `room` the pane shows.
  const side = slot < yardSide.maxWidth
  const notice = readNoticeLines(yard)
  const paneHeight = side && notice === undefined && slot >= yardSide.minWidth
    ? sideYardHeight(yard,room) : projectPaneMinHeight
  if (notice !== undefined) return { kind: 'words', lines: notice, paneHeight }
  if (now !== undefined) hearPane(yard,now)
  const held=pendingPress()?.id
  const layoutKey = [slot,paneHeight,side ? room : undefined].join('|')
  if (yardSidings && (yardSidings.repo !== yard.repo.name || yard.at < yardSidings.at)) yardSidings = undefined
  // A resize, a repository switch, or returning from reduced motion starts at
  // the current reading. A burst also settles immediately but keeps its slots.
  if (yardLayout && (yardLayout.width !== slot || (side && yardRoom !== room) ||
      yardLayout.yard.repo.name !== yard.repo.name || yard.at < yardLayout.yard.at)) {
    yardLayout = undefined
    yardTab.scenes.clear()
    touched.delete(yardTab)
  }
  if (now === undefined) {
    touched.delete(yardTab)
    mounted.delete(yardTab)
  } else touch(yardTab,now)
  const prior = mounted.get(yardTab)
  const presentation = ({name,look,move,moveSince,codexPose}: Actor) => ({name,look,move,moveSince,codexPose})
  const cast = (of: Yard) => [...of.roster?.actors ?? [], ...of.actors].filter(actor => actor.moveSince !== undefined)
  const castKey = (of: Yard) => JSON.stringify(cast(of).map(actor => [actor.id,presentation(actor)]))
  const changedCast = prior !== undefined && prior.yard !== yard && castKey(prior.yard) !== castKey(yard)
  if (changedCast) yardTab.scenes.clear()
  const currentCast = new Map(cast(yard).map(actor => [actor.id,presentation(actor)]))
  const here = new Map<Yard,YardMap>()
  const lay = (of: Yard) => {
    if (!changedCast && yardLayout?.yard === of && (side || yardLayout.height === paneHeight)) return yardLayout
    const known = here.get(of) ?? (yardTab.key === layoutKey ? yardTab.scenes.get(of) as YardMap | undefined : undefined)
    if (known) return known
    const order = !side && yardSidings?.repo === of.repo.name ? yardSidings.order : undefined
    // A cue can retain older track geometry. Its existing riders still use
    // today's roster presentation, including a new start of the same move.
    const refresh = <T extends Actor>(actor: T): T => ({ ...actor, ...currentCast.get(actor.id) })
    const view = of === yard || !currentCast.size ? of : {
      ...of, actors:of.actors.map(refresh),
      roster:of.roster && { ...of.roster, actors:of.roster.actors.map(refresh) },
      tickets:of.tickets && { ...of.tickets, list:of.tickets.list.map(ticket => {
        const workers = ticket.workers
        return workers?.rider === undefined ? ticket : { ...ticket,
          workers:{ ...workers, rider:{ ...workers.rider, actor:refresh(workers.rider.actor) } } }
      }) },
    }
    const scene = { ...yardPaneLayout(view,slot,projectPaneMinHeight,yardLayout,order,room), yard:of }
    here.set(of,scene)
    return scene
  }
  const waits = new Set(openWaits(yard.decisions).map(waitKey))
  const key=JSON.stringify([layoutKey,held,caption,[...waits],pills])
  if (now === undefined && last?.yard === yard && last.key===key) return last.drawn
  if (side ? slot < yardSide.minWidth : chooseLayout(slot) === 'narrow') {
    const drawn: Drawn = { kind: 'words', lines: narrowText(yard), paneHeight }
    if (now === undefined) last = { yard, key, drawn }
    return drawn
  }
  const change=captionChange(yardTab,yard,caption,now)
  if (yardTab.key !== layoutKey) { yardTab.key = layoutKey; yardTab.scenes.clear() }
  if (now !== undefined) for (const {before, yard:observed} of score.readings) {
    if (before && !yardTab.scenes.has(before)) yardTab.scenes.set(before,lay(before))
    const from = before && yardTab.scenes.get(before) as YardMap | undefined
    if (from) yardLayout = from
    if (!yardTab.scenes.has(observed)) yardTab.scenes.set(observed,lay(observed))
    yardLayout = yardTab.scenes.get(observed) as YardMap
  }
  const observedYards = new Set(score.readings.flatMap(r => r.before ? [r.before,r.yard] : [r.yard]))
  for (const key of yardTab.scenes.keys()) if (!observedYards.has(key)) yardTab.scenes.delete(key)
  const current = lay(yard)
  const discard = now === undefined ? undefined : discardPresentation()
  const transferEvents = new Map<Reading,Set<YardEvent>>()
  let projection = now === undefined ? undefined : presentedYard(current,now,lay,transferEvents)
  const presented = score.presented
  const cues = now === undefined ? [] : drawnCues(now,c => {
    if (!(projection?.map ?? current).sidings.some(({car}) => onYardRoof(c,car))) return false
    if (c.event.kind !== 'commit' && c.event.kind !== 'live') return true
    const reading = score.readings.find(r => r.events.includes(c.event))
    if (!reading?.before) return true
    return !yardMapMoves(lay(reading.yard),lay(reading.before)).some(move =>
      c.event.kind === 'commit' ? move.kind === 'commit' && onYardRoof(c,move.to) :
        (move.kind === 'release' || move.kind === 'version') && (c.event.lane === undefined || c.event.lane === yard.lanes[move.from.lane]?.id))
  },(event,reading) => yardTransferEvents(reading,lay,transferEvents).has(event))
  if (now !== undefined && presented !== score.presented) projection = presentedYard(current,now,lay,transferEvents)
  const projected = projection?.map ?? current
  const sidings = projected.sidings.map(siding => {
    const decision = siding.signal?.decision
    return decision && !decision.answer && !waits.has(waitKey(decision)) ? {...siding,signal:undefined} : siding
  })
  const scene = projected !== current || sidings.some((s,i) => s !== projected.sidings[i]) ? yardMapInteraction({...projected,sidings}) : projected
  yardLayout = current
  yardRoom = room
  if (!side) yardSidings = { repo: yard.repo.name, at: yard.at, order: current.sidingOrder }
  if (now!==undefined) yardEpoch ??= Math.min(now,yard.at)
  const burst = projection?.burst
  // A signal fade and roof cue from the same event share one endpoint.
  const transfers = projection?.transfers ?? []
  const separate = transfers.filter(t => !cues.some(c => c.event === t.event))
  const transferEnd = separate.length ? Math.max(...separate.map(t => t.end)) : Infinity
  const cueEnds = cues.map(c => Math.max(c.end,...transfers.filter(t => t.event === c.event).map(t => t.end)))
  const wakeAt = Math.min(projection?.nextStart ?? Infinity,transferEnd,...cueEnds)
  const lockUntil=Math.max(change.end,Number.isFinite(wakeAt) ? wakeAt : 0)
  const runKeys = transfers.map(t => JSON.stringify([t.kind,t.from.key,t.before.yard.at,t.to.x,t.to.y]))
  const clocked = now !== undefined && (!burst || cues.length > 0 || runKeys.length > 0)
  // A burst changes the settled cars even when the running moves are unchanged.
  if (burst) runKeys.push(JSON.stringify(['burst',burst.id]))
  const moveKey = JSON.stringify([...runKeys,...cues.map(c => c.event.id)])
  const playingKeys: string[] = prior?.moveKey ? JSON.parse(prior.moveKey) : []
  const lighting = now !== undefined && entryAt(YARD_TAB,now)
  if (now !== undefined && !changedCast && prior?.key === key && [...runKeys,...cues.map(c => c.event.id)].every(id => playingKeys.includes(id)) && now < prior.lockUntil &&
      (lockUntil > now || !!playingKeys.length) &&
      !lighting) {
    const painted = refreshYard(prior,now)
    if (painted) return painted
  }
  // F3/F8: a waiting rider whose look turns during the move is laid again just after the turn, so the move ends on the still.
  const turn=clocked ? lookTurn(scene.yard,now,lockUntil) : undefined
  const late=turn===undefined ? {} : {late:{at:turn,map:lay({...scene.yard,at:Math.min(turn+1,lockUntil)})}}
  let nextAt=now!==undefined && lockUntil>now ? lockUntil : undefined
  for (const l of scene.lanes) for (const c of l.cars) if (now!==undefined && c.stopAt!==undefined && c.stopAt>now)
    nextAt=Math.min(nextAt ?? Infinity,c.stopAt)
  if (nextAt!==undefined) nextAt=Math.max(nextAt,lockUntil)
  const due=nextAt===undefined ? {paneHeight} : {nextAt,paneHeight}
  const still=now!==undefined && !cues.length && !lighting ? stillOf(yardTab,key,scene,nextAt,now,lockUntil) : undefined
  if (now !== undefined && still?.same) {
    const painted = refreshYard(still.same,now)
    if (painted) {
      // Keep the paint clock paired with the original source for the next redraw.
      mounted.set(yardTab,{...still.same,yard})
      return painted
    }
  }
  const paint = (at:number|undefined): Drawn => {
    const clock=at===undefined || !clocked ? undefined : {now:at, until:lockUntil, seconds:(at-yardEpoch!)/1000,
      transfers:projection?.transfers,cues,cueOrigins:new Map(cues.flatMap(c => c.before ? [[c,lay(c.before)] as const] : [])),...late}
    const elapsed = at===undefined || now===undefined ? 0 : at-now
    const fade = change.fade && !burst && elapsed<captionLimits.fadeMs ? elapsed || true : false
    const controls = !scene.side ? pills : undefined
    const top = controls ? yardTopLine(scene,controls) : scene.topLine
    const writer = yardMapWriter(scene,draw,clock,held,controls?.note ? null : caption,fade,top)
    const picture = writer.pictures()[0]
    const hover = picture && hoverOf(yardTab,scene)
    if (!picture || !hover || hover.length > sourceBudget) return {kind:'words',lines:yardMapLines(scene),...due}
    const source = entered(YARD_TAB,picture.source,'data-branch',[...scene.sidings.map(s => s.car),...scene.queue,scene.release]
      .map(car => ({key:car.key,x:car.x,y:car.y})),slot,scene.height,at)
    return {kind:'svg',source,alt:mod.alt(scene.yard),width:slot,height:scene.height,scene,hover,pills:writer.pills,copies:writer.copies,...due}
  }
  const drawn = paint(now)
  if (drawn.kind === 'words') discard?.()
  if (now === undefined) last = { yard, key, drawn }
  else mounted.set(yardTab,{key,moveKey,yard,at:now,lockUntil,until:lockUntil>now ? lockUntil : nextAt ?? Infinity,drawn,still:still?.sig,caption})
  return drawn
}

const TICKETS_TAB='oh-my-clawd-tickets'
let lastTickets: { yard: Yard; key:string; drawn: TicketDrawn } | undefined
let ticketEpoch: number | undefined

/** Read the same cell and full seats the count's native button stands over. */
export function foldedTicketsFor(yard: Yard, scene: Scene, key: string, workers: ReturnType<typeof replayForTickets>['workers']) {
  const parent = scene.parts.find(part => part.id === key)?.parent
  if (parent === undefined) return []
  const stage = TICKET_STAGES[Number(key.slice(key.lastIndexOf(':') + 1))]
  const lanes = new Set(yard.lanes.map(lane => lane.id))
  const full = new Set(scene.parts.filter(part => part.kind === 'train').map(part => part.id))
  return (yard.tickets?.list ?? []).filter(ticket => ticket.state !== 'dropped' && ticket.stage === stage &&
    ticketLanePartId(ticket.lane !== undefined && lanes.has(ticket.lane) ? ticket.lane : '') === parent &&
    !full.has('car:' + ticketPartId(ticket.id)))
    .map(ticket => ({ ticket, waits: !!ticketWaitFor(yard, ticket), worker: ticket.state === 'open' && !!workers.get(ticket.id)?.rider }))
    .sort((a, b) => Number(b.waits) - Number(a.waits) || Number(b.worker) - Number(a.worker) ||
      b.ticket.stageSince - a.ticket.stageSince || Number(a.ticket.id.slice(1)) - Number(b.ticket.id.slice(1)))
    .map(row => row.ticket)
}

type TicketSeatChange = { before: TicketScene; buttons: TicketScene; pickedBefore?: string; at: number }
let ticketRails: { repo: string; slot: number; room?: number; picked?: string; scene: TicketScene;
  fade?: TicketSeatChange; slides: Map<number, TicketRailSlide> } | undefined

function ticketSeatChange(scene: TicketScene, picked: string | undefined, prior: NonNullable<typeof ticketRails>, at: number) {
  if (!scene.parts.some(part => part.id.startsWith('fold-car:')) || scene.lanes.length !== prior.scene.lanes.length ||
    scene.lanes.some((lane, i) => lane.id !== prior.scene.lanes[i].id || lane.top !== prior.scene.lanes[i].top || lane.height !== prior.scene.lanes[i].height)) return
  const active = prior.fade && at < prior.fade.at + motionTimes.fade ? prior.fade : undefined
  if (picked === prior.picked) return active
  const seated = (board: TicketScene, id: string | undefined) => board.lanes.some(lane => lane.cars.some(car => car.id === id))
  if (seated(scene, picked) === seated(prior.scene, picked) && seated(scene, prior.picked) === seated(prior.scene, prior.picked)) return
  // Reversing a press in flight starts at the opacity already on screen.
  const reverse = active?.pickedBefore === picked ? active : undefined
  const start = reverse ? 2 * at - reverse.at - motionTimes.fade : at
  if (at < start + motionTimes.fade) {
    return { before: prior.scene, buttons: reverse?.buttons ?? prior.scene, pickedBefore: prior.picked, at: start }
  }
}

/** Start each slide at the visible offset, including when a press is reversed mid-slide. */
function railSlides(at: number, prior: ReadonlyMap<number, TicketRailSlide>, lane: number | undefined, offset: number) {
  const slides = new Map<number, TicketRailSlide>()
  for (const index of new Set([...prior.keys(), ...(lane === undefined ? [] : [lane])])) {
    const last = prior.get(index), to = index === lane ? offset : 0
    if (last?.to === to) {
      if (to || at - last.at < ticketCard.railSlideMs) slides.set(index, last)
      continue
    }
    const left = last ? Math.max(0, 1 - (at - last.at) / ticketCard.railSlideMs) : 0
    const from = last ? last.to + (last.from - last.to) * left * left : 0
    if (from !== to) slides.set(index, { at, from, to })
  }
  return slides
}

/** The first snapshot establishes the one clock for the car lights. Native pose
 * phases retain their wall-clock stagger across new snapshots and lane splits. */
export function ticketsPaneFor(yard: Yard, slot: number, now?: number, selected?: string, room?: number, folded=false, caption:CaptionLine=emptyCaption,
  { reissue = false, sheet = false, replay = replayForTickets(yard, now ?? yard.at, now !== undefined), card, fixed = false }:
  { reissue?: boolean; sheet?: boolean; replay?: ReturnType<typeof replayForTickets>; card?: TicketCardInput; fixed?: boolean } = {}): TicketDrawn {
  let stillSig:string|undefined
  // T96: under the board's width the stations of the side board stand in for it, as one picture like the Small board.
  const sidePane = slot < TICKET_GRID_MIN
  if (sidePane && yard.tickets?.isOn) folded = true
  const fixedBoard = fixed && !folded && !sidePane
  const board = (of: Yard) => sidePane ? sideTicketGrid(of,slot,yard.at,undefined,room) : neonTicketGrid(of,slot,yard.at,undefined,room,folded,false,undefined,fixed)
  const paneHeight = folded ? ticketFold.height+captionLimits.height : paneHeightFor(yard, slot)+(captionFits(paneHeightFor(yard, slot), ticketPaneRoom(room)) ? captionLimits.height : 0)
  if (!yard.tickets?.isOn) {
    // The next on frame starts a fresh board instead of replaying the cars from before the switch.
    touched.delete(ticketsTab)
    mounted.delete(ticketsTab)
    ticketRails = undefined
    const scene: Scene = { width:slot, height:paneHeight, parts:[] }
    const copy = ticketWelcomeCopy(slot,ticketLane.insetPx,ticketWelcome.off,ticketWelcome.follow,true)
    return { kind:'svg', paneHeight, width:slot, height:paneHeight, top:0, inset:0, foot:paneHeight-captionLimits.height, scene, bands:[],
      source:drawTicketsOff(slot,paneHeight,caption,copy), hover:hoverOf(ticketsTab,scene),
      alt:[ticketWelcome.off, ticketWelcome.switch + ticketWelcome.command, ticketWelcome.follow].join(' ') }
  }
  const held = pendingPress()?.id
  if (now !== undefined) hearPane(yard,now)
  const flight = now === undefined ? undefined : helperHops.frame(now)
  const flightKey = flight && JSON.stringify([flight.active?.actor.id, flight.active?.at, flight.phase, flight.nextAt,
    [...flight.barHidden], [...flight.barStill], flight.held.map(seat => [seat.rider, seat.ticket])])
  if (touch(ticketsTab,now)) ticketRails = undefined
  const current = new Map(yard.tickets?.list.map(ticket => [ticket.id, ticket]))
  const prior=mounted.get(ticketsTab)
  const previous=prior?.ticketScene
  // The car playlist may show older geometry. Its signals and workers use today's
  // observations and the independent replay clock, even during a roll or fold.
  const layout = (of: Yard) => {
    if (of.tickets === undefined) return board(of)
    if (of !== yard && !folded && !sidePane) {
      // Replaying today's workers and waits on yesterday's Review cell can choose
      // different seats. A released pair must pull out of the picture actually shown.
      const cohorts = new Set<string>()
      const releasedPair = of.tickets.list.some(ticket => {
        const latest = current.get(ticket.id)
        if (ticket.stage !== 'review' || latest?.stage !== 'live') return false
        const key = JSON.stringify([latest.lane,latest.stageSince])
        if (cohorts.has(key)) return true
        cohorts.add(key)
        return false
      })
      if (releasedPair) return of === prior?.yard && previous?.width === slot && !previous.folded ? previous : board(of)
    }
    const list = of.tickets.list.map(ticket => {
      const latest = current.get(ticket.id)
      const workers = replay.workers.get(ticket.id)
      return { ...ticket, waitsOn:latest?.waitsOn, given:latest?.given, held:latest?.held,
        workers: { ...workers, waiting:workers?.waiting ?? [], lead:latest?.workers?.lead } }
    })
    const sceneYard = { ...of, actors:yard.actors, decisions:yard.decisions, tickets:{...of.tickets,list} }
    return emptyBoard(sceneYard,slot,fixedBoard) ?? board(sceneYard)
  }
  const scenes = new Map<Yard,ReturnType<typeof layout>>()
  const lay = (of:Yard) => {
    let scene = scenes.get(of)
    if (!scene) scenes.set(of,scene=layout(of))
    return scene
  }
  const projection = JSON.stringify([replay.nextAt, [...replay.workers].map(([id, { rider, waiting, omitted, replay }]) =>
    [id, rider?.actor.id, rider?.actor.name, rider?.actor.status, rider?.actor.doing?.tool, rider?.actor.uses, rider?.actor.look, rider?.actor.move, rider?.actor.moveSince, waiting.length, omitted, replay, rider?.actor.codexPose]),
    [...current.values()].map(t => [t.id,t.waitsOn,t.given,t.held,t.workers?.lead?.id,t.workers?.lead?.name,t.workers?.lead?.role]),
    yard.decisions, (yard.roster ?? yard.tickets)?.orchestrator?.session, welcomeFor(yard)])
  const layoutKey = JSON.stringify([slot,room,folded,fixedBoard,projection])
  const ticketSelection = JSON.stringify([selected,held,sheet,card])
  const moveKey = reissue ? layoutKey : JSON.stringify([layoutKey,ticketSelection])
  const key=JSON.stringify([layoutKey,ticketSelection,caption,flightKey])
  const change=captionChange(ticketsTab,yard,caption,now)
  const folding=now!==undefined && previous?.width===slot && prior?.yard.repo.name===yard.repo.name && !!previous.folded!==folded && !change.burst
  const foldAt = folding ? now : prior?.foldAt
  const foldBefore = folding ? previous : prior?.foldBefore
  const foldEnd = foldAt === undefined ? 0 : foldAt+ticketFold.durationMs
  const foldPlaying = now !== undefined && now < foldEnd
  const discard = now === undefined ? undefined : discardPresentation()
  let transition = now === undefined ? undefined : ticketsAt(yard,now,lay)
  const preview = lay(transition?.yard ?? yard)
  const cars = Array.isArray(preview) ? [] : preview.lanes.flatMap(lane => lane.cars)
  const hasRider = (id: string | undefined) => id !== undefined && replay.workers.get(id)?.rider !== undefined
  const presented = score.presented
  const cues = now === undefined || Array.isArray(preview) ? [] : drawnCues(now,c => !visitsRoof(c) || cars.some(car =>
    c.event.kind === 'live' && (car.id === c.ticket || c.ticket === undefined && car.laneName === c.event.name && car.stage === 'live') ||
    // T460: a newcomer is a started chat, which never rides a car (only helpers do), so it does not fly onto one.
    car.id === c.ticket && c.event.kind !== 'newcomer' && (hasRider(c.ticket) || c.move === 'hop' && hasRider(c.from))),
  (event,{before,yard,events}) => {
    if (foldPlaying || !before || !ticketTransfer(event)) return false
    const prior = events.findLast(other => other.ticket === event.ticket && other.stage !== undefined && other.at < event.at)
    return ticketStep(event.ticket!,lay(ticketDestination(yard,event)),lay(prior ? ticketDestination(yard,prior) : before)) > 0
  })
  if (now !== undefined && presented !== score.presented) transition = ticketsAt(yard,now,lay)
  const of = transition?.yard ?? yard, laid = lay(of)
  const motions = transition?.motions ?? []
  const transitionAt = motions.at(-1)?.at
  const moveUntil = Math.max(foldEnd,...motions.map(m => m.end),...cues.map(c => c.end))
  const lockUntil = Math.max(change.end,moveUntil)
  const cueKey = JSON.stringify([cues.map(c => c.event.id),motions.map(m => m.events),flightKey])
  const sameMove = prior?.moveKey === moveKey && prior.cueKey === cueKey && (transitionAt === undefined || prior.transitionAt === transitionAt)
  const sameCaption = prior?.caption.key === caption.key && prior?.caption.ink === caption.ink
  const withCardTitle = (picture: TicketDrawn): TicketDrawn => {
    // The hook uses the same facts record to mount the measured native controls, including on a cached frame.
    if (card && picture.kind === 'svg' && picture.fittedCardTitle !== undefined) card.facts.cardTitle = picture.fittedCardTitle
    return picture
  }
  const reissueFrom = (frame: Mounted) => {
    const cached = frame.drawn
    // The loop refresh only seeks repeats. Repaint active moves from their original clocks.
    const repaint = (reissue || moveUntil > frame.at) && frame.at !== now ||
      reissue && (frame.ticketSelection !== ticketSelection || ticketRails?.fade && ticketRails.picked !== selected)
    const shifted = repaint ? undefined : now === undefined || now === frame.at ? cached : refreshTicketLoops(cached, now - frame.at)
    const painted = shifted ?? frame.paintTickets?.(now,selected,held,sheet,card) ?? cached
    if (painted.kind === 'words') discard?.()
    return withCardTitle(sidePane || painted.paneHeight === paneHeight ? painted : { ...painted, paneHeight })
  }
  if (now !== undefined && prior && !folding && sameMove && now < prior.until &&
      (now < prior.lockUntil && (sameCaption || moveUntil > now) || prior.yard === yard && prior.key === key)) return reissueFrom(prior)
  if (now === undefined && lastTickets?.yard === yard && lastTickets.key===key) return withCardTitle(lastTickets.drawn)
  let drawn: TicketDrawn
  let paintTickets: Mounted['paintTickets']
  const textBoard = (lines: string[]): TicketDrawn => ({ kind:'words', lines,
    paneHeight:sidePane ? lines.length*paneRowPx+captionLimits.height : paneHeight })
  if (Array.isArray(laid)) drawn = textBoard(laid)
  else {
    const settled = laid as TicketScene
    const old = foldPlaying ? foldBefore : motions[0]?.before
    if (now !== undefined) ticketEpoch ??= Math.min(now,yard.at)
    const list = of.tickets?.list ?? []
    const alt = settled.welcome ? [...settled.welcome.copy.title, ...settled.welcome.copy.detail].join(' ')
      : ticketTab.alt(list.filter(t => t.state === 'open' && t.stage !== 'live').length,list.filter(t => t.waitsOn !== undefined).length)
    let nextAt = now!==undefined && lockUntil>now ? lockUntil : undefined
    if (now !== undefined) for (const lane of settled.lanes) for (const car of lane.cars) {
      if (car.stopAt !== undefined && car.stopAt > now) nextAt = Math.min(nextAt ?? Infinity,car.stopAt)
    }
    if (nextAt!==undefined) nextAt=Math.max(nextAt,lockUntil)
    if (foldPlaying) nextAt = Math.min(nextAt ?? Infinity,foldEnd)
    if (transition?.nextAt !== undefined) nextAt = Math.min(nextAt ?? Infinity,transition.nextAt)
    if (replay.nextAt !== undefined) nextAt = Math.min(nextAt ?? Infinity,replay.nextAt)
    if (flight?.nextAt !== undefined) nextAt = Math.min(nextAt ?? Infinity,flight.nextAt)
    const still = now !== undefined && !cues.length ? stillOf(ticketsTab,key,settled,nextAt,now,lockUntil) : undefined
    if (still?.same) { mounted.set(ticketsTab,{...still.same,yard}); return reissueFrom(still.same) }
    stillSig = still?.sig
    const fadeAt = change.fade ? now : undefined
    // The lock is on the move and caption, not on their serialized phases or the current press.
    const paintSelection = (at: number | undefined, selected: string | undefined, held: string | undefined, showCard: boolean,
      prior: typeof ticketRails, sheet: boolean, outline = showCard, cell = CELL, anchor?: string, tall = false) => {
      // T400: a picked folded ticket keeps its place, so the board is the settled one.
      const board = settled
      const pressedLane = board.lanes.find(row => row.cars.some(car => car.id === selected))
      const pressedCar = pressedLane?.cars.find(car => car.id === selected)
      // T469: the tall card lies over the board, so the picked lane's track does not drop for it.
      const railOffset = !tall && !board.folded && showCard && pressedLane && pressedCar ? ticketCardRailOffset(board, pressedLane, pressedCar) : 0
      const scene = pressedLane ? lowerTicketRail(board, pressedLane.id, railOffset) : board
      const seatFade = at !== undefined && reissue && prior && prior.room === room && !scene.folded && !prior.scene.folded && moveUntil <= at
        ? ticketSeatChange(scene, selected, prior, at) : undefined
      const before = old && pressedLane ? lowerTicketRail(old, pressedLane.id, railOffset) : old
      const viewportHeight = old && at !== undefined && lockUntil > at ? Math.max(scene.height,old.height,...motions.map(m => m.before.height)) : scene.height
      // Only the pane's reissue path animates, because it accepts presses during a move.
      const slides = at !== undefined && reissue && !settled.folded && !folding ?
        railSlides(at, (sheet ? undefined : prior?.slides) ?? new Map(), pressedLane?.index, railOffset) : new Map<number, TicketRailSlide>()
      const movingSlides = new Map([...slides].filter(([, slide]) => (at ?? Infinity) - slide.at < ticketCard.railSlideMs))
      const clock = at === undefined ? undefined : { now:at, until:lockUntil, viewportHeight, seconds:(at-ticketEpoch!)/1000,helperHop:flight,
        before, changedAt:foldPlaying ? foldAt : motions[0]?.at,cues, seatFade,
        transitions: foldPlaying || motions.length < 2 ? undefined : motions.map(m => ({...m,
          before:pressedLane ? lowerTicketRail(m.before,pressedLane.id,railOffset) : m.before})),
        cueOrigins:new Map(cues.flatMap(c => { const from = c.before && lay(c.before); return from && !Array.isArray(from) ? [[c,from as TicketScene] as const] : [] })), railSlides:movingSlides }
      const elapsed = at === undefined || fadeAt === undefined ? Infinity : at-fadeAt
      const signal = held && 'signal:'+held.replaceAll('%','%25').replaceAll(':','%3A')
      const carLane = railOffset ? scene.lanes.find(row => row.id === pressedLane?.id) : pressedLane
      const ticket = selected === undefined ? undefined : yard.tickets?.list.find(t => t.id === selected)
      const laneIndex = ticket === undefined ? undefined : yard.lanes.findIndex(l => l.id === ticket.lane)
      const selectedLane = carLane ?? (scene.folded && ticket ? scene.lanes[0] :
        scene.lanes.find(l => l.index === (laneIndex === -1 ? yard.lanes.length : laneIndex)))
      const withSelection = carLane && outline ? { ...scene, lanes:scene.lanes.map(l => l !== carLane ? l :
        { ...l, cars:l.cars.map(c => c.id !== selected ? c : { ...c, selected:outline }) }) } : scene
      // The native line repeats the selected title. Keep the other car titles. The tall card stands beside the car, so it keeps its own.
      const drawing = tall || !outline || withSelection === scene || scene.folded ? withSelection : { ...withSelection, lanes:withSelection.lanes.map(l =>
        l.index !== carLane?.index ? l : { ...l, cars:l.cars.map(c => !c.selected || !c.race ? c :
          { ...c, race:{ ...c.race, titleY:undefined } }) }) }
      const previousCars = folding ? new Map(before?.lanes.flatMap(l => l.cars.map(c => [c.partId,c] as const))) : undefined
      const pictures = ticketWriter(drawing,clock,signal,caption,elapsed < captionLimits.fadeMs ? elapsed : false,true,
        showCard ? carLane?.index : undefined, cell).pictures().map(({ lane,source,height,top,inset,foot,folding: movingFold,fadingSeats }) => {
        const slice = lane === undefined ? undefined : ticketLaneScene(scene,lane,inset)
        const buttonScene = fadingSeats && seatFade ? lane === undefined ? seatFade.buttons : ticketLaneScene(seatFade.buttons,lane,inset) : undefined
        let local: Scene & { buttonScene?: Scene; buttonCover?: Box } = slice ?? withSelection
        if (buttonScene) local = { ...local, buttonScene }
        if (movingFold) {
          // Native buttons cannot follow SMIL. Keep signal presses and hover at their
          // painted starting positions until the writer switches to the settled frame.
          const starts = new Map(scene.lanes.flatMap(l => l.cars.filter(c => c.signalId).map(car => {
            const previous = previousCars?.get(car.partId)
            const pose = previous ?? car
            const y = previous?.y ?? ticketFold.laneTop+ticketFold.rail
            return [car.signalId, raceSignalBox(pose.x,y-top,pose.race?.scale ?? 1,pose.signalOnNose)] as const
          })))
          local = { ...local, parts:local.parts.map(part => {
            const box = starts.get(part.id)
            return box ? { ...part, box } : part
          }) }
        }
        const bands: TicketPictureBand[] = scene.lanes.filter(row => lane === undefined || row.index === lane).map(row => {
          const top = slice?.band.top ?? row.top
          return { top, bottom:top+row.height, lane:row.index, tickets:row.cars.map(car => car.id) }
        })
        const band = bands.find(row => row.lane === selectedLane?.index)
        // In a folded lane the strip ends above the riders and signals; in Full it ends just below the highest car title.
        const shift = slice && carLane ? carLane.top-slice.band.top : 0
        const pressed = band && carLane?.cars.find(c => c.id === selected)
        const cardTarget = showCard && pressed && carLane ? { car:pressed, cars:carLane.cars, shift, railOffset,
          folded:!!scene.folded, labelLanes:scene.lanes.filter(row => lane === undefined || row.index === lane) } : undefined
        // T400: a folded pick keeps its place; its card points at the count it was listed from, else at its small car or its waiting count.
        const anchorPart = showCard && band && !pressed && !scene.folded && selected !== undefined ? local.parts.find(part => part.id === anchor) ??
          local.parts.find(part => (part.id.startsWith('fold-car:') || part.id.startsWith('more:')) && part.data?.ticket === selected) : undefined
        const anchorLane = anchorPart && scene.lanes.find(row => row.index === band!.lane && ticketLanePartId(row.id) === anchorPart.parent)
        const cardAnchor = anchorPart && anchorLane ? { box:anchorPart.box, lane:anchorLane, shift:slice ? anchorLane.top-slice.band.top : 0 } : undefined
        const ends = band && carLane ? carLane.cars.flatMap(c => scene.folded ?
          [c.y-41] : c.race?.titleY === undefined ? []
          : [c.y+c.race.titleY+(c.race.titleY === raceCar.titleRaised ? ticketCard.raisedTitleEnd : ticketCard.titleEnd)-shift-railOffset]) : []
        const selectedBand = band && { ...band, strip:ends.length ? { top:band.top, end:Math.min(...ends) } : undefined }
        let hoverScene = buttonScene ?? (movingFold ? local : slice ?? scene)
        // T400: on the list board every count is a Button that opens its list, so its "Also here" hint goes (P45).
        if (!folded) hoverScene = { ...hoverScene, parts:hoverScene.parts.filter(part => !part.id.startsWith('more:')) }
        if (hoverScene.parts.some(part => part.id.startsWith('more:') && part.data?.siding === true)) {
          hoverScene = { ...hoverScene, parts: hoverScene.parts.map(part => {
            const ticket = part.data?.ticket
            if (!part.id.startsWith('more:') || part.data?.siding !== true || typeof ticket !== 'string') return part
            const spot = sidingCountSpot(ticket, part.id, part.box, cell, hoverScene.width)
            return { ...part, box: carSpotBox(spot, cell) }
          }) }
        }
        return { source, width:slot, height, top, inset, scene:local, hover:hoverOf(ticketsTab, hoverScene,height),
          alt:lane === undefined ? alt : scene.lanes.find(l => l.index === lane)!.name, bands, selectedBand, cardTarget, cardAnchor, foot }
      })
      return { pictures, slides, scene:withSelection, seatFade, lamps:scene.lanes.flatMap(l => l.cars.map(c => ({key:c.id,x:c.feetX,y:c.y}))) }
    }
    paintTickets = (at, selected, held, sheet, card) => {
      const prior = ticketRails?.repo === yard.repo.name && ticketRails.slot === slot ? ticketRails : undefined
      let answerSheet: TicketAnswerSheet | undefined = sheet ? 'answer' : undefined
      let fittedCardTitle: string | undefined
      // T469: try the tall card on the board as it stands; without a place, draw today's card as before.
      const tallFirst = !sheet && card?.tall !== undefined
      let painted = paintSelection(at, selected, held, !sheet, prior, sheet, !sheet, card?.cell, card?.anchor, tallFirst)
      const tall = tallFirst && card!.tall!(painted.pictures, sidePane ? painted.pictures[0]?.height ?? paneHeight : paneHeight)
      if (tallFirst && !tall) painted = paintSelection(at, selected, held, !sheet, prior, sheet, !sheet, card?.cell, card?.anchor)
      if (!sheet && card && !tall) {
        const { facts, controls, cell, view, note } = card
        const target = painted.pictures.find(p => p.cardTarget || p.cardAnchor)
        const local = view && target && { offset: view.offset - target.top / cell.height, rows: view.rows }
        const plan = target && planTicketCard(target, facts, controls, cell, local, note)
        if (plan && target?.scene.parts.some(part => part.id.startsWith('fold-car:'))) {
          target.scene = { ...target.scene, buttonCover: plan.frame }
        }
        if (!plan) {
          if (target && settled.side) {
            // Keep the standard card and its controls when the title alone needs less room.
            const title = Array.from(facts.cardTitle)
            let last = facts.cardTitle
            for (let length = title.length - 1; length > 0; length -= 1) {
              const shorter = clip(facts.cardTitle, title.slice(0, length).join('').length + ellipsis.length)
              if (shorter === last) continue
              last = shorter
              if (planTicketCard(target, { ...facts, cardTitle:shorter }, controls, cell, local, note)) {
                fittedCardTitle = shorter
                break
              }
            }
          }
          if (fittedCardTitle === undefined) {
            answerSheet = 'fallback'
            painted = paintSelection(at, selected, held, false, prior, false, settled.side === true, card.cell)
          }
        }
      }
      const { pictures, slides, lamps, scene, seatFade } = painted
      if (!pictures.length || pictures.some(p => p.source.length >= sourceBudget || p.hover.length >= sourceBudget)) return textBoard(ticketLines(of))
      if (reissue && at !== undefined) ticketRails = { repo:yard.repo.name, slot, room, picked:selected, scene, fade:seatFade, slides }
      const deadline = seatFade ? Math.min(nextAt ?? Infinity, seatFade.at + motionTimes.fade) : nextAt
      const due = deadline === undefined ? {paneHeight} : {nextAt:deadline,paneHeight}
      const tallMark = tall ? { tall } : {}
      if (pictures.length === 1) return { kind:'svg', ...pictures[0], ...due, paneHeight:sidePane ? pictures[0].height : paneHeight, answerSheet, ...tallMark,
        ...(fittedCardTitle === undefined ? {} : { fittedCardTitle }), source:flight?.active ? pictures[0].source :
        entered(TICKETS_TAB,pictures[0].source,'data-ticket',lamps,slot,pictures[0].height,at) }
      return { kind:'stack',pictures,...due,answerSheet,...tallMark }
    }
    drawn = paintTickets(now,selected,held,sheet,card)
  }
  if (drawn.kind === 'words') discard?.()
  if (now === undefined) lastTickets = { yard,key,drawn }
  else mounted.set(ticketsTab,{key,moveKey,yard,at:now,lockUntil,until:drawn.nextAt ?? Infinity,
    cueKey,transitionAt,drawn,still:stillSig,foldBefore,foldAt,caption,ticketScene:Array.isArray(laid)?undefined:laid as TicketScene,ticketSelection,paintTickets})
  return withCardTitle(drawn)
}

function welcomeFor(yard: Yard): string | undefined {
  const tickets = yard.tickets
  if (!tickets?.isOn || tickets.list.some(t => t.state !== 'dropped')) return undefined
  return ticketWelcome.invite(orchestratorName(tickets) ?? yard.roster?.orchestrator?.name)
}

/** An empty board keeps the stage signs and one track for the idea car. */
// Full and Compact draw the same empty board, so the pill never turns it back into words.
function emptyBoard(yard: Yard, slot: number, fixed: boolean): TicketScene | undefined {
  const detail = welcomeFor(yard)
  if (slot < TICKET_GRID_MIN || detail === undefined) return undefined
  const { laneHeight, right, bottom, carGap } = ticketWelcome
  const boardLeft = fixed ? ticketBoardLeft(yard.lanes) : ticketWelcome.boardLeft
  const pitch = (slot-boardLeft-right)/TICKET_STAGES.length
  const carX = boardLeft + raceCar.inset, carScale = Math.min(1, (pitch - 2 * raceCar.inset) / raceCar.length)
  const textX = carX + raceCar.length * carScale + carGap
  const welcome = { carX, carScale, textX, copy:ticketWelcomeCopy(slot,textX,ticketWelcome.empty,detail) }
  const native = { width:slot, height:seatFoot(ticketLane.top+laneHeight+bottom), parts:[] }
  const geometry = { ...native, native, left:boardLeft, pitch,
    lanes:[{ id:'', name:'', index:0, top:ticketLane.top, height:laneHeight, cars:[], counts:TICKET_STAGES.map(() => 0), chips:[] }] }
  return { ...geometry, welcome, headers:ticketHeaders(geometry) }
}
