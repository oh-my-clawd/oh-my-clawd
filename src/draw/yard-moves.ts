import type { Scene } from '../../types/scene.ts'
import type { YardEvent } from '../../types/yard.ts'
import type { MapCar, MapSiding, YardMap } from '../layout/yardmap.ts'
import { isBurst, moveTimes, yardMapLimits as g } from '../words.ts'
import { tweenMs } from './life.ts'
import { branchChanges, branchEvent, commitsLanded, yardLandings } from '../yard-branches.ts'
import { burstTimes, cueFor, enqueue, visitsRoof, type Cue, type Reading } from './playlist.ts'

export type Transfer = {
  kind: 'arrival' | 'commit' | 'verdict' | 'approach' | 'signal' | 'merge' | 'release' |
    'version' | 'departure' | 'rider' | 'pose' | 'reflow'
  from: MapCar; to: MapCar; siding?: MapSiding; duration: number; overflow?: boolean
}

function riderPoseChanged(car: MapCar, old?: MapCar) {
  return !!(car.rider && old?.rider && !car.rider.outlined && !old.rider.outlined &&
    car.actor?.id === old.actor?.id && (car.actor?.status !== old.actor?.status ||
    car.dim !== old.dim || car.actor?.activity !== old.actor?.activity))
}

function riderChanged(car: MapCar, old: MapCar) {
  return car.actor?.id !== old.actor?.id || car.rider?.tool !== old.rider?.tool ||
    car.rider?.running !== old.rider?.running || car.rider?.outlined !== old.rider?.outlined
}

function signalChanged(next: MapSiding, old: MapSiding) {
  return !!next.signal !== !!old.signal || next.signal?.decision?.id !== old.signal?.decision?.id ||
    next.signal?.decision?.since !== old.signal?.decision?.since ||
    next.signal?.decision?.answer?.is !== old.signal?.decision?.answer?.is
}

const moved = (from: MapCar, to: MapCar) => from.x !== to.x || from.y !== to.y

/** Compare the endpoints the pane drew. A car near a queue is not evidence of a merge:
 * git must have reported a newly contained tip for that branch. */
export function yardMapMoves(map: YardMap, before?: YardMap): Transfer[] {
  if (!before) return []
  const old = new Map(before.sidings.map(s => [s.car.key, s]))
  const current = new Map(map.sidings.map(s => [s.car.key, s]))
  const queue = new Map(map.queue.map(c => [c.key, c]))
  const { merged, released, tips, priorTips } = yardLandings(before.yard, map.yard)
  const moves: Transfer[] = []
  for (const siding of before.sidings) {
    const from = siding.car, next = current.get(from.key)
    if (merged.has(from.key)) {
      const stand = queue.get(from.key), to = stand ?? map.queue.at(-1)
      if (to) moves.push({ kind:'merge', from, to, siding, duration:g.mergeMs, overflow:!stand })
      if (!next) continue
    }
    if (!next) {
      moves.push({ kind:'departure', from, to:from, siding, duration:g.leaveMs })
      continue
    }
    const to = next.car
    const add = (kind: Transfer['kind'], duration: number) => moves.push({kind, from, to, siding, duration})
    const previousTip = from.branch!, tip = to.branch!
    if (commitsLanded(tip,previousTip)) {
      const grows = next.track.end.x - next.track.fork.x > siding.track.end.x - siding.track.fork.x
      add('commit', grows ? g.commitMs : g.growMs)
    }
    if (next.verdict !== siding.verdict) add('verdict', g.verdictMs)
    if (to.stage === 'points' && from.stage !== 'points') add('approach', g.approachMs)
    else if (signalChanged(next, siding)) add('signal', g.signalMs)
    if (riderChanged(to, from)) add('rider', g.riderMs)
    if (riderPoseChanged(to, from)) add('pose', tweenMs)
    // T112 (M4): a siding that changed seat travels there, whether the yard repacked on purpose or re-flowed.
    // T156: a car that retreats from the points, or moves for any other reason, still travels.
    const travels = moves.some(m => m.from === from && (m.kind === 'commit' || m.kind === 'approach' || m.kind === 'merge'))
    if (next.track.fork.x !== siding.track.fork.x || next.track.end.y !== siding.track.end.y ||
        next.track.start?.x !== siding.track.start?.x || moved(from, to) && !travels) {
      add('reflow', g.resortMs)
    }
  }
  for (const siding of map.sidings) if (!old.has(siding.car.key)) {
    const to = siding.car
    const start = siding.track.start ?? siding.track.fork
    const from = {...to, x:siding.track.start?.x ?? start.x - to.w - g.signalGap, y:start.y}
    moves.push({kind:'arrival', from, to, siding, duration:g.arrivalMs})
  }
  if (map.yard.lanes.length === 1 && released.has(map.yard.lanes[0].id))
    moves.push({kind:'version', from:before.release, to:map.release, duration:g.releaseMs})
  for (const from of before.queue) {
    const to = queue.get(from.key)
    const lane = before.yard.lanes[from.lane]?.id
    if (lane !== undefined && released.has(lane) && !tips.has(from.key)) {
      // T563: a queue car can be longer than the Release car, so it rolls in nose to nose.
      moves.push({kind:'release', from, to:{...from, x:map.release.x + map.release.w - from.w, y:map.release.y}, duration:g.releaseMs})
    } else if (to && moved(from, to) && tips.get(from.key) === priorTips.get(from.key)) {
      moves.push({kind:'reflow', from, to, duration:g.resortMs})
    }
  }
  return moves
}

/** The same git change can reach both the map and a rider's playlist. */
const roofFor: Partial<Record<YardEvent['kind'], Transfer['kind'][]>> = {
  commit:['commit','arrival'], live:['version'], medic:['pose','rider'],
  question:['signal','approach','arrival'], press:['signal'], newcomer:['rider','arrival'],
  'ticket-change':['rider','arrival'],
}

export function onYardRoof(cue: Cue, car: MapCar) {
  return car.actor && visitsRoof(cue) && (cue.ticket ? cue.ticket === car.id :
    cue.event.name === car.key || cue.event.session !== undefined && cue.event.session === car.actor.session)
}

function extraRoofEvents(map: YardMap, before: YardMap, causes: Set<Transfer>) {
  let extra = 0
  const seen = new Set(before.yard.events?.map(e => e.id))
  for (const event of map.yard.events ?? []) {
    const kinds = roofFor[event.kind]
    if (!kinds || seen.has(event.id) || event.at > map.yard.at) continue
    seen.add(event.id)
    const cue = cueFor(event, map.yard, before.yard, event.at)
    if (!cue) continue
    const siding = map.sidings.find(({car}) => onYardRoof(cue,car))
    if (!siding) continue
    const match = [...causes].find(m => kinds.includes(m.kind) &&
      (m.to === siding.car || m.kind === 'version'))
    if (!match) extra++
    else causes.delete(match)
  }
  return extra
}

/** A release sends several cars on one event. A moved neighbour and a pose's
 * new tool are consequences; neither adds a second event. */
export function crowdedYardMoves(moves: readonly Transfer[], map?: YardMap, before?: YardMap) {
  let events = 0
  const causes = new Set<Transfer>()
  const travellers = new Set<MapCar>()
  const poses = new Set(moves.filter(m => m.kind === 'pose').map(m => m.to))
  for (const move of moves) {
    const {kind, from, to} = move
    if (kind !== 'reflow' && kind !== 'release' && !(kind === 'rider' && poses.has(to))) {
      events++
      causes.add(move)
    }
    // T96: on the side form every row under a change closes up in step; that is one calm move, not a crowd.
    if (['arrival','commit','approach','merge','release','reflow'].includes(kind) && moved(from, to) && !(kind === 'reflow' && map?.side)) {
      travellers.add(from)
    }
  }
  if (isBurst(events) || isBurst(travellers.size)) return true
  if (map && before && (map.hidden || before.hidden)) {
    const visible = new Set([...map.sidings,...before.sidings].map(s => s.car.key))
    for (const fact of branchChanges(before.yard,map.yard)) if (!visible.has(fact.row.branch.name)) events++
    if (isBurst(events)) return true
  }
  return !!(map && before && map.yard.events?.length && isBurst(events + extraRoofEvents(map, before, causes)))
}

export function yardMapBurst(current: Scene, before: Scene) {
  if (!('sidings' in current) || !('sidings' in before)) return false
  const map = current as YardMap, old = before as YardMap
  return crowdedYardMoves(yardMapMoves(map, old), map, old)
}

export function yardMapMoveLength(current: Scene, before: Scene) {
  if (!('sidings' in current) || !('sidings' in before)) return 0
  const map = current as YardMap, old = before as YardMap
  const moves = yardMapMoves(map, old)
  return crowdedYardMoves(moves, map, old) ? 0 : Math.max(0, ...moves.map(move => move.duration))
}

type TransferRun = { event:YardEvent; at:number; end:number; ratio:number; before:YardMap; after:YardMap; moves:Transfer[] }
export type FirstYardDraw = Map<string, {at:number; ratio:number}>
export type DrawnTransfer = Transfer & { elapsed:number; ratio:number; before:YardMap; event?:YardEvent; end?:number }
export type YardProjection = { map:YardMap; transfers:(DrawnTransfer & { event:YardEvent; end:number })[]; nextStart?:number; burst?:YardEvent }

function factFor(move:Transfer, events:readonly YardEvent[], after:YardMap) {
  const {kind, from, to, siding} = move
  if (kind === 'merge') return events.find(e => e.kind === kind && e.branch === from.key)
  if (kind === 'release' || kind === 'version') {
    const lane = after.yard.lanes[kind === 'version' ? 0 : from.lane]?.id
    return events.find(e => (e.kind === 'release' || e.kind === 'version' || e.kind === 'live') && e.lane === lane)
  }
  if (kind === 'reflow') return
  const signal = after.sidings.find(s => s.car === to)?.signal
  return events.find(e => branchEvent(e,kind,to.key,to.id,(signal ?? siding?.signal)?.decision?.id))
}

const lateTransfer = (move: Transfer) => ['arrival','merge','release','version'].includes(move.kind)

/** Project the shared observations into this width. Timings belong to the
 * recorded event, while siding and queue endpoints belong to the layout. */
export function projectYardMoves(readings:readonly Reading[], map:YardMap, now:number,
  lay:(yard:Yard)=>YardMap, firstDraw:FirstYardDraw, cues:readonly Cue[]=[], allowLate=true) : YardProjection {
  const rows = new Map<string,TransferRun[]>()
  let burst: YardEvent | undefined
  for (const {before, yard, events} of readings) {
    if (!before) continue
    const old = lay(before), after = lay(yard)
    const moves = yardMapMoves(after,old)
    const bursts = burstTimes(events)
    burst = events.findLast(e => bursts.has(e.at)) ?? burst
    const cause = moves.map(move => factFor(move,events,after)).find(e => e !== undefined)
    for (const [key, changes] of Map.groupBy(moves, m => m.from.key)) {
      const byEvent = Map.groupBy(changes, m => factFor(m,events,after) ?? cause ?? events[0])
      for (const [event, transfers] of [...byEvent].sort(([a],[b]) => a.at-b.at)) {
        if (bursts.has(event.at)) {
          const row = rows.get(key)
          if (row) rows.set(key,row.filter(run => run.at <= event.at && event.at < run.end))
          continue
        }
        const leaving = transfers.some(t => t.kind === 'departure')
        const row = leaving ? [] : rows.get(key) ?? []
        const prior = row.findLast(run => run.at <= event.at)
        const from = prior && prior.end > event.at ? prior.after : old
        const group = from === old ? transfers : yardMapMoves(after,from).filter(m => m.from.key === key && transfers.some(t => t.kind === m.kind))
        if (!group.length) continue
        const duration = Math.max(...group.map(m => m.duration))
        let at = Math.max(event.at,prior?.end ?? event.at)
        if (!leaving) for (const cue of cues) {
          if (cue.event === event) at = Math.max(at,cue.at)
          else if (cue.event.at < event.at && cue.at <= event.at && group.some(m => onYardRoof(cue,m.from) || onYardRoof(cue,m.to)))
            at = Math.max(at,cue.end)
        }
        const id = event.id + ':' + key
        const seen = firstDraw.get(id)
        const ratio = seen?.ratio ?? 1
        const start = ratio === 1 ? at : seen!.at
        enqueue(row,{event,at:start,end:start+duration*ratio,ratio,before:from,after,moves:group},
          (run, at) => ({...run,at,end:at+run.end-run.at}),event.at)
        rows.set(key,row)
      }
    }
  }
  const transfers:YardProjection['transfers'] = []
  const endpoints = new Map<string,YardMap>()
  let nextStart: number | undefined
  const present = new Set([...map.sidings.map(s=>s.car.key),...map.queue.map(c=>c.key),map.release.key])
  for (const [key, row] of rows) {
    let current = row.findLast(run => run.at <= now)
    const waiting = row.find(run => run.at > now)
    if (waiting) {
      nextStart = Math.min(nextStart ?? Infinity,waiting.at)
      endpoints.set(key,current?.after ?? waiting.before)
    }
    if (!current) continue
    if (!present.has(key) && !current.moves.some(m => m.kind === 'merge' || m.kind === 'release' || m.kind === 'departure')) continue
    const id = current.event.id + ':' + key
    if (now >= current.end) {
      if (!allowLate || firstDraw.has(id) || waiting || now-current.event.at>moveTimes.lateMs || !current.moves.some(lateTransfer)) continue
      const ratio = moveTimes.shortRatio
      current = {...current,at:now,end:now+(current.end-current.at)*ratio,ratio}
    }
    if (!firstDraw.has(id)) firstDraw.set(id,{at:now,ratio:current.ratio})
    endpoints.set(key,current.after)
    const elapsed = (now-current.at)/current.ratio
    transfers.push(...current.moves.map(m => ({...m,elapsed,ratio:current.ratio,before:current.before,event:current.event,end:current.end})))
  }
  const projected = endpoints.size ? yardEndpoints(map,endpoints) : map
  return {map:projected, transfers, burst, nextStart}
}

/** Put a running train at its own endpoint while other trains use today's map. */
function yardEndpoints(map:YardMap, endpoints:ReadonlyMap<string,YardMap>) {
  const sidings = new Map(map.sidings.map(s => [s.car.key,s]))
  const queue = new Map(map.queue.map(c => [c.key,c]))
  let release = map.release
  for (const [key, from] of endpoints) {
    if (key === release.key) { release = from.release; continue }
    const siding = from.sidings.find(s => s.car.key === key), car = from.queue.find(c => c.key === key)
    if (siding) sidings.set(key,siding)
    else sidings.delete(key)
    if (car) queue.set(key,car)
    else queue.delete(key)
  }
  return {...map,sidings:[...sidings.values()],queue:[...queue.values()],release}
}
