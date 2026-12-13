import type { Ticket, TicketRider, TicketWorkers } from '../types/tickets.ts'
import type { Yard } from '../types/yard.ts'
import { playAsking, playDirectorAction } from './draw/poses.ts'
import { playHelperMove } from './draw/helper.ts'
import { isOrchestrator } from './names.ts'
import { codexRuns, poseSecondMs, ticketReplay as words } from './words.ts'

const durations = new Map<TicketRider['actor']['move'], number>()
function roundMs({ actor }: TicketRider, director: boolean, now: number): number {
  const { move:action, look, moveSince } = actor
  if (action === 'typing' && director) return playDirectorAction(true, undefined, look).dur * poseSecondMs
  if (action === 'asking' && look && look !== 'plain') return playAsking(look,moveSince,now).dur * poseSecondMs
  let duration = durations.get(action)
  if (duration === undefined) {
    duration = Math.round((playHelperMove(action)?.dur ?? 0) * poseSecondMs)
    durations.set(action, duration)
  }
  return duration || words.dropMs
}

type Job = { current: TicketRider; live: boolean; director: boolean }
type Visit = { job: Job; from: number; seatedAt: number; cutAt?: number; leaveAt?: number }
type Car = { visit?: Visit; waiting: Job[]; seen: Set<string>; omitted: number }

function doneAt(job: Job) {
  const pose = job.current.actor.codexPose
  return pose?.action === 'done' ? pose.since + codexRuns.doneMs : undefined
}

function observeJob(job: Job, rider: TicketRider | undefined, yard: Yard) {
  job.live = rider !== undefined
  if (rider === undefined) return
  job.director = isOrchestrator(yard, rider.actor)
  job.current = rider
}

function nextRound(visit: Visit, now: number): number {
  const { current, director } = visit.job
  const end = doneAt(visit.job)
  if (end !== undefined) return end
  const duration = roundMs(current,director,now)
  const start = current.actor.moveSince ?? visit.from
  const afterDrop = Math.floor((visit.seatedAt-start)/duration) + 1
  const afterNow = Math.ceil((now-start)/duration)
  return start + Math.max(afterDrop,afterNow) * duration
}

function advance(car: Car, now: number, motion: boolean) {
  let at = now
  while (true) {
    const visit = car.visit
    if (visit === undefined) {
      const job = car.waiting.shift()
      if (job === undefined) return
      if (job.current.actor.codexPose !== undefined && (!job.live || (doneAt(job) ?? Infinity) <= at)) continue
      const visit: Visit = car.visit = { job, from: at, seatedAt: at + (motion ? words.dropMs : 0) }
      if (!job.live) visit.cutAt = nextRound(visit,at)
      continue
    }
    const cut = visit.cutAt ?? doneAt(visit.job)
    if (cut === undefined || cut > now) return
    if (visit.leaveAt !== undefined) {
      car.visit = undefined
      at = cut
      continue
    }
    visit.leaveAt = cut
    visit.cutAt = cut + (motion ? words.hopMs : 0)
  }
}

/** A steering seat exists only in this frame, never in a car's replay queue. */
export function seatSteeringChat({ tickets, actors }: Yard, workers: Map<string, TicketWorkers>, busy?: ReadonlySet<string>) {
  const session = tickets?.orchestrator?.session
  if (!tickets?.isOn || !session) return
  const actor = actors.find(a => a.kind !== 'agent' && a.session === session)
  if (!actor?.branch || (actor.status !== 'working' && actor.status !== 'waiting-on-you')) return

  // Prefer the oldest eligible ticket regardless of board order.
  let seat: Ticket | undefined
  for (const ticket of tickets.list) {
    if (ticket.state !== 'open' || ticket.stage === 'live' || ticket.owner?.session !== session || ticket.branch !== actor.branch) continue
    if (workers.has(ticket.id) || ticket.workers?.waiting.length || busy?.has(ticket.id)) continue
    if (!seat || ticket.addedAt < seat.addedAt || (ticket.addedAt === seat.addedAt && ticket.id < seat.id)) seat = ticket
  }
  if (seat) workers.set(seat.id, { rider:{ actor }, waiting:[] })
}

/** Each ticket owns a replay queue. Observations are tool facts; clocks only advance playback. */
export function createTicketReplay() {
  const cars = new Map<string, Car>()
  let last: Yard | undefined, lastAt = -Infinity
  function observe(yard: Yard, now: number, motion: boolean) {
    if (last?.repo.name !== yard.repo.name || now < lastAt || !yard.tickets?.isOn) { cars.clear(); last = undefined }
    if (yard === last) return
    last = yard
    lastAt = now
    const open = yard.tickets?.isOn ? yard.tickets.list.filter(t => t.state === 'open' && t.stage !== 'live') : []
    const keep = new Set(open.map(t => t.id))
    for (const id of cars.keys()) if (!keep.has(id)) cars.delete(id)
    for (const ticket of open) {
      const workers = ticket.workers
      const rides = workers?.rider === undefined ? [] : [workers.rider, ...workers.waiting]
      let car = cars.get(ticket.id)
      if (!car) {
        if (!rides.length) continue
        cars.set(ticket.id, car = { waiting: [], seen: new Set(), omitted: 0 })
      }
      // Finish elapsed transitions before taking the observation. An end exactly
      // at this observation is processed below with the latest tool facts.
      advance(car, now - 1, motion)
      const current = new Map(rides.map(rider => [rider.actor.id, rider]))
      const visit = car.visit
      if (visit !== undefined && visit.leaveAt === undefined) {
        observeJob(visit.job, current.get(visit.job.current.actor.id), yard)
        if (!visit.job.live) visit.cutAt ??= nextRound(visit,now)
        else visit.cutAt = undefined
      }
      for (const job of car.waiting) observeJob(job, current.get(job.current.actor.id), yard)
      if (!car.visit && !car.waiting.length) car.seen.clear()
      for (const rider of rides) {
        if (car.seen.has(rider.actor.id)) continue
        car.seen.add(rider.actor.id)
        car.waiting.push({ current: rider, live: true, director: isOrchestrator(yard, rider.actor) })
      }
      // The first arrival gets the roof before overflow is applied to the line.
      if (car.visit === undefined) advance(car, now, motion)
      const discard = Math.max(0, car.waiting.length - words.queueLimit)
      car.waiting.splice(0, discard)
      advance(car, now, motion)
      const retained = new Set([car.visit?.job.current.actor.id, ...car.waiting.map(job => job.current.actor.id)])
      car.omitted = [...current.keys()].filter(id => !retained.has(id)).length
      for (const id of car.seen) if (!current.has(id) && !retained.has(id)) car.seen.delete(id)
      if (car.visit === undefined && car.seen.size === 0) cars.delete(ticket.id)
    }
  }
  function read(yard: Yard, now: number, motion: boolean) {
    observe(yard, now, motion)
    const workers = new Map<string, TicketWorkers>()
    let wake = Infinity
    for (const [id, car] of cars) {
      advance(car, now, motion)
      const visit = car.visit
      if (visit === undefined) continue
      wake = Math.min(wake, visit.cutAt ?? doneAt(visit.job) ?? Infinity)
      if (motion && visit.seatedAt > now) wake = Math.min(wake, visit.seatedAt)
      if (!motion && visit.leaveAt !== undefined) continue
      const { from, seatedAt, leaveAt } = visit
      workers.set(id, { rider: visit.job.current, waiting: car.waiting.filter(job => job.live).map(job => job.current),
        omitted: car.omitted, replay: { from, seatedAt, leaveAt } })
    }
    seatSteeringChat(yard, workers)
    return { workers, nextAt: Number.isFinite(wake) ? wake : undefined }
  }
  return { observe, read, reset: () => { cars.clear(); last = undefined; lastAt = -Infinity } }
}
