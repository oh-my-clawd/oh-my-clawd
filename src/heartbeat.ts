// Other chats: each chat running the Yard publishes a heartbeat and reads the
// others' (PLAN 4.4). Ported from Signalbox 2 (hooks/heartbeat.ts).
// The files live outside every repository, one per session, under
// the user's .claude folder: <home>/.claude/oh-my-clawd/<repo key>/<session>.json,
// so a repository is never written and each file has one writer. This module is
// pure: the hook reads and writes the files.

import type { Actor, Failure, ToolFamily } from '../types/yard.ts'
import type { ChatContext } from './events.ts'
import { ACTIVITIES, type Activity } from './activity.ts'
import { foldPath, hashOf } from './git/parse.ts'
import { FAILURES, TOOL_FAMILIES } from '../types/yard.ts'
import { helperLaunch, helperLimits, isCompactPoint, isHelperTicketId, RULES_VERSION } from './words.ts'

/** Older than this, a chat is drawn as last seen. */
export const LAST_SEEN_MS = 60_000
/** Older than this, a chat is gone. */
export const DROP_MS = 10 * 60_000
/** How often a chat writes its heartbeat when nothing changes. */
export const BEAT_MS = 20_000

export type Heartbeat = {
  v: 1 | 2
  session?: string
  /** Drawing key for a heartbeat without a desktop session. */
  observer?: string
  name: string
  /** Its folder: joins it to a worktree, and so to a branch. */
  cwd: string
  branch?: string
  status: Actor['status']
  /** Why a failed chat failed; only with status `failed`. */
  failure?: Failure
  statusSince?: number
  doing?: Actor['doing']
  lastToolSince?: number
  activity?: Actor['activity']
  roleName?: string
  ticket?: string
  worktree?: string
  uses?: Actor['uses']
  did?: string
  lastTestFailedAt?: number
  medicAt?: number
  context?: ChatContext
  spend?: number
  rulesVersion?: number
  modVersion?: string
  model?: string
  contextPercent?: number
  agents: ({ id: string; name: string; status: Actor['status']; failure?: Failure; type?: string }
    & Pick<Actor, 'description' | 'briefTicket' | 'briefTickets' | 'ticket' | 'startedAt' | 'statusSince' | 'doing' | 'activity' | 'lastToolSince'>)[]
  /** Backlog 19: the app's id for this chat (`local_…`) and for the chat that started it, from the app's own record. */
  parentSession?: string
  /** Build 5: what this chat and its agents ask the person now (permission prompts, questions), so other chats draw them as signals. */
  asks?: HeartAsk[]
  /** #29: written once at a clean session end; readers take the chat as quiet from then on, so it neither works on nor holds a ticket. A resumed chat beats again without it. */
  ended?: true
  at: number
}

/** One open ask in a heartbeat: a permission prompt (`allow`) or a question (`answer`). */
export type HeartAsk = { id: string; asks: 'allow' | 'answer'; title: string; what?: string; since: number }

/**
 * A chat's sidebar title from its transcript: the host writes it there as a
 * `custom-title` line (else an `agent-name` line) during the first turn, a
 * prompt before the hooks carry it. The last one wins; none is undefined.
 */
export function titleFromTranscript(text: string | undefined): string | undefined {
  if (text === undefined) return undefined
  const lines = text.split('\n')
  let named: string | undefined
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    const record = transcriptTitle(lines[at]!)
    if (record?.custom) return record.title
    named ??= record?.title
  }
  return named
}

export function transcriptTitle(line: string): { custom: boolean; title: string } | undefined {
  if (!line.includes('"custom-title"') && !line.includes('"agent-name"')) return undefined
  try {
    const row = JSON.parse(line) as { type?: unknown; customTitle?: unknown; agentName?: unknown }
    const custom = row.type === 'custom-title'
    const said = custom ? row.customTitle : row.type === 'agent-name' ? row.agentName : undefined
    if (typeof said === 'string' && said.trim() !== '') return { custom, title: said.trim().slice(0, 60) }
  } catch {}
}

/** Whether this chat's transcript contains the exact user prompt since the press. */
export function promptLanded(transcript: string | undefined, text: string, since: number): boolean {
  return transcript?.split('\n').some(landedPrompt(text, since)) ?? false
}

export function landedPrompt(text: string, since: number): (line: string) => boolean {
  const start = JSON.stringify(text.slice(0, 40)).slice(1, -1)
  return line => {
    if (!line.includes('"user"') || !line.includes(start)) return false
    try {
      const row = JSON.parse(line) as { type?: unknown; timestamp?: unknown; message?: { content?: unknown } }
      if (row.type !== 'user' || typeof row.timestamp !== 'string') return false
      const content = row.message?.content
      return Date.parse(row.timestamp) >= since && (content === text ||
        (Array.isArray(content) && content.some(part => part?.type === 'text' && part.text === text)))
    } catch { return false }
  }
}

/** Where the host keeps a session's transcript: <.claude>/projects/<folder, every other character a dash>/<session>.jsonl. */
export function transcriptPath(claudeDir: string, cwd: string, session: string): string {
  return `${transcriptFolder(claudeDir, cwd)}/${session}.jsonl`
}

export function transcriptFolder(claudeDir: string, cwd: string): string {
  return `${claudeDir.replace(/\\/g, '/').replace(/\/+$/, '')}/projects/${cwd.replace(/[^a-zA-Z0-9]/g, '-')}`
}

/** The folder name for a repository: a hash of its common git folder, the same from every worktree. */
export function repoKey(common: string, platform?: string): string {
  return hashOf(foldPath(common.replace(/\\/g, '/').replace(/\/+$/, ''), platform))
}

/** A session id as a file name. */
export const fileName = (session: string): string => `${session.replace(/[^\w.-]/g, '_').slice(0, 80)}.json`

/** This chat's heartbeat, from its actors. */
export function heartbeatOf(actors: readonly Actor[], session: string | undefined, cwd: string, now: number, asks: readonly HeartAsk[] = [], parentSession?: string, modVersion?: string, observer?: string): Heartbeat {
  const self = actors.find(actor => actor.kind === 'this-chat')
  const agents = actors.filter(actor => actor.kind === 'agent')
  const children = Map.groupBy(agents, actor => actor.parent)
  const own = new Set<string>(self === undefined ? [] : [self.id])
  // Set iteration also visits helpers added during the walk, once per id.
  for (const id of own) for (const child of children.get(id) ?? []) own.add(child.id)
  const isActive = (actor: Actor): number => Number(actor.status === 'working' || actor.status === 'waiting-on-you')
  return {
    v: 2,
    ...(session ? { session } : observer ? { observer } : {}),
    name: self?.name ?? 'Claude',
    cwd: cwd.replace(/\\/g, '/'),
    ...(self?.branch === undefined ? {} : { branch: self.branch }),
    status: self?.status ?? 'idle',
    ...(self?.status === 'failed' && self.failure !== undefined ? { failure: self.failure } : {}),
    // A start time of 0 is no time: it would read as days since 1970.
    ...(self?.statusSince === undefined || self.statusSince <= 0 ? {} : { statusSince: self.statusSince }),
    ...(self?.doing === undefined ? {} : { doing: { ...self.doing, activity: self.activity } }),
    ...(self?.name === undefined ? {} : { roleName: roleNameOf(self.name) }),
    ...heartbeatFields(self),
    rulesVersion: RULES_VERSION,
    ...(modVersion === undefined ? {} : { modVersion }),
    ...(self?.model === undefined ? {} : { model: self.model }),
    ...(self?.contextPercent === undefined ? {} : { contextPercent: self.contextPercent }),
    agents: agents
      .filter(actor => own.has(actor.id))
      .sort((a, b) => isActive(b) - isActive(a))
      .slice(0, helperLimits.heartbeat)
      .map(({ id, name, status, failure, agentType, description, briefTicket, briefTickets, ticket, startedAt, statusSince, lastToolSince, doing, activity }) =>
        ({ id, name, status, ...(status === 'failed' ? { failure } : {}), type: agentType, description, briefTicket, briefTickets, ticket, startedAt, statusSince, lastToolSince,
          doing: doing === undefined ? undefined : { ...doing, activity }, activity })),
    ...(session && parentSession ? { parentSession } : {}),
    ...(asks.length === 0 ? {} : { asks: asks.map(ask => ({ ...ask })) }),
    at: now,
  }
}

export const roleNameOf = (title: string): string => title.split(/:| · /)[0]!.trim()

function heartbeatFields(one?: Pick<Actor, 'activity' | 'lastToolSince' | 'ticket' | 'worktree' | 'uses' | 'did' | 'lastTestFailedAt' | 'medicAt' | 'context' | 'spend'>): Partial<Heartbeat> {
  if (one === undefined) return {}
  return Object.fromEntries(Object.entries({ activity: one.activity, lastToolSince: one.lastToolSince, ticket: one.ticket, worktree: one.worktree, uses: one.uses, did: one.did, lastTestFailedAt: one.lastTestFailedAt, medicAt: one.medicAt, context: one.context, spend: one.spend }).filter(([, value]) => value !== undefined))
}

const isActivity = (value: unknown): value is Activity => ACTIVITIES.some(activity => activity === value)
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

function v2Fields(one: Record<string, unknown>): Partial<Heartbeat> {
  const fields = Object.fromEntries(['roleName', 'ticket', 'worktree', 'did', 'modVersion'].filter(key => typeof one[key] === 'string').map(key => [key, one[key]]))
  const numbers = Object.fromEntries(['lastTestFailedAt', 'medicAt', 'rulesVersion', 'lastToolSince'].filter(key => finite(one[key])).map(key => [key, one[key]]))
  const uses = one.uses as Heartbeat['uses']
  const context = one.context as Heartbeat['context']
  return {
    ...fields, ...numbers,
    ...(finite(one.spend) && one.spend >= 0 ? { spend: one.spend } : {}),
    ...(isActivity(one.activity) ? { activity: one.activity } : {}),
    ...(uses && typeof uses === 'object' ? { uses: Object.fromEntries(TOOL_FAMILIES.filter(key => finite(uses[key])).map(key => [key, uses[key]])) } : {}),
    ...(context && typeof context === 'object' ? { context: {
      ...Object.fromEntries((['tokens', 'window', 'percent'] as const).filter(key => finite(context[key])).map(key => [key, context[key]])),
      ...(isCompactPoint(context.autoCompactThreshold) ? { autoCompactThreshold: context.autoCompactThreshold } : {}),
    } } : {}),
  }
}

const STATUSES: readonly string[] = ['working', 'waiting-on-you', 'idle', 'done', 'failed']
/** A failure as written, kept only beside the failed status. */
const failureIn = (status: unknown, failure: unknown): { failure?: Failure } =>
  status === 'failed' && (FAILURES as readonly unknown[]).includes(failure) ? { failure: failure as Failure } : {}
const isDoing = (value: unknown): value is Heartbeat['doing'] => {
  const one = value as { tool?: unknown; label?: unknown; since?: unknown } | null
  return one !== null && typeof one === 'object' && typeof one.label === 'string' && typeof one.since === 'number' && (TOOL_FAMILIES as readonly unknown[]).includes(one.tool)
}

/** A heartbeat file's text, checked field by field; anything else is no heartbeat. */
export function parseHeartbeat(text: string, legacy?: (row: Record<string, unknown>) => { session?: string; parentSession?: string; observer?: string }): Heartbeat | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  const one = value as Record<string, unknown> | null
  if (one === null || typeof one !== 'object' || (one.v !== 1 && one.v !== 2)) return undefined
  if (typeof one.cwd !== 'string' || typeof one.at !== 'number' || !STATUSES.includes(String(one.status))) return undefined
  const identity = legacy?.(one) ?? {
    ...(typeof one.session === 'string' && one.session !== '' ? { session: one.session } : {}),
    ...(typeof one.parentSession === 'string' ? { parentSession: one.parentSession } : {}),
    ...(typeof one.observer === 'string' && /^observer-[\w-]+$/.test(one.observer) ? { observer: one.observer } : {}),
  }
  if (identity.session === undefined && identity.observer === undefined) return undefined
  const agents = Array.isArray(one.agents) ? one.agents : []
  return {
    ...v2Fields(one),
    v: one.v,
    ...identity,
    name: typeof one.name === 'string' && one.name.trim() !== '' ? one.name.trim().slice(0, 60) : 'Claude',
    cwd: one.cwd,
    ...(typeof one.branch === 'string' ? { branch: one.branch } : {}),
    status: one.status as Actor['status'],
    ...failureIn(one.status, one.failure),
    ...(typeof one.statusSince === 'number' && one.statusSince > 0 ? { statusSince: one.statusSince } : {}),
    ...(isDoing(one.doing) ? { doing: one.doing } : {}),
    ...(typeof one.model === 'string' ? { model: one.model } : {}),
    ...(typeof one.contextPercent === 'number' ? { contextPercent: one.contextPercent } : {}),
    ...(one.ended === true ? { ended: true as const } : {}),
    agents: agents.flatMap(raw => {
      const agent = raw as Record<string, unknown> | null
      if (agent === null || typeof agent !== 'object' || typeof agent.id !== 'string' || !STATUSES.includes(String(agent.status))) return []
      const briefTickets = Array.isArray(agent.briefTickets) ? agent.briefTickets.filter(isHelperTicketId) : undefined
      return [{ id: agent.id, name: typeof agent.name === 'string' ? agent.name : 'agent', status: agent.status as Actor['status'], ...failureIn(agent.status, agent.failure), ...(typeof agent.type === 'string' && agent.type !== '' ? { type: agent.type.slice(0, 40) } : {}), ...(typeof agent.description === 'string' && agent.description.trim() !== '' ? { description: agent.description.trim().slice(0, helperLaunch.labelChars) } : {}), ...(typeof agent.briefTicket === 'string' ? { briefTicket: agent.briefTicket } : {}),
        ...(isHelperTicketId(agent.ticket) ? { ticket: agent.ticket } : {}),
        ...(briefTickets === undefined ? {} : { briefTickets }), ...(typeof agent.startedAt === 'number' && Number.isFinite(agent.startedAt) ? { startedAt: agent.startedAt } : {}),
        ...(finite(agent.statusSince) ? { statusSince: agent.statusSince } : {}), ...(finite(agent.lastToolSince) ? { lastToolSince: agent.lastToolSince } : {}),
        ...(isDoing(agent.doing) ? { doing: agent.doing } : {}), ...(isActivity(agent.activity) ? { activity: agent.activity } : {}) }]
    }),
    ...(Array.isArray(one.asks) ? { asks: one.asks.flatMap((raw): HeartAsk[] => {
      const ask = raw as Record<string, unknown> | null
      if (ask === null || typeof ask !== 'object' || typeof ask.id !== 'string' || typeof ask.title !== 'string' || typeof ask.since !== 'number' || (ask.asks !== 'allow' && ask.asks !== 'answer')) return []
      return [{ id: ask.id.slice(0, 80), asks: ask.asks, title: ask.title.slice(0, 160), ...(typeof ask.what === 'string' ? { what: ask.what.slice(0, 10) } : {}), since: ask.since }]
    }).slice(0, 8) } : {}),
    at: one.at,
  }
}

const samePath = (a: string, b: string): boolean => foldPath(a.replace(/\\/g, '/').replace(/\/+$/, '')) === foldPath(b.replace(/\\/g, '/').replace(/\/+$/, ''))

/** Where a folder stands in the repository: its worktree, branch and the Work on it. */
export type Place = { worktree?: string; branch?: string; work?: string }

/**
 * The other chats as actors: every heartbeat but this session's, none older
 * than DROP_MS; one older than LAST_SEEN_MS is idle since it was last seen.
 * One per session, the newest kept.
 */
export const heartbeatActorId = ({ session, observer }: Pick<Heartbeat, 'session' | 'observer'>): string =>
  session === undefined ? observer ?? 'this-chat' : `chat:${session}`

/** What a sub-agent of another chat is doing now counts as live. */
const isLive = (status: Actor['status']): boolean => status === 'working' || status === 'waiting-on-you'

export function chatActors(beats: readonly Heartbeat[], self: string | undefined, now: number, placeOf: (cwd: string) => Place): Actor[] {
  const newest = new Map<string, Heartbeat>()
  for (const beat of beats) {
    if (self !== undefined && beat.session === self || now - beat.at > DROP_MS) continue
    const id = heartbeatActorId(beat)
    const was = newest.get(id)
    if (was === undefined || was.at < beat.at) newest.set(id, beat)
  }
  const seen = [...newest.values()].sort((a, b) => b.at - a.at || heartbeatActorId(a).localeCompare(heartbeatActorId(b)))
  const chats: Actor[] = seen
    .map(beat => {
      const isGone = beat.ended === true || now - beat.at > LAST_SEEN_MS
      const place = placeOf(beat.cwd)
      // F2: a chat waits on the person only when it names what it asked. An
      // older mod said "waiting" for a sub-agent held on its own work; that
      // chat has only finished its turn, so it is idle.
      // A failed chat stays failed when its heartbeat stops: that is the last thing it said.
      const status = beat.status === 'failed' ? beat.status : isGone || (beat.status === 'waiting-on-you' && (beat.asks ?? []).length === 0) ? 'idle' as const : beat.status
      return {
        ...heartbeatFields(beat),
        id: heartbeatActorId(beat),
        kind: 'chat' as const,
        session: beat.session,
        name: beat.name,
        status,
        ...(status === 'failed' && beat.failure !== undefined ? { failure: beat.failure } : {}),
        // Unknown stays unknown (an older mod wrote 0): no age rather than one since 1970.
        ...(isGone ? { statusSince: beat.at } : beat.statusSince === undefined ? {} : { statusSince: beat.statusSince }),
        seenAt: beat.at,
        ...(isGone || beat.doing === undefined ? {} : { doing: beat.doing }),
        ...(place.worktree === undefined ? {} : { worktree: place.worktree }),
        ...((place.branch ?? beat.branch) === undefined ? {} : { branch: place.branch ?? beat.branch }),
        ...(place.work === undefined || isGone || beat.doing === undefined ? {} : { touches: [place.work] }),
        ...(beat.model === undefined ? {} : { model: beat.model }),
        ...(beat.contextPercent === undefined ? {} : { contextPercent: beat.contextPercent }),
      }
    })
  // Backlog 19, departments: a chat started by another rides behind it, by the app's ids.
  const ids = new Set(chats.map(chat => chat.id))
  seen.forEach((beat, at) => {
    if (beat.parentSession === undefined || beat.session === beat.parentSession) return
    const parent = beat.parentSession === self ? 'this-chat' : `chat:${beat.parentSession}`
    if (parent === 'this-chat' || ids.has(parent)) chats[at]!.parent = parent
  })
  // Their sub-agents while they work, as critters of their own (backlog 19).
  const agents: Actor[] = seen.flatMap(beat => beat.ended === true || now - beat.at > LAST_SEEN_MS ? [] : beat.agents.filter(agent => isLive(agent.status)).map((agent): Actor => ({
    id: `agent:${beat.session ?? heartbeatActorId(beat)}:${agent.id}`,
    kind: 'agent',
    name: agent.name,
    parent: heartbeatActorId(beat),
    status: agent.status,
    seenAt: beat.at,
    ...(agent.type === undefined ? {} : { agentType: agent.type }),
    ...(agent.description === undefined ? {} : { description: agent.description }),
    ...(agent.briefTicket === undefined ? {} : { briefTicket: agent.briefTicket }),
    ...(agent.briefTickets === undefined ? {} : { briefTickets: agent.briefTickets }),
    ...(agent.ticket === undefined ? {} : { ticket: agent.ticket }),
    ...(agent.startedAt === undefined ? {} : { startedAt: agent.startedAt }),
    ...(agent.doing === undefined ? {} : { doing: agent.doing }),
    ...((agent.activity ?? agent.doing?.activity) === undefined ? {} : { activity: agent.activity ?? agent.doing?.activity }),
  })))
  return [...chats, ...agents]
}

/** The chat that started this one, among the chats seen, by the app's ids: its actor id, or undefined. */
export function parentOf(parentSession: string | undefined, chats: readonly Heartbeat[]): string | undefined {
  return parentSession !== undefined && chats.some(one => one.session === parentSession) ? `chat:${parentSession}` : undefined
}

export { samePath }
