// Builds the Yard from what was read. Pure: no git, no engine, no clock.
// Build 3 reads git only; chats and decisions come in Build 4, so the one
// actor is this chat, with no tool in hand.

import type { Actor, Branch, Clash, Lane, Work, Yard, YardEvent, YardSetup } from '../types/yard.ts'
import { FAR_BEHIND, firstStartWords, readWords, stampEverySeconds, thresholds, ticketName } from './words.ts'
import { setupLanes, type SetupOwner } from './setup.ts'
import { treeContaining, type BranchRead, type GitRead, type ReadFailed } from './git/read.ts'
import type { TaggedTips, TicketHistory } from './git/ticket-history.ts'
import { hashOf } from './git/parse.ts'
import { crewActors, type Crew } from './events.ts'
import { chatActors, heartbeatActorId, heartbeatOf, parentOf, roleNameOf, type Heartbeat, type Place } from './heartbeat.ts'
import { nameParts } from './names.ts'
import { actorsWaiting, decisionsOf, foldWaits, ideaBranches, waitKey, withReviewLinks, type DecisionEvent } from './decisions.ts'
import { laneByName, pickLane, type TrackSpec } from './tracks.ts'
import { janitorOf } from './janitor.ts'
import { branchFacts, linkFacts, releaseTagsFor, ticketsOf, type BranchReader } from './tickets.ts'
import type { TicketEvent } from '../types/tickets.ts'
import { currentBeats, orchestratorOf, rosterActor, rosterKey, rosterOf, steererOf, type AppSession } from './roster.ts'
import { activityOf, pick } from './activity.ts'
import { eventCount, type LogEntry } from './sharedlog.ts'
import { branchRows, observedAt, queueLaneFor, yardLandings } from './yard-branches.ts'
import { assignHelperTickets, openHelperTickets, ticketWorkers, type HelperTickets } from './ticket-workers.ts'
import type { CodexRun } from './codex-runs.ts'

/** T80: a linked branch with files being written but no commit yet is being built, not still an idea. */
export function dirtyIsOpen(read: GitRead, unstarted?: ReadonlySet<string>): BranchReader {
  const fact = branchFacts(read, unstarted)
  return (branch, ...link) => {
    const seen = fact(branch, ...link)
    const dirty = read.worktrees.some(tree => tree.branch === branch && (tree.files?.length ?? 0) > 0)
    return seen.state === 'fresh' && dirty ? { state: 'open' } : seen
  }
}

export { FAR_BEHIND } from './words.ts'

/** A desktop-app worktree name: a made-up tail of hex with a digit in it, `claude/design-b1bfc5`. */
export function isMadeUpName(name: string): boolean {
  const tail = /[-_]([0-9a-f]{4,10})$/i.exec(name)?.[1]
  return tail !== undefined && /\d/.test(tail)
}

/**
 * A branch's title in words: its last part, the made-up tail dropped, dashes
 * as spaces, the first letter raised. `data/live-tracks` reads "Live tracks".
 */
export function titleOf(name: string): string {
  let last = name.split('/').filter(Boolean).at(-1) ?? name
  if (isMadeUpName(last)) last = last.replace(/[-_][0-9a-f]{4,10}$/i, '')
  const words = last.replace(/[-_]+/g, ' ').trim()
  return words === '' ? name : words[0]!.toUpperCase() + words.slice(1)
}

const folderName = (path: string): string => path.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? path

export type Options = {
  setup?: YardSetup
  setupOwner?: SetupOwner
  /** This chat's name for the yardmaster panel. */
  chatName?: string
  /** The Janitor's log as read (janitor-log.md), or undefined when there is none. */
  janitorLog?: string
  /** Tickets to Ride: switched on for this repository, the ticket log merged, and the commits a lane's tag contains. Absent: the Yard has no tickets part (demo fixtures). */
  tickets?: { isOn: boolean; events: readonly TicketEvent[]; tagged?: TaggedTips; ticketHistory?: TicketHistory; landed?: ReadonlyMap<string, string>; unstarted?: ReadonlySet<string> }
  /** Build 4: this chat at work, and the other chats' heartbeats. */
  people?: {
    crew: Crew
    beats: readonly Heartbeat[]
    recordedBeats?: readonly Heartbeat[]
    /** This session's id, so its own heartbeat is not read as another chat. */
    session?: string
    observer?: string
    /** The folder this chat is in. */
    cwd: string
    /** Build 5: every session's decision log, merged. */
    events?: readonly DecisionEvent[]
    sharedLog?: readonly LogEntry[]
    helperTickets?: HelperTickets
    /** Backlog 19: this chat's app id and its parent's, from the app's record, where read. */
    parentSession?: string
    sessions?: readonly AppSession[]
    /** When the app was asked for `sessions`. */
    listedAt?: number
    transcriptTitles?: ReadonlyMap<string, string>
    codex?: readonly CodexRun[]
    previousCodex?: ReadonlyMap<string, Actor>
  }
}

/** A start ask counts for a start card filed this close to it by the same chat. */
const START_ASK_MS = 10 * 60_000

/**
 * T288: the chats start cards launched, by ticket. A launch counts for the ticket the launcher's start ask names
 * and for every ticket the launched chat takes or links; the one id in the card's title only when neither names one.
 */
export function launchedByTicket(log: readonly LogEntry[], decisions: readonly DecisionEvent[], ticketEvents: readonly TicketEvent[]): Map<string, string[]> {
  const out = new Map<string, string[]>()
  const used = new Set<string>()
  for (const row of log) {
    const session = row.launchedSession
    if (session === undefined) continue
    // shortcut: cards naming no ticket after two asks can still swap. Pass the card's tool-use id to the ask to pair them exactly.
    const [ask] = decisions.flatMap(e => e.kind === 'asked' && e.asks === 'start' && e.ticket !== undefined && !used.has(e.id)
      && e.by.session === row.session && Math.abs(e.at - row.at) <= START_ASK_MS ? [e] : [])
      .sort((a, b) => Number(a.ticket !== row.launchedTicket) - Number(b.ticket !== row.launchedTicket)
        || Number(a.title !== row.line) - Number(b.title !== row.line) || Math.abs(a.at - row.at) - Math.abs(b.at - row.at))
    if (ask !== undefined) used.add(ask.id)
    const own = ticketEvents.flatMap(e => (e.kind === 'taken' || e.kind === 'linked') && e.by.session === session ? [e.id] : [])
    const named = ask?.ticket === undefined ? own : [ask.ticket, ...own]
    for (const id of new Set(named.length || row.launchedTicket === undefined ? named : [row.launchedTicket])) {
      const sessions = out.get(id) ?? []
      if (!sessions.includes(session)) out.set(id, [...sessions, session])
    }
  }
  return out
}

// Setup is parsed again on each beat. Keep the same read for ticket history when the lanes match.
const setupReads = new WeakMap<GitRead, Map<string, GitRead>>()

export function withSetup(read: GitRead, setup: YardSetup | undefined): GitRead {
  if (read.hasTrackFile || !setup?.lanes?.length) return read
  const lanes = setupLanes(setup)
  // The key carries the ids: a removed and re-added lane must not get the old read.
  const key = JSON.stringify(lanes)
  let variants = setupReads.get(read)
  if (!variants) setupReads.set(read, (variants = new Map()))
  const cached = variants.get(key)
  if (cached) return cached
  const specs: TrackSpec[] = lanes.map(lane => ({ ...lane, branches: [`${lane.name}/*`], paths: [`${lane.name}/**`] }))
  const branches = read.branches.map(branch => {
    const byName = laneByName(specs, branch.name)
    if (byName !== -1) return { ...branch, lane: byName, laneBy: 'name' as const }
    const byPath = pickLane(branch.files ?? [], specs.map(one => one.paths))
    return { ...branch, lane: byPath?.kind === 'lane' ? byPath.index : undefined, laneBy: byPath?.kind === 'lane' ? 'files' as const : undefined }
  })
  const configured = { ...read, specs, branches, lanes: specs.map(() => ({})) }
  variants.set(key, configured)
  return configured
}

type YardWithReadNotice = Yard & { readNoticeBody?: readonly string[] }

export function firstStartOf(failed: ReadFailed) {
  if (failed.gone) return undefined
  if (failed.outside) return firstStartWords.outside
  if (failed.empty) return firstStartWords.empty
}

export function readNoticeLines(yard: YardWithReadNotice): [string, ...string[]] | undefined {
  if (yard.readNotice !== undefined) return [yard.readNotice, ...(yard.readNoticeBody ?? [])]
}

/** The Yard for a folder git would not read: no lanes, and the reason in words (T253: first-start guidance outside Git). */
export function failedYard(failed: ReadFailed, now: number, name: string, cwd = ''): YardWithReadNotice {
  const notice = firstStartOf(failed)
  const body = notice === undefined ? undefined : failed.outside
    ? [...notice.body, firstStartWords.folder(cwd), firstStartWords.wrongFolder]
    : notice.body
  return { at: now, repo: { name, trunk: 'main', localBehindRemote: 0 },
    readNotice: notice?.head ?? (failed.gone ? readWords.gone : readWords.couldNotRead),
    ...(body === undefined ? {} : { readNoticeBody: body }),
    lanes: [], work: [], actors: [], decisions: [], answers: [], clashes: [], unknowns: [failed.why], janitor: { entries: [] } }
}

function thisChat(now: number, branch?: string, name = 'Claude'): Actor {
  return { id: 'this-chat', kind: 'this-chat', name, status: 'idle', seenAt: now, ...(branch === undefined ? {} : { branch }) }
}

export function buildYard(read: GitRead, now: number, options: Options = {}): Yard & { helperTickets?: HelperTickets } {
  read = withSetup(read, options.setup)
  const here = read.here.status
  const unknowns = [...read.unknowns]
  const treeOf = new Map(read.worktrees.flatMap(tree => (tree.branch === undefined ? [] : [[tree.branch, tree] as const])))
  const byName = new Map(read.branches.map(one => [one.name, one]))

  // Stacks: each branch rides under the nearest branch that contains it, when exactly one does.
  const topsOf = new Map<string, string[]>()
  for (const stack of read.stacks) topsOf.set(stack.base, [...(topsOf.get(stack.base) ?? []), stack.top])
  const above = new Map<string, string>()
  for (const [base, tops] of topsOf) {
    // The nearest top is the one fewest commits ahead of the trunk.
    const nearest = [...tops].filter(top => byName.has(top)).sort((p, q) => (byName.get(p)?.ahead ?? 0) - (byName.get(q)?.ahead ?? 0) || p.localeCompare(q))[0]
    if (nearest !== undefined && byName.has(base)) above.set(base, nearest)
  }
  const below = new Map<string, string>()
  for (const [base, top] of above) if (!below.has(top)) below.set(top, base)
  // Bases with a second branch on them stay where the first claimed them.
  const claimed = new Set<string>()
  const chains: BranchRead[][] = []
  for (const one of read.branches) {
    if (above.has(one.name) && below.get(above.get(one.name) as string) === one.name) continue
    const chain: BranchRead[] = [one]
    let at = one.name
    while (below.has(at)) {
      const base = below.get(at) as string
      if (claimed.has(base)) break
      claimed.add(base)
      chain.unshift(byName.get(base) as BranchRead)
      at = base
    }
    chains.push(chain)
  }

  const branchOf = (one: BranchRead): Branch => {
    const tree = treeOf.get(one.name)
    return {
      name: one.name,
      ...(options.people === undefined ? {} : { sha: one.sha }),
      ...(one.subject === undefined ? {} : { subject: one.subject }),
      ahead: one.ahead,
      behind: one.behind,
      updatedAt: one.at,
      ...(one.mergeBaseAt === undefined ? {} : { mergeBaseAt: one.mergeBaseAt }),
      uncommitted: tree?.files?.length ?? 0,
      ...(tree === undefined ? {} : { worktree: folderName(tree.path) }),
      merge: one.merge,
      ...(one.isReady === true ? { isReady: true } : {}),
      ...(one.isRemoteOnly === true ? { isRemoteOnly: true } : {}),
    }
  }

  const work: Work[] = []
  const unplaced: string[] = []
  for (const chain of chains) {
    const top = chain[chain.length - 1] as BranchRead
    const laneIndex = top.lane ?? chain.find(one => one.lane !== undefined)?.lane
    const spec = laneIndex === undefined ? undefined : read.specs[laneIndex]
    if (spec === undefined) unplaced.push(top.name)
    const branches = chain.map(branchOf)
    const isYours = chain.some(one => one.name === here.branch)
    const uncommitted = branches.reduce((sum, one) => sum + one.uncommitted, 0)
    const stage = chain.every(one => one.isOnUat === true) ? 'uat' : chain.every(one => one.isReady === true) ? 'ready' : 'building'
    const isStale = !isYours && uncommitted === 0 && now - top.at > thresholds.staleDays * thresholds.dayMs && top.behind >= FAR_BEHIND
    work.push({
      id: top.name,
      title: titleOf(top.name),
      ...(spec === undefined ? {} : { lane: spec.id }),
      stage,
      branches,
      ...(isYours ? { driver: 'this-chat' } : {}),
      helpers: [],
      isYours,
      ...(isStale ? { isStale: true } : {}),
    })
  }
  // A branch an open decision names that is no train yet (nothing committed) stands as an idea stop in
  // its lane, titled from the branch. Where the lane cannot be told, the
  // decision keeps its lever and menu row alone.
  for (const idea of ideaBranches(options.people?.events ?? [], read.trunk)) {
    if (work.some(one => one.id === idea.name || one.branches.some(branch => branch.name === idea.name))) continue
    const named = idea.lane === undefined ? -1 : read.specs.findIndex(spec => spec.id === idea.lane)
    const spec = read.specs[named >= 0 ? named : laneByName(read.specs, idea.name)]
    if (spec === undefined) continue
    const isYours = !here.isDetached && here.branch === idea.name
    work.push({ id: idea.name, title: titleOf(idea.name), lane: spec.id, stage: 'idea', branches: [], ...(isYours ? { driver: 'this-chat' } : {}), helpers: [], isYours })
  }
  if (unplaced.length > 0) unknowns.push(`${unplaced.length} ${unplaced.length === 1 ? 'branch belongs' : 'branches belong'} to no lane: ${unplaced.slice(0, 3).join(', ')}${unplaced.length > 3 ? ', …' : ''}`)

  const lanes: Lane[] = read.specs.map((spec, index) => {
    const seen = read.lanes[index] ?? {}
    const mine = work.filter(one => one.lane === spec.id)
    const stale = mine.filter(one => one.isStale === true).length
    const lane: Lane = {
      id: spec.id,
      name: spec.name,
      ...(spec.colour === undefined ? {} : { colour: spec.colour }),
      ...(seen.uat === undefined ? {} : {
        uat: {
          name: seen.uat.name,
          ...(seen.uat.aheadOfLive > 0 && seen.uat.subject !== undefined ? { holds: seen.uat.subject } : seen.live === undefined ? {} : { holds: seen.live.version }),
          aheadOfLive: seen.uat.aheadOfLive,
          checks: seen.uat.checks,
          since: seen.uat.at,
          ...(spec.uatUrl === undefined ? {} : { url: spec.uatUrl }),
        },
      }),
      ...(seen.live === undefined ? {} : { live: { version: seen.live.version, since: seen.live.at, isObserved: false, ...(spec.liveUrl === undefined ? {} : { url: spec.liveUrl }) } }),
      ...(spec.isParked === true ? { isParked: true, parkedBranchCount: mine.length } : {}),
      ...(stale > 0 && spec.isParked !== true ? { staleBranchCount: stale } : {}),
    }
    return lane
  })

  // Clashes between pieces of work, by their ids; one inside a single train is no clash.
  const workOf = new Map<string, string>()
  for (const one of work) for (const branch of one.branches) workOf.set(branch.name, one.id)
  const clashes: Clash[] = []
  const branchClashes: Clash[] = []
  const seenPairs = new Map<string, Clash>()
  for (const clash of read.clashes) {
    const a = workOf.get(clash.a)
    const b = workOf.get(clash.b)
    if (a === undefined || b === undefined || a === b) continue
    branchClashes.push(clash)
    const key = a < b ? `${a}|${b}` : `${b}|${a}`
    const kept = seenPairs.get(key)
    // Two trains are a rebuild after merge only when every pair of their branches is.
    if (kept !== undefined) {
      if (clash.isGenerated !== true) delete kept.isGenerated
      continue
    }
    const one: Clash = { ...clash, a, b }
    seenPairs.set(key, one)
    clashes.push(one)
  }

  const remoteTrunk = read.refs.find(row => row.kind === 'remote' && `refs/remotes/${row.name}` === read.trunkRef)
  const localTrunk = remoteTrunk === undefined ? undefined : read.refs.find(row => row.kind === 'head' && row.name === read.trunk)
  const trunkTree = read.worktrees.find(tree => tree.isTrunk)
  const current = options.people
  const chatBeats = current?.sessions?.length ? [...currentBeats(current.beats, current.sessions, read, now, current.listedAt).values()] : current?.beats ?? []
  const people = peopleOf(read, work, now, options, chatBeats)
  const selfBeat = current === undefined ? undefined : heartbeatOf(people, current.session, current.cwd, now, [], current.parentSession, undefined, current.observer)
  const otherBeats = current?.beats.filter(one => current.session === undefined || one.session !== current.session) ?? []
  const appointment = orchestratorOf(options.tickets?.events ?? [], selfBeat === undefined ? otherBeats : [...otherBeats, selfBeat], now)
  const owner = options.setupOwner
  const fallback = owner === undefined ? undefined : { session: owner.session, name: owner.name ?? people.find(one => one.session === owner.session)?.name, since: owner.at }
  const root = steererOf(appointment, fallback, options.setup?.steer)
  const { decisions: raised, answers, pendingReleases } = current === undefined
    ? { decisions: [], answers: [] }
    : decisionsOf({
        now, session: current.session, observer: current.observer, events: current.events ?? [], crew: current.crew, beats: chatBeats, work, lanes, actors: people, clashes, trunk: read.trunk, orchestrator: root,
        ...(options.tickets?.ticketHistory === undefined ? {} : {
          isTagged: (sha: string, lane: string) => releaseTagsFor(sha, options.tickets?.ticketHistory, options.tickets?.tagged)?.has(lane) === true,
        }),
      })
  const archived = new Set(current?.sessions?.filter(row => row.isArchived).map(row => row.session))
  // T205: an archived chat can't take the answer to an open ask.
  const visible = archived.size === 0 ? raised : raised.filter(one =>
    one.answer !== undefined || one.source === 'git' || one.session === undefined || !archived.has(one.session))
  const decisions = withReviewLinks(visible, read.review)
  const actors = actorsWaiting(people, decisions).map((actor, i) => actor.status === people[i]?.status ? actor : { ...actor, activity: activityOf(undefined, { ...actor, now }) })
  const tickets = options.tickets === undefined
    ? undefined
    : ticketsOf({ now, ...options.tickets, decisionEvents: current?.events, decisions, work, branch: dirtyIsOpen(read, options.tickets?.unstarted) })
  const beats = current === undefined ? [] : [
    ...(current.recordedBeats ?? current.beats).filter(one => current.session === undefined || one.session !== current.session),
    heartbeatOf(actors, current.session, current.cwd, now, [], current.parentSession, undefined, current.observer),
  ]
  if (tickets?.isOn && root !== undefined) tickets.orchestrator = root
  const roster = current === undefined ? undefined : rosterOf(beats, current.sessions ?? [], {
    isOn: tickets?.isOn ?? false, list: tickets?.list ?? [], withoutTicket: tickets?.withoutTicket ?? 0,
    orchestrator: root,
  }, read, appointment.claimants, now, current.transcriptTitles, current.codex, current.previousCodex, current.session === undefined ? current.observer : undefined, current.listedAt)
  const byRosterId = new Map(roster?.actors.map(actor => [actor.id, actor]))
  const session = current?.session
  for (const actor of actors) {
    const key = rosterKey(actor, session, current?.observer)
    let row = byRosterId.get(key)
    if (session === undefined && actor.kind === 'this-chat' && row !== undefined) row.kind = 'this-chat'
    if (row === undefined) {
      row = rosterActor({ ...actor, id:key }, now, root?.session)
      if (roster !== undefined) {
        if (actor.parent === 'this-chat') row = { ...row, parent: heartbeatActorId({ session, observer: current?.observer }) }
        roster.actors.push(row)
        byRosterId.set(key, row)
      }
    }
    const { name, shortName, look, move, moveSince, ticket, unnamed } = row
    Object.assign(actor, { name, shortName, look, move, moveSince, unnamed, ...(ticket === undefined ? {} : { ticket }) })
  }
  const attribution = tickets?.isOn && current !== undefined ? assignHelperTickets(actors, current.sharedLog ?? [], current.session ?? '',
    openHelperTickets(tickets.list), current.helperTickets) : undefined
  if (attribution !== undefined && current !== undefined && roster !== undefined) {
    const assigned = new Map(actors.filter(actor => actor.kind === 'agent').map(actor =>
      [rosterKey(actor, current.session, current.observer), actor.ticket]))
    for (const actor of roster.actors) {
      if (assigned.has(actor.id)) actor.ticket = assigned.get(actor.id)
    }
  }
  for (const helper of roster?.actors.filter(one => one.id.startsWith('codex:')) ?? []) {
    actors.push(helper.parent === `chat:${current?.session}` ? { ...helper, parent: 'this-chat' } : helper)
  }
  if (tickets?.isOn) {
    const workers = ticketWorkers(tickets.list, { actors, work }, attribution?.arrivals ?? new Map())
    const launched = launchedByTicket(current?.sharedLog ?? [], current?.events ?? [], options.tickets?.events ?? [])
    for (const ticket of tickets.list) {
      const sessions = launched.get(ticket.id)
      ticket.workers = { ...workers.get(ticket.id)!, ...(sessions === undefined ? {} : { launched: sessions }) }
    }
    const all = [...new Set((current?.sharedLog ?? []).flatMap(row => row.launchedSession ?? []))]
    if (all.length) tickets.launched = all
  }
  // Slice 2, item 5: a train whose branch a ticket names carries the ticket's name, as its car does.
  const named = new Map((tickets?.list ?? []).filter(t => t.state !== 'dropped' && t.branch !== undefined).map(t => [t.branch as string, ticketName(t)]))
  const trains = named.size === 0 ? work : work.map(one => {
    const name = one.branches.map(b => named.get(b.name)).find(n => n !== undefined)
    return name === undefined ? one : { ...one, title: name }
  })
  const linked = linkFacts(options.tickets?.events ?? [])
  const ticketByBranch = new Map((tickets?.list ?? []).flatMap(t => t.branch && t.state === 'open' ? [[t.branch, t] as const] : []))
  const fact = branchFacts(read, options.tickets?.unstarted)
  const unreleased = (read.unreleased ?? []).flatMap(tip => {
    const ticket = ticketByBranch.get(tip.name), link = ticket && linked.get(ticket.id)
    const lane = ticket?.lane ?? (tip.lane === undefined ? undefined : read.specs[tip.lane]?.id)
    // #4: another lane's tag on the same tip does not release this one.
    const sha = tip.into ?? tip.sha
    const tags = releaseTagsFor(sha, options.tickets?.ticketHistory, options.tickets?.tagged)
    if ((tags !== undefined && (lane === undefined || tags.has(lane))) || !tip.wasOpen && (!link || fact(tip.name, link.sha, link.wasAhead, link.start).state !== 'merged')) return []
    return [{ branch: tip.name, sha, at: tip.at, ...(lane === undefined ? {} : { lane }) }]
  })

  return {
    at: now,
    ...(read.branchCount === undefined ? {} : { branchCount: read.branchCount }),
    ...(unreleased.length ? { unreleased } : {}),
    repo: { name: read.name, trunk: read.trunk, ...(read.trunkSha === '' ? { isUnborn: true as const } : {}), ...(read.fetchedAt === undefined ? {} : { fetchedAt: read.fetchedAt }), localBehindRemote: read.localBehindRemote, hasRemote: read.hasRemote,
      ...(remoteTrunk === undefined ? {} : { measuredAgainst: { ref: remoteTrunk.name, at: remoteTrunk.at } }),
      ...(localTrunk === undefined ? {} : { localTrunk: { at: localTrunk.at, behind: read.localBehindRemote, ahead: read.localAheadOfRemote ?? 0, isCheckedOut: trunkTree !== undefined, uncommitted: trunkTree?.files?.length ?? 0 } }),
    },
    lanes,
    work: trains,
    actors,
    decisions,
    ...(pendingReleases === undefined ? {} : { pendingReleases }),
    answers,
    clashes,
    branchClashes,
    unknowns,
    janitor: janitorOf(options.janitorLog, now),
    ...(tickets === undefined ? {} : { tickets }),
    ...(attribution === undefined || current?.helperTickets === undefined ? {} : { helperTickets: attribution.remembered }),
    ...(roster === undefined ? {} : { roster }),
    ...(options.setup === undefined ? {} : { setup: options.setup }),
  }
}

const clashKey = (clash: Clash): string => [clash.a, clash.b].sort().join('|')

/** The event facts that reached this snapshot. Each fact has a key independent of redraws. */
export function yardEvents(before: Yard | undefined, yard: Yard, decisions: readonly DecisionEvent[], log: readonly LogEntry[], own?: string): YardEvent[] {
  const now = yard.at
  const events: YardEvent[] = []
  const seen = new Set((before?.events ?? []).map(one => one.id))
  const add = (kind: YardEvent['kind'], key: string, at: number, fields: Omit<YardEvent, 'kind' | 'id' | 'at'> = {}) => {
    const id = `${kind}:${key}`
    if (seen.has(id)) return
    seen.add(id)
    events.push({ kind, id, at, ...fields })
  }
  const open = yard.decisions.filter(one => one.answer === undefined && one.settledAt === undefined)
  const oldOpen = before?.decisions.filter(one => one.answer === undefined && one.settledAt === undefined) ?? []
  for (const { asked, press } of foldWaits(decisions).values()) {
    if (press !== undefined) add('press', waitKey(press), press.at, { session: press.session || undefined, decision: press.id, choice: press.choice })
    if (asked.by.session && asked.auto === 'start' && open.some(one => one.id === asked.id)) add('start-card', `${asked.by.session}:${asked.toolUseId ?? waitKey(asked)}`, asked.at, { session: asked.by.session, decision: asked.id, name: asked.title })
  }
  for (const one of open) {
    const rider = yard.actors.find(actor => actor.id === one.askedBy && actor.branch !== undefined && actor.session !== yard.roster?.orchestrator?.session)
    if (rider === undefined || oldOpen.some(was => waitKey(was) === waitKey(one))) continue
    add('question', waitKey(one), one.since, { session: one.session, decision: one.id, move: pick(roleNameOf(rider.name), log.filter(row => row.session === one.session && row.id.startsWith('ask:asked:') && row.at < one.since).length, 4) })
  }
  for (const row of log) {
    if (row.event === 'test-failed' || row.event === 'helper' || row.event === 'start-card' && row.session !== undefined) add(row.event, row.id.replace(`${row.event}:`, ''), row.at, { session: row.session, ticket: row.ticket, name: row.line, ...(row.event === 'helper' ? { move: pick(roleNameOf(yard.actors.find(actor => actor.session === row.session)?.name ?? row.by ?? ''), eventCount(log, row.session ?? '', 'helper', row.at), 3) } : {}) })
  }
  for (const actor of yard.actors) {
    if (actor.session === undefined) continue
    if (actor.medicAt !== undefined) add('medic', `${actor.session}:${actor.medicAt}`, actor.medicAt, { session: actor.session, ticket: actor.ticket })
    const was = before?.actors.find(one => one.session === actor.session)
    if (was !== undefined && was.ticket !== actor.ticket) add('ticket-change', `${actor.session}:${now}`, now, { session: actor.session, ticket: actor.ticket })
    const parent = yard.actors.find(one => one.id === actor.parent)?.session
    if (before !== undefined && was === undefined && parent !== undefined && log.some(row => row.event === 'start-card' && row.session === parent && row.at <= (actor.seenAt ?? now))) {
      add('newcomer', actor.session, now, { session: actor.session, parent, name: actor.name, move: pick(roleNameOf(actor.name), eventCount(log, actor.session, 'newcomer', now), 3) })
    }
  }
  if (before !== undefined) {
    const oldBranches = new Map(before.work.flatMap(one => one.branches.map(branch => [branch.name, branch] as const)))
    // The map's moves use the same siding and queue changes before fitting the cars on screen.
    const { merged, released, tips } = yardLandings(before, yard)
    const rows = merged.size || released.size && before.unreleased?.length ? branchRows(before) : []
    for (const { branch, active } of rows) {
      const sha = merged.get(branch.name)
      if (active && sha !== undefined) add('merge', `${branch.name}:${sha}`, now, { branch: branch.name })
    }
    if (yard.lanes.length === 1) {
      for (const [lane, version] of released)
        add('version', `${lane}:${version}`, observedAt(yard.lanes.find(l => l.id === lane)?.live?.since,before,yard), { lane })
    } else if (released.size) {
      for (const tip of before.unreleased ?? []) {
        if (tips.has(tip.branch)) continue
        const ticket = before.tickets?.list.find(one => one.branch === tip.branch && one.state !== 'dropped')
        const lane = queueLaneFor(before, tip, rows, ticket)
        const version = lane === undefined ? undefined : released.get(lane)
        if (version !== undefined)
          add('release', `${lane}:${version}`, observedAt(yard.lanes.find(l => l.id === lane)?.live?.since,before,yard), { lane })
      }
    }
    const branches = new Map(yard.work.flatMap(one => one.branches.map(branch => [branch.name, branch] as const)))
    const oldTickets = new Map(before.tickets?.list.map(one => [one.id, one]))
    const stamped = new Set<string>()
    for (const ticket of yard.tickets?.list ?? []) {
      const session = ticket.owner?.session
      const name = roleNameOf(ticket.owner?.name ?? '')
      const branch = ticket.branch === undefined ? undefined : branches.get(ticket.branch)
      const oldTicket = oldTickets.get(ticket.id)
      const was = branch === undefined ? undefined : oldBranches.get(branch.name) ?? (oldTicket?.branch === branch.name && oldTicket.tip !== undefined ? { sha: oldTicket.tip, ahead: 0 } : undefined)
      if (oldTicket?.stage !== 'live' && ticket.stage === 'live') add('live', `${ticket.id}:${ticket.tip ?? ticket.stageSince}`, observedAt(ticket.stageSince, before, yard), { session, ticket: ticket.id, branch:ticket.branch, lane:ticket.lane, name: ticket.title, move: pick(name, eventCount(log, session ?? '', 'live', now), 3) })
      if (session === undefined || branch?.sha === undefined || was === undefined || was.sha === branch.sha || was.ahead >= branch.ahead || stamped.has(session)) continue
      const recent = (before.events ?? []).some(one => one.kind === 'commit' && one.session === session && now - one.at < stampEverySeconds * 1000)
      if (recent) continue
      stamped.add(session)
      add('commit', `${branch.name}:${branch.sha}`, observedAt(branch.updatedAt, before, yard), { session, ticket: ticket.id, branch:branch.name, name: branch.name, count:branch.ahead-was.ahead })
    }
    for (const lane of yard.lanes) {
      const live = lane.live
      if (live?.isObserved !== true || live.version === before.lanes.find(one => one.id === lane.id)?.live?.version) continue
      const ticket = yard.tickets?.list.find(one => one.lane === lane.id && one.stage === 'live' && oldTickets.get(one.id)?.stage !== 'live')
      if (ticket !== undefined) continue
      const session = yard.roster?.orchestrator?.session
      add('live', `${lane.id}:${live.version}`, observedAt(live.since, before, yard), { session, lane:lane.id, name: lane.name, move: pick(roleNameOf(yard.roster?.orchestrator?.name ?? ''), eventCount(log, session ?? '', 'live', now), 3) })
    }
    const clashes = new Set(before.clashes.map(clashKey))
    for (const one of yard.clashes) if (!clashes.has(clashKey(one))) {
      const pair = clashKey(one)
      const tips = pair.split('|').map(id => yard.work.find(work => work.id === id)?.branches.at(-1)?.sha ?? '')
      add('clash', hashOf(JSON.stringify([pair, tips, [...one.files].sort()])), now, { name: pair })
    }
    if (oldOpen.length > 0 && open.length === 0) add('all-clear', String(now), now, { session: own })
  }
  return events
}

/**
 * The actors: this chat and its sub-agents from the engine's events, the other
 * chats from their heartbeats. Each train gets its driver (a chat whose folder
 * is the train's worktree) and its helpers (this chat's agents touching it).
 */
function peopleOf(read: GitRead, work: Work[], now: number, options: Options, beats: readonly Heartbeat[]): Actor[] {
  const here = read.here.status
  const branchOfWork = new Map<string, string>()
  for (const one of work) for (const branch of one.branches) branchOfWork.set(branch.name, one.id)
  // An idea stop stands for its branch, so a chat on that branch is placed at it.
  for (const one of work) if (one.stage === 'idea' && one.branches.length === 0 && !branchOfWork.has(one.id)) branchOfWork.set(one.id, one.id)
  const placeOf = (path: string): Place => {
    const tree = treeContaining(read.worktrees, path)
    const id = tree?.branch === undefined ? undefined : branchOfWork.get(tree.branch)
    return { ...(tree === undefined ? {} : { worktree: folderName(tree.path) }), ...(tree?.branch === undefined ? {} : { branch: tree.branch }), ...(id === undefined ? {} : { work: id }) }
  }
  const people = options.people
  if (people === undefined) return [thisChat(now, here.isDetached ? undefined : here.branch, options.chatName)]
  const cwd = people.cwd.replace(/\\/g, '/')
  const ownWork = work.find(one => one.isYours)?.id
  const self = crewActors(people.crew, now, {
    name: options.chatName ?? 'Claude',
    ...(here.isDetached ? {} : { branch: here.branch }),
    ...(placeOf(cwd).worktree === undefined ? {} : { worktree: placeOf(cwd).worktree }),
    // A path the tool names relative to the session's folder is placed from there.
    workOf: path => placeOf(/^([a-zA-Z]:)?[\\/]/.test(path) ? path : `${cwd}/${path}`).work,
    ...(ownWork === undefined ? {} : { ownWork }),
  })
  const chats = chatActors(beats, people.session, now, placeOf)
  const mine = people.session ? parentOf(people.parentSession, people.beats.filter(beat => beat.session !== people.session)) : undefined
  if (mine !== undefined && self[0] !== undefined) self[0].parent = mine
  // A ticket owned by this session finds its chat here: its own actor is `this-chat`, never `chat:<session>`.
  if (self[0]?.kind === 'this-chat' && people.session) self[0].session = people.session
  const byId = new Map(work.map(one => [one.id, one]))
  for (const chat of chats) {
    const place = chat.branch === undefined ? undefined : branchOfWork.get(chat.branch)
    const train = place === undefined ? undefined : byId.get(place)
    if (chat.session !== undefined && train !== undefined && train.driver === undefined) train.driver = chat.id
  }
  for (const agent of self) {
    if (agent.kind !== 'agent' || agent.beside === undefined) continue
    const train = byId.get(agent.beside)
    if (train !== undefined && !train.helpers.includes(agent.id)) train.helpers.push(agent.id)
  }
  // Backlog 19: each title read as "<Role> <Name> Clawd: …"; a sub-agent's from its description.
  return [...self, ...chats].map(actor => {
    const parts = nameParts(actor.description ?? actor.name)
    return parts === undefined ? actor : { ...actor, role: parts.role, ...(parts.nickname === undefined ? {} : { nickname: parts.nickname }) }
  })
}
