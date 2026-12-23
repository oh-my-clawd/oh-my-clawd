import type { TicketWorkers } from '../types/tickets.ts'
import type { Actor, Yard } from '../types/yard.ts'
import { isFinished } from './activity.ts'
import { seatSteeringChat } from './ticket-replay.ts'
import { helperHop, moveTimes } from './words.ts'

type Seat = { actor: Actor; rider: string; ticket: string }
export type HelperCrossing = Seat & { to: 'bar' | 'crew'; observedAt: number; at: number; paneAt: number; settle: number; end: number }
type Edge = 'left' | 'right'

/** The live roster uses a session-qualified key for this chat's helpers. */
function rosterSeats(yard: Yard) {
  const actors = yard.roster?.actors ?? yard.actors
  const parents = new Set(actors.filter(a => a.kind !== 'agent').map(a => a.id))
  // Codex uses the ticket replay's own drop and timed exit after Done.
  const helpers = actors.filter(a => a.kind === 'agent' && a.codexPose === undefined && a.parent !== undefined && parents.has(a.parent))
  const own = yard.actors.find(a => a.kind === 'this-chat')?.session
  const prefix = 'agent:' + own + ':'
  const byId = new Map(helpers.map(a => [a.id, a]))
  if (own !== undefined) for (const actor of helpers) {
    if (actor.id.startsWith(prefix)) byId.set(actor.id.slice(prefix.length), actor)
  }
  return byId
}

const working = (actor: Actor) => actor.status === 'working' || actor.status === 'waiting-on-you'

export function createHelperHops() {
  let roofs: Map<string, Seat> | undefined
  let crossings: HelperCrossing[] = []
  const returned = new Map<string, Actor>()
  let leaving: Seat[] = []
  const managed = new Set<string>()
  const edges = new Map<string, { at: number; edge: Edge }>()

  function observe(yard: Yard, workers: Map<string, TicketWorkers>, at: number, motion: boolean) {
    const roster = rosterSeats(yard)
    const priorRiders = new Map([...roofs?.values() ?? []].map(seat => [seat.rider, seat.actor]))
    const next = new Map<string, Seat>()
    leaving = []
    for (const [ticket, { rider, replay }] of workers) {
      if (!rider) continue
      const id = rider.actor.id
      const actor = roster.get(id) ?? priorRiders.get(id)
      if (!actor) continue
      const seat = { actor, rider: id, ticket }
      if (replay?.leaveAt !== undefined) leaving.push(seat)
      else if (working(roster.get(id) ?? rider.actor) || roofs?.has(actor.id)) next.set(actor.id, seat)
    }
    // T556: a finished helper is home only while its crossing plays, its happy second included.
    const staysHome = (id: string) => roster.has(id) && !isFinished(roster.get(id)!)
    for (const id of returned.keys()) if (!staysHome(id) || next.has(id)) returned.delete(id)
    const retained = new Set([...roster.keys(), ...next.keys(), ...leaving.map(seat => seat.actor.id)])
    for (const id of managed) if (!retained.has(id)) managed.delete(id)
    for (const id of edges.keys()) if (!retained.has(id) && !crossings.some(c => c.actor.id === id)) edges.delete(id)

    crossings = motion ? crossings.filter(c => c.end > at) : []
    if (roofs) {
      const changes = [
        ...[...roofs].filter(([id]) => !next.has(id)).map(([, seat]) => ({ ...seat, to: 'crew' as const })),
        ...[...next].filter(([id]) => !roofs!.has(id)).map(([, seat]) => ({ ...seat, to: 'bar' as const })),
      ]
      for (const change of changes) {
        const id = change.actor.id
        if (change.to === 'crew' && staysHome(id)) returned.set(id, roster.get(id)!)
        if (!motion) continue
        managed.add(id)
        // A change that reverses while still waiting never left its seat.
        const queued = crossings.findIndex(c => c.actor.id === id && c.at > at)
        if (queued !== -1) {
          crossings.splice(queued, 1)
          crossings = crossings.map((cue, i) => i < queued ? cue :
            timeCrossing(cue, Math.max(cue.observedAt, crossings[i-1]?.end ?? at)))
          continue
        }
        if (crossings.filter(c => c.at > at).length >= helperHop.waiting) continue
        crossings.push(timeCrossing({ ...change, observedAt: at }, Math.max(at, crossings.at(-1)?.end ?? at)))
      }
    }
    roofs = next

    // A queued return still stands on its roof after replay lets go. Finalize only
    // the steering overlay in the shared frame, before the pane and card read it.
    const steering = yard.tickets?.orchestrator?.session
    if (motion && crossings.length && steering) {
      const { held, active, phase } = frame(at)
      const busy = new Set(held.map(seat => seat.ticket))
      // Match the Tickets half of helperFlight. The gap already frees the departing seat.
      if (active && (active.to === 'crew' ? phase === 'out' : phase === 'in' || phase === 'landed')) busy.add(active.ticket)
      for (const id of busy) {
        const seat = workers.get(id)
        if (seat?.replay || seat?.rider?.actor.session !== steering || seat.rider.actor.kind === 'agent') continue
        workers.delete(id)
        seatSteeringChat(yard, workers, busy)
        break
      }
    }
  }

  function frame(now: number) {
    const active = crossings.find(c => c.at <= now && now < c.end)
    const waiting = crossings.filter(c => c.at > now)
    const home = new Map(returned)
    for (const seat of roofs?.values() ?? []) home.set(seat.actor.id, seat.actor)
    const onBar = new Set(roofs?.keys())
    const barHidden = new Set(leaving.map(seat => seat.rider))
    const barStill = new Set([...roofs?.values() ?? []].filter(seat => managed.has(seat.actor.id)).map(seat => seat.rider))
    const held: Seat[] = []
    // The first outstanding crossing owns the actor. A reversal can be queued behind it.
    const pending = new Set<string>()
    for (const cue of [...(active ? [active] : []), ...waiting]) {
      const { actor, rider, to } = cue
      if (pending.has(actor.id)) continue
      pending.add(actor.id)
      barHidden.add(rider)
      if (cue === active || to === 'crew') onBar.add(actor.id)
      else onBar.delete(actor.id)
      if (cue !== active && to === 'crew') held.push(cue)
      home.set(actor.id, actor)
    }
    const phase = !active ? undefined : now < active.at + moveTimes.hop ? 'out'
      : now < active.paneAt ? 'gap' : now < active.settle ? 'in' : 'landed'
    const nextAt = [active && active.at + moveTimes.hop, active?.paneAt, active?.settle, active?.end, waiting[0]?.at]
      .filter((at): at is number => typeof at === 'number' && at > now).sort((a, b) => a - b)[0]
    const barEdge = (nearest: Edge) => {
      if (!active) return nearest
      const id = active.actor.id
      const prior = edges.get(id)
      if (active.to === 'crew' && prior?.at !== active.at) {
        edges.set(id, { at: active.at, edge: nearest })
        return nearest
      }
      return prior?.edge ?? nearest
    }
    return { active, phase, nextAt, home, onBar, barHidden, barStill, held, barEdge }
  }
  const usesReplay = () => !!roofs?.size || leaving.length > 0
  return { observe, frame, usesReplay }
}

function timeCrossing(cue: Seat & { to: HelperCrossing['to']; observedAt: number }, at: number) {
  const paneAt = at + moveTimes.hop + moveTimes.gap
  const settle = paneAt + (cue.to === 'crew' ? moveTimes.liveHero : helperHop.tripMs)
  return { ...cue, at, paneAt, settle, end: settle + (cue.to === 'crew' ? moveTimes.happy : 0) }
}

export type HelperHopFrame = ReturnType<ReturnType<typeof createHelperHops>['frame']>
