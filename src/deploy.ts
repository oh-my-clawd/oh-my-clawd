import type { TicketEvent } from '../types/tickets.ts'
import type { Decision, Yard, YardEvent } from '../types/yard.ts'
import { foldWaits, waitKey, waitVersion, type DecisionEvent } from './decisions.ts'
import { waitsInChat } from './tickets.ts'
import { isYardLanding } from './yard-branches.ts'

export const deployGo = (one: Decision): one is Decision & { answer: NonNullable<Decision['answer']> } =>
  one.answer?.is === 'go' && waitsInChat(one)

export const deployId = (key: string, goAt: number) => `${key}:${goAt}`

/** The banner's playback state. Null keeps a Go from playing again in this session. */
export type DeployLandings = Map<string, { goAt: number; event: YardEvent; lane?: string; ticket?: string; startedAt?: number } | null>

export function hearDeploy(landings: DeployLandings, before: Yard | undefined, yard: Yard,
  events: readonly YardEvent[], decisions: readonly DecisionEvent[], tickets: readonly TicketEvent[]) {
  if (!before?.tickets?.isOn || !yard.tickets?.isOn || before.repo.name !== yard.repo.name) return
  const arrivals = events.filter(event => isYardLanding(event) && event.at > before.at && event.at <= yard.at)
  if (!arrivals.length) return
  const logged = foldWaits(decisions)
  for (const one of before.decisions) {
    if (!deployGo(one) || one.delivery !== 'delivered' || one.answer.at > before.at ||
      one.ticket && (before.tickets.archivedIds?.includes(one.ticket) || yard.tickets.archivedIds?.includes(one.ticket))) continue
    const id = deployId(waitKey(one), one.answer.at)
    if (landings.has(id)) continue
    // The decision can disappear with the move itself. An explicit closure or
    // replacement in the log ends the wait even if the move arrives in this read.
    const fold = logged.get(one.id)
    if (!fold || waitVersion(fold.asked) !== waitVersion(one) || fold.closed || !fold.delivered ||
      fold.answered?.is !== 'go' || fold.answered.at !== one.answer.at) continue
    const ticket = before.tickets.list.find(ticket => ticket.id === one.ticket)
    let branch = fold.asked.branch ?? (one.source === 'git' && one.id.startsWith('merge-') ? one.id.slice('merge-'.length) : undefined)
    const { deliveredAt } = fold
    if (one.asks === 'merge' && branch === undefined && one.ticket !== undefined && deliveredAt !== undefined) {
      const link = tickets.findLast(event => event.kind === 'linked' && event.id === one.ticket && event.at <= deliveredAt)
      // The two logs cannot order a link and a delivery in the same millisecond.
      if (link?.kind === 'linked' && link.at < deliveredAt) branch = link.branch
    }
    const lane = fold.asked.lane ?? one.on.lane ?? ticket?.lane
    const arrival = arrivals.find(event => deliveredAt !== undefined && event.at >= deliveredAt &&
      (one.asks === 'merge' ? event.kind === 'merge' && branch !== undefined && event.branch === branch
        : event.kind !== 'merge' && lane !== undefined && event.lane === lane))
    if (arrival) landings.set(id, { goAt: one.answer.at, event:arrival, lane: ticket?.lane ?? lane, ticket: one.ticket })
  }
}
