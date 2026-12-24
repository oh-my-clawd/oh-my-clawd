import type { Actor, Branch, Decision, Yard, YardEvent } from '../types/yard.ts'
import type { Ticket } from '../types/tickets.ts'
import { goesAhead, waitsStopAt } from './decisions.ts'
import { LAST_SEEN_MS } from './heartbeat.ts'
import { isEmptyAgentBranch } from './git/parse.ts'
import { orderedOpenWaits, signalTitle } from './signals.ts'
import { FAR_BEHIND, yardMapLimits as g, yardMapWords } from './words.ts'

export const verdictOf = (b: Branch): keyof typeof yardMapWords.verdict =>
  b.merge === 'conflict' ? 'clash' : b.behind >= FAR_BEHIND ? 'behind' : b.merge === 'clean' ? 'clean' : 'unchecked'

/** Two branches that conflict with each other, by their own names (T92): the amber link on Tickets and on the Yard. */
export const pairClashes = (yard: Yard) => (yard.branchClashes ?? yard.clashes ?? []).filter(c => c.level === 'conflict' && c.files.length > 0)

/** `waits`: every open decision on the branch, for R2; `decision` is only the one its signal shows.
 * `silent` (T357): ledger rule 7, a built branch nobody is on and nobody has asked about. */
export type BranchRow = { branch: Branch; ticket?: Ticket; actor?: Actor; decision?: Decision; waits: Decision[]; stopAt?: number; mergeWait: boolean; paired: boolean; active: boolean; silent: boolean; lane: number }

export function branchRows(yard: Yard): BranchRow[] {
  const tickets = Map.groupBy((yard.tickets?.list ?? []).filter(t => t.branch), t => t.branch)
  const lanes = new Map(yard.lanes.map((lane, i) => [lane.id, i]))
  const orchestrator = yard.tickets?.orchestrator?.session ?? yard.roster?.orchestrator?.session
  const steering = (a: Actor) => orchestrator !== undefined && a.session === orchestrator
  const byChat = new Map([...yard.roster?.actors ?? [], ...yard.actors].map(a => [a.session ?? a.id, a]))
  const waitActors = [...byChat.values()]
  const actors = waitActors.filter(a => a.kind !== 'agent' || a.branch !== undefined)
  const paired = new Set(pairClashes(yard).flatMap(c => [c.a, c.b]))
  const latest = (a: Actor, b: Actor) => Number(b.seenAt ?? -Infinity) - Number(a.seenAt ?? -Infinity)
  return yard.work.flatMap(work => work.branches.filter(branch => branch.name !== yard.repo.trunk && !isEmptyAgentBranch(branch.name, branch.ahead)).map(branch => {
    const allLinked = tickets.get(branch.name) ?? []
    const linked = allLinked.filter(t => t.state !== 'dropped')
    const ticket = linked.at(-1)
    const onBranch = actors.filter(a => a.branch === branch.name || !a.branch && (ticket && a.ticket === ticket.id ||
      work.branches.length === 1 && a.id === work.driver)).sort(latest)
    const owner = onBranch.find(a => ticket?.owner && a.session === ticket.owner.session)
    const helper = ticket?.workers?.rider?.actor
    // T288: a chat rides a ticket's car when a start card launched it for that ticket (first), when it holds the ticket
    // (took or linked it itself), or when it is the person's own: no start card launched it and it has no parent chat.
    const tier = (a: Actor) => a.kind === 'agent' || ticket === undefined ? 2 : a.session === undefined ? 3 :
      ticket.workers?.launched?.includes(a.session) ? 0 : a.session === ticket.owner?.session ? 1 :
      a.parent === undefined && !yard.tickets?.launched?.includes(a.session) ? 2 : 3
    const actor = [owner, ...onBranch, helper?.ticket === ticket?.id ? helper : undefined]
      .filter((a): a is Actor => !!a && tier(a) < 3 && (orchestrator === undefined || a.session !== orchestrator))
      .sort((a, b) => tier(a) - tier(b))[0] ?? onBranch.find(a => a.branch === branch.name && steering(a))
    const decisions = yard.decisions.filter(d => d.ticket !== undefined ? linked.some(t => d.ticket === t.id) :
      d.on.work === branch.name || d.on.work === work.id && branch === work.branches.at(-1))
    const open = orderedOpenWaits(decisions, waitActors)
    const merging = (d: Decision) => d.asks === 'merge' || d.asks === 'release'
    const decision = open[0]
    const proceeding = !decision && decisions.filter(d => d.settledAt === undefined && d.answer?.is === 'go')
      .sort((a, b) => b.answer!.at - a.answer!.at)[0]
    // A branch that clashes with another open branch is not safe to merge, however cleanly it meets main (T92).
    const mergeWait = open.some(merging) || !!proceeding && merging(proceeding) && goesAhead(proceeding) ||
      ticket?.stage === 'review' && verdictOf(branch) === 'clean' && !paired.has(branch.name)
    const live = onBranch.some(a => a.status === 'working' || a.status === 'waiting-on-you' ||
      a.seenAt !== undefined && yard.at - a.seenAt <= g.branchAgeMs)
    const freshTip = branch.updatedAt !== undefined && yard.at - branch.updatedAt <= g.sidingAgeMs
    // T80: files written but not yet committed (a Codex run, a helper's first edits) and an open ticket's branch count;
    // a parked ticket's branch is not an active siding.
    const ticketActive = linked.some(t => t.state === 'open' && (t.stage === 'building' || t.stage === 'review'))
    const active = !!decision || ticket?.state !== 'parked' && (branch.ahead > 0 || branch.uncommitted > 0 || ticket?.state === 'open') &&
      (live || freshTip || ticketActive || branch.uncommitted > 0)
    // The displayed car has one ticket, but any linked ticket can explain the branch.
    const running = (a: Actor) => {
      const ticketed = linked.some(t => t.id === a.ticket || a.session !== undefined &&
        (t.workers?.launched?.includes(a.session) || a.ticket === undefined && a.branch === branch.name && t.owner?.session === a.session))
      if (!ticketed && !onBranch.includes(a)) return false
      if (a.status === 'working' || a.status === 'waiting-on-you') return true
      // Heartbeats keep coming between turns. Only the last activity starts the grace period.
      const idleSince = ticketed ? a.statusSince ?? a.lastToolSince : a.branch === branch.name ? a.desktopActivityAt : undefined
      return a.kind !== 'agent' && a.status === 'idle' && idleSince !== undefined && yard.at - idleSince <= LAST_SEEN_MS
    }
    const silent = active && branch.ahead > 0 && allLinked.length > 0 &&
      allLinked.every(t => t.state === 'open' && !t.waitsOn) &&
      !decisions.some(d => d.settledAt === undefined) && !waitActors.some(running) &&
      !linked.some(t => t.workers?.rider?.actor.ticket === t.id && running(t.workers.rider.actor))
    return { branch, ticket, actor, decision, waits: open, stopAt: waitsStopAt([decision], waitActors), mergeWait, paired: paired.has(branch.name), active, silent,
      lane: lanes.get(ticket?.lane ?? work.lane ?? '') ?? yard.lanes.length }
  }))
}

/** Pressing the car's signal opens the lead question and names the rest of its open waits. */
export function branchSignalTitle(yard: Yard, decision: string): string | undefined {
  const row = branchRows(yard).find(row => row.decision?.id === decision)
  return row && signalTitle(row.waits)
}

export function commitsLanded(tip: Branch, previous: Branch) {
  if (tip.sha && tip.sha === previous.sha) return 0
  const added = tip.ahead - previous.ahead
  if (added > 0) return added
  return Number(added === 0 && !!tip.sha && !!previous.sha && (tip.updatedAt ?? 0) > (previous.updatedAt ?? Infinity))
}

export function queueLaneFor(yard: Yard, tip: NonNullable<Yard['unreleased']>[number], rows: BranchRow[], ticket?: Ticket) {
  const row = rows.find(row => row.branch.name === tip.branch)
  return tip.lane ?? ticket?.lane ?? (row && yard.lanes[row.lane]?.id) ?? (yard.lanes.length === 1 ? yard.lanes[0].id : undefined)
}

/** Repository changes that send a car to the queue or mark its lane released. */
export function yardLandings(before: Yard, yard: Yard) {
  const priorTips = new Map(before.unreleased?.map(tip => [tip.branch, tip.sha]))
  const tips = new Map(yard.unreleased?.map(tip => [tip.branch, tip.sha]))
  const merged = new Map([...tips].filter(([branch, sha]) => sha !== priorTips.get(branch)))
  const versions = new Map(before.lanes.map(lane => [lane.id, lane.live?.version]))
  const released = new Map<string, string>()
  for (const lane of yard.lanes) {
    const version = lane.live?.version
    if (version !== undefined && versions.has(lane.id) && version !== versions.get(lane.id)) released.set(lane.id, version)
  }
  return { merged, released, tips, priorTips }
}

export const isYardLanding = (event: YardEvent) => event.kind === 'merge' || event.kind === 'release' || event.kind === 'version'

/** A source timestamp inside the observation interval, or the time the transition was observed. */
export const observedAt = (at: number | undefined, before: Yard, yard: Yard) =>
  at !== undefined && at > before.at && at <= yard.at ? at : yard.at

/** G8: dim a day after the newer of the rider's sighting and the branch's last commit. */
export const branchDim = (row: BranchRow, now: number) =>
  now - Math.max(row.actor?.seenAt ?? -Infinity, row.branch.updatedAt ?? -Infinity) > g.branchAgeMs

const chat = (actor?: Actor) => actor?.session ?? actor?.id

type ChangeKind = 'arrival' | 'departure' | 'commit' | 'verdict' | 'approach' | 'signal' | 'rider' | 'tool' | 'pose'
export type BranchChange = {kind: ChangeKind; row: BranchRow; old?: BranchRow; next?: BranchRow; count: number}

/** Repository facts, including sidings too numerous to fit. The shared Log and
 * the pane use the same eligibility, actor selection and tip comparisons. */
export function branchChanges(before: Yard | undefined, yard: Yard): BranchChange[] {
  if (!before || before.repo.name !== yard.repo.name || before.at > yard.at) return []
  const oldRows = new Map(branchRows(before).map(row => [row.branch.name, row]))
  const current = new Map(branchRows(yard).map(row => [row.branch.name, row]))
  const changes: BranchChange[] = []
  for (const name of new Set([...oldRows.keys(), ...current.keys()])) {
    const old = oldRows.get(name), next = current.get(name)
    const add = (kind: ChangeKind, count = 1) => changes.push({kind, row:next ?? old!, old, next, count})
    if (!old?.active || !next?.active) {
      if (old?.active) add('departure')
      if (next?.active) add('arrival')
      continue
    }
    const commits = commitsLanded(next.branch, old.branch)
    if (commits) add('commit', commits)
    if (verdictOf(old.branch) !== verdictOf(next.branch)) add('verdict')
    if (next.mergeWait && !old.mergeWait) add('approach')
    else if (next.decision?.id !== old.decision?.id || next.decision?.since !== old.decision?.since || next.stopAt !== old.stopAt ||
      next.silent !== old.silent) add('signal')
    if (chat(next.actor) !== chat(old.actor)) add('rider')
    else if (next.actor && old.actor) {
      const dim = branchDim(next,yard.at), wasDim = branchDim(old,before.at)
      // A single change of activity may alter both a tool chip and its pose.
      if (next.actor.doing?.tool !== old.actor.doing?.tool) add('tool')
      else if (next.actor.status !== old.actor.status || next.actor.move !== old.actor.move || next.actor.look !== old.actor.look ||
        next.actor.moveSince !== old.actor.moveSince || next.actor.activity !== old.actor.activity || dim !== wasDim) add('pose')
    }
  }
  return changes
}

/** Associate a visible consequence with the fact that caused it. */
export function branchEvent(event: YardEvent, kind: BranchChange['kind'], branch: string, ticket?: string, decision?: string) {
  if (event.branch !== branch && event.name !== branch &&
      !(ticket && event.ticket === ticket) && !(decision && event.decision === decision)) return false
  if (event.kind === kind) return true
  if (kind === 'signal' || kind === 'approach') return event.kind === 'question' || event.kind === 'press'
  if (kind === 'rider' || kind === 'tool' || kind === 'pose')
    return event.kind === 'rider' || event.kind === 'pose' || event.kind === 'medic' ||
      event.kind === 'ticket-change' || event.kind === 'newcomer' || event.kind === 'question' || event.kind === 'press'
  return false
}

/** Facts lacking a tool or log entry are recorded at the observation, once per transition. */
export function movementEvents(before: Yard, yard: Yard, events: readonly YardEvent[]): YardEvent[] {
  const facts: YardEvent[] = []
  const add = (kind: YardEvent['kind'], key: string, at: number, fields: Partial<YardEvent>) => {
    facts.push({ ...fields, kind, id:`${kind}:${key}`, at })
  }
  const {merged, released} = yardLandings(before, yard)
  for (const [branch, sha] of merged) if (!events.some(e => e.kind === 'merge' && e.branch === branch))
    add('merge', `${branch}:${sha}`, observedAt(yard.unreleased?.find(tip => tip.branch === branch)?.at, before, yard), {branch})
  for (const [lane, version] of released) if (!events.some(e => (e.kind === 'version' || e.kind === 'release' || e.kind === 'live') && e.lane === lane))
    add('release', `${lane}:${version}`, observedAt(yard.lanes.find(l => l.id === lane)?.live?.since, before, yard), {lane})
  for (const change of branchChanges(before, yard)) {
    const {kind, row, old, next, count} = change
    const branch = row.branch.name, ticket = row.ticket?.id, decision = (next?.decision ?? old?.decision)?.id
    if (kind === 'departure' && merged.has(branch)) continue
    if ([...events, ...facts].some(e => branchEvent(e, kind, branch, ticket, decision))) continue
    const when = kind === 'commit' ? row.branch.updatedAt
      : kind === 'signal' || kind === 'approach' ? next?.decision?.since
      : kind === 'rider' || kind === 'pose' || kind === 'tool' ? next?.actor?.moveSince ?? next?.actor?.statusSince
      : kind === 'arrival' && !old ? row.branch.cutAt : undefined
    add(kind === 'tool' ? 'rider' : kind, `${branch}:${yard.at}`, observedAt(when, before, yard),
      {branch, ticket, decision, count, ...(kind === 'commit' ? {stamp:false} : {})})
  }
  const old = new Map(before.tickets?.list.map(ticket => [ticket.id, ticket]))
  for (const ticket of yard.tickets?.list ?? []) {
    const prior = old.get(ticket.id)
    old.delete(ticket.id)
    if (prior?.stage === ticket.stage && prior?.lane === ticket.lane ||
        events.some(e => e.kind === 'live' && e.ticket === ticket.id)) continue
    const branchFact = facts.find(e => e.branch === ticket.branch && (e.kind === 'arrival' || e.kind === 'approach' || e.kind === 'departure'))
    if (branchFact) continue
    add('ticket-stage', `${ticket.id}:${yard.at}`, observedAt(ticket.stageSince, before, yard), {ticket:ticket.id, branch:ticket.branch})
  }
  for (const [ticket, prior] of old) if (!facts.some(e => e.ticket === ticket && e.kind === 'departure'))
    add('ticket-stage', `${ticket}:${yard.at}`, yard.at, {ticket, branch:prior.branch})
  return facts
}
