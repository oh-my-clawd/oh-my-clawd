import type { Decision, Yard } from '../types/yard.ts'
import type { Ticket } from '../types/tickets.ts'
import { heartbeatActorId, LAST_SEEN_MS, type Heartbeat } from './heartbeat.ts'
import { thresholds, ticketBand } from './words.ts'

// The colon keeps this key outside the ids a filed ask can choose.
export const isQuietPress = (id: string): boolean => id.startsWith('quiet:next:')

/** Idle heartbeats and redraws advance seenAt without doing any work. A Codex run's seenAt is its rollout's last write. */
export function repositoryWorkAt(yard: Yard, beats: readonly Heartbeat[] = []): number {
  let latest = 0
  const gone = new Map<string, number>()
  for (const beat of beats) {
    if (!beat.ended && yard.at - beat.at <= LAST_SEEN_MS) continue
    // The picture dates a gone chat from its final heartbeat, even if it was already idle then.
    gone.set(heartbeatActorId(beat), beat.at)
    for (const member of [beat, ...beat.agents]) {
      latest = Math.max(latest, member.status === 'working' ? beat.at : member.statusSince ?? 0, member.lastToolSince ?? 0)
    }
  }
  for (const actors of [yard.actors, yard.roster?.actors ?? []]) {
    for (const actor of actors) {
      if (gone.has(actor.id) && gone.get(actor.id) === actor.seenAt) continue
      const at = actor.codexPose ? actor.seenAt : actor.status === 'working' ? yard.at :
        Math.max(actor.statusSince ?? 0, actor.lastToolSince ?? 0, actor.desktopActivityAt ?? 0)
      latest = Math.max(latest, at)
    }
  }
  return latest
}

/** Called for a calm band. The appointment is the starting clock when there is no work history yet. */
export function quietSpell(yard: Yard): { action?: Decision } | undefined {
  const root = yard.tickets?.orchestrator
  if (!yard.tickets?.isOn || !root?.session) return
  const worked = yard.lastWorkedAt ?? repositoryWorkAt(yard)
  const since = worked || root.since
  if (yard.at - since < thresholds.quietMinutes * thresholds.minuteMs) return
  const last = yard.answers.find(answer => isQuietPress(answer.decision))
  if (last && worked <= last.at) return {}
  return { action: {
    id: `quiet:next:${last?.at ?? 0}`, title: ticketBand.whatsNext, options: [ticketBand.whatsNext],
    asks: 'answer', source: 'filed', on: {}, isBlocking: false, since: yard.at, session: root.session, askedByName: root.name,
  } }
}

export function nextQuietTicket(yard: Yard, open: readonly Ticket[]): Ticket | undefined {
  const committed = new Set(yard.work.flatMap(work => work.branches.filter(b => b.ahead > 0).map(b => b.name)))
  const held = new Set([...yard.actors, ...(yard.roster?.actors ?? [])].filter(a => a.kind !== 'agent').map(a => a.ticket))
  let oldest: Ticket | undefined
  for (const ticket of open) {
    if (ticket.stage !== 'approved' || ticket.owner || ticket.workers?.lead || held.has(ticket.id) || (ticket.branch && committed.has(ticket.branch))) continue
    if (!oldest || ticket.addedAt < oldest.addedAt) oldest = ticket
  }
  return oldest
}
