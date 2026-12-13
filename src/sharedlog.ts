// The shared log (T35, step 1 of the shared view): one plain line for each thing that happened in
// a repository, written by the mod from events it already sees, read by every chat. Pure: no
// engine, no clock, no files; hooks/live.ts does the I/O.
//
// One JSONL file per chat at <.claude>/oh-my-clawd/<repo key>/log/<session>.jsonl (one writer
// each, as the decision and ticket logs are), merged by every reader. Several chats may see the
// same thing, so each entry has a fixed id and the merge keeps one. Each file is capped.

import type { TicketBy, TicketEvent } from '../types/tickets.ts'
import { DROP_MS } from './heartbeat.ts'
import { ageAgo, helperLaunch, helperTicketIds, isHelperTicketId, logWords, noDrift } from './words.ts'
import type { Yard, YardEvent } from '../types/yard.ts'
import { branchChanges, verdictOf } from './yard-branches.ts'
import { hashOf } from './git/parse.ts'
import { chatLabel } from './decisions.ts'
import { readableChatName } from './roster.ts'
import { isDesktopId } from './session-ids.ts'

export type LogEntry = {
  id: string; at: number; line: string; session?: string; by?: string; ticket?: string; branch?: string; lane?: string
  /** A git poll can report several new commits in one Log row. Old rows name one change. */
  changes?: number; event?: YardEvent['kind'] | 'test-run' | 'helper-finished'
  /** A helper start's engine id, learned when its launch returns, and the ticket in its brief. */
  helperId?: string; briefTicket?: string; briefTickets?: readonly string[]
  /** T288: the desktop session a start card launched, and the one ticket its title names. */
  launchedSession?: string; launchedTicket?: string
}

/** Lines one chat's file keeps, and entries a reader keeps after the merge. */
export const LOG_FILE_LINES = 150
export const LOG_SHOWN = 200
/** The orchestrator's digest: at most this many entries, each cut to this many characters. */
export const DIGEST_MAX = 5
export const DIGEST_LINE = 70

const clip = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 1)}…` : text)
const logLine = (text: string): string => clip(text.replace(/\s+/g, ' ').trim(), 160)
/** A chat's name without its session title ("Data Clawd · T35" is "Data Clawd"). */
export const chatOf = (name?: string): string | undefined => {
  const head = name?.split(' · ')[0]?.trim()
  return head === undefined || head === '' ? undefined : head
}
/** A chat's name for a Log row: its readable title, else "Chat 2573" where a name was given but is only an id; a raw session id is never shown (T93). */
const byOf = (name?: string, session?: string): string | undefined =>
  name === undefined ? undefined : chatOf(session === undefined || session === '' ? readableChatName(name) : chatLabel(name, session))
const bucket = (at: number): number => Math.floor(at / DROP_MS)

const made = (id: string, at: number, line: string, who?: TicketBy, ticket?: string): LogEntry => ({
  id, at, line: logLine(line),
  ...(who === undefined || who.session === '' ? {} : { session: who.session }),
  ...(byOf(who?.name, who?.session) === undefined ? {} : { by: byOf(who?.name, who?.session)! }),
  ...(ticket === undefined || ticket === '' ? {} : { ticket }),
})

/** One log line, checked; anything else is skipped, as half a line from a file being rewritten is. */
export function parseLogEntry(line: string): LogEntry | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  const one = value as Record<string, unknown> | null
  if (one === null || typeof one !== 'object' || typeof one.id !== 'string' || typeof one.at !== 'number' || typeof one.line !== 'string') return undefined
  const optional = (key: string): string | undefined => (typeof one[key] === 'string' && one[key] !== '' ? (one[key] as string).slice(0, 200) : undefined)
  const [session, rawBy, ticket, branch, lane] = ['session','by','ticket','branch','lane'].map(optional)
  const by = byOf(rawBy, session) // Older files kept a raw id as the name.
  const event = optional('event') as LogEntry['event']
  const helperId = event === 'helper' ? optional('helperId') : undefined
  const briefTicket = event === 'helper' ? optional('briefTicket') : undefined
  const briefTickets = event === 'helper' && Array.isArray(one.briefTickets) ? one.briefTickets.filter(isHelperTicketId) : undefined
  const launchedSession = event === 'start-card' && isDesktopId(one.launchedSession) ? one.launchedSession : undefined
  const launchedTicket = launchedSession === undefined ? undefined : optional('launchedTicket')
  return { id: one.id.slice(0, 120), at: one.at, line: one.line.slice(0, 160),
    ...(session === undefined ? {} : { session }), ...(by === undefined ? {} : { by }), ...(ticket === undefined ? {} : { ticket }),
    ...(branch === undefined ? {} : {branch}), ...(lane === undefined ? {} : {lane}), ...(event === undefined ? {} : { event }),
    ...(helperId === undefined ? {} : { helperId }), ...(briefTicket === undefined ? {} : { briefTicket }),
    ...(briefTickets === undefined ? {} : { briefTickets }),
    ...(launchedSession === undefined ? {} : { launchedSession }), ...(launchedTicket === undefined ? {} : { launchedTicket }),
    ...(typeof one.changes === 'number' && Number.isSafeInteger(one.changes) && one.changes > 1 ? {changes:one.changes} : {}) }
}

function fillsLogEntry(prior: LogEntry, entry: LogEntry): boolean {
  return prior.event === 'helper' && prior.helperId === undefined && entry.helperId !== undefined ||
    prior.event === 'start-card' && prior.launchedSession === undefined && entry.launchedSession !== undefined ||
    prior.session === undefined && entry.session !== undefined && /^(git|merge|delete):/.test(entry.id)
}

/** Oldest first, one entry per id. Prefer a helper start with its engine id filled in or a git row with its chat filled in. */
export function mergeSharedLogs(files: readonly string[], limit = LOG_SHOWN, resolve?: (row: LogEntry) => LogEntry): LogEntry[] {
  const byId = new Map<string, LogEntry>()
  for (const file of files) for (const line of file.split('\n')) {
    const parsed = line.trim() === '' ? undefined : parseLogEntry(line)
    if (parsed === undefined) continue
    const one = resolve?.(parsed) ?? parsed
    const prior = byId.get(one.id)
    if (prior === undefined || fillsLogEntry(prior, one)) byId.set(one.id, one)
  }
  return [...byId.values()].map((one, at) => ({ one, at })).sort((a, b) => a.one.at - b.one.at || a.at - b.at).map(row => row.one).slice(-limit)
}

/** A receipt or git attribution updates the row in its original slot, even in files longer than the display. */
export function updateLogLines(previous: readonly string[], entries: readonly LogEntry[], shared: readonly LogEntry[]) {
  const lines = [...previous]
  const positions = new Map(previous.flatMap((line, index) => {
    const row = parseLogEntry(line)
    return row === undefined ? [] : [[row.id, { row, index }] as const]
  }))
  const known = new Map(shared.map(row => [row.id, row]))
  const changed: LogEntry[] = []
  for (const entry of entries) {
    const position = positions.get(entry.id)
    const prior = position?.row ?? known.get(entry.id)
    if (prior !== undefined && !fillsLogEntry(prior, entry)) continue
    const index = position?.index ?? lines.length
    lines[index] = JSON.stringify(entry)
    positions.set(entry.id, { row: entry, index })
    changed.push(entry)
  }
  return { lines: cappedLines(lines), changed }
}

export const sameLog = (before: readonly LogEntry[], after: readonly LogEntry[]): boolean =>
  before === after || before.length === after.length &&
    before.every((row, i) => row === after[i] || JSON.stringify(row) === JSON.stringify(after[i]))

/** A chat's own file after an append: the newest lines only. */
export const cappedLines = (lines: readonly string[]): string[] => lines.slice(-LOG_FILE_LINES)

// ---- Where the entries come from ------------------------------------------------

/** A ticket-log line as an entry; sends, answers and briefings are not (an answer is logged as its ask). */
export function ticketEntry(one: TicketEvent): LogEntry | undefined {
  const id = `tk:${one.kind}:${one.id}:${one.at}`
  const make = (line: string): LogEntry => made(id, one.at, line, one.by, one.id)
  switch (one.kind) {
    case 'added': return make(logWords.added(one.id, one.title))
    case 'taken': return make(one.from === undefined ? logWords.taken(one.id) : noDrift.handedOver(one.id, chatLabel(one.from.name, one.from.session)))
    case 'linked': return make(logWords.linked(one.id, one.branch))
    case 'moved': return make(logWords.moved(one.id, one.stage))
    case 'parked': return make(logWords.parked(one.id))
    case 'dropped': return make(logWords.dropped(one.id))
    case 'orchestrator': return made(id, one.at, logWords.orchestrator, one.by)
    default: return undefined
  }
}

export type AskKind = { kind: 'asked' } | { kind: 'closed'; reason: string } | { kind: 'answered'; choice: string }

/** An ask filed, closed or answered. Ids are fixed, so a press seen by two chats is one entry. */
export function askEntry(what: AskKind, decision: string, title: string, at: number, who: TicketBy, ticket?: string, version?: number): LogEntry {
  const line = what.kind === 'asked' ? logWords.asked(title) : what.kind === 'closed' ? logWords.closed(title, what.reason) : logWords.answered(title, what.choice)
  return made(`ask:${what.kind}:${decision}${version === undefined || version === 1 ? '' : `@${version}`}`, at, line, who, ticket)
}

export function routineEntry(kind: LogEntry['event'], id: string, at: number, label: string, who?: TicketBy, ticket?: string): LogEntry {
  return { ...made(id, at, label, who, ticket), event: kind }
}

/** Match the displayed helper label in old logs using the same shortening as at write time. */
export const helperLine = (name: string): string => logLine(noDrift.helperStarted(name))
export const helperLabel = (line: string): string => line.slice(0, noDrift.helperStarted('').length + helperLaunch.labelChars).trimEnd()

export function helperStarted(id: string, at: number, tool: string, input: Readonly<Record<string, unknown>>, who: TicketBy, ticket?: string): LogEntry {
  const description = typeof input.description === 'string' ? input.description : undefined
  const name = typeof input.name === 'string' ? input.name : description ?? tool
  const brief = typeof input.prompt === 'string' ? input.prompt : ''
  const briefTickets = [...new Set([...helperTicketIds(description ?? ''), ...helperTicketIds(brief)])]
  return { ...routineEntry('helper', id, at, noDrift.helperStarted(name), who, ticket), briefTickets }
}

/** Built-in Agent returns a structured result or the launch receipt's agentId line. */
export function launchedHelperId(result: unknown): string | undefined {
  if (result !== null && typeof result === 'object' && 'agentId' in result && typeof result.agentId === 'string' && result.agentId !== '') return result.agentId
  const blocks: readonly unknown[] = Array.isArray(result) ? result : [result]
  for (const block of blocks) {
    const content = block as { type?: unknown; text?: unknown } | null
    const text = typeof block === 'string' ? block : content?.type === 'text' ? content.text : undefined
    const id = typeof text === 'string' ? /^agentId: ([\w-]+)\b/m.exec(text)?.[1] : undefined
    if (id !== undefined) return id
  }
  return undefined
}

/** T288: the app's receipt reads `Started session "<title>" (session_id: local_…, name: …)`. The greedy title skips any id quoted in it. */
export function launchedSessionId(result: unknown): string | undefined {
  const blocks: readonly unknown[] = Array.isArray(result) ? result : [result]
  for (const block of blocks) {
    const content = block as { type?: unknown; text?: unknown } | null
    const text = typeof block === 'string' ? block : content?.type === 'text' ? content.text : undefined
    const id = typeof text === 'string' ? /^Started session ".*" \(session_id: ([\w-]+), name: /s.exec(text)?.[1] : undefined
    if (isDesktopId(id)) return id
  }
  return undefined
}

export function eventCount(entries: readonly LogEntry[], session: string, event: LogEntry['event'], before: number): number {
  return entries.filter(one => one.session === session && one.event === event && one.at < before).length
}

/** Model transitions that become routine log rows. The stable event id merges observers' copies. */
export function worldEntries(events: readonly YardEvent[], actors: ReadonlyMap<string, TicketBy>): LogEntry[] {
  return events.flatMap(one => {
    const who = one.session === undefined ? undefined : actors.get(one.session) ?? { session: one.session }
    if (one.kind === 'live') return [routineEntry('live', one.id, one.at, noDrift.live(one.name ?? one.ticket ?? ''), who, one.ticket)]
    if (one.kind === 'clash') {
      const [a, b] = one.name?.split('|') ?? ['', '']
      return [routineEntry('clash', one.id, one.at, noDrift.clash(a ?? '', b ?? ''), who)]
    }
    return []
  })
}

/** Extra Yard facts without a git, question or ticket Log entry. Record them
 * at composition, even if the tab was closed or the branch is in overflow. */
export function branchEntries(before: Yard | undefined, yard: Yard): LogEntry[] {
  if (!before || before.repo.name !== yard.repo.name || before.at > yard.at) return []
  const rows: LogEntry[] = []
  for (const {kind, old, next} of branchChanges(before,yard)) {
    // Git already names a new/deleted/merged branch and its changed tip.
    // A rider's tool or pose is its own loop, not a move of the picture (V4), so it stays out of the Log.
    if (!old || !next || kind === 'commit' || kind === 'tool' || kind === 'pose') continue
    const name = next.branch.name, actor = next.actor ?? old.actor
    let line: string
    let evidence: unknown[]
    switch (kind) {
      case 'arrival': case 'departure':
        if (old.branch.sha !== next.branch.sha) continue
        line = logWords.sidingActive(name, next.active)
        evidence = [next.branch.sha, next.branch.updatedAt, next.actor?.seenAt ?? old.actor?.seenAt,
          next.decision?.since ?? old.decision?.since, next.ticket?.stageSince]
        break
      case 'verdict':
        line = logWords.branchVerdict(name, verdictOf(next.branch))
        evidence = [old.branch.sha, next.branch.sha, verdictOf(old.branch), verdictOf(next.branch),
          yard.repo.measuredAgainst?.at, yard.repo.localTrunk?.at]
        break
      case 'approach':
        if (next.decision || old.ticket?.stage !== next.ticket?.stage || verdictOf(old.branch) !== verdictOf(next.branch)) continue
        line = logWords.branchApproach(name)
        evidence = [next.ticket?.id, next.ticket?.stageSince, next.branch.sha]
        break
      case 'signal':
        continue // Filing, answering or closing the ask has its own entry.
      case 'rider':
        line = logWords.rider(name, !!next.actor)
        evidence = [old.actor?.session ?? old.actor?.id, next.actor?.session ?? next.actor?.id,
          actor?.statusSince, next.ticket?.owner?.since]
        break
    }
    const who = kind === 'rider' && actor ? {session:actor.session ?? '', name:actor.name} : undefined
    const id = hashOf(JSON.stringify(evidence))
    rows.push({...made(`yard:${kind}:${name}:${id}`, yard.at, line, who, next.ticket?.id), branch:name, lane:yard.lanes[next.lane]?.id})
  }
  const seen = new Set(before.events?.map(e => e.id))
  for (const lane of yard.lanes) {
    const version = lane.live?.version
    if (!version || version === before.lanes.find(l => l.id === lane.id)?.live?.version) continue
    const named = yard.events?.some(e => !seen.has(e.id) && e.kind === 'live' &&
      (e.id === `live:${lane.id}:${version}` || yard.tickets?.list.some(t => t.id === e.ticket && t.lane === lane.id)))
    if (!named) rows.push({...made(`release:${lane.id}:${version}`, yard.at, logWords.laneRelease(lane.name,version)), lane:lane.id})
  }
  return rows
}

/** This chat, or one just seen, coming or going. */
export const chatEntry = (what: 'started' | 'quiet' | 'ended', who: TicketBy, at: number): LogEntry =>
  // These lines are only a verb: the chat is their subject, even one with no name (T93).
  made(what === 'ended' ? `end:${who.session}` : `${what === 'started' ? 'start' : 'quiet'}:${who.session}:${bucket(at)}`, at, logWords[what], who.name === undefined ? { ...who, name: who.session } : who)

/** Chats seen now against the last beat. A chat gone from the beats is quiet (it counts as resting), unless it said it ended; a new one has started. Nothing before the first beat. */
export function chatEntries(before: ReadonlyMap<string, TicketBy> | undefined, now: ReadonlyMap<string, TicketBy>, at: number, ended: ReadonlySet<string>): LogEntry[] {
  if (before === undefined) return []
  return [
    ...[...now].filter(([session]) => !before.has(session)).map(([, who]) => chatEntry('started', who, at)),
    ...[...before].filter(([session]) => !now.has(session) && !ended.has(session)).map(([, who]) => chatEntry('quiet', who, at)),
  ]
}

export type GitTips = {
  trunk: string; trunkSha: string; specs?:readonly {id:string}[]
  branches: ReadonlyMap<string, { ref: string; sha: string; subject?: string; lane?:number; ahead?:number }>
  refs: ReadonlyMap<string, string>
}

// T204: Shared checkouts put several chats on one branch, so only a lone candidate or a known writer gets credit.
export function committers(now: GitTips, chats: readonly { session: string; name?: string; branch?: string; ended?: true }[], self?: { who: TicketBy; branch?: string; writing: boolean; wrote?: string }): Map<string, TicketBy> {
  const candidates = new Map<string, TicketBy | undefined>()
  if (self?.branch !== undefined) candidates.set(self.branch, self.who)
  for (const { session, name, branch, ended } of chats) {
    if (branch === undefined || ended || session === self?.who.session) continue
    candidates.set(branch, candidates.has(branch) ? undefined : { session, ...(name === undefined ? {} : { name }) })
  }

  const byBranch = new Map<string, TicketBy>()
  for (const [branch, who] of candidates) {
    if (who !== undefined) byBranch.set(branch, who)
  }
  if (self?.wrote !== undefined) {
    for (const [branch, tip] of now.branches) {
      if (tip.sha === self.wrote) byBranch.set(branch, self.who)
    }
  }
  if (self?.writing && self.branch !== undefined) byBranch.set(self.branch, self.who)
  return byBranch
}

/** An open branch can leave the board while its ref is still present. */
export function goneBranches(before: GitTips, now: GitTips) {
  return [...before.branches].flatMap(([branch, tip]) => {
    if (branch === before.trunk || branch === now.trunk || now.branches.has(branch)) return []
    const deleted = !now.refs.has(tip.ref)
    return deleted || before.trunkSha !== now.trunkSha ? [{ branch, sha: tip.sha, deleted }] : []
  })
}

/** Git against the last read. Reachability is keyed by each gone branch's last observed tip. */
export function gitEntries(before: GitTips | undefined, now: GitTips, at: number, byBranch: ReadonlyMap<string, TicketBy>, reachable: ReadonlyMap<string, boolean | undefined> = new Map()): LogEntry[] {
  if (before === undefined) return []
  const out: LogEntry[] = []
  const onBranch = (entry: LogEntry, branch: string, tips: GitTips) => {
    const index = tips.branches.get(branch)?.lane
    const lane = index === undefined ? undefined : tips.specs?.[index]?.id
    return lane ? {...entry, branch, lane} : {...entry, branch}
  }
  for (const [branch, tip] of now.branches) {
    // A ref can already exist at the fork, before its first commit puts it in work.
    const previousTip = before.branches.get(branch)
    const previous = previousTip?.sha ?? before.refs.get(tip.ref)
    if (previous === undefined && branch !== now.trunk && branch !== before.trunk) {
      out.push(onBranch(made(`branch:${tip.ref}:${tip.sha}`, at, logWords.branchAppeared(branch)), branch, now))
    }
    if (previous !== undefined && previous !== tip.sha) {
      const entry = made(`git:${branch}:${tip.sha.slice(0, 8)}`, at, logWords.committed(branch, tip.subject), byBranch.get(branch))
      if (previousTip?.ahead !== undefined && tip.ahead !== undefined && tip.ahead - previousTip.ahead > 1)
        entry.changes = tip.ahead - previousTip.ahead
      out.push(onBranch(entry, branch, now))
    }
  }
  let merged = false
  for (const { branch, sha, deleted } of goneBranches(before, now)) {
    const inTrunk = reachable.get(sha)
    if (inTrunk === true) {
      out.push(onBranch(made(`merge:${branch}:${now.trunkSha.slice(0, 8)}`, at, logWords.merged(branch, now.trunk), byBranch.get(branch)), branch, before))
      merged = true
    } else if (deleted) {
      out.push(onBranch(made(`delete:${branch}:${sha.slice(0, 8)}`, at, logWords.deleted(branch, inTrunk === false), byBranch.get(branch)), branch, before))
    }
  }
  if (!merged && before.trunkSha !== now.trunkSha) out.push(made(`trunk:${now.trunkSha.slice(0, 8)}`, at, logWords.committed(now.trunk)))
  return out
}

// ---- Reading it ------------------------------------------------------------------

/** One row of the Log tab: how long ago, who, the ticket (unless the line names it already), what. */
export const logSentence = (one: LogEntry): string => one.ticket === undefined || one.line.includes(one.ticket) ? one.line : `${one.ticket} ${one.line}`
export const rowOf = (one: LogEntry, now: number): string =>
  logWords.row(ageAgo(now - one.at), one.by, logSentence(one))

export const isDigestEntry = (one: LogEntry, session: string, since: number): boolean =>
  one.at > since && one.session !== session && one.event !== 'test-run'

/** The orchestrator's hidden line: the newest few entries since its last turn, other chats' only; nothing when nothing changed. */
export function digestOf(entries: readonly LogEntry[], session: string, since: number): string | undefined {
  const fresh = entries.filter(one => isDigestEntry(one, session, since))
  if (fresh.length === 0) return undefined
  const shown = fresh.slice(-DIGEST_MAX)
  return logWords.digest(shown.map(one => logWords.digestRow(one.by, clip(logSentence(one), DIGEST_LINE))), fresh.length - shown.length)
}
