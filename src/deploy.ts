import type { TicketEvent } from '../types/tickets.ts'
import type { Decision, Yard, YardEvent } from '../types/yard.ts'
import { DEFAULT_OPTIONS, foldWaits, isProductionWait, releaseYesAt, waitKey, waitVersion, type DecisionEvent } from './decisions.ts'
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
  const archived = (ticket?: string) => ticket && (before.tickets?.archivedIds?.includes(ticket) || yard.tickets?.archivedIds?.includes(ticket))
  // A Yes removes the question from the pane. Follow its Git wait across that
  // closure, including a card answer and arrival seen together in one read.
  for (const fold of logged.values()) {
    const goAt = releaseYesAt(fold)
    if (goAt === undefined) continue
    const { asked } = fold
    const key = waitKey(asked)
    const id = deployId(key, goAt)
    if (landings.has(id) || archived(asked.ticket) || yard.pendingReleases?.includes(key) ||
      yard.decisions.some(one => one.id === asked.id)) continue
    const prior = before.decisions.find(one => waitKey(one) === key)
    if (!prior && !before.pendingReleases?.includes(key)) continue
    // foldWaits keeps the first close. A later withdrawal of this version
    // must still cancel its pending tick.
    if (decisions.some(event => event.kind === 'closed' && event.id === asked.id &&
      event.version === fold.closed?.version && event.at >= goAt && event.reason !== fold.closed?.reason)) continue
    const ticket = before.tickets.list.find(one => one.id === asked.ticket)
    const lane = asked.lane ?? prior?.on.lane ?? ticket?.lane
    const arrival = arrivals.find(event => event.kind !== 'merge' && lane !== undefined && event.lane === lane && event.at > goAt)
    if (arrival) landings.set(id, { goAt, event: arrival, lane: ticket?.lane ?? lane, ticket: asked.ticket })
  }
  for (const one of before.decisions) {
    if (!deployGo(one) || one.delivery !== 'delivered' || one.answer.at > before.at || archived(one.ticket)) continue
    const id = deployId(waitKey(one), one.answer.at)
    if (landings.has(id)) continue
    // The decision can disappear with the move itself. An explicit closure or
    // replacement in the log ends the wait even if the move arrives in this read.
    const fold = logged.get(one.id)
    if (!fold || waitVersion(fold.asked) !== waitVersion(one) || fold.closed || !fold.delivered ||
      fold.answered?.is !== 'go' || fold.answered.at !== one.answer.at) continue
    // The pane's request for a card also folds to "go". Only a Go actually
    // offered in the pane can land through this path.
    if (one.asks === 'release' && isProductionWait(fold) &&
      !(fold.answered.choice === DEFAULT_OPTIONS[0] && fold.asked.options.includes(fold.answered.choice))) continue
    // A release with recorded waits lands only when it settles its own question.
    if (one.asks !== 'merge' && fold.asked.waits !== undefined && yard.decisions.some(other => other.id === one.id)) continue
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
