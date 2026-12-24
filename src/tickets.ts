// Tickets to Ride, Slice 1: the ticket log, the stage inference, the ticket tool's
// checks, the typed twins, the text list, the band's queue and the orchestrator's
// catch-up line. Pure: no engine, no clock, no files; hooks/live.ts does the I/O.
//
// The log copies the decision log's pattern (src/decisions.ts): one JSONL file per
// session at <.claude>/oh-my-clawd/<repo key>/tickets/<session>.jsonl, one writer
// each, merged by every reader. Unlike it, nothing here expires.

import { TICKET_STAGES, type PausedStage, type SendVia, type Ticket, type TicketBy, type TicketEvent, type TicketStage, type Tickets, type TicketTarget } from '../types/tickets.ts'
import type { Decision, Work, Yard, YardSetup } from '../types/yard.ts'
import { ancestorsOf, followedTrunk, trunksOf, type Cache, type GitRead } from './git/read.ts'
import { linesOf } from './git/parse.ts'
import { tryGit, type Git, type ReadFile } from './git/run.ts'
import type { TaggedTips, TicketHistory } from './git/ticket-history.ts'
import { allowsTicketApproval, askedByActor, canAnswer, chatLabel, CONFIRM_IN_CHAT, foldWaits, goesAhead, isOldQuestion, opensCard, pauseState, shortName, ticketApprovalQuestion, waitsStopAt, type By, type DecisionEvent } from './decisions.ts'
import { BAND_ROWS, clip, age, ageAgo, guidedWords, millisecondsPerSecond, noDrift, thresholds, ticketBand, ticketEmpty, ticketIdOf, ticketList, ticketNameLimit, ticketSaid, ticketSweep, ticketTab, ticketTold, ticketTool, ticketToolV2, ticketTyped, ticketWaits, words } from './words.ts'
import { orchestratorEvent } from './roster.ts'
import { isQuietPress, nextQuietTicket, quietSpell } from './quiet.ts'
import { orderedOpenWaits } from './signals.ts'
import { isModRepo } from './snaps.ts'
import { isDesktopId } from './session-ids.ts'

export { logName as ticketLogName } from './decisions.ts'
export { firstReleaseAt, type TaggedTips } from './git/ticket-history.ts'
export { ticketIdOf } from './words.ts'

export function ticketsOnFrom(content: string | undefined): boolean {
  try { return content !== undefined && JSON.parse(content)?.on === true } catch { return false }
}

/** A press is held this long, with Undo (D3). */
export const HOLD_MS = 4000

const text = (value: unknown, most: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '')
export const ticketBranch = (value: unknown): string => text(value, 120)
const rank = (stage: TicketStage): number => TICKET_STAGES.indexOf(stage)

// ---- The log -------------------------------------------------------------------

const VIAS: readonly SendVia[] = ['send', 'app', 'self', 'none']

/** A stage word, as a chat or a person may spell it. */
export function stageOf(word: unknown): TicketStage | undefined {
  const said = text(word, 20).toLowerCase().replace(/[\s_]+/g, '-')
  const spelled = said === 'mockup' ? 'mock-up' : said
  return (TICKET_STAGES as readonly string[]).includes(spelled) ? (spelled as TicketStage) : undefined
}

function pausedStageOf(value: unknown): PausedStage | undefined {
  const saved = value as Partial<PausedStage> | null | undefined
  const stage = stageOf(saved?.stage)
  return stage !== undefined && typeof saved?.stageSince === 'number' && Number.isFinite(saved.stageSince)
    ? { stage, stageSince: saved.stageSince } : undefined
}

const byOf = (value: unknown): TicketBy | undefined => {
  const one = value as Record<string, unknown> | null
  if (one === null || typeof one !== 'object' || typeof one.session !== 'string') return undefined
  return { session: one.session, ...(text(one.name, 80) === '' ? {} : { name: text(one.name, 80) }) }
}

/** One log line, checked; anything else is skipped, as half a line from a file being rewritten is. */
export function parseTicketEvent(line: string): TicketEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  const one = value as Record<string, unknown> | null
  if (one === null || typeof one !== 'object' || typeof one.id !== 'string' || typeof one.at !== 'number') return undefined
  const by = byOf(one.by)
  if (by === undefined) return undefined
  const base = { id: one.id, at: one.at, by }
  const pausedStage = pausedStageOf(one.pausedStage)
  switch (one.kind) {
    case 'added':
      if (clip(one.title, 120) === '') return undefined
      return { kind: 'added', ...base, title: clip(one.title, 120), ...(text(one.lane, 32) === '' ? {} : { lane: text(one.lane, 32) }), ...(clip(one.why, 400) === '' ? {} : { why: clip(one.why, 400) }), ...(text(one.ref, 24) === '' ? {} : { ref: text(one.ref, 24) }), ...(text(one.release, 24) === '' ? {} : { release: text(one.release, 24) }) }
    case 'taken':
      return { kind: 'taken', ...base, ...(byOf(one.from) === undefined ? {} : { from: byOf(one.from) }) }
    case 'linked':
      return text(one.branch, 120) === '' ? undefined : { kind: 'linked', ...base, branch: text(one.branch, 120), ...(typeof one.sha === 'string' && one.sha !== '' ? { sha: one.sha.slice(0, 64) } : {}), ...(typeof one.wasAhead === 'boolean' ? { wasAhead: one.wasAhead } : {}), ...(one.gitStage === true ? { gitStage: true } : {}) }
    case 'tip':
      return text(one.branch, 120) === '' || typeof one.sha !== 'string' || one.sha === '' ? undefined : { kind: 'tip', ...base, id: '', branch: text(one.branch, 120), sha: one.sha.slice(0, 64), ...(typeof one.into === 'string' && one.into !== '' ? { into: one.into.slice(0, 64) } : {}) }
    case 'moved': {
      const stage = stageOf(one.stage)
      return stage === undefined ? undefined : { kind: 'moved', ...base, stage, ...(text(one.reason, 120) === '' ? {} : { reason: text(one.reason, 120) }) }
    }
    case 'laned':
      return text(one.lane, 32) === '' ? undefined : { kind: 'laned', ...base, lane: text(one.lane, 32) }
    case 'parked':
    case 'dropped':
      return { kind: one.kind, ...base, ...(text(one.reason, 120) === '' ? {} : { reason: text(one.reason, 120) }), ...(pausedStage === undefined ? {} : { pausedStage }) }
    case 'archived': {
      const reason = text(one.reason, ticketSweep.reasonLimit)
      return reason === '' ? undefined : { kind: 'archived', ...base, reason }
    }
    case 'orchestrator':
      return { kind: 'orchestrator', ...base, id: '', ...(byOf(one.target) === undefined ? {} : { target: byOf(one.target) }), ...(typeof one.name === 'string' ? { name: one.name } : {}) }
    case 'briefed':
      return { kind: 'briefed', ...base, id: '' }
    case 'answered': {
      const stage = stageOf(one.stage)
      return { kind: 'answered', ...base, decision: text(one.decision, 32), choice: text(one.choice, 40), is: text(one.is, 12), ...(stage === undefined ? {} : { stage }), ...(pausedStage === undefined ? {} : { pausedStage }), ...(one.keepsState === true ? { keepsState: true } : {}) }
    }
    case 'delivery-claimed':
      return { kind: 'delivery-claimed', ...base, decision: text(one.decision, 32) }
    case 'sent': {
      const saved = one.to as Record<string, unknown> | null | undefined
      const to = byOf(isDesktopId(saved?.appId) && !isDesktopId(saved.session) ? { ...saved, session: saved.appId } : saved)
      if (to === undefined || !VIAS.includes(one.via as SendVia)) return undefined
      return { kind: 'sent', ...base, decision: text(one.decision, 32), choice: text(one.choice, 40), to, via: one.via as SendVia, isDelivered: one.isDelivered === true, ...(text(one.why, 100) === '' ? {} : { why: text(one.why, 100) }) }
    }
    default:
      return undefined
  }
}

/** Every session's file merged, oldest first. The same moment orders by writer, not by folder listing (T494); one writer keeps its line order. */
export function mergeTicketLogs(files: readonly string[]): TicketEvent[] {
  const events = files.flatMap(file => file.split('\n').flatMap(line => (line.trim() === '' ? [] : [parseTicketEvent(line)].filter(one => one !== undefined))))
  return events.map((one, at) => ({ one, at })).sort((a, b) => a.one.at - b.one.at ||
    (a.one.by.session === b.one.by.session ? a.at - b.at : a.one.by.session < b.one.by.session ? -1 : 1)).map(row => row.one)
}

/** The next free id, from a fresh read: T1, then one past the highest. */
export function nextTicketId(events: readonly TicketEvent[]): string {
  let most = 0
  for (const one of events) if (one.kind === 'added') most = Math.max(most, Number(/^T(\d+)$/.exec(one.id)?.[1] ?? 0))
  return `T${most + 1}`
}

// ---- Git, as the stage inference needs it --------------------------------------

/** What git says of a ticket's branch. `fresh`: linked with no commits ahead of the trunk, and none since. `gone`: a linked sha with no ref now. */
export type BranchFact = { state: 'open' | 'fresh' | 'merged' | 'gone' | 'unknown'; isOnUat?: boolean; at?: number; sha?: string; /** Open, with no file that differs from the trunk. */ isEmpty?: true }
/** `start`, where the log knows whose work the linked tip held: this ticket's own, or an earlier ticket's (git-5). */
export type BranchReader = (branch: string, linkedSha?: string, wasAhead?: boolean, start?: LinkFact['start']) => BranchFact

/** Branch facts from one git read: open branches are in `read.branches`; a ref with no commits ahead is merged. */
export function branchFacts(read: GitRead, unstarted?: ReadonlySet<string>): BranchReader {
  return (branch, linkedSha, wasAhead, start) => {
    const open = read.branches.find(one => one.name === branch)
    if (open !== undefined && open.ahead > 0) return { state: 'open', ...(open.isOnUat === true ? { isOnUat: true } : {}), at: open.at, sha: open.sha, ...(open.files?.length === 0 ? { isEmpty: true } : {}) }
    const row = open ?? read.refs.find(one => (one.kind === 'head' && one.name === branch) || (one.kind === 'remote' && one.name.replace(/^[^/]+\//, '') === branch))
    if (row === undefined) return { state: linkedSha === undefined ? 'unknown' : 'gone', ...(linkedSha === undefined ? {} : { sha: linkedSha }) }
    // Linked with nothing ahead and no commits since: not started. One that had commits ahead and has none now is merged
    // (T4's fault). A line from before `wasAhead` was recorded reads as merged: backfilled links named work already done.
    const seenMerged = start === 'own' || start === undefined && read.unreleased?.some(tip => tip.name === branch && tip.sha === row.sha && tip.wasOpen)
    if (linkedSha !== undefined && wasAhead === false && !seenMerged && (row.sha === linkedSha || unstarted?.has(startKey(branch, linkedSha, row.sha, start)))) return { state: 'fresh', sha: row.sha }
    // git-2: a squash or rebase merge is released by the trunk commit that holds it, never by the branch's own tip.
    return { state: 'merged', at: row.at, sha: read.landed?.get(row.sha) ?? row.sha }
  }
}

const startKey = (branch: string, linkedSha: string, tip: string, start: LinkFact['start']): string => `${branch}:${linkedSha}:${tip}:${start}`

/**
 * git-3: the linked branches that were only brought up to date with the trunk since, for `branchFacts`. Any sign of work of
 * their own (a tip seen, a merge that names the branch, another commit on its remote) keeps them merged.
 */
export async function unstartedLinks(readFile: ReadFile, cache: Cache, read: GitRead, links: readonly LinkFact[], history?: TicketHistory): Promise<ReadonlySet<string>> {
  const heads = new Map(read.refs.flatMap(row => row.kind === 'head' ? [[row.name, row.sha] as const] : []))
  const fact = branchFacts(read)
  const doubts = links.flatMap(link => {
    const { branch, sha: from, wasAhead, start } = link, tip = heads.get(branch)
    return branch === read.trunk || from === undefined || tip === undefined || tip === from || wasAhead !== false || link.tip !== undefined || read.landed?.has(tip) ||
      fact(branch, from, wasAhead, start).state !== 'merged' ||
      history?.merges?.get(branch)?.some(one => one.at + millisecondsPerSecond > link.from) ? [] : [{ branch, from, tip, start, isTaken: start === 'taken' }]
  })
  const followed = await followedTrunk(readFile, cache, read, doubts)
  return new Set(doubts.flatMap(({ branch, from, tip, start }, i) => {
    const stood = followed[i]
    return !stood || read.refs.some(row => row.kind === 'remote' && row.name.replace(/^[^/]+\//, '') === branch && row.sha !== from && !stood.includes(row.sha))
      ? [] : [startKey(branch, from, tip, start)]
  }))
}

// ---- The branch tips the log keeps (T555) --------------------------------------

type TipEvent = Extract<TicketEvent, { kind: 'tip' }>
type LinkEvent = Extract<TicketEvent, { kind: 'linked' }>
type Tip = { sha: string; at: number }
export type LinkFact = {
  branch: string; at: number; sha?: string; wasAhead?: boolean
  /** The first link of this ticket to this branch, where it was linked to it again. */
  from: number
  /** The newest tip seen with work of its own since then. */
  tip?: Tip
  /** git-5: the last such tip before each newer ticket took the branch for another job. */
  done: Tip[]
  /** When a newer ticket was linked with nothing unmerged on the branch. */
  until?: number
  start?: 'own' | 'taken'
}

/** The trunk commit of each squash or rebase merge in the log, by the branch tip it merged. */
export const loggedLandings = (events: readonly TicketEvent[]): Map<string, string> =>
  new Map(events.flatMap(one => one.kind === 'tip' && one.into !== undefined ? [[one.sha, one.into] as const] : []))

/** Each ticket's newest link, with what the log knows of the work on its branch. `events` are in the log's order. */
export function linkFacts(events: readonly TicketEvent[]): Map<string, LinkFact> {
  const branches = new Map<string, { links: LinkEvent[]; tips: TipEvent[] }>()
  const newest = new Map<string, { link: LinkEvent; from: number; ahead: Tip[] }>()
  const of = (branch: string) => branches.get(branch) ?? branches.set(branch, { links: [], tips: [] }).get(branch)!
  for (const one of events) {
    if (one.kind === 'tip') {
      const { links, tips } = of(one.branch)
      // A merge line may come much later than the work, after another ticket took the branch. It stands for the tip only where nothing else does.
      if (one.into === undefined || !tips.some(tip => tip.sha === one.sha) && !links.some(link => link.sha === one.sha && link.wasAhead !== false)) tips.push(one)
    }
    if (one.kind !== 'linked') continue
    of(one.branch).links.push(one)
    const was = newest.get(one.id)
    const isSame = was?.link.branch === one.branch
    // A line from before `wasAhead` was recorded named work already done.
    const ahead = one.sha !== undefined && one.wasAhead !== false ? [{ sha: one.sha, at: one.at }] : []
    newest.set(one.id, { link: one, from: isSame ? was.from : one.at, ahead: isSame ? [...was.ahead, ...ahead] : ahead })
  }
  return new Map([...newest].map(([id, { link, from, ahead }]) => {
    const { links, tips } = branches.get(link.branch)!
    const own = [...ahead, ...tips.filter(tip => tip.at >= from)].sort((a, b) => a.at - b.at)
    const place = links.indexOf(link)
    const done: Tip[] = []
    let until: number | undefined
    for (const later of links.slice(place + 1)) {
      if (later.id === id) continue
      if (later.wasAhead === false) until ??= later.at
      const last = own.findLast(tip => tip.at < later.at)
      // Linked to the same unmerged work: the two tickets share the branch.
      if (last !== undefined && !(later.wasAhead !== false && later.sha === last.sha)) done.push(last)
    }
    const isOwn = own.some(tip => tip.sha === link.sha)
    const isTaken = links.slice(0, place).some(one => one.id !== id && (one.sha !== link.sha || one.wasAhead !== false)) ||
      links.slice(0, place).some(one => one.id !== id) && tips.some(tip => tip.sha === link.sha && tip.at <= link.at)
    const start = isOwn ? 'own' as const : isTaken ? 'taken' as const : undefined
    const tip = own.at(-1)
    return [id, { branch: link.branch, at: link.at, sha: link.sha, wasAhead: link.wasAhead, from, done,
      ...(tip === undefined ? {} : { tip }), ...(until === undefined ? {} : { until }), ...(start === undefined ? {} : { start }) }]
  }))
}

/** The trunk commit that holds a tip's work: the tip itself, or its squash or rebase merge. Only a commit still on the trunk counts. */
export function landingsOf({ events, landed, ticketHistory }: Pick<TicketInputs, 'events' | 'landed' | 'ticketHistory'>): (tip: string) => string | undefined {
  const logged = loggedLandings(events), trunk = ticketHistory?.trunk
  return tip => trunk === undefined ? undefined : trunk.has(tip) ? tip : [landed?.get(tip), logged.get(tip)].find(into => into !== undefined && trunk.has(into))
}

/** Git's word on a ticket's branch, and the log's where the branch is gone or now carries another job. */
export function workFact(link: LinkFact, branch: BranchReader | undefined, landedAt: (tip: string) => string | undefined, ticketHistory?: TicketHistory): BranchFact | undefined {
  const git = branch?.(link.branch, link.sha, link.wasAhead, link.start)
  if (git === undefined) return undefined
  const merged = (tip: Tip | undefined): BranchFact | undefined => {
    const sha = tip === undefined ? undefined : landedAt(tip.sha)
    return sha === undefined ? undefined : { state: 'merged', at: tip!.at, sha }
  }
  const merges = ticketHistory?.merges?.get(link.branch) ?? []
  // Git dates commits to the second.
  const second = (at: number) => Math.floor(at / millisecondsPerSecond) * millisecondsPerSecond
  for (const tip of link.done) {
    const done = merged(tip)
    if (done !== undefined) return done
  }
  const mergedBefore = link.until === undefined ? undefined : merges.find(one => one.at >= second(link.from) && one.at < link.until!)
  if (mergedBefore !== undefined) return { state: 'merged', ...mergedBefore }
  // After a squash merge the branch may take the trunk in again: commits ahead, and nothing new in them.
  if (git.state === 'open' && git.isEmpty) return merged(link.tip) ?? git
  if (git.state !== 'gone') return git
  // No branch left to ask. Without proof that its work landed, a branch deleted unmerged keeps the old rules.
  const mergedLast = merges.find(one => one.at >= second(link.tip?.at ?? link.from))
  return merged(link.tip) ?? (mergedLast === undefined ? git : { state: 'merged', ...mergedLast })
}

/** The tip lines the log still lacks: linked branches with work of their own, and squash or rebase merges found. `at` is when git was read. */
export function tipEvents(events: readonly TicketEvent[], read: GitRead, landed: ReadonlyMap<string, string>, by: TicketBy, at: number): TipEvent[] {
  const archived = new Set(events.flatMap(one => one.kind === 'archived' ? [one.id] : []))
  const linked = new Set<string>()
  const last = new Map<string, string>()
  const branchOf = new Map(landed.size === 0 ? [] : read.refs.flatMap(row => row.kind === 'tag' ? [] : [[row.sha, row.kind === 'head' ? row.name : row.name.replace(/^[^/]+\//, '')] as const]))
  for (const one of events) {
    if (one.kind !== 'linked' && one.kind !== 'tip') continue
    if (one.kind === 'linked' && !archived.has(one.id)) linked.add(one.branch)
    if (one.sha === undefined || one.kind === 'linked' && one.wasAhead !== true) continue
    if (one.kind === 'linked' || one.into === undefined) last.set(one.branch, one.sha)
    branchOf.set(one.sha, one.branch)
  }
  const logged = loggedLandings(events)
  return [
    ...read.branches.flatMap((one): TipEvent[] => one.ahead > 0 && one.files?.length !== 0 && linked.has(one.name) && last.get(one.name) !== one.sha
      ? [{ kind: 'tip', id: '', at, by, branch: one.name, sha: one.sha }] : []),
    ...[...landed].flatMap(([sha, into]): TipEvent[] => {
      const branch = branchOf.get(sha)
      return branch === undefined || logged.get(sha) === into ? [] : [{ kind: 'tip', id: '', at, by, branch, sha, into }]
    }),
  ]
}

// ---- Folding the log into tickets ----------------------------------------------

export type TicketInputs = {
  now: number
  isOn: boolean
  events: readonly TicketEvent[]
  decisionEvents?: readonly DecisionEvent[]
  /** Every decision now, open or not (the ones that carry a ticket id, and git's, are read). */
  decisions: readonly Decision[]
  work: readonly Work[]
  branch?: BranchReader
  tagged?: TaggedTips
  /** Squash and rebase merges this chat found, by branch tip; the log holds the others. */
  landed?: ReadonlyMap<string, string>
  ticketHistory?: TicketHistory
}

type Fact = { at: number; stage: TicketStage }
type GitStage = { stage: TicketStage; at?: number; sha?: string; unsure?: string }
type Pause = { at: number; stage?: PausedStage }

export function releaseTagsFor(sha: string, history?: TicketHistory, older?: TaggedTips): ReadonlyMap<string, number | undefined> | undefined {
  if (history?.reverted?.has(sha)) return undefined
  return history?.covered.has(sha) ? history.tagged.get(sha) : older?.get(sha)
}

function laneRelease(tags: ReturnType<typeof releaseTagsFor>, lane: string | undefined): { at?: number } | undefined {
  if (!tags?.size) return undefined
  if (lane !== undefined) return tags.has(lane) ? { at: tags.get(lane) } : undefined
  let first: number | undefined
  for (const at of tags.values()) if (at !== undefined && (first === undefined || at < first)) first = at
  return { at: first }
}

function applyGitStage(ticket: Ticket, input: TicketInputs, landedAt: (tip: string) => string | undefined, link?: LinkFact, pause?: Pause, releases = true): void {
  if (pause?.stage !== undefined) {
    Object.assign(ticket, pause.stage)
    return
  }
  const git = link === undefined ? undefined : workFact(link, input.branch, landedAt, input.ticketHistory)
  if (pause !== undefined && link && link.at > pause.at) return
  let seen: GitStage | undefined
  const usableTip = git?.sha !== undefined && !input.ticketHistory?.reverted?.has(git.sha)
  if (git?.state === 'gone' && link?.wasAhead === false) delete ticket.tip
  else if (usableTip && git !== undefined && git.state !== 'fresh') {
    const tag = releases ? laneRelease(releaseTagsFor(git.sha!, input.ticketHistory, input.tagged), ticket.lane) : undefined
    // Older pauses have no snapshot. A dated release can establish the stage
    // at the pause even when a deleted branch no longer supplies its own date.
    if (tag && (pause === undefined || (tag.at !== undefined && tag.at <= pause.at))) {
      seen = { stage: 'live', at: tag.at ?? git.at, sha: git.sha }
    }
  }
  if (seen === undefined && git !== undefined && (git.sha === undefined || usableTip) &&
      (pause === undefined || (git.at !== undefined && git.at <= pause.at))) {
    if (git.state === 'open') seen = { stage: git.isOnUat === true ? 'review' : 'building', at: git.at, sha: git.sha }
    // T83: a branch linked before work began leaves no usable tip when it disappears.
    else if (git.state === 'merged' || (git.state === 'gone' && link?.wasAhead !== false)) {
      seen = { stage: 'review', at: git.at, sha: git.sha, unsure: git.state === 'gone' ? ticketList.branchGone : undefined }
    }
  }
  if (git?.state !== 'open' && pause === undefined) {
    let named: GitStage | undefined
    for (const commit of input.ticketHistory?.commits.get(ticket.id) ?? []) {
      const release = releases ? laneRelease(input.ticketHistory?.tagged.get(commit.sha), ticket.lane) : undefined
      const stage = release ? 'live' : commit.releaseOnly ? undefined : commit.onTrunk ? 'review' : commit.onBranch && ticket.branch === undefined ? 'building' : undefined
      if (stage === undefined) continue
      const at = release?.at ?? commit.at
      if (named === undefined || rank(stage) > rank(named.stage) || stage === 'live' && named.stage === 'live' && at < (named.at ?? Infinity)) {
        named = { stage, at, sha: commit.sha }
      }
    }
    if (named !== undefined && (seen === undefined || rank(named.stage) > rank(seen.stage) || named.stage === seen.stage && seen.unsure !== undefined)) {
      // Keep the linked tip for older tag lookups, even when a naming commit proves a later stage.
      if (seen?.sha !== undefined) named.sha = seen.sha
      seen = named
    }
  }
  if (seen?.sha !== undefined) ticket.tip = seen.sha
  if (seen !== undefined && rank(seen.stage) > rank(ticket.stage)) {
    ticket.stage = seen.stage
    ticket.stageSince = seen.at ?? ticket.stageSince
    if (seen.unsure !== undefined) {
      ticket.isUnsure = true
      ticket.unsureWhy = seen.unsure
    }
  } else if (git?.state === 'open' && seen?.stage !== 'live' && pause === undefined && rank(ticket.stage) >= rank('review')) {
    ticket.isUnsure = true
    ticket.unsureWhy = ticketList.branchOpen(ticket.stage)
  }
}

/** Use the logged stage so a Git-derived Live ticket keeps its own evidence in the window. */
export function ticketHistorySince(events: readonly TicketEvent[], decisionEvents?: readonly DecisionEvent[]): number | undefined {
  const { list } = ticketsOf({ now: 0, isOn: true, events, decisionEvents, decisions: [], work: [] })
  let oldest = Infinity
  for (const ticket of list) {
    if (ticket.stage !== 'live' && ticket.state !== 'dropped' && Number.isFinite(ticket.addedAt)) oldest = Math.min(oldest, ticket.addedAt)
  }
  return Number.isFinite(oldest) ? oldest - thresholds.dayMs : undefined
}

type TicketAnswer = Extract<TicketEvent, { kind: 'answered' }>
type RecordedAnswer = TicketAnswer & { ask?: Pick<Decision, 'asks' | 'title'>; mockUpAt?: number }
const answerKey = (one: TicketAnswer) => JSON.stringify([one.id, one.decision, one.at, one.by.session])

/** Include the accepted answer of each wait version at its original time. Older clients may already have copied it to the ticket log. */
function ticketTimeline(input: TicketInputs): readonly (TicketEvent | RecordedAnswer)[] {
  if (!input.decisionEvents?.length) return input.events
  const recorded = new Set(input.events.flatMap(one => one.kind === 'answered' ? [answerKey(one)] : []))
  const answers = new Map<DecisionEvent, { fact: RecordedAnswer; order: number }>()
  foldWaits(input.decisionEvents, ({ asked, answered }) => {
    const ticket = answered?.ticket ?? asked.ticket
    if (!answered || !ticket || asked.isProduction || asked.options[0] === CONFIRM_IN_CHAT) return
    const fact: RecordedAnswer = { kind: 'answered', id: ticket, decision: asked.id, choice: answered.choice, is: answered.is, by: answered.by, at: answered.at }
    if (asked.asks === 'mock-up') fact.mockUpAt = asked.at
    if (answered.ticketFact === undefined) fact.ask = asked
    else {
      if (answered.ticketFact.approves) fact.stage = 'approved' // as recorded: the rule judges new answers only
      fact.pausedStage = pausedStageOf(answered.ticketFact.pausedStage)
      if (answered.ticketFact.keepsState === true) fact.keepsState = true
    }
    if (!recorded.has(answerKey(fact))) answers.set(answered, { fact, order: answered.ticketFact?.preceding ?? Infinity })
  })
  if (!answers.size) return input.events
  // A press sees the ticket records already written in the very same millisecond.
  const counts = new Map<string, number>()
  const timeline = input.events.map(fact => {
    const key = `${fact.id}@${fact.at}`
    const order = counts.get(key) ?? 0
    counts.set(key, order + 1)
    return { fact, order: order + 0.5 }
  })
  for (const event of input.decisionEvents) {
    const answer = answers.get(event)
    if (answer) timeline.push(answer)
  }
  return timeline.sort((a, b) => a.fact.at - b.fact.at || a.fact.id.localeCompare(b.fact.id) || a.order - b.order).map(row => row.fact)
}

/** The tickets now: the log's facts, the decisions that carry an id, and git's word on the branch. */
export function ticketsOf(input: TicketInputs): Tickets {
  if (!input.isOn) return { isOn: false, list: [], withoutTicket: 0 }
  const byId = new Map<string, Ticket>()
  const archivedIds = new Set<string>()
  const facts = new Map<string, Fact[]>()
  const mockUps = new Map<string, number>()
  const sentLast = new Map<string, TicketEvent & { kind: 'sent' }>()
  const links = linkFacts(input.events)
  const landedAt = landingsOf(input)
  const pauses = new Map<string, Pause>()
  let orchestrator: Tickets['orchestrator']
  for (const one of ticketTimeline(input)) {
    if (one.kind === 'orchestrator') {
      const target = one.target ?? one.by
      if (orchestrator === undefined || one.at >= orchestrator.since) orchestrator = { ...target, since: one.at, ...(one.name === undefined ? {} : { roleName: one.name }) }
      continue
    }
    if (one.kind === 'briefed') continue
    if (one.kind === 'added') {
      const was = byId.get(one.id)
      if (was !== undefined) {
        // Two chats took one number at once: the first stands, the second is a fault shown, not hidden.
        const fault = ticketSaid.collision(one.id, one.by.name ?? one.by.session)
        if (!was.faults.includes(fault)) was.faults.push(fault)
        continue
      }
      byId.set(one.id, {
        id: one.id, title: one.title, ...(one.lane === undefined ? {} : { lane: one.lane }), ...(one.why === undefined ? {} : { why: one.why }),
        ...(one.ref === undefined ? {} : { ref: one.ref }), ...(one.release === undefined ? {} : { release: one.release }),
        addedAt: one.at, addedBy: one.by, stage: 'idea', stageSince: one.at, state: 'open', faults: [],
      })
      facts.set(one.id, [{ at: one.at, stage: 'idea' }])
      continue
    }
    const ticket = byId.get(one.id)
    if (ticket === undefined || archivedIds.has(one.id)) continue
    if (one.kind === 'archived') {
      archivedIds.add(one.id)
      continue
    }
    const mine = facts.get(one.id) as Fact[]
    if (one.kind === 'taken') ticket.owner = { ...one.by, since: one.at }
    else if (one.kind === 'laned') ticket.lane = one.lane
    else if (one.kind === 'linked') {
      ticket.branch = one.branch
      if (one.sha !== undefined) ticket.tip = one.sha
      else delete ticket.tip
      // Older links carried a stage implicitly. New links use the ahead fact from git.
      if (one.gitStage !== true) mine.push({ at: one.at, stage: 'building' })
    } else if (one.kind === 'moved') {
      ticket.state = 'open'
      pauses.delete(one.id)
      mine.push({ at: one.at, stage: one.stage })
    } else if (one.kind === 'parked' || one.kind === 'dropped') {
      ticket.state = one.kind
      if (one.pausedStage !== undefined || !pauses.has(one.id)) pauses.set(one.id, { at: one.at, stage: one.pausedStage })
    } else if (one.kind === 'answered') {
      if ('mockUpAt' in one && one.mockUpAt !== undefined) {
        mockUps.set(one.id, Math.max(mockUps.get(one.id) ?? -Infinity, one.mockUpAt))
      }
      // Older records lack this flag and retain their original effect on the board.
      if (one.keepsState) continue
      ticket.state = pauseState(one.is) ?? 'open'
      if (ticket.state === 'open') pauses.delete(one.id)
      else if (one.pausedStage !== undefined || !pauses.has(one.id)) pauses.set(one.id, { at: one.at, stage: one.pausedStage })
      const stage = 'ask' in one && one.ask !== undefined ? approvalStage(mine.at(-1)!.stage, one.decision, one.choice, one.ask.asks, one.ask.title) : one.stage
      if (stage !== undefined && ticket.state === 'open') mine.push({ at: one.at, stage })
    } else if (one.kind === 'sent') sentLast.set(`${one.id}|${one.decision}`, one)
  }

  const workOfBranch = new Map<string, string>()
  for (const one of input.work) for (const branch of one.branches) workOfBranch.set(branch.name, one.id)
  const open = input.decisions.filter(one => one.answer === undefined && one.settledAt === undefined)

  const list = [...byId.values()].filter(one => !archivedIds.has(one.id))
  for (const ticket of list) {
    const mine = [...(facts.get(ticket.id) as Fact[])]
    // The answer does not erase the stage already established by the mock-up ask.
    const mockUpAt = mockUps.get(ticket.id)
    if (mockUpAt !== undefined) mine.unshift({ at: mockUpAt, stage: 'mock-up' })
    const work = ticket.branch === undefined ? undefined : workOfBranch.get(ticket.branch)
    const waiting = open.filter(one => decisionForTicket(one, ticket.id, work))
    for (const one of waiting) if (one.ticket === ticket.id && one.asks === 'mock-up') mine.push({ at: one.since, stage: 'mock-up' })
    // The newest fact wins; a step back is allowed and shown (no order check).
    mine.sort((a, b) => a.at - b.at)
    const newest = mine.at(-1)!
    ticket.stage = newest.stage
    ticket.stageSince = newest.at

    applyGitStage(ticket, input, landedAt, links.get(ticket.id), pauses.get(ticket.id))
    if (ticket.stage === 'live') {
      // Reconstruct the same Review fact on a cold reading, including a named trunk commit.
      const prior = mine.findLast(fact => fact.stage !== 'live')
      if (prior) {
        const untagged = { ...ticket, stage:prior.stage, stageSince:prior.at }
        applyGitStage(untagged, input, landedAt, links.get(ticket.id), pauses.get(ticket.id), false)
        if (untagged.stage === 'review') ticket.reviewSince = untagged.stageSince
      }
    }

    if (ticket.state === 'open') {
      const first = waiting.sort((a, b) => a.since - b.since)[0]
      if (first !== undefined) {
        ticket.waitsOn = {
          decision: first.id, title: first.title, since: first.since, asks: first.asks, options: first.options ?? [],
          ...(first.askedBy === undefined ? {} : { askedBy: first.askedBy }), ...(first.askedByName === undefined ? {} : { askedByName: first.askedByName }),
        }
      }
    }
    // An answer already given to a decision that is unsettled until git catches up: calm progress, never sent twice.
    const answeredOne = input.decisions.find(one => one.answer !== undefined && one.settledAt === undefined && one.answer.is !== 'later' && one.answer.is !== 'no' && one.answer.is !== 'deny' &&
      (one.asks !== 'merge' && one.asks !== 'release' || waitsInChat(one)) && decisionForTicket(one, ticket.id, work))
    if (answeredOne?.answer !== undefined && ticket.state === 'open') ticket.given = { decision: answeredOne.id, choice: answeredOne.choice ?? answeredOne.answer.is }
    const held = [...sentLast.values()].filter(one => one.id === ticket.id && !one.isDelivered)
    const last = held.sort((a, b) => b.at - a.at)[0]
    if (last !== undefined) ticket.held = { decision: last.decision, choice: last.choice, at: last.at, toName: last.to.name }
  }

  list.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
  const named = new Set(list.filter(one => one.state !== 'dropped' && one.branch !== undefined).map(one => one.branch as string))
  // In flight: commits the trunk lacks, one of them within the stale threshold. Commits but none lately is only "stale"; no commits (just edits) is not counted.
  const untracked = input.work.filter(one => !one.branches.some(branch => named.has(branch.name)) && one.branches.some(branch => branch.ahead > 0))
  const isLive = (one: Work) => one.isStale !== true && one.branches.some(branch => branch.ahead > 0 && (branch.updatedAt === undefined || input.now - branch.updatedAt <= thresholds.staleDays * thresholds.dayMs))
  const withoutTicket = untracked.filter(isLive).length
  const stale = untracked.length - withoutTicket
  return { isOn: input.isOn, list, ...(archivedIds.size === 0 ? {} : { archivedIds: [...archivedIds] }), ...(orchestrator?.session ? { orchestrator } : {}), withoutTicket, ...(stale === 0 ? {} : { stale }) }
}

// ---- The ticket tool -----------------------------------------------------------

export const TICKET_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['add', 'take', 'link', 'move', 'lane', 'park', 'drop', 'orchestrate', 'waits', 'archive', 'sweep'], description: ticketTool.action },
    name: { type: 'string', description: guidedWords.name },
    guide: { type: 'string', enum: [guidedWords.guide.options[1]], description: guidedWords.skipHint },
    project: { type: 'string', description: ticketTool.project },
    lanes: { type: 'array', items: { type: 'string' }, description: ticketTool.lanes },
    id: { type: 'string', description: ticketTool.id },
    title: { type: 'string', description: ticketTool.title },
    lane: { type: 'string', description: ticketTool.lane },
    why: { type: 'string', description: ticketTool.why },
    ref: { type: 'string', description: ticketTool.ref },
    release: { type: 'string', description: ticketTool.release },
    branch: { type: 'string', description: ticketTool.branch },
    stage: { type: 'string', enum: [...TICKET_STAGES], description: ticketToolV2.stage },
    reason: { type: 'string', description: ticketTool.reason },
  },
  required: ['action'],
}

export type ToolContext = {
  now: number
  by: TicketBy
  /** Every session's log merged, read just now. */
  events: readonly TicketEvent[]
  tickets: Tickets
  lanes: readonly { id: string; name: string }[]
  /** Whether a track file or Set-up supplies the lane configuration. */
  lanesConfigured?: boolean
  /** Branches that exist here, with their tips. */
  branches: ReadonlyMap<string, string | undefined>
  /** Branches with commits the trunk lacks, now: a link records whether its branch was one. */
  ahead?: ReadonlySet<string>
  /** Chats seen alive now (this one included). */
  live: ReadonlySet<string>
  /** Every decision as last read, for `waits` and the archive guard. */
  decisions?: readonly Decision[]
  /** Ticket activity recorded in the decision log. */
  decisionEvents?: readonly DecisionEvent[]
  /** Missing linked branches whose work reached the trunk. */
  merged?: ReadonlySet<string>
  /** T180: local branches that hold nothing new, from the git read. */
  spent?: readonly string[]
}

/** One open ask: an open wait (`openWaits`), the same list the band counts, git's own merge and release asks included. */
export type OpenAsk = { ticket?: string; decision: string; title: string; by: string; since: number }

/** The open asks, oldest first; with a ticket id, only that ticket's. */
export function openAsks(decisions: readonly Decision[], ticket?: string): OpenAsk[] {
  return openWaits(decisions)
    .filter(one => ticket === undefined || one.ticket === ticket)
    .map(one => ({ ...(one.ticket === undefined ? {} : { ticket: one.ticket }), decision: one.id, title: one.title, by: one.askedByName ?? one.askedBy ?? '', since: one.since }))
    .sort((a, b) => a.since - b.since)
}

/**
 * T34: a start card's click gives its chat no turn, so nothing would close it. When a different chat takes or
 * links ticket `id`, the open `start` ask on that ticket is closed as "started" (rule 4: every start card names its ticket).
 */
export function startAsksClosed(decisions: readonly Decision[], id: string, by: By, now: number): DecisionEvent[] {
  return openWaits(decisions)
    .filter(one => one.asks === 'start' && one.ticket === id && one.askedBy !== 'this-chat' && one.askedBy !== `chat:${by.session}`)
    .map((one): DecisionEvent => ({ kind: 'closed', id: one.id, at: now, by, reason: 'started', ...(one.version === undefined ? {} : { version: one.version }) }))
}

export type ToolDone = { said: string; events: TicketEvent[] }

type SweepContext = Pick<ToolContext, 'now' | 'tickets' | 'lanes' | 'events' | 'decisions' | 'decisionEvents' | 'branches' | 'merged'>
export type SweepCandidate = Pick<Ticket, 'id' | 'title' | 'lane' | 'addedAt'> & {
  kind: keyof typeof ticketSweep.kinds
  reason: string
}

/** The names the ticket tool can link, including remote-only branches. */
export function ticketBranches(refs: GitRead['refs']): Map<string, string> {
  const branches = new Map<string, string>()
  for (const row of refs) if (row.kind === 'head') branches.set(row.name, row.sha)
  for (const row of refs) {
    if (row.kind !== 'remote' || row.name.endsWith('/HEAD') || row.symref !== undefined) continue
    const name = row.name.replace(/^[^/]+\//, '')
    if (!branches.has(name)) branches.set(name, row.sha)
  }
  return branches
}

function missingBranch(ticket: Ticket, branches: ToolContext['branches']): string | undefined {
  return ticket.stage !== 'live' && ticket.state !== 'dropped' && ticket.branch !== undefined && !branches.has(ticket.branch)
    ? ticket.branch : undefined
}

/** A missing ref alone cannot say whether the branch was merged. Check ancestry and naming commits. */
export async function mergedSweepTickets(git: Git, cwd: string, cache: Cache, read: GitRead,
  ctx: Pick<SweepContext, 'tickets' | 'branches' | 'events'>, ticketHistory: TicketHistory | undefined): Promise<ReadonlySet<string>> {
  const missing = ctx.tickets.list.filter(ticket => missingBranch(ticket, ctx.branches) !== undefined)
  if (missing.length === 0 || !read.trunkSha) return new Set()
  const links = linkFacts(ctx.events)
  const landings = new Map([...loggedLandings(ctx.events), ...cache.landed])
  const tips: { id: string; sha: string }[] = []
  for (const ticket of missing) {
    const link = links.get(ticket.id)
    for (const tip of new Set([link?.wasAhead === false ? undefined : link?.sha, link?.tip?.sha])) {
      if (tip !== undefined && /^[0-9a-f]{40,64}$/.test(tip)) tips.push({ id: ticket.id, sha: landings.get(tip) ?? tip })
    }
  }
  const trunks = trunksOf(read)
  const merged = new Set<string>()
  for (const trunk of trunks) {
    const reachable = await ancestorsOf({ git }, cwd, cache, tips.filter(tip => !merged.has(tip.id)).map(tip => tip.sha), trunk)
    for (const { id, sha } of tips) if (reachable.get(sha) === true) merged.add(id)
  }
  const candidates = missing.filter(ticket => !merged.has(ticket.id))
  if (candidates.length === 0) return merged

  // A squash, rebase or cherry-pick can land the work under a different SHA.
  // A link made before any work started only records the trunk's base.
  const history = await tryGit({ git }, ['log', '--merges', '--format=%ct%x09%s', ...trunks, '--'], cwd)
  const mergedBranches = new Map<string, number>()
  if (history.exitCode === 0) for (const line of linesOf(history.stdout)) {
    const [seconds, subject = ''] = line.split('\t', 2)
    const at = Number(seconds) * millisecondsPerSecond
    for (const branch of ticketSweep.branchesInMerge(subject)) {
      mergedBranches.set(branch, Math.max(at, mergedBranches.get(branch) ?? -Infinity))
    }
  }
  for (const { id, branch, addedAt } of candidates) {
    const linkedAt = links.get(id)?.at ?? addedAt
    const since = Math.floor(linkedAt / millisecondsPerSecond) * millisecondsPerSecond
    const mergedAt = mergedBranches.get(branch ?? '')
    const named = ticketHistory?.commits.get(id)?.some(commit => commit.onTrunk && !commit.releaseOnly && commit.at >= since)
    if (named || (mergedAt !== undefined && mergedAt >= since)) merged.add(id)
  }
  return merged
}

function ticketWait(ticket: Ticket, open: readonly Decision[]): string | undefined {
  return ticket.waitsOn?.decision ?? open.find(one => one.ticket === ticket.id)?.id
}

/** A shared release keeps the most recent Review car, with the cell's numeric ID tie-break. */
export function keptLiveTickets(list: readonly Ticket[], lanes: readonly { id:string }[]): Set<Ticket> {
  const known = new Set(lanes.map(one => one.id))
  const laneOf = (one: Ticket) => one.lane !== undefined && known.has(one.lane) ? one.lane : undefined
  const latest = new Map<string | undefined, Ticket>()
  for (const one of list) {
    if (one.stage !== 'live' || one.state === 'dropped') continue
    const lane = laneOf(one)
    const previous = latest.get(lane)
    if (!previous || compareLive(one,previous) < 0) latest.set(lane, one)
  }
  return new Set(latest.values())
}

function compareLive(a:Ticket, b:Ticket): number {
  return b.stageSince - a.stageSince ||
    Number(b.reviewSince !== undefined) - Number(a.reviewSince !== undefined) ||
    Number(a.state !== 'open') - Number(b.state !== 'open') ||
    (b.reviewSince ?? b.addedAt) - (a.reviewSince ?? a.addedAt) ||
    Number(a.id.slice(1)) - Number(b.id.slice(1))
}

export function sweepTickets(ctx: SweepContext): SweepCandidate[] {
  const { tickets: { list }, lanes } = ctx
  const latest = keptLiveTickets(list, lanes)
  const activity = new Map<string, number>()
  const note = (id: string, at: number) => activity.set(id, Math.max(at, activity.get(id) ?? -Infinity))
  for (const event of ctx.events) note(event.id, event.at)
  if (ctx.decisionEvents?.length) foldWaits(ctx.decisionEvents, ({ asked, answered, closed, press }) => {
    if (asked.ticket !== undefined) note(asked.ticket, Math.max(asked.at, answered?.at ?? -Infinity, closed?.at ?? -Infinity, press?.at ?? -Infinity))
  })
  const cutoff = ctx.now - ticketSweep.staleIdeaDays * thresholds.dayMs
  const open = openWaits(ctx.decisions ?? [])
  return list.flatMap((one): SweepCandidate[] => {
    if (ticketWait(one, open) !== undefined) return []
    const { id, title, lane, addedAt } = one
    const row = { id, title, ...(lane === undefined ? {} : { lane }), addedAt }
    if (one.state === 'dropped') return [{ ...row, kind: 'dropped', reason: ticketSweep.droppedReason }]
    if (one.stage === 'live' && !latest.has(one)) return [{ ...row, kind: 'older-live', reason: ticketSweep.olderLiveReason }]
    const branch = missingBranch(one, ctx.branches)
    if (branch !== undefined && !ctx.merged?.has(id)) return [{ ...row, kind: 'gone-branch', reason: ticketSweep.goneBranchReason(branch) }]
    if (one.stage === 'idea' && (activity.get(id) ?? addedAt) <= cutoff) return [{ ...row, kind: 'stale-idea', reason: ticketSweep.staleIdeaReason }]
    return []
  })
}

function boardDecisions(decisions: readonly Decision[], tickets: Tickets | undefined): readonly Decision[] {
  const archived = tickets?.archivedIds
  return archived === undefined ? decisions : decisions.filter(one => one.ticket === undefined || !archived.includes(one.ticket))
}

export function ticketToolAction(input: unknown): string {
  return text((input as { action?: unknown } | null | undefined)?.action, 16).toLowerCase()
}

export function orchestrate(by: TicketBy, now: number, role?: YardSetup['role']) {
  return orchestratorEvent(by, role ? { ...by, name: role } : by, now)
}

/** The ticket tool's description; this repository's own release routine is told only in this repository (by its plugin.json). */
export const ticketToolDescription = (pluginJson: string | undefined): string =>
  `${ticketToolV2.description} ${ticketSweep.description(isModRepo(pluginJson))}`

/** The ticket tool's call: checked, then the lines it adds. A refusal adds none and says why in plain words. */
export function ticketAction(input: unknown, ctx: ToolContext): ToolDone {
  const raw = (input ?? {}) as Record<string, unknown>
  const action = ticketToolAction(input)
  const refuse = (said: string): ToolDone => ({ said, events: [] })
  const { now, by } = ctx
  if (action === '') return refuse(ticketSaid.needsAction)
  if (action === 'waits') {
    const id = raw.id === undefined || raw.id === '' ? undefined : ticketIdOf(raw.id)
    if (id !== undefined && !ctx.tickets.list.some(one => one.id === id)) return refuse(ticketSaid.noSuchTicket(id, ctx.tickets.list.map(one => one.id)))
    const rows = openAsks(boardDecisions(ctx.decisions ?? [], ctx.tickets), id)
    if (rows.length === 0) return { said: id === undefined ? ticketWaits.none : ticketWaits.noneFor(id), events: [] }
    return { said: [ticketWaits.head(rows.length, id), ...rows.map(row => ticketWaits.row({ ...row, age: ageAgo(ctx.now - row.since) }))].join('\n'), events: [] }
  }
  if (action === 'sweep') {
    const rows = sweepTickets(ctx), spent = ctx.spent ?? []
    const lines = [...(rows.length === 0 ? [] : [ticketSweep.head(rows.length), ...rows.map(ticketSweep.row)]),
      ...(spent.length === 0 ? [] : [ticketSweep.spentHead(spent.length), ...spent.map(ticketSweep.spentRow)])]
    return { said: lines.length === 0 ? ticketSweep.none : lines.join('\n'), events: [] }
  }
  if (action === 'orchestrate') return { said: ticketSaid.orchestrating, events: [orchestrate(by, now)] }
  if (action === 'lane' && (ctx.lanesConfigured === false || ctx.lanes.length === 0)) return refuse(ticketSaid.noLanes)
  const laneWord = text(raw.lane, 32)
  const lane = laneWord === '' ? undefined : ctx.lanes.find(one => one.id === laneWord || one.name.toLowerCase() === laneWord.toLowerCase() || one.id === laneWord.toLowerCase())
  if (laneWord !== '' && lane === undefined) return refuse(ticketSaid.unknownLane(laneWord, ctx.lanes.map(one => one.id)))
  // T77 (guardrail 8): where the repository has lanes, every ticket sits in the one that fits its work.
  if (action === 'add') {
    const title = clip(raw.title, Infinity)
    if (title === '') return refuse(ticketSaid.needsTitle)
    if (Array.from(title).length > ticketNameLimit) return refuse(ticketSaid.longTitle)
    if (lane === undefined && ctx.lanes.length > 0) return refuse(ticketSaid.needsLane(ctx.lanes.map(one => one.id)))
    const id = nextTicketId(ctx.events)
    return {
      said: ticketSaid.added(id, title, lane?.id),
      events: [{
        kind: 'added', id, at: now, by, title, ...(lane === undefined ? {} : { lane: lane.id }), ...(clip(raw.why, 400) === '' ? {} : { why: clip(raw.why, 400) }),
        ...(text(raw.ref, 24) === '' ? {} : { ref: text(raw.ref, 24) }), ...(text(raw.release, 24) === '' ? {} : { release: text(raw.release, 24) }),
      }],
    }
  }
  if (action === 'lane' && lane === undefined) return refuse(ticketSaid.needsLane(ctx.lanes.map(one => one.id)))
  if (!['take', 'link', 'move', 'lane', 'park', 'drop', 'archive'].includes(action)) return refuse(ticketSaid.needsAction)
  const id = ticketIdOf(raw.id)
  if (id === undefined) return refuse(ticketSaid.needsId(action))
  const ticket = ctx.tickets.list.find(one => one.id === id)
  if (ticket === undefined) {
    return refuse(ctx.tickets.archivedIds?.includes(id) ? ticketSweep.alreadyArchived(id) : ticketSaid.noSuchTicket(id, ctx.tickets.list.map(one => one.id)))
  }
  // `take` is the hand-over itself (0.9.5): any chat may take a ticket, even from a live owner, and the log records it (`taken` by the new chat).
  const isOrchestrator = ctx.tickets.orchestrator?.session === by.session
  const ownerRefusal = action !== 'take' && ticket.owner !== undefined && ticket.owner.session !== by.session && !isOrchestrator && ctx.live.has(ticket.owner.session)
    ? refuse(ticketSaid.ownedBy(id, ticket.owner.name ?? 'another chat')) : undefined
  if (action === 'archive') {
    if (ticket.state === 'open') {
      const wait = ticketWait(ticket, openWaits(ctx.decisions ?? []))
      if (wait !== undefined) return refuse(ticketSweep.waiting(id, wait))
      if (ticket.stage !== 'live' && ownerRefusal) return ownerRefusal
    }
    const reason = text(raw.reason, ticketSweep.reasonLimit)
    if (reason === '') return refuse(ticketSweep.needsReason(id))
    return { said: ticketSweep.archived(id), events: [{ kind: 'archived', id, at: now, by, reason }] }
  }
  if (ownerRefusal) return ownerRefusal
  const take: TicketEvent[] = ticket.owner?.session === by.session ? [] : [{ kind: 'taken', id, at: now, by, ...(ticket.owner === undefined ? {} : { from: { session: ticket.owner.session, name: ticket.owner.name } }) }]
  const reason = text(raw.reason, 120)
  if (action === 'take') return { said: ticketSaid.taken(id), events: take.length === 0 ? [{ kind: 'taken', id, at: now, by }] : take }
  if (action === 'link') {
    const branch = ticketBranch(raw.branch)
    if (branch === '') return refuse(ticketSaid.needsBranch)
    if (!ctx.branches.has(branch)) return refuse(ticketSaid.noSuchBranch(branch))
    const sha = ctx.branches.get(branch)
    return { said: ticketSaid.linked(id, branch), events: [...take, { kind: 'linked', id, at: now, by, branch, ...(sha === undefined ? {} : { sha }), ...(ctx.ahead === undefined ? {} : { wasAhead: ctx.ahead.has(branch), gitStage: true as const }) }] }
  }
  if (action === 'lane' && lane !== undefined) return { said: ticketSaid.laned(id, lane.id), events: [{ kind: 'laned', id, at: now, by, lane: lane.id }] }
  if (action === 'move') {
    const stage = stageOf(raw.stage)
    if (stage === undefined) return refuse(ticketSaid.unknownStage(text(raw.stage, 20)))
    if (rank(stage) >= rank('building')) return refuse(noDrift.gitStages)
    return { said: ticketSaid.moved(id, stage), events: [{ kind: 'moved', id, at: now, by, stage, ...(reason === '' ? {} : { reason }) }] }
  }
  if (ticket.state === 'dropped' && action === 'park') return refuse(ticketSaid.gone(id, 'dropped'))
  const pausedStage = { stage: ticket.stage, stageSince: ticket.stageSince }
  return action === 'park'
    ? { said: ticketSaid.parked(id), events: [{ kind: 'parked', id, at: now, by, pausedStage, ...(reason === '' ? {} : { reason }) }] }
    : { said: ticketSaid.dropped(id), events: [{ kind: 'dropped', id, at: now, by, pausedStage, ...(reason === '' ? {} : { reason }) }] }
}

// ---- Typed twins ---------------------------------------------------------------

export type Command =
  | { kind: 'list'; switch?: 'on' | 'off' }
  | { kind: 'answer'; verb: 'go' | 'later' | 'no'; id: string; arg?: string }
  | { kind: 'usage' }

/** What `/clawd <args>` means for tickets, or undefined where it is none of this module's business (plain `/clawd`, `snap`). */
export function commandOf(args: string): Command | undefined {
  const words = args.trim().split(/\s+/).filter(one => one !== '')
  const verb = words[0]?.toLowerCase()
  if (verb === 'tickets' || verb === 'ticket') {
    const flag = words[1]?.toLowerCase()
    return flag === 'on' || flag === 'off' ? { kind: 'list', switch: flag } : { kind: 'list' }
  }
  if (verb === 'go' || verb === 'later' || verb === 'no') {
    const id = ticketIdOf(words[1])
    return id === undefined ? { kind: 'usage' } : { kind: 'answer', verb, id, ...(words.length > 2 ? { arg: words.slice(2).join(' ') } : {}) }
  }
  return undefined
}

/** The offered answer a typed word stands for: the whole label, its first word or letter (`A` for "A · Signal box"); null when that first word starts more than one (T494). */
export function optionFor(options: readonly string[], said: string): string | null | undefined {
  const word = said.trim().toLowerCase()
  if (word === '') return undefined
  const exact = options.find(one => one.toLowerCase() === word)
  if (exact !== undefined) return exact
  const starts = options.filter(one => one.toLowerCase().split(/[\s·:.,\-–—]+/)[0] === word)
  return starts.length > 1 ? null : starts[0]
}

export type Plan =
  | { kind: 'refuse'; said: string }
  | { kind: 'decision'; decision: string; choice: string }
  | { kind: 'idea' }
  | { kind: 'park' }
  | { kind: 'drop' }

/** What a typed go, later or no does to a ticket. */
export function planAnswer(verb: 'go' | 'later' | 'no', ticket: Ticket, arg?: string): Plan {
  const waits = ticket.waitsOn
  if (waits === undefined) {
    if (verb === 'go' && ticket.given !== undefined) return { kind: 'refuse', said: ticketTyped.alreadyAnswered(ticket.id, ticket.given.choice) }
    if (verb === 'later') return { kind: 'park' }
    if (verb === 'no') return { kind: 'drop' }
    return ticket.stage === 'idea' ? { kind: 'idea' } : { kind: 'refuse', said: ticketTyped.nothingOpen(ticket.id, 'go on') }
  }
  const options = waits.options
  const which: Plan = { kind: 'refuse', said: ticketTyped.whichAnswer(ticket.id, options) }
  if (verb === 'later' || verb === 'no') {
    const word = verb === 'later' ? 'Later' : 'No'
    const found = optionFor(options, word)
    if (found === null) return which
    // A question with no listed answers takes the typed word as it is.
    if (found === undefined && options.length > 0) return { kind: 'refuse', said: ticketTyped.noSuchAnswer(ticket.id, word, options) }
    return { kind: 'decision', decision: waits.decision, choice: found ?? word }
  }
  if (arg !== undefined && arg.trim() !== '') {
    const found = optionFor(options, arg)
    if (found === null) return which
    return found === undefined ? { kind: 'refuse', said: ticketTyped.noSuchAnswer(ticket.id, arg.trim(), options) } : { kind: 'decision', decision: waits.decision, choice: found }
  }
  const go = optionFor(options, 'Go')
  if (typeof go === 'string') return { kind: 'decision', decision: waits.decision, choice: go }
  // A tie on Go leaves at least two forward options, so it asks which.
  const forward = options.filter(one => !/^(later|no)\b/i.test(one))
  return forward.length === 1 ? { kind: 'decision', decision: waits.decision, choice: forward[0] as string } : which
}

/** The facts an answer to a ticket's decision writes into the ticket log. */
function approvalStage(current: TicketStage, decision: string, choice: string, asks: string, title?: string): TicketStage | undefined {
  // A typed Go on an idea has no question and requests the advance directly.
  const isApproval = allowsTicketApproval(choice, asks, title, decision)
  return isApproval && rank(current) < rank('approved') ? 'approved' : undefined
}

export function answeredFact(ticket: Ticket, decision: string, choice: string, is: string, asks: string, now: number, by: TicketBy, title?: string): TicketAnswer {
  const stage = approvalStage(ticket.stage, decision, choice, asks, title)
  const fact: TicketAnswer = { kind: 'answered', id: ticket.id, at: now, by, decision, choice, is }
  if (stage !== undefined) fact.stage = stage
  if (pauseState(is)) {
    if (ticketApprovalQuestion(asks, title, decision)) fact.pausedStage = { stage: ticket.stage, stageSince: ticket.stageSince }
    else fact.keepsState = true
  }
  return fact
}

/** What a chat is told of a pressed or typed answer to one of its ticket's decisions. */
export function ticketAnswerText(ticket: Ticket, decision: Pick<Decision, 'id' | 'title' | 'asks'>, choice: string, is: string): string {
  const pause = pauseState(is)
  if (pause && ticketApprovalQuestion(decision.asks, decision.title, decision.id)) {
    const text = ticketTold[pause](ticket.id, ticket.title)
    return decision.id ? noDrift.waitAttribution(decision.id, text) : text
  }
  if (!pause && (decision.asks === 'merge' || decision.asks === 'release')) return ticketTold.confirmFirst(decision.id, decision.title, choice, ticket.id)
  return ticketTold.answered(ticket.id, decision.id, decision.title, choice)
}

// ---- Who is told, in order -----------------------------------------------------

export type Told = { isDelivered: boolean; via: SendVia; to?: TicketTarget; why?: string }
type Sent = Extract<TicketEvent, { kind: 'sent' }>

/** The asking chat, then the owner, then the orchestrator: each once, nobody empty. */
export function candidatesOf(asker: TicketTarget | undefined, ticket: Ticket | undefined, orchestrator: Tickets['orchestrator']): TicketTarget[] {
  const seen = new Set<string>()
  const out: TicketTarget[] = []
  for (const one of [asker, ticket?.owner === undefined ? undefined : { session: ticket.owner.session, name: ticket.owner.name }, orchestrator === undefined ? undefined : { session: orchestrator.session, name: orchestrator.name }]) {
    if (one === undefined || one.session === '' || seen.has(one.session)) continue
    seen.add(one.session)
    out.push(one)
  }
  return out
}

export function heldCandidates(press: Sent, ticket: Ticket | undefined, orchestrator: Tickets['orchestrator']): TicketTarget[] {
  if (press.why !== noDrift.unconfirmedDelivery) return candidatesOf(undefined, ticket, orchestrator)
  // Older unclear receipts lack a target. A safe destination cannot be recovered from the log.
  return press.to.session === '' ? [] : [press.to]
}

/** A negative retry leaves an earlier unclear attempt unresolved. */
export function sentEvent(id: string, decision: string, choice: string, told: Told, by: TicketBy, now: number, prior?: Sent): Sent {
  if (prior?.why === noDrift.unconfirmedDelivery && !told.isDelivered) return { ...prior, at: now, by }
  return { kind: 'sent', id, at: now, by, decision, choice, to: told.to ?? { session: '' }, via: told.via, isDelivered: told.isDelivered, ...(told.why === undefined ? {} : { why: told.why }) }
}

// ---- The text list -------------------------------------------------------------

/** The orchestrator's short name for the empty board; undefined when there is none. */
export const orchestratorName = (tickets: Tickets): string | undefined =>
  tickets.orchestrator === undefined ? undefined : tickets.orchestrator.name === undefined ? 'the orchestrator chat' : shortName(tickets.orchestrator.name)

/** `/clawd tickets`: id, stage, owner, what it waits on, the age in the stage, and the branches with no ticket. */
export function listText(tickets: Tickets | undefined, now: number, strays: readonly string[] = []): string {
  if (tickets === undefined || !tickets.isOn) return ticketList.off
  const shown = tickets.list.filter(one => one.state !== 'dropped' && !(one.stage === 'live' && one.state === 'open'))
  const live = tickets.list.filter(one => one.stage === 'live' && one.state === 'open').length
  const waiting = shown.filter(one => one.waitsOn !== undefined).length
  const order = [...shown].sort((a, b) =>
    Number(b.waitsOn !== undefined) - Number(a.waitsOn !== undefined) || Number(a.state === 'parked') - Number(b.state === 'parked') || rank(b.stage) - rank(a.stage) || Number(a.id.slice(1)) - Number(b.id.slice(1)))
  const lines = [ticketList.head(shown.filter(one => one.state === 'open').length, waiting)]
  if (tickets.list.length === 0) lines.push(ticketEmpty(orchestratorName(tickets)))
  for (const one of order) {
    lines.push(ticketList.row({
      id: one.id, stage: one.stage, title: one.title, age: age(Math.max(0, now - one.stageSince), 'short'),
      ...(one.state === 'open' ? {} : { state: one.state }),
      ...(one.owner === undefined ? {} : { owner: shortName(chatLabel(one.owner.name, one.owner.session)) }),
      ...(one.waitsOn === undefined ? {} : { waits: one.waitsOn.title }),
      ...(one.isUnsure === true ? { unsure: one.unsureWhy ?? 'the facts disagree' } : {}),
    }))
    for (const fault of one.faults) lines.push(`  ! ${fault}`)
  }
  lines.push(...strayLines(strays))
  if (live > 0) lines.push(ticketList.live(live))
  lines.push(ticketList.without(tickets.withoutTicket, tickets.stale))
  if (tickets.orchestrator === undefined && tickets.list.length > 0) lines.push(ticketList.noOrchestrator)
  return lines.join('\n')
}

// ---- The band: the queue of what waits on the person ---------------------------

/** The most decisions the band lists at once (the "queue of 3"); the rest are a count. */
export { BAND_ROWS }

/** One waiting decision as the band lists it: the question, what each answer sets off, and the answers as buttons. Band D, step 2: `askedBy` and `askedByName` are the asker (an actor id), `isBlocking` is true when its question holds a stopped chat, `since` is when it was asked. */
export type BandRow = { decision: string; setup?: true; ticket?: string; title: string; question: string; /** T566: the same words without what a tight row gives up first, longest first; the last is the ticket and its title. */ shorter?: string[]; options: string[]; inChat?: true; askedBy?: string; askedByName?: string; isBlocking?: true; /** Git raises it (a merge or a release): no chat filed it. */ isGit?: true; since: number; /** T462: the ask's https link (the mock-up). */ link?: string; /** T477: the ask's kind, which names its link. */ asks?: string; /** T566: it may be answered already: muted, its age in front, "Clear" in place of "Open it". */ old?: true }

export type Band =
  | { kind: 'off' }
  | { kind: 'calm'; line: string; quiet?: { action?: Decision } }
  | { kind: 'busy'; head: string; rows: BandRow[]; more?: string; /** How many wait in all, the rows and the "+k more". */ waiting: number; ownAsk?: string }

/**
 * The one definition of an open wait, for the band and for `waits` alike: a decision nobody has answered (pressed or typed) and that is not settled.
 * An answered decision is never a wait, even while a git merge decision stays unsettled until the merge lands (20 November).
 */
export const openWaits = (decisions: readonly Decision[]): Decision[] => decisions.filter(one => one.answer === undefined && one.settledAt === undefined)

/** A git decision may name a piece of work as a fallback when it names no ticket. */
export const decisionForTicket = (one: Decision, ticket: string, work: string | undefined): boolean =>
  one.ticket !== undefined ? one.ticket === ticket : one.source === 'git' && work !== undefined && one.on.work === work

/** An open wait a press in the band can answer. */
const isPressable = (one: Decision): boolean => (canAnswer(one) || opensCard(one)) && one.options !== undefined && one.options.length > 0

/** The decisions the person can answer now, longest-waiting first, those holding a stopped chat before the rest. */
export function queueOf(yard: Yard): Decision[] {
  return openWaits(boardDecisions(yard.decisions, yard.tickets)).filter(isPressable).sort((a, b) => Number(b.isBlocking) - Number(a.isBlocking) || a.since - b.since || a.id.localeCompare(b.id))
}

/** The quiet order is offered by the band and only enters the shared log when pressed. */
export function bandPressDecision(yard: Yard, id: string): Decision | undefined {
  if (!isQuietPress(id)) return yard.decisions.find(one => one.id === id)
  const action = bandQueue(yard).length === 0 ? quietSpell(yard)?.action : undefined
  return action?.id === id ? action : undefined
}

/** B5: a stale button cannot answer a closed question or a quiet spell that has ended. */
export const isClosedAsk = (yard: Yard, id: string): boolean => isQuietPress(id)
  ? bandPressDecision(yard, id) === undefined : openWaits(yard.decisions).every(one => one.id !== id)

/** A merge or a release the person has pressed Go on: it is not run from here and it waits only on git (the merge, the deploy). Calm progress, never a wait. */
export const waitsInChat = (one: Decision): boolean =>
  (one.asks === 'merge' || one.asks === 'release') && one.answer !== undefined && one.answer.is !== 'later' && one.answer.is !== 'no' && one.settledAt === undefined && goesAhead(one)

/**
 * An open wait the band cannot give buttons: a permission prompt or the engine's own question, from any chat (a scheduled run too), answered where it was asked.
 * Every open wait counts in the band: the queue once dropped these because it only held what a press can answer.
 */
export const waitsUnpressable = (one: Decision): boolean => !isPressable(one) && openWaits([one]).length === 1

/** A band row with no buttons: its answer is given in the chat that asked. */
export const hasNoButtons = waitsUnpressable

/** T358: the band's order is the one queue the panes show (a stopped asker's wait leads, then the oldest), what a press can answer before the waits with no buttons. */
export const bandQueue = (yard: Yard): Decision[] =>
  orderedOpenWaits(boardDecisions(yard.decisions, yard.tickets), yard.actors).filter(one => yard.tickets?.isOn || one.ticket === undefined)
    .sort((a, b) => Number(waitsUnpressable(a)) - Number(waitsUnpressable(b)))

export function ticketAttention(yard: Yard) {
  const open = orderedOpenWaits(yard.decisions, yard.actors)
  const branchWork = new Map(yard.work.flatMap(work => work.branches.map(branch => [branch.name, work.id] as const)))
  const workOf = (t: Ticket) => t.branch === undefined ? undefined : branchWork.get(t.branch)
  const waitOf = (t: Ticket) => {
    const work = workOf(t)
    // The stored link can identify an older decision without a ticket field.
    const wait = t.state === 'open' ? open.find(d => decisionForTicket(d, t.id, work) ||
      d.ticket === undefined && d.id === t.waitsOn?.decision) : undefined
    return { wait, stopAt: waitsStopAt([wait], yard.actors) }
  }
  return { workOf, waitOf }
}

/** Open questions that have no row of their own on this Tickets surface. */
export function strayQuestions(yard: Yard, rowWait?: (ticket: Ticket) => string | undefined): string[] {
  const queue = bandQueue(yard)
  if (!queue.length) return []
  if (!rowWait) {
    const { waitOf } = ticketAttention(yard)
    rowWait = t => waitOf(t).wait?.id
  }
  const rows = yard.tickets?.list.filter(t => t.state === 'open' && t.stage !== 'live') ?? []
  const carried = new Set(rows.map(rowWait))
  return queue.filter(one => !carried.has(one.id)).map(one => one.title)
}

/** The command prints the wait stored on each ticket. The pane selects its wait from the current actors. */
export function yardListText(yard: Yard | undefined, now: number): string {
  return listText(yard?.tickets, now, yard && strayQuestions(yard, t => t.waitsOn?.decision))
}

export function strayLines(titles: readonly string[]): string[] {
  return titles.length ? [ticketTab.listHead(noDrift.stray['no-ticket'], titles.length), ...titles.map(title => `  ${title}`)] : []
}

/** The first questions of the queue make the band, in its order, and this chat always keeps one row (B16). */
export function bandQuestions(yard: Yard, queue = bandQueue(yard), limit = BAND_ROWS) {
  const me = yard.actors.find(a => a.kind === 'this-chat')
  const own = me && queue.find(d => askedByActor(d, me))
  const shown = queue.slice(0, limit)
  if (own && !shown.includes(own)) shown[limit - 1] = own
  return { shown, ownAsk: own?.id }
}

export function goProgress(yard: Yard, deliveredFirst = false): string {
  const given = boardDecisions(yard.decisions, yard.tickets).filter(one => (yard.tickets?.isOn || one.ticket === undefined) && waitsInChat(one))
  const queued = given.filter(one => one.delivery === 'queued').length
  const delivered = given.filter(one => one.delivery === 'delivered').length
  const recorded = given.length - queued - delivered
  const queuedWords = queued && ticketBand.goQueued(queued)
  const sentWords = delivered && ticketBand.goSent(delivered)
  const first = deliveredFirst ? [sentWords, queuedWords] : [queuedWords, sentWords]
  return [...first, recorded && ticketBand.goRecorded(recorded)].filter(Boolean).join(words.separator)
}

/** T566: only a question that may be answered already shows its age. */
function rowWords(yard: Yard, one: Decision): Pick<BandRow, 'question' | 'shorter' | 'old'> {
  if (one.asks === 'start') return { question: ticketBand.startQuestion(one.title, one.askedByName) }
  const alone = ticketBand.question(one.ticket, one.title, undefined)
  if (waitsUnpressable(one)) return { question: ticketBand.waitQuestion(one.ticket, one.title, one.askedByName), shorter: [alone] }
  const fresh = ticketBand.question(one.ticket, one.title, one.askedByName)
  if (!isOldQuestion(yard, one)) return { question: fresh, shorter: [alone] }
  const ago = ticketBand.oldAge(Math.max(0, yard.at - one.since))
  // The age goes before the chat's name, and comes back where the name's room holds it.
  return { question: ticketBand.question(one.ticket, one.title, one.askedByName, ago),
    shorter: [fresh, ticketBand.question(one.ticket, one.title, undefined, ago), alone], old: true }
}

/** One quiet line, or a count, the questions that fit, and the count of any left over. */
export function bandOf(yard: Yard, limit = BAND_ROWS, progress: 'append' | 'first' | 'hidden' = 'append', hasPressFeedback = false): Band {
  const tickets = yard.tickets?.isOn ? yard.tickets : undefined
  const open = tickets?.list.filter(one => one.state === 'open') ?? []
  const moving = open.filter(one => one.stage === 'approved' || one.stage === 'building' || one.stage === 'review').length
  const ideas = open.filter(one => one.stage === 'idea').length
  const stuck = ticketBand.stuck(open.filter(one => one.isUnsure === true).map(one => one.id), open.filter(one => one.isUnsure !== true && one.held !== undefined).map(one => one.id))
  const parked = tickets?.list.filter(one => one.state === 'parked').length ?? 0
  const queue = bandQueue(yard)
  const given = progress === 'hidden' ? '' : goProgress(yard, progress === 'first')
  const headline = (overview: string) => !given ? overview : (progress === 'first' ? [given, overview] : [overview, given]).join(words.separator)
  if (queue.length === 0) {
    const quiet = hasPressFeedback ? undefined : quietSpell(yard)
    const start = quiet && ticketBand.quietHead(nextQuietTicket(yard, open))
    const calm = tickets ? ticketBand.calm(moving, ideas, !!tickets.orchestrator, parked, start) : ticketBand.clear
    const line = [calm, stuck].filter(Boolean).join(words.separator)
    return quiet ? { kind: 'calm', quiet, line: [line, given].filter(Boolean).join(words.separator) } : { kind: 'calm', line: headline(line) }
  }
  const { shown, ownAsk } = bandQuestions(yard, queue, limit)
  return {
    kind: 'busy',
    waiting: queue.length,
    head: headline(ticketBand.head(queue.length, moving, stuck, parked)),
    ...(ownAsk === undefined ? {} : { ownAsk }),
    rows: shown.map(one => ({
      decision: one.id,
      ...(one.ticket === undefined ? {} : { ticket: one.ticket }),
      title: one.title,
      ...rowWords(yard, one),
      options: one.openOnly ? [ticketBand.startOpen] : hasNoButtons(one) ? [] : one.options ?? [],
      ...(hasNoButtons(one) ? { inChat: true as const } : {}),
      ...(one.setup ? { setup: true as const } : one.askedBy === undefined ? {} : { askedBy: one.askedBy }),
      ...(one.askedByName === undefined ? {} : { askedByName: one.askedByName }),
      ...(one.isBlocking ? { isBlocking: true as const } : {}),
      ...(one.source === 'git' ? { isGit: true as const } : {}),
      since: one.since,
      ...(one.link === undefined ? {} : { link: one.link, asks: one.asks }),
    })),
    ...(queue.length > limit ? { more: ticketBand.more(queue.length - limit) } : {}),
  }
}

// ---- The orchestrator's catch-up line -----------------------------------------

/** Sends since the orchestrator was last told, to anyone but itself: the rows of its hidden line. Empty when this chat is not the orchestrator. */
export function briefingOf(events: readonly TicketEvent[], orchestrator: Tickets['orchestrator'], session: string): { id: string; decision: string; choice: string; to: string; isDelivered: boolean }[] {
  if (orchestrator === undefined || orchestrator.session !== session) return []
  const since = events.filter(one => one.kind === 'briefed' && one.by.session === session).at(-1)?.at ?? orchestrator.since
  return events.flatMap(one => (one.kind === 'sent' && one.at > since && one.to.session !== session
    ? [{ id: one.id, decision: one.decision, choice: one.choice, to: one.to.name ?? one.to.session, isDelivered: one.isDelivered }]
    : []))
}

export function pressBriefing(events: readonly DecisionEvent[], tickets: readonly TicketEvent[], orchestrator: Tickets['orchestrator'], session: string): ReturnType<typeof briefingOf> {
  if (orchestrator?.session !== session) return []
  const since = tickets.filter(one => one.kind === 'briefed' && one.by.session === session).at(-1)?.at ?? orchestrator.since
  return [...foldWaits(events).values()].flatMap(({ asked, press, delivered }) => press === undefined || press.at <= since || press.to === undefined || press.to === session || press.message === undefined ? [] : [{ id: asked.ticket ?? asked.id, decision: asked.id, choice: press.choice, to: asked.by.session === press.to ? asked.by.name ?? press.to : press.to, isDelivered: delivered === true }])
}

/** T164: the repeat key of a Go on an idea: the ticket and its press (this chat's newest 'answered' row), the same on every retry. */
export function goKey(events: readonly TicketEvent[], id: string, session: string): string {
  const press = events.findLast(one => one.kind === 'answered' && one.id === id && one.decision === '' && one.by.session === session)
  return `${id}@${press?.at ?? 0}`
}

/** Presses nobody could be told of, newest per decision, with no later delivery: they wait, and are tried again. */
export function heldPresses(events: readonly TicketEvent[], now = -Infinity): Sent[] {
  const last = new Map<string, Sent>()
  const claims = new Map<string, Extract<TicketEvent, { kind: 'delivery-claimed' }>>()
  for (const one of events) {
    // Any later ticket activity supersedes an orphan. Older releases deliberately
    // omitted unclear receipts, so only recover claims from the last day.
    claims.delete(one.id)
    if (one.kind === 'sent') last.set(`${one.id}|${one.decision}`, one)
    else if (one.kind === 'delivery-claimed') {
      last.delete(`${one.id}|${one.decision}`)
      const age = now - one.at
      if (one.decision === '' && age >= thresholds.deliveryClaimMs && age < thresholds.dayMs) claims.set(one.id, one)
    }
  }
  for (const [id, claim] of claims) {
    const prior = events.findLast((row): row is TicketAnswer | Sent =>
      row.id === id && (row.kind === 'answered' || row.kind === 'sent') && row.decision === '')
    if (prior === undefined || prior.by.session !== claim.by.session) continue
    // A retry keeps its receipt's routing restrictions. A first try needs a fresh route.
    last.set(`${id}|`, prior.kind === 'sent' ? prior : sentEvent(id, '', prior.choice, { via: 'none', isDelivered: false }, claim.by, claim.at))
  }
  return [...last.values()].filter(one => !one.isDelivered)
}
