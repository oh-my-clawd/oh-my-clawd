import type { Yard, YardEvent } from '../../types/yard.ts'
import type { TicketStage } from '../../types/tickets.ts'
import { pick } from '../activity.ts'
import { readWaitKey, waitKey } from '../decisions.ts'
import { roleNameOf } from '../heartbeat.ts'
import { bandOf } from '../tickets.ts'
import { movementEvents } from '../yard-branches.ts'
import { bandCard, motionTimes, moveTimes as t } from '../words.ts'
import { ladderBy, MOVE_PATH, pairs, SEND } from './board-moves.ts'
import { roleArt } from './role-art.ts'

/** Maximum age for launch facts heard directly from the shared log. */
export const OLD_NEWS_MS = t.oldNews

export type Cue = {
  event:YardEvent; at:number; end:number; paneAt:number; settle:number
  ratio?:number
  move:string; variant:number; ticket?:string; from?:string; hops:number; bandRow?:number
  yard:Yard; before?:Yard; reduced:boolean
  /** T367: drawn start minus main's start, stamped once when the cue is queued or re-timed. */
  lag?:number
}
export type MoveFact = YardEvent & { stage?: TicketStage }
export type Reading = { before?: Yard; yard: Yard; events: MoveFact[] }
export type MoveFits = (event:MoveFact,reading:Reading)=>boolean
export type Score = { cues:Cue[]; settled:Cue[]; seen:Set<string>; previous?:Yard; readings:Reading[]; pending:Map<string,YardEvent[]>; startsSeen:Set<string>; eventCount:number
  presented:Map<string,number>
  /** T367: the time of the last queueEvents call, when main last let ended cues go. */
  polled?:number }
export const emptyScore = ():Score => ({ cues:[],settled:[],seen:new Set(),readings:[],pending:new Map(),startsSeen:new Set(),eventCount:0,presented:new Map() })
export const visitsRoof=(cue:Cue) => cue.move!=='nod' && ['live','commit','medic','ticket-change','press','question','newcomer'].includes(cue.event.kind)
export const bandFlightHeight=(row=0) => Math.max(0,150-(33+37*row))*3/2.5

export const bandAscent = (variant: number, row?: number) => ladderBy(pairs[variant].leap.speed,bandFlightHeight(row))
export const bandArrivalAt = (cue: Cue) => cue.end - (bandAscent(cue.variant,cue.bandRow).length + 1)*t.beat

/** The model keeps a base id while the live drawing view supplies a versioned id. */
export const cueWaitKey = (decision: Yard['decisions'][number]) =>
  readWaitKey(decision.id).id === decision.id ? waitKey(decision) : decision.id

export function cueDecision(yard: Yard | undefined, event: YardEvent) {
  const id = event.decision
  if (!yard || !id) return undefined
  const prefix = `${event.kind}:${id}`
  if (event.id === prefix || event.id.startsWith(`${prefix}@`)) {
    const key = event.id.slice(event.kind.length + 1)
    return yard.decisions.find(d => cueWaitKey(d) === key)
  }
  return yard.decisions.find(d => d.id === id) ?? yard.decisions.find(d => readWaitKey(d.id).id === id)
}

/** T154: the session whose seat a question or answer cue travels from or to, found as `cueFor` finds it. */
export const cueSession = (cue: Cue): string | undefined =>
  (cue.event.kind === 'press' ? cueDecision(cue.before,cue.event) ?? cueDecision(cue.yard,cue.event)
    : cueDecision(cue.yard,cue.event) ?? cueDecision(cue.before,cue.event))?.session ?? cue.event.session

/** Match each parent's recorded start to one first heartbeat. An old fulfilled
 * start cannot launch another child on a later poll. */
export function startsAt(events:readonly YardEvent[],now:number,earlier?:Pick<Score,'pending'|'startsSeen'>) {
  const pending=new Map<string,YardEvent[]>([...(earlier?.pending ?? [])].map(([parent,row])=>[parent,[...row]]))
  const startsSeen=new Set(earlier?.startsSeen), confirmed=new Set<string>()
  for (const e of [...events].filter(e => e.at<=now).sort((a,b) => a.at-b.at)) {
    if (e.kind!=='start-card' && e.kind!=='newcomer' || startsSeen.has(e.id)) continue
    startsSeen.add(e.id)
    if (e.kind==='start-card' && e.session) {
      const row=pending.get(e.session) ?? []
      row.push(e); pending.set(e.session,row)
    } else if (e.kind==='newcomer' && e.parent && pending.get(e.parent)?.shift()) confirmed.add(e.id)
  }
  return {pending,confirmed,startsSeen}
}

export const visibleStart = (row:readonly YardEvent[]|undefined,now:number) =>
  row?.find(start => now-start.at < bandCard.noteMs)

/** The press fact is filed when Undo expires. The band's four-second hold already played. */
export function cueFor(event:YardEvent, yard:Yard, before:Yard|undefined, at:number, distance=0, reduced=false):Cue|undefined {
  const decision = event.kind === 'press' ? cueDecision(before,event) ?? cueDecision(yard,event)
    : cueDecision(yard,event) ?? cueDecision(before,event)
  const actors = [...yard.actors,...(yard.roster?.actors ?? [])]
  const session = decision?.session ?? event.session
  const actor = actors.find(a => session!==undefined && a.session===session || a.id===decision?.askedBy)
  const owned = yard.tickets?.list.find(row => session && row.owner?.session===session)
  const ticket = event.kind==='live' ? event.ticket : event.ticket ?? decision?.ticket ?? actor?.ticket ?? owned?.id
  const from = before?.actors.find(a => session && a.session===session)?.ticket
  const asking = event.kind==='press' && before ? before : yard
  const rowOf = (limit?: number) => {
    const band=bandOf(asking,limit)
    return band.kind==='busy' ? band.rows.findIndex(row=>row.decision===decision?.id) : -1
  }
  const firstRow = decision ? rowOf() : -1
  const bandRow = firstRow >= 0 ? firstRow : decision ? Math.max(0,rowOf(Infinity)) : 0
  let variant = event.move ?? 0, move:string, duration:number, delay=0, hold=0
  const hops = Math.min(t.maxHops,Math.max(1,Math.ceil(distance/t.hopDistance)))
  switch (event.kind) {
    case 'live':
      move=['arriving','launchmaster','hero'][variant]
      duration=[t.arriving,roleArt.launchmaster.dur*1000,t.liveHero][variant]
      delay=motionTimes.fade+motionTimes.roll
      break
    case 'commit': if (event.stamp === false) return; move='guard'; duration=roleArt.guard.dur*1000; break
    case 'medic': move='medic'; duration=roleArt.medic.dur*1000; break
    case 'ticket-change': move='hop'; duration=t.hop*hops; break
    case 'question': {
      move='leap'
      duration=t.questionBeats[variant]*t.beat
      hold=t.gap+(bandAscent(variant,bandRow).length+1)*t.beat
      break
    }
    case 'press': {
      if (!ticket || !decision?.askedBy || decision.askedBy==='this-chat' && actor?.session===yard.tickets?.orchestrator?.session) {
        move='nod';duration=t.helperLead;break
      }
      move='landing'
      variant=(yard.events ?? before?.events)?.findLast(e => e.kind==='question' && e.decision===event.decision)?.move
        ?? pick(roleNameOf(decision?.askedByName ?? actor?.name ?? ''),0,pairs.length)
      const landing=pairs[variant].landing, path=MOVE_PATH[landing.name]
      delay=ladderBy([12,3],bandFlightHeight(bandRow)).length*t.beat+t.gap
      duration=(Math.min(landing.steps,12)+landing.take.length)*t.fastLanding+(path==='side' ? 600 : 0)
      hold=t.happy
      break
    }
    case 'newcomer': {
      if (!event.session || !event.parent) return undefined
      if (reduced) variant=2
      move=['sling','tube','drop'][variant]
      if (move==='drop') {
        delay=ladderBy([12,3],80).length*t.beat+t.gap
        duration=(pairs[2].landing.steps+2+pairs[2].landing.take.filter(f => !f.gone).length)*t.beat
      } else {
        const [leave,gap,arrive]=SEND.times[move]
        delay=Math.round((leave+gap)*1000); duration=arrive*1000
      }
      hold=t.happy
      break
    }
    case 'clash': move='bump'; duration=t.bump; break
    case 'all-clear': move='walk'; duration=t.bump; break
    default: return undefined
  }
  const paneAt=at+delay, settle=paneAt+duration
  return {event,at,paneAt,settle,end:settle+hold,move,variant,ticket,from,hops,bandRow,yard,before,reduced}
}

type Timed = { at:number; end:number }

/** Keep the running move and its latest successor for each target. */
export function enqueue<T extends Timed>(row:T[], move:T, shift:(move:T,at:number)=>T, requested=move.at, time:(m:T)=>Timed = m => m) {
  const running = row.findLastIndex(old => time(old).at <= requested)
  const after = row[running]
  if (after && time(move).at < time(after).end) move = shift(move, time(after).end)
  row.splice(running + 1, row.length, move)
}

// T367: a Live cue's own roll wait, and whether a cue is drawn later than main would draw it.
const own = (c:Cue) => c.event.kind==='live' ? c.paneAt-c.at : 0
const waits = (c:Cue) => (c.lag ?? 0)+own(c) > 0

/** Main's cue, read from the cue alone: without its stamped lag and its own Live wait. */
export function mainCue(c:Cue):Cue {
  const l = c.lag ?? 0, o = own(c)
  if (!l && !o) return c
  return {...c,at:c.at-l,paneAt:c.at-l,settle:c.settle-l-o,end:c.end-l-o,lag:0}
}

export function burstTimes(events: readonly YardEvent[]) {
  if (t.burstPaused) return new Set<number>()
  const counts = new Map<number, number>()
  for (const e of events) counts.set(e.at, (counts.get(e.at) ?? 0) + 1)
  return new Set([...counts].filter(([,count]) => count > t.queueMax).map(([at]) => at))
}

export const cueTarget = (cue:Cue) => cue.ticket ?? cue.event.branch ?? cueSession(cue) ?? cue.event.lane ?? cue.event.name ?? cue.event.kind

/** Move the whole cue to another start without changing any of its intervals. */
export function shiftCue(cue:Cue, at:number) {
  const shift=at-cue.at
  return shift ? {...cue,at,paneAt:cue.paneAt+shift,settle:cue.settle+shift,end:cue.end+shift} : cue
}

const isFresh = (event:YardEvent,now:number) => event.at<=now && now-event.at<=t.lateMs

/** The first picture sets the clock for the changes it can show from each
 * reading. Keep the offsets within that reading, including simultaneous beats. */
function presentEvents(score:Score,now:number,fits:MoveFits) {
  const starts = new Map<string,number>()
  for (const reading of score.readings) {
    const bursts = burstTimes(reading.events)
    const events = reading.events.filter(e => !score.presented.has(e.id) && isFresh(e,now) && !bursts.has(e.at) && fits(e,reading))
    if (!events.length) continue
    const delay = now-Math.min(...events.map(e => e.at))
    for (const event of events) {
      const at = event.at+delay
      starts.set(event.id,at)
    }
  }
  if (!starts.size) return
  const presented = score.presented
  score.presented = new Map([...presented,...starts])

  // If a running cue moves forward, its queued successor still waits its turn.
  const cues = [...score.cues,...score.settled].sort((a,b) => a.at-b.at)
  // T367: `ends` holds drawn ends, `endsMain` main's; the queue follows main, the drawing waits for Live.
  const ends = new Map<string,number>(), endsMain = new Map<string,number>()
  const pending = new Set(score.cues)
  score.cues = []
  score.settled = []
  for (const cue of cues) {
    const target = cueTarget(cue), start = starts.get(cue.event.id), end = ends.get(target), endMain = endsMain.get(target)
    const queued = pending.has(cue)
    const timed = presented.has(cue.event.id) || start === undefined && !queued ? cue :
      shiftCue(cue,Math.max(cue.at,start ?? -Infinity,end ?? -Infinity))
    const main = mainCue(cue)
    const m = timed === cue ? main.at : Math.max(main.at,start ?? -Infinity,endMain ?? -Infinity)
    const seeds = start !== undefined || endMain !== undefined && queued
    if (seeds) endsMain.set(target,Math.max(endMain ?? -Infinity,timed === cue ? main.end : m+main.end-main.at))
    if (seeds || waits(cue)) ends.set(target,Math.max(end ?? -Infinity,timed.end))
    const stamped = timed === cue ? cue : {...timed,lag:Math.max(0,timed.at-m)}
    if (queued || start !== undefined && timed.end>now) score.cues.push(stamped)
    else score.settled.push(stamped)
  }
  score.cues.sort((a,b) => a.at-b.at)
}

/** Record each observation before any pane has drawn it. */
export function queueEvents(score:Score,yard:Yard,now:number,distance?:(event:YardEvent)=>number,reduced=false,
  blockedUntil?:(cue:Cue, time?:(c:Cue)=>Cue)=>number|undefined, stageMoves:readonly MoveFact[]=[]):Score {
  const before=score.previous
  const seen=score.seen
  const added=new Map<string,MoveFact>()
  const {confirmed,pending,startsSeen}=startsAt(yard.events ?? [],now,score)
  const supplied = (yard.events ?? []).filter(e => !seen.has(e.id) && e.at <= now)
  const recordedTickets = new Set(stageMoves.map(e => e.ticket))
  const facts = before && before !== yard ? movementEvents(before,yard,supplied).filter(e =>
    e.kind !== 'ticket-stage' || !recordedTickets.has(e.ticket)) : []
  for (const event of [...supplied,...stageMoves,...facts].sort((a,b) => a.at-b.at)) {
    if (event.at>now || seen.has(event.id) || added.has(event.id)) continue
    added.set(event.id,event)
  }
  const events=[...added.values()]
  const dropped = new Set(events.filter(e => e.kind === 'ticket-stage' && !yard.tickets?.list.some(t => t.id === e.ticket)).map(e => e.ticket))
  const rows=Map.groupBy(score.cues.filter(c => !dropped.has(c.ticket)), cueTarget)
  const bursts=burstTimes(events)
  const eligibleAt = (at:number) => (c:Cue) => c.end>at || c.event.kind==='live' && !score.presented.has(c.event.id) && isFresh(c.event,at)
  const eligible = eligibleAt(now), wasQueued = eligibleAt(score.polled ?? now)
  // T367: queue membership is main's, on main's times; a cue that waits for Live still draws until its drawn end.
  // Main let a cue go only at the poll that found it ended, so this poll still queues behind one that ended since.
  const inMain = (c:Cue) => !waits(c) || wasQueued(mainCue(c))
  for (const event of events) {
    if (event.kind==='newcomer' && !confirmed.has(event.id)) continue
    if (reduced) continue
    const travel=event.kind==='ticket-change' ? distance?.(event) : 0
    const candidate=cueFor(event,yard,before,event.at,travel)
    if (bursts.has(event.at)) {
      const target = candidate ? cueTarget(candidate) : event.ticket ?? event.branch ?? event.session ?? event.lane ?? event.name
      const row = target === undefined ? undefined : rows.get(target)
      if (target !== undefined && row) rows.set(target,row.filter(c => !inMain(c) || mainCue(c).at<=event.at))
      continue
    }
    if (!candidate) continue
    const target=cueTarget(candidate), row=rows.get(target) ?? []
    const members=row.filter(inMain), others=row.filter(c => !inMain(c))
    const running = members.find(c => score.presented.has(c.event.id) && mainCue(c).at<=now && now<mainCue(c).end)
    const requested = Math.max(event.at,running ? mainCue(running).at : event.at)
    const start = Math.max(requested,blockedUntil?.(candidate,mainCue) ?? requested)
    enqueue(members,shiftCue(candidate,start),shiftCue,requested,mainCue)
    const added = members.at(-1)!
    // Drawn spacing: after every earlier cue of this target that waits for Live, even one main has let go.
    const earlier = [...others,...members.slice(0,-1)].filter(waits).map(c => c.end)
    const drawn = Math.max(added.at,blockedUntil?.(candidate) ?? added.at,...earlier)
    members[members.length-1] = {...shiftCue(added,drawn),lag:drawn-added.at}
    rows.set(target,[...others,...members].sort((a,b) => a.at-b.at))
  }
  const planned = [...rows.values()].flat()
  const cues=reduced ? [] : planned.filter(eligible).sort((a,b)=>a.at-b.at)
  const settled=reduced ? [] : [...score.settled,...planned.filter(c => !eligible(c))].filter(c => now-c.end<=t.lateMs)
  const kept = new Set(cues.map(c => c.event.id))
  const readings=reduced ? [] : score.readings.filter(reading =>
    reading.events.some(e => kept.has(e.id) || now-(score.presented.get(e.id) ?? e.at)<=t.lateMs))
  if (!reduced && events.length) readings.push({before,yard,events})
  for (const reading of readings) for (const event of reading.events) kept.add(event.id)
  const presented = new Map([...score.presented].filter(([id]) => kept.has(id)))
  for (const id of added.keys()) seen.add(id)
  for (const id of seen) {
    if (seen.size <= t.seenMax) break
    seen.delete(id)
  }
  return {cues,settled,seen,previous:yard,readings,pending,startsSeen,eventCount:score.eventCount+events.length,presented,polled:now}
}

export const cueAt = (score:Score,now:number) => score.cues.find(c => c.at<=now && now<c.end)
export const nextCueAt = (score:Score,now:number) => score.cues.flatMap(c => [c.at,c.end]).filter(t => t>now).sort((a,b)=>a-b)[0]

/** All surfaces seek from the same first presentation of a cue. */
export function showCues(score:Score, now:number, shown:Set<string>, fits:(cue:Cue)=>boolean, transfers?:MoveFits) {
  const ready = new Set([...score.cues,...score.settled].filter(c => !shown.has(c.event.id) && fits(c) &&
    !score.cues.some(newer => newer.event.at > c.event.at && cueTarget(newer) === cueTarget(c) &&
      score.presented.has(newer.event.id) && newer.at<=now)).map(c => c.event.id))
  presentEvents(score,now,(event,reading) => ready.has(event.id) || !!transfers?.(event,reading))
  const playing = score.cues.filter(c => score.presented.has(c.event.id) && c.at<=now && now<c.end && fits(c))
  for (const cue of playing) shown.add(cue.event.id)
  return playing
}
