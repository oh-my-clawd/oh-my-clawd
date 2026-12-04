// This chat at work: pure reducers from the engine's events to actors. Ported
// from Signalbox 2 (hooks/register.tsx classify, hooks/crew.ts), MIT;
// classify() and its helpers are closely adapted from lot-map (MIT,
// Aleksei Volodin; see THIRD-PARTY-NOTICES.md). With the review's faults fixed: a sub-agent's calls are its own, never
// this chat's (F1), and this chat waits on the person only when nothing it
// started is still working (F2).

import type { Actor, Failure, ToolFamily } from '../types/yard.ts'
import { activityOf, isEditCall, isMemoryPath, isTestCall, type ActivityCall } from './activity.ts'
import { allowTitle as allowTitleWords, helperLaunch, helperLimits, helperTicketIds, thresholds } from './words.ts'

export type Seen = { family: ToolFamily; label: string; path?: string }

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const short = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1)}…`)
const baseName = (path: string): string => path.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? ''

/** Which tool family a call belongs to, the few words it is shown with, and the file it touches where it names one. */
export function classify(tool: string, input: Record<string, unknown>): Seen {
  switch (tool) {
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
    case 'NotebookEdit': {
      const path = str(input.file_path) || str(input.notebook_path)
      return { family: isMemoryPath(path) ? 'memory' : 'files', label: `${tool} ${baseName(path)}`.trim(), ...(path === '' ? {} : { path }) }
    }
    case 'Glob':
    case 'Grep': {
      const path = str(input.path)
      return { family: 'files', label: `${tool} ${short(str(input.pattern), 24)}`.trim(), ...(path === '' ? {} : { path }) }
    }
    case 'Bash':
    case 'PowerShell':
    case 'Monitor':
      return { family: 'shell', label: short(str(input.description) || str(input.command) || tool, 40) }
    case 'WebFetch':
    case 'WebSearch':
      return { family: 'network', label: tool === 'WebSearch' ? 'Web search' : 'Fetch a page' }
    case 'Agent':
    case 'Task':
    case 'Workflow':
    case 'SendMessage':
      return { family: 'agents', label: short(str(input.description) || str(input.summary) || tool, 40) }
    case 'Skill':
      return { family: 'skills', label: str(input.skill) || 'Skill' }
    case 'ToolSearch':
      return { family: 'skills', label: 'Loading tools' }
    case 'AskUserQuestion':
      return { family: 'you', label: 'Asking you' }
    default:
  }
  if (tool.startsWith('mcp__')) {
    const name = (tool.split('__').pop() ?? tool).replace(/_/g, ' ')
    if (/browser|chrome|playwright|computer/i.test(tool)) return { family: 'browser', label: name }
    if (/memory/i.test(tool)) return { family: 'memory', label: name }
    return { family: 'network', label: name }
  }
  return { family: 'skills', label: tool }
}

/** What a loop asks the person: a permission prompt (`allow`, with the tool and its short word) or a question (`answer`, with its words). */
export type Asking = { since: number; kind?: 'allow' | 'answer'; tool?: string; what?: string; title?: string }

/** A call in flight, by its tool_use_id. */
type Call = { loop?: string; seen: Seen; since: number; input?: ActivityCall; testRuns?: number }
/** A loop's last ended call in this turn, so its rider keeps that tool's loop between calls (T89). */
type LastCall = { input: ActivityCall; at: number; since: number; testRuns?: number }

/** The engine's own agent statuses. */
export type AgentStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'

/** What the engine lists of a sub-agent. */
export type AgentListed = { id: string; description: string; type: string; status: string; parentId?: string; startTime?: number }

type AgentRow = {
  id: string
  name: string
  status: Actor['status']
  failure?: Failure
  /** The engine's type and the description it was started with. */
  type?: string
  description?: string
  briefTickets?: readonly string[]
  startedAt?: number
  parent?: string
  seenAt: number
  statusSince: number
  uses: Partial<Record<ToolFamily, number>>
  /** Files it edited, for "done, 4 files". */
  edited: string[]
  /** T80: its loop made a call and has not ended (no `turn.complete` yet), so it is still at work whatever the list says. */
  isLoopOpen?: boolean
}

/** T80: an open loop not heard from for this long no longer holds its helper at work (a stopped run sends no `turn.complete`). */
const LOOP_OPEN_MS = 10 * 60_000

export type ChatContext = NonNullable<Actor['context']> & { autoCompactThreshold?: number }

export type Crew = {
  /** `failed` when the last turn ended in an API error or a refusal, until the next turn starts. */
  status: 'working' | 'idle' | 'failed'
  failure?: 'error' | 'refusal'
  statusSince: number
  uses: Partial<Record<ToolFamily, number>>
  calls: Record<string, Call>
  background?: Record<string, { input: ActivityCall; seen: Seen; since: number; task?: string; testRuns?: number }>
  /** Per loop ('' for this chat's own): its last ended call in this turn. */
  last?: Record<string, LastCall>
  /** A permission prompt or a question to the person, per loop ('' for this chat's own). */
  asking: Record<string, Asking>
  agents: AgentRow[]
  /** Parent links still needed by a listed helper after its ancestors were trimmed. */
  trimmedParents?: ReadonlyMap<string, string | undefined>
  model?: string
  contextPercent?: number
  context?: ChatContext
  spend?: number
  contextCleared?: true
  usesDay?: string
  did?: string
  testRuns?: number
  lastTestFailedAt?: number
  medicAt?: number
}

export const newCrew = (now: number): Crew => ({ status: 'idle', statusSince: now, uses: {}, calls: {}, asking: {}, agents: [] })

const bump = (uses: Crew['uses'], family: ToolFamily): Crew['uses'] => ({ ...uses, [family]: (uses[family] ?? 0) + 1 })

export function dailyUses(crew: Crew, now: number): Crew {
  const date = new Date(now)
  const day = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`
  return crew.usesDay === day ? crew : { ...crew, usesDay: day, uses: {} }
}

/** A turn starts. `byPerson` when the person wrote, which counts as their own use. */
export function turnStarted(crew: Crew, now: number, byPerson: boolean): Crew {
  const { failure: _, ...rest } = crew
  // A new turn starts thinking: the last turn's tool is no longer what it does.
  return { ...rest, status: 'working', statusSince: crew.status === 'working' ? crew.statusSince : now, ...(crew.status === 'working' ? {} : { last: withoutLast(crew, '') }), ...(byPerson ? { uses: bump(crew.uses, 'you') } : {}) }
}

/**
 * The main loop's turn ended: nothing of this chat's own is in flight any more,
 * and nothing is asked. `reason` is the engine's (`answer`, `aborted`,
 * `refusal`, `error`): an API error or a refusal leaves the chat failed; the
 * person's own interrupt is no failure.
 */
export function turnEnded(crew: Crew, now: number, reason?: string): Crew {
  const calls = Object.fromEntries(Object.entries(crew.calls).filter(([, call]) => call.loop !== undefined))
  const { ['']: _, ...asking } = crew.asking
  const { failure: __, ...rest } = crew
  // Its own last call goes; a helper's stays while the helper is listed (a background helper outlives the turn).
  rest.last = Object.fromEntries(Object.entries(crew.last ?? {}).filter(([loop]) => crew.agents.some(row => row.id === loop)))
  if (reason === 'error' || reason === 'refusal') return { ...rest, status: 'failed', failure: reason, statusSince: crew.status === 'failed' && crew.failure === reason ? crew.statusSince : now, calls, asking }
  return { ...rest, status: 'idle', statusSince: crew.status === 'idle' ? crew.statusSince : now, calls, asking }
}

/** A sub-agent's loop ended: its calls and its question are over. */
export function loopEnded(crew: Crew, loop: string): Crew {
  const calls = Object.fromEntries(Object.entries(crew.calls).filter(([, call]) => call.loop !== loop))
  const { [loop]: _, ...asking } = crew.asking
  const agents = crew.agents.map(row => (row.id === loop && row.isLoopOpen ? { ...row, isLoopOpen: false } : row))
  return { ...crew, calls, asking, agents }
}

/** A call starts, in this chat's loop or a sub-agent's (`loop`). Only this chat's own calls count in its uses. */
export function callStarted(crew: Crew, id: string, loop: string | undefined, seen: Seen, now: number, input?: ActivityCall): Crew {
  const isTest = input !== undefined && isTestCall(input)
  const testRuns = crew.testRuns ?? 0
  const calls = { ...crew.calls, [id]: { ...(loop === undefined ? {} : { loop }), seen, since: now, ...(input === undefined ? {} : { input }), ...(isTest ? { testRuns } : {}) } }
  if (loop === undefined) {
    const { failure: _, ...rest } = crew
    const medic = input !== undefined && isEditCall(input.tool) && (crew.lastTestFailedAt ?? -1) > (crew.medicAt ?? -1)
    return { ...rest, calls, uses: bump(crew.uses, seen.family), status: 'working', ...(isTest ? { testRuns: testRuns + 1 } : {}), ...(medic ? { medicAt: now } : {}) }
  }
  const agents = crew.agents.some(row => row.id === loop)
    ? crew.agents.map(row => (row.id === loop ? { ...row, isLoopOpen: true, seenAt: now, uses: bump(row.uses, seen.family), ...(seen.path !== undefined && /^(Edit|Write|MultiEdit|NotebookEdit) /.test(seen.label) && !row.edited.includes(seen.path) ? { edited: [...row.edited, seen.path] } : {}) } : row))
    : [...crew.agents, { id: loop, name: 'agent', status: 'working' as const, isLoopOpen: true, seenAt: now, startedAt: now, statusSince: now, uses: bump({}, seen.family), edited: [] }]
  return { ...crew, calls, agents }
}

/** The task ID in a shell tool's background launch receipt. */
export function backgroundTaskId(result: unknown): string | undefined {
  const blocks: readonly unknown[] = Array.isArray(result) ? result : [result]
  for (const block of blocks) {
    const content = block as { type?: unknown; text?: unknown } | null | undefined
    const text = typeof block === 'string' ? block : content?.type === 'text' ? content.text : undefined
    const task = typeof text === 'string' ? /background with ID:\s*([\w-]+)/i.exec(text)?.[1] : undefined
    if (task !== undefined) return task
  }
  return undefined
}

/** A task reports back. A run without an ID ends at the next notification. */
export function backgroundHeard(crew: Crew, text: string): Crew {
  if (crew.background === undefined || !text.trimStart().startsWith('<')) return crew
  const runs = Object.entries(crew.background)
  const remaining = runs.filter(([, run]) => run.task !== undefined && !text.includes(run.task))
  return remaining.length === runs.length ? crew : { ...crew, background: Object.fromEntries(remaining) }
}

/** A call ends; a question it asked is answered either way. */
export function callEnded(crew: Crew, id: string, now?: number, isError = false, result?: unknown): Crew {
  const call = crew.calls[id]
  if (call === undefined) return crew
  const { [id]: _, ...calls } = crew.calls
  const { [call.loop ?? '']: __, ...asking } = crew.asking
  const last = call.input === undefined || now === undefined ? crew.last : { ...crew.last, [call.loop ?? '']: { input: call.input, at: now, since: call.since, ...(call.testRuns === undefined ? {} : { testRuns: call.testRuns }) } }
  let background = crew.background
  if (call.loop === undefined && !isError && call.input !== undefined) {
    const { tool, input } = call.input
    if ((tool === 'Bash' || tool === 'PowerShell') && result !== undefined && input.run_in_background === true) {
      background = { ...background, [id]: { input: call.input, seen: call.seen, since: call.since, task: backgroundTaskId(result), testRuns: call.testRuns } }
    } else if ((tool === 'TaskStop' || tool === 'KillShell') && background !== undefined) {
      const task = input.task_id ?? input.shell_id
      if (typeof task === 'string') background = Object.fromEntries(Object.entries(background).filter(([, run]) => run.task !== task))
    }
  }
  return { ...crew, calls, asking, ...(last === undefined ? {} : { last }), ...(background === undefined ? {} : { background }), ...(call.loop === undefined ? { did: call.seen.label } : {}), ...(call.loop === undefined && call.testRuns !== undefined && isError && now !== undefined ? { lastTestFailedAt: now } : {}) }
}

/** A permission prompt or a question to the person, from this chat (`loop` undefined) or a sub-agent. */
export function asked(crew: Crew, loop: string | undefined, now: number, what: Omit<Asking, 'since'> = {}): Crew {
  const was = crew.asking[loop ?? '']
  return { ...crew, asking: { ...crew.asking, [loop ?? '']: { ...what, since: was?.since ?? now } } }
}

/** The one short word for a permission prompt (LAYOUT 15.1): the tool's name; for a shell command, its second word when that starts with a letter, else its first. Undefined when unknown or too long. */
export function allowWhat(tool: string, input: unknown, most = 10): string | undefined {
  const command = typeof (input as { command?: unknown } | null)?.command === 'string' ? String((input as { command: string }).command) : ''
  let word = tool
  if ((tool === 'Bash' || tool === 'PowerShell') && command.trim() !== '') {
    const parts = command.trim().split(/\s+/)
    word = /^[a-zA-Z]/.test(parts[1] ?? '') ? parts[1]! : parts[0]!
    word = word.replace(/^.*[\\/]/, '')
  } else if (tool.startsWith('mcp__')) {
    word = tool.split('__').pop() ?? tool
  }
  return word === '' || word.length > most ? undefined : word
}

/** A permission prompt's full title, as it was asked: "Allow git push?", "Allow WebFetch?". */
export function allowTitle(tool: string, input: unknown): string {
  const command = typeof (input as { command?: unknown } | null)?.command === 'string' ? String((input as { command: string }).command).trim().replace(/\s+/g, ' ') : ''
  const subject = command !== '' ? short(command, 60) : tool.startsWith('mcp__') ? (tool.split('__').pop() ?? tool).replace(/_/g, ' ') : tool
  return allowTitleWords(subject)
}

/** How long AskUserQuestion's title may be: a longer question is cut to this, ending in an ellipsis. */
export const questionMost = 120

/** AskUserQuestion's first question, whole. */
export function questionText(input: unknown): string | undefined {
  const questions = (input as { questions?: unknown } | null)?.questions
  const first = Array.isArray(questions) ? (questions[0] as { question?: unknown } | undefined)?.question : undefined
  const said = typeof first === 'string' ? first.replace(/\s+/g, ' ').trim() : ''
  return said === '' ? undefined : said
}

/** AskUserQuestion's first question, cut short. */
export function questionTitle(input: unknown): string | undefined {
  const said = questionText(input)
  return said === undefined ? undefined : short(said, questionMost)
}

// The engine's `waiting` is an agent held on its own background work, a plan's
// approval or an Agent call: not the person (F2, as in Signalbox). An agent
// waits on the person only through a permission prompt or a question it asked,
// which the crew's `asking` records.
const statusOf = (status: string): Actor['status'] =>
  status === 'pending' || status === 'running' || status === 'waiting' ? 'working' : status === 'idle' ? 'idle' : status === 'completed' ? 'done' : 'failed'
/** Why the engine's agent failed: stopped by someone (`killed`), else an error. */
const failureOf = (status: string): Failure | undefined => (statusOf(status) !== 'failed' ? undefined : status === 'killed' ? 'killed' : 'error')

/** A sub-agent's name: what its description names it before a colon ("Checker Clawd: run the criteria"), else its type. */
export function agentName(description: string, type: string): string {
  const head = description.split(':')[0]?.trim() ?? ''
  return description.includes(':') && head !== '' ? head : type || head || 'agent'
}

/** The engine's list of this chat's agents, each keeping what was known of it. */
export function agentsListed(crew: Crew, listed: readonly AgentListed[], now: number): Crew {
  const before = new Map(crew.agents.map(row => [row.id, row]))
  // T80: a background helper's launch call ends at once; until its own loop ends it is at work, listed done, idle or not listed at all.
  const isHeld = (row?: AgentRow) => row?.isLoopOpen === true && now - row.seenAt < LOOP_OPEN_MS
  const rows = listed.map((agent): AgentRow => {
    const was = before.get(agent.id)
    const listedAs = statusOf(agent.status)
    const status = isHeld(was) && (listedAs === 'done' || listedAs === 'idle') ? 'working' : listedAs
    const failure = failureOf(agent.status)
    const description = agent.description.replace(/\s+/g, ' ').trim()
    const briefTickets = description === '' ? was?.briefTickets : helperTicketIds(agent.description)
    return {
      id: agent.id,
      name: agentName(agent.description, agent.type),
      status,
      ...(failure === undefined ? {} : { failure }),
      ...(agent.type === '' ? {} : { type: agent.type }),
      description: description === '' ? was?.description : description.slice(0, helperLaunch.labelChars),
      briefTickets,
      startedAt: agent.startTime || was?.startedAt || was?.seenAt || now,
      ...(agent.parentId === undefined ? {} : { parent: agent.parentId }),
      seenAt: was?.seenAt ?? now,
      statusSince: was !== undefined && was.status === status ? was.statusSince : now,
      uses: was?.uses ?? {},
      edited: was?.edited ?? [],
      ...(was?.isLoopOpen ? { isLoopOpen: true } : {}),
    }
  })
  rows.push(...crew.agents.filter(row => isHeld(row) && !listed.some(agent => agent.id === row.id)))
  const isActive = (row: AgentRow): number => Number(row.status === 'working' || row.status === 'waiting-on-you')
  const keep = Math.min(helperLimits.active, Math.max(helperLimits.listed, rows.filter(row => isActive(row) === 1).length))
  const agents = rows.sort((a, b) => isActive(b) - isActive(a) || b.statusSince - a.statusSince).slice(0, keep)
  const kept = new Set(agents.map(row => row.id))
  const parents = new Map(crew.trimmedParents)
  for (const row of [...crew.agents, ...rows]) parents.set(row.id, row.parent)
  const trimmedParents = new Map<string, string | undefined>()
  for (const row of agents) {
    let parent = row.parent
    while (parent !== undefined && !kept.has(parent) && parents.has(parent) && !trimmedParents.has(parent)) {
      const next = parents.get(parent)
      trimmedParents.set(parent, next)
      parent = next
    }
  }
  return { ...crew, agents, trimmedParents }
}

/** A model id in a few words: `claude-opus-5-5` reads "opus 5.5"; anything else is kept, shortened. */
export function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)-(\d+)/i.exec(id.trim())
  return m ? `${m[1]!.toLowerCase()} ${m[2]}.${m[3]}` : short(id.trim(), 24)
}

/** The model, its context reading and the engine's cumulative cost. */
export function usageSeen({ spend: _previousSpend, ...crew }: Crew, model: string | undefined, tokens: number | undefined, window: number | undefined, enginePercent?: number, autoCompactThreshold?: number, spend?: number): Crew {
  const named = model === undefined || model === '' ? {} : { model: modelName(model) }
  const usage = { ...named, ...(spend !== undefined && Number.isFinite(spend) && spend >= 0 ? { spend } : {}) }
  if (crew.contextCleared && enginePercent === undefined) return { ...crew, ...usage }
  const percent = tokens !== undefined && window !== undefined && window > 0 ? Math.min(100, Math.round((tokens / window) * 100))
    : enginePercent === undefined ? crew.contextPercent : Math.round(enginePercent)
  const { context: _, contextCleared: __, ...rest } = crew
  const context = tokens === undefined && window === undefined && enginePercent === undefined && autoCompactThreshold === undefined ? undefined : {
    tokens, window, percent: enginePercent ?? (tokens === undefined || window === undefined ? undefined : percent),
    ...(autoCompactThreshold === undefined ? {} : { autoCompactThreshold }),
  }
  return { ...rest, ...usage, ...(percent === undefined ? {} : { contextPercent: percent }), ...(context === undefined ? {} : { context }) }
}

export function forgetContext({ context: _, contextPercent: __, ...crew }: Crew): Crew {
  return { ...crew, contextCleared: true }
}

const withoutLast = (crew: Crew, loop: string): Crew['last'] => {
  const { [loop]: _, ...last } = crew.last ?? {}
  return last
}

/** What a loop's rider shows: its call in flight, else its last call while that is fresh; none means it thinks (T89). */
function shownCall(crew: Crew, loop: string | undefined, now: number): { input?: ActivityCall; since: number; testRuns?: number } | undefined {
  const open = doingOf(crew, loop)
  if (open !== undefined) return open
  const last = crew.last?.[loop ?? '']
  return last !== undefined && now - last.at < thresholds.lastToolSeconds * 1000 ? last : undefined
}

/** The newest call in flight in a loop. */
function doingOf(crew: Crew, loop: string | undefined): Call | undefined {
  return Object.values(crew.calls).filter(call => call.loop === loop).sort((a, b) => b.since - a.since)[0]
}

/** Where this chat stands, for the actors: its folder's branch and what a file path touches. */
export type Context = {
  name: string
  branch?: string
  worktree?: string
  /** The Work a file path is in, by the worktree that holds it; undefined for none. */
  workOf: (path: string) => string | undefined
  /** The Work this chat's own branch rides on. */
  ownWork?: string
}

/** The actors: this chat first, then its sub-agents. */
export function crewActors(crew: Crew, now: number, context: Context): Actor[] {
  const isAnyAgentWorking = crew.agents.some(row => row.status === 'working') || Object.values(crew.calls).some(call => call.loop !== undefined)
  // F2: waiting on the person only when nothing this chat started still works.
  const isAsking = crew.asking[''] !== undefined && !isAnyAgentWorking
  const own = doingOf(crew, undefined)
  const running = crew.status === 'idle' && !isAsking
    ? Object.values(crew.background ?? {}).filter(run => now - run.since < thresholds.backgroundRunMinutes * thresholds.minuteMs).sort((a, b) => b.since - a.since)[0]
    : undefined
  const status = isAsking ? 'waiting-on-you' : running === undefined ? crew.status : 'working'
  const statusSince = (isAsking ? crew.asking['']?.since : running?.since) ?? crew.statusSince
  const shown = running ?? shownCall(crew, undefined, now)
  const doing = own ?? running
  const ownTouch = own?.seen.path === undefined ? context.ownWork : context.workOf(own.seen.path) ?? context.ownWork
  const self: Actor = {
    id: 'this-chat',
    kind: 'this-chat',
    name: context.name,
    status,
    ...(!isAsking && crew.status === 'failed' && crew.failure !== undefined ? { failure: crew.failure } : {}),
    statusSince,
    seenAt: now,
    uses: crew.uses,
    // T408: a chat whose only work is a background run waits on it (point and watch), whatever the run does.
    activity: running === undefined ? activityOf(shown?.input, { name: context.name, now, status, statusSince, testRuns: shown?.testRuns }) : 'sending',
    lastToolSince: shown?.since,
    ...(crew.did === undefined ? {} : { did: crew.did }),
    ...(crew.context === undefined ? {} : { context: crew.context }),
    ...(crew.spend === undefined ? {} : { spend: crew.spend }),
    ...(crew.lastTestFailedAt === undefined ? {} : { lastTestFailedAt: crew.lastTestFailedAt }),
    ...(crew.medicAt === undefined ? {} : { medicAt: crew.medicAt }),
    ...(doing === undefined ? {} : { doing: { tool: doing.seen.family, label: doing.seen.label, since: doing.since } }),
    ...(own !== undefined && ownTouch !== undefined ? { touches: [ownTouch] } : {}),
    ...(context.branch === undefined ? {} : { branch: context.branch }),
    ...(context.worktree === undefined ? {} : { worktree: context.worktree }),
    ...(crew.model === undefined ? {} : { model: crew.model }),
    ...(crew.contextPercent === undefined ? {} : { contextPercent: crew.contextPercent }),
  }
  const agents = crew.agents.map((row): Actor => {
    const call = doingOf(crew, row.id)
    const shown = shownCall(crew, row.id, now)
    const isAskingAgent = crew.asking[row.id] !== undefined
    const touch = call?.seen.path === undefined ? undefined : context.workOf(call.seen.path)
    const status: Actor['status'] = isAskingAgent ? 'waiting-on-you' : call !== undefined && (row.status === 'idle' || row.status === 'done') ? 'working' : row.status
    let parent = row.parent
    const visited = new Set<string>()
    while (parent !== undefined && crew.trimmedParents?.has(parent) && !visited.has(parent)) {
      visited.add(parent)
      parent = crew.trimmedParents.get(parent)
    }
    return {
      id: row.id,
      kind: 'agent',
      name: row.name,
      parent: parent ?? 'this-chat',
      status,
      ...(status === 'failed' && row.failure !== undefined ? { failure: row.failure } : {}),
      ...(row.type === undefined ? {} : { agentType: row.type }),
      ...(row.description === undefined ? {} : { description: row.description }),
      ...(row.briefTickets === undefined ? {} : { briefTickets: row.briefTickets }),
      ...(row.startedAt === undefined ? {} : { startedAt: row.startedAt }),
      statusSince: isAskingAgent ? (crew.asking[row.id]?.since ?? row.statusSince) : row.statusSince,
      seenAt: row.seenAt,
      uses: row.uses,
      activity: activityOf(shown?.input, { name: row.name, status, now, statusSince: isAskingAgent ? crew.asking[row.id]?.since : row.statusSince, testRuns: shown?.testRuns }),
      lastToolSince: shown?.since,
      ...(call === undefined ? {} : { doing: { tool: call.seen.family, label: call.seen.label, since: call.since } }),
      ...(touch === undefined ? {} : { touches: [touch], beside: touch }),
      ...(row.status === 'done' && row.edited.length > 0 ? { filesChanged: row.edited.length } : {}),
    }
  })
  return [self, ...agents]
}
