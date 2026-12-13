import type { Ticket, TicketRider, TicketWorkers } from '../types/tickets.ts'
import type { Actor, Yard } from '../types/yard.ts'
import { helperLabel, helperLine, type LogEntry } from './sharedlog.ts'
import { helperLaunch, helperTicketIds } from './words.ts'

/** The lead is the chat that the previous Tickets rider rule would have put on the roof. */
export function ticketLead({ actors, work }: Pick<Yard, 'actors' | 'work'>, ticket: Ticket): Actor | undefined {
  if (ticket.state !== 'open' || ticket.stage === 'live') return undefined
  const session = ticket.owner?.session
  if (session === '') return undefined
  const driver = session === undefined && ticket.branch !== undefined
    ? work.find(one => one.branches.some(branch => branch.name === ticket.branch))?.driver : undefined
  const lead = session === undefined ? actors.find(actor => actor.id === driver)
    : actors.find(actor => actor.kind !== 'agent' && actor.session === session)
  if (lead?.session === undefined) return undefined
  return lead?.status === 'working' || lead?.status === 'idle' || lead?.status === 'waiting-on-you' ? lead : undefined
}

const keyOf = (session: string, id: string) => `${session}\0${id}`
const startIndexes = new WeakMap<readonly LogEntry[], {
  ids: Map<string, LogEntry>; pending: Map<string, LogEntry[]>
}>()
function indexStarts(log: readonly LogEntry[]) {
  const cached = startIndexes.get(log)
  if (cached !== undefined) return cached
  const ids = new Map<string, LogEntry>(), pending = new Map<string, LogEntry[]>()
  for (const row of log) {
    if (row.event !== 'helper' || row.session === undefined) continue
    if (row.helperId !== undefined) ids.set(keyOf(row.session, row.helperId), row)
    else if (row.briefTickets === undefined) {
      const key = keyOf(row.session, helperLabel(row.line))
      const starts = pending.get(key) ?? []
      starts.push(row)
      pending.set(key, starts)
    }
  }
  const index = { ids, pending }
  startIndexes.set(log, index)
  return index
}

type HelperAssignment = { ticket: string; at?: number; launch?: string; fromParent?: true }
export type HelperTickets = ReadonlyMap<string, HelperAssignment>

export const openHelperTickets = (list: readonly Ticket[]) =>
  new Set(list.filter(ticket => ticket.state === 'open' && ticket.stage !== 'live').map(ticket => ticket.id))

export const helperLaunchTicket = (open: ReadonlySet<string>, refs: readonly string[], fallback?: string) =>
  refs.find(id => open.has(id)) ?? (fallback !== undefined && open.has(fallback) ? fallback : undefined)

export function assignHelperTickets(actors: readonly Actor[], log: readonly LogEntry[], session: string,
  open: ReadonlySet<string>, prior: HelperTickets = new Map()) {
  const { ids, pending } = indexStarts(log)
  const chatTickets = new Map(actors.filter(actor => actor.kind === 'chat' || actor.kind === 'this-chat')
    .map(actor => [actor.id, actor.ticket]))
  const helpers = actors.filter(actor => actor.kind === 'agent').map(actor => {
    const remote = /^agent:([^:]+):(.+)$/.exec(actor.id)
    const home = remote?.[1] ?? session
    const key = keyOf(home, remote?.[2] ?? actor.id)
    const published = remote && actor.ticket !== undefined && open.has(actor.ticket) ? actor.ticket : undefined
    return { actor, home, key, exact: ids.get(key), published }
  })
  // Current pending rows wait for the spawn receipt. A legacy label can
  // corroborate a start only within the helper's own launch window and one-to-one.
  const candidates = new Map<string, LogEntry>()
  const claims = new Map<string, number>()
  const claimed = new Set([...prior.values()].flatMap(one => one.launch === undefined ? [] : [one.launch]))
  for (const { actor, home, key, exact } of helpers) {
    const was = prior.get(key)
    if (exact !== undefined || (was !== undefined && !was.fromParent) || actor.startedAt === undefined) continue
    const at = actor.startedAt
    const matches = (value: string) => (pending.get(keyOf(home, helperLabel(helperLine(value)))) ?? [])
      .filter(row => !claimed.has(row.id) && row.at <= at && row.at >= at - helperLaunch.windowMs)
    const description = actor.description === undefined ? [] : matches(actor.description)
    const rows = description.length > 0 ? description : matches(actor.name)
    if (rows.length !== 1) continue
    const row = rows[0]!
    candidates.set(key, row)
    claims.set(row.id, (claims.get(row.id) ?? 0) + 1)
  }

  const remembered = new Map<string, HelperAssignment>()
  const arrivals = new Map<Actor, number>()
  for (const { actor, home, key, exact, published } of helpers) {
    const pendingStart = candidates.get(key)
    const launch = exact ?? (pendingStart !== undefined && claims.get(pendingStart.id) === 1 ? pendingStart : undefined)
    const previous = prior.get(key)
    const was = previous !== undefined && open.has(previous.ticket) ? previous : undefined
    // Older heartbeats carried a first candidate and a clipped description.
    // Discard a boundary match at the clipping point, where more text may follow.
    const description = actor.description ?? ''
    const clipped = description.length >= helperLaunch.labelChars
    const legacyIds = helperTicketIds(clipped ? description.replace(/[\p{L}\p{M}\p{N}_]+$/u, '') : description)
    const own = actor.briefTickets ?? [...legacyIds, ...(actor.briefTicket === undefined ? [] : [actor.briefTicket])]
    const refs = [...own, ...(launch?.briefTickets ?? (launch?.briefTicket === undefined ? [] : [launch.briefTicket]))]
    const launchTicket = helperLaunchTicket(open, refs, launch?.ticket)
    const resolved = published ?? (was?.fromParent ? launchTicket : was?.ticket ?? launchTicket)
    const parent = was?.fromParent ? was.ticket :
      chatTickets.get(actor.parent ?? '') ?? chatTickets.get(home === session ? 'this-chat' : `chat:${home}`)
    const ticket = resolved ?? (parent !== undefined && open.has(parent) ? parent : undefined)
    if (ticket === undefined) {
      delete actor.ticket
      continue
    }
    const at = launch?.at ?? was?.at ?? actor.startedAt
    actor.ticket = ticket
    if (at !== undefined) arrivals.set(actor, at)
    if (actor.status !== 'done' && actor.status !== 'failed') remembered.set(key, {
      ticket, at, ...(resolved === undefined ? { fromParent:true } : { launch:launch?.id ?? was?.launch }),
    })
  }
  return { arrivals, remembered }
}

export function ticketWorkers(list: readonly Ticket[], yard: Pick<Yard, 'actors' | 'work'>,
  arrivals: ReadonlyMap<Actor, number>): Map<string, TicketWorkers> {
  const riders = new Map<string, TicketRider[]>()
  for (const actor of yard.actors) {
    if (actor.kind !== 'agent' || (actor.status !== 'working' && actor.status !== 'waiting-on-you') || actor.ticket === undefined) continue
    const rider: TicketRider = { actor, arrivedAt: arrivals.get(actor) ?? actor.startedAt ?? actor.statusSince }
    const onTicket = riders.get(actor.ticket) ?? []
    onTicket.push(rider)
    riders.set(actor.ticket, onTicket)
  }
  return new Map(list.map(ticket => {
    const lead = ticketLead(yard, ticket)
    const available = ticket.state === 'open' && ticket.stage !== 'live' ? riders.get(ticket.id) ?? [] : []
    const [rider, ...waiting] = available.sort((a, b) =>
      (a.arrivedAt ?? Infinity) - (b.arrivedAt ?? Infinity) || a.actor.id.localeCompare(b.actor.id))
    return [ticket.id, { ...(lead === undefined ? {} : { lead }), ...(rider === undefined ? {} : { rider }), waiting }]
  }))
}
