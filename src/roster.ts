import type { TicketBy, TicketEvent, Tickets } from '../types/tickets.ts'
import type { Actor } from '../types/yard.ts'
import { ROLE_ACTIONS } from '../types/scene.ts'
import { critterAction } from './activity.ts'
import { chatLabel, isCompactWaitId } from './decisions.ts'
import { heldOf, nameParser, readableChatName } from './names.ts'
export { readableChatName } from './names.ts'
import { isInsideAny, treeContaining, type GitRead } from './git/read.ts'
import { codexPath, codexPoseOf, codexTicket, codexTree, type CodexRun } from './codex-runs.ts'
import { heartbeatActorId, LAST_SEEN_MS, roleNameOf, samePath, type Heartbeat } from './heartbeat.ts'
import { isDesktopId } from './session-ids.ts'
import { noDrift, ROLE_LOOPS, ROLES, RULES_VERSION, thresholds, words } from './words.ts'

export type AppSession = { session: string; name: string; cwd: string; parentSession?: string; isRunning?: boolean; isArchived?: boolean; lastActivityAt?: number }
type StrayReason = keyof typeof noDrift.stray
export type RosterActor = Actor & Required<Pick<Actor, 'look' | 'move' | 'moveSince'>>
export type Roster = {
  actors: RosterActor[]
  orchestrator?: Tickets['orchestrator']
  strays: { actor: string; reason: StrayReason; label: string }[]
  sharedTicket: { ticket: string; sessions: string[] }[]
  /** The next action change, which can move without a change to any actor's pose. */
  nextCodexAt?: number
}

const helperName = nameParser([...ROLES, ...ROLE_ACTIONS.map(role => role[0]!.toUpperCase()+role.slice(1))])
const selfNamedHelper = nameParser()
const loopName = nameParser(Object.keys(ROLE_LOOPS))
const loopOf = new Map(Object.entries(ROLE_LOOPS).map(([role, move]) => [role.toLowerCase(), move]))

/** `orchestrator` is the session of the chat that steers the repository: it keeps its own move, never a role loop.
 * `noToolData`: a main chat seen only through the app (no live mod heartbeat) keeps thinking, since a tool would not show. */
export function rosterActor(actor: Actor, now = actor.seenAt, orchestrator?: string, noToolData = false): RosterActor {
  const codex = actor.id.startsWith('codex:')
  const parts = actor.kind === 'agent' ? helperName(actor.description ?? actor.name) : undefined
  const readable = readableChatName(actor.name)
  const name = actor.kind === 'agent' ? actor.name : readable ?? chatLabel(undefined, actor.session ?? actor.id)
  const helperParts = actor.kind === 'agent' ? parts ?? selfNamedHelper(actor.description ?? name) ?? selfNamedHelper(name) : undefined
  const shortName = codex ? noDrift.codexHelper : helperParts?.nickname ?? actor.nickname ?? helperParts?.role ?? actor.role ?? name
  const look = heldOf({ ...actor, role: parts?.role ?? actor.role }) ?? heldOf({ name:actor.agentType }) ?? 'plain'
  const role = (parts?.role ?? actor.role ?? actor.name.split(/\s/u)[0])?.toLowerCase()
  const state = actor.status === 'waiting-on-you' ? 'stopped' : actor.status === 'failed' ? 'idle' : actor.status
  const since = actor.statusSince ?? actor.startedAt
  const age = Math.max(0, now - (since ?? now)) / thresholds.minuteMs
  const toolSince = actor.lastToolSince ?? actor.doing?.since
  // T407: a helper, or a main chat named "<Role> <Name> Clawd", plays its role's loop in a thinking gap; asking or a tool outranks it.
  const loopRole = actor.kind === 'agent' ? loopName(actor.description ?? actor.name)?.role ?? role : loopName(actor.name)?.role
  const noLoop = actor.kind !== 'agent' && (noToolData || orchestrator !== undefined && actor.session === orchestrator)
  const roleMove = state === 'working' && !codex && !noLoop && toolSince === undefined &&
    (actor.activity === undefined || actor.activity === 'thinking')
    ? loopOf.get(loopRole?.toLowerCase() ?? '') : undefined
  const move = state === 'stopped' && actor.kind === 'agent' && look !== 'plain' ? 'asking'
    : roleMove ?? critterAction(state, age, actor.doing, actor.activity)
  // Legacy beats without a start still share a stable epoch across redraws.
  const moveSince = (state === 'working' ? toolSince : undefined) ?? since ?? 0
  return { ...actor, name, look, move, moveSince, ...(actor.kind === 'agent' ? { shortName } : readable === undefined ? { unnamed:true } : {}) }
}

export function rosterKey(actor: Actor, session?: string, observer?: string): string {
  if (actor.kind === 'this-chat') return heartbeatActorId({ session, observer })
  return actor.kind === 'agent' && !/^(?:agent:[^:]+:|codex:)/u.test(actor.id) ? `agent:${session ?? observer ?? 'this-chat'}:${actor.id}` : actor.id
}

export function orchestratorEvent(by: TicketBy, target: TicketBy, at: number): TicketEvent {
  return { kind: 'orchestrator', id: '', at, by, target, ...(target.name === undefined ? {} : { name: roleNameOf(target.name) }) }
}

/** The newest named appointment stands. A live bearer of the name can inherit it. */
export function orchestratorOf(events: readonly TicketEvent[], beats: readonly Heartbeat[], now?: number): { root?: Tickets['orchestrator']; unresolved?: true; claimants: string[] } {
  const claims = events.filter((one): one is Extract<TicketEvent, { kind: 'orchestrator' }> =>
    one.kind === 'orchestrator').sort((a, b) => b.at - a.at)
  const last = claims[0]
  if (last === undefined) return { claimants: [] }
  const target = last.target ?? last.by
  const roleName = last.name ?? (target.name === undefined ? undefined : roleNameOf(target.name))
  const isRecent = (beat: Heartbeat) => now === undefined || now - beat.at <= LAST_SEEN_MS
  const sameRole = beats.filter((beat): beat is Heartbeat & { session: string } => !!beat.session && roleName !== undefined && (beat.roleName ?? roleNameOf(beat.name)).toLowerCase() === roleName.toLowerCase())
  const original = target.session === '' ? undefined : beats.find(beat => beat.session === target.session)
  const latest = sameRole.filter(beat => target.session !== '' || (!beat.ended && isRecent(beat))).sort((a, b) => b.at - a.at || a.session.localeCompare(b.session))[0]
  const bearer = original !== undefined && isRecent(original) ? original : latest ?? original
  if (target.session === '' && bearer === undefined) return { unresolved: true, claimants: [] }
  const root = { ...target, ...(bearer === undefined ? {} : { session: bearer.session, name: bearer.name }), since: last.at, ...(last.name === undefined ? {} : { roleName: last.name }) }
  const live = new Set(beats.filter(isRecent).map(beat => beat.session))
  const claimants = new Set([...claims.map(one => (one.target ?? one.by).session), ...sameRole.map(beat => beat.session)].filter(session => session !== root.session && live.has(session)))
  return { root, claimants: [...claimants] }
}

/** Who steers: the appointed chat, else the first chat (the set-up's owner) unless the person turned that off. */
export const steererOf = (appointment: ReturnType<typeof orchestratorOf>, first: Tickets['orchestrator'], steer?: boolean): Tickets['orchestrator'] =>
  appointment.root ?? (appointment.unresolved || steer === false ? undefined : first)

/** Unwrap the app's MCP response, or the decoded list it contains. */
export function sessionRows(value: unknown): Record<string, unknown>[] | undefined {
  if (typeof value === 'string') {
    try { return sessionRows(JSON.parse(value)) } catch { return undefined }
  }
  if (value === null || typeof value !== 'object') return undefined
  const row = value as Record<string, unknown>
  if (row.isError === true) return undefined
  if (row.structuredContent !== undefined) {
    const list = sessionRows(row.structuredContent)
    if (list !== undefined) return list
  }
  if (Array.isArray(row.content)) {
    for (const part of row.content) {
      const list = sessionRows(part?.text)
      if (list !== undefined) return list
    }
  }
  const rows: unknown[] | undefined = Array.isArray(value) ? value : Array.isArray(row.sessions) ? row.sessions : undefined
  return rows?.filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
}

export function sessionsOf(value: unknown): AppSession[] | undefined {
  return sessionRows(value)?.flatMap(item => {
    const session = item.sessionId ?? item.session_id ?? item.id
    const cwd = item.cwd ?? item.folder ?? item.workingDirectory
    if (!isDesktopId(session) || typeof cwd !== 'string') return []
    const name = typeof item.title === 'string' ? item.title : session
    const from = item.spawnedFrom as { sessionId?: unknown } | undefined
    const parentSession = item.parentSessionId ?? from?.sessionId
    const lastActivityAt = typeof item.lastActivityAt === 'string' ? Date.parse(item.lastActivityAt) : item.lastActivityAt
    return [{ session, cwd, name, ...(isDesktopId(parentSession) ? { parentSession } : {}), ...(typeof item.isRunning === 'boolean' ? { isRunning: item.isRunning } : {}), ...(typeof item.isArchived === 'boolean' ? { isArchived: item.isArchived } : {}), ...(typeof lastActivityAt === 'number' && Number.isFinite(lastActivityAt) ? { lastActivityAt } : {}) }]
  })
}

type RepositoryFolders = Pick<GitRead, 'root' | 'worktrees'>
export type ChatIdentity = { session?: string; parentSession?: string; cwd: string }

/** CR5. The app lists sessions globally. The parent's folder widens the title
 * search for its child only, without adding unrelated chats to the Crew tree. */
export function titleLookup(git: RepositoryFolders, sessions: readonly AppSession[], beats: readonly Heartbeat[]) {
  const folders = [git.root, ...git.worktrees.map(tree => tree.path)]
  const listed = new Map(sessions.map(row => [row.session, row]))
  const parentFolders = new Map(sessions.map(row => [row.session, row.cwd]))
  for (const beat of beats) if (beat.session && !parentFolders.has(beat.session)) parentFolders.set(beat.session, beat.cwd)
  return (chat: ChatIdentity) => {
    const row = chat.session === undefined ? undefined : listed.get(chat.session)
    const parentId = chat.parentSession ?? (row && folders.some(path => samePath(path, row.cwd)) ? row.parentSession : undefined)
    const parent = parentId && parentFolders.get(parentId)
    const search = parent ? [...folders, parent] : folders
    const title = row && row.name !== row.session && search.some(path => samePath(path, row.cwd)) ? readableChatName(row.name) : undefined
    return { title, folders: search }
  }
}

/** Use desktop activity only when the newest heartbeat for that session has gone quiet. `listedAt`: when the app was asked for `sessions`. */
export function currentBeats(heartbeats: readonly Heartbeat[], sessions: readonly AppSession[], git: RepositoryFolders, now?: number, listedAt?: number) {
  const beats = new Map<string, Heartbeat>()
  for (const one of heartbeats) {
    const id = heartbeatActorId(one)
    if ((beats.get(id)?.at ?? -Infinity) <= one.at) beats.set(id, one)
  }
  const roots = [git.root, ...git.worktrees.map(tree => tree.path)]
  for (const row of sessions) {
    if (row.isRunning === undefined || row.isArchived) continue
    const id = heartbeatActorId(row)
    const beat = beats.get(id)
    if (!beat || !isInsideAny(row.cwd, [...roots, beat.cwd])) continue
    if (!beat.ended && (now === undefined || now - beat.at <= LAST_SEEN_MS)) continue
    // crew-4: a list older than the chat's last word still says it runs.
    if (row.isRunning && beat.ended && listedAt !== undefined && beat.at > listedAt) continue
    if (!row.isRunning && (row.lastActivityAt === undefined || row.lastActivityAt <= beat.at)) continue
    // An idle desktop reports when the turn ended; subsequent observations must not extend it.
    beats.set(id, { ...beat, cwd: row.cwd, branch: undefined, worktree: undefined,
      status: row.isRunning ? 'working' : 'idle', statusSince: row.lastActivityAt, at: (row.isRunning ? now : row.lastActivityAt) ?? beat.at, ended: undefined,
      activity: undefined, doing: undefined, lastToolSince: undefined, failure: undefined, asks: undefined, agents: [] })
  }
  return beats
}

/** T556: the app's rows of chats whose mod does not know its desktop id yet, by the actor id of their heartbeat: one row and one
 * heartbeat with the same folder and title. `self` is this chat's own observer while it has no id: a row that can be its own is never another chat. */
function unresolvedRows(rows: readonly AppSession[], beats: readonly Heartbeat[], self: string | undefined, now = 0): Map<string, AppSession> {
  const found = new Map<string, AppSession>()
  const waiting = beats.filter(beat => beat.session === undefined && !beat.ended && now - beat.at <= LAST_SEEN_MS)
  const titleOf = (name: string) => readableChatName(name)?.slice(0, 60)
  const isTitled = (row: AppSession, beat: Heartbeat) => samePath(row.cwd, beat.cwd) && titleOf(row.name) !== undefined && titleOf(row.name) === titleOf(beat.name)
  for (const beat of waiting) {
    if (beat.observer === self) continue
    const [row, ...more] = rows.filter(row => isTitled(row, beat))
    if (row !== undefined && more.length === 0 && !waiting.some(one => one !== beat && isTitled(row, one))) found.set(heartbeatActorId(beat), row)
  }
  const own = waiting.find(beat => beat.observer === self)
  if (own === undefined) return found
  const taken = new Set(found.values())
  // Its title can still be missing on either side. Of several rows the title counts first, then a turn that runs, then the latest use.
  const rank = (row: AppSession) => [Number(isTitled(row, own)), Number(row.isRunning === true), row.lastActivityAt ?? 0] as const
  const [row] = rows.filter(row => !taken.has(row) && samePath(row.cwd, own.cwd) &&
    (isTitled(row, own) || own.name === words.thisChat || titleOf(row.name) === undefined))
    .sort((a, b) => rank(b).reduce((order, value, i) => order || value - rank(a)[i]!, 0))
  if (row !== undefined) found.set(heartbeatActorId(own), row)
  return found
}

export function rosterOf(heartbeats: readonly Heartbeat[], sessions: readonly AppSession[], tickets: Tickets, git: Pick<GitRead, 'root' | 'worktrees' | 'trunk'> & Partial<Pick<GitRead, 'branches'>>, claimants: readonly string[] = [], now?: number, transcriptTitles?: ReadonlyMap<string, string>, codex: readonly CodexRun[] = [], previousCodex?: ReadonlyMap<string, Actor>, observer?: string, listedAt?: number): Roster {
  const beats = currentBeats(heartbeats, sessions, git, now, listedAt)
  const repoFolders = [git.root, ...git.worktrees.map(tree => tree.path)]
  const folders = [...repoFolders, ...[...beats.values()].map(one => one.cwd)]
  // #27: a chat started in a subfolder of the checkout or a worktree is here too.
  const here = sessions.filter(one => !one.isArchived && isInsideAny(one.cwd, folders))
  const listed = new Map(here.map(one => [one.session, one]))
  const known = new Set([...listed.keys(), ...heartbeats.flatMap(one => one.session === undefined ? [] : [one.session])])
  const parents = new Map<string, string>()
  const actors: Actor[] = []
  const strays: Roster['strays'] = []
  const stray = (actor: string, reason: StrayReason) => strays.push({ actor, reason, label: noDrift.stray[reason] })
  const shared = new Map<string, string[]>()
  const activeTickets = tickets.list.filter(one => one.state === 'open' && one.stage !== 'live')
  const root = tickets.orchestrator?.session
  const lookup = titleLookup(git, sessions, heartbeats)
  const runs = codex.flatMap(run => {
    const id = `codex:${run.id}`
    const previous = previousCodex?.get(id)
    const playback = codexPoseOf(run, now ?? run.mtime, previous?.codexPose)
    return playback === undefined ? [] : [{ id, run, previous, ...playback, ticket: tickets.isOn ? codexTicket(git, run.cwd, tickets.list) : undefined }]
  })
  const codexBranches = new Set(runs.flatMap(({ ticket }) => ticket?.branch === undefined ? [] : [ticket.branch]))
  const activity = new Map<string, { cwd: string; at: number }>()
  // T407 ruling A: a beat currentBeats rebuilt from desktop activity, or a no-mod row, carries no tool data.
  const fromMod = new Set(heartbeats)
  const noToolData = new Set<string>()
  const withoutBeat = here.filter(row => !beats.has(heartbeatActorId(row)))
  const unresolved = unresolvedRows(withoutBeat, [...beats.values()], observer, now)
  const folded = new Set(unresolved.values())
  for (const one of beats.values()) {
    if (!fromMod.has(one)) noToolData.add(heartbeatActorId(one))
    const { session } = one
    const row = session === undefined ? undefined : listed.get(session)
    const parent = one.parentSession ?? row?.parentSession
    if (session !== undefined && parent !== undefined && known.has(parent)) parents.set(session, parent)
    const branch = treeContaining(git.worktrees, one.cwd)?.branch ?? one.branch
    // A ticket the orchestrator holds for a Codex run is Codex's, not the orchestrator's own.
    const isOwn = (row: Tickets['list'][number]) => !(one.session === root && codexBranches.has(row.branch))
    const owned = session === undefined ? undefined :
      activeTickets.filter(row => row.owner?.session === session && isOwn(row)).sort((a, b) => b.owner!.since - a.owner!.since)[0]
    const beatTicket = activeTickets.find(row => row.id === one.ticket)
    // The newest ticket this chat took wins over an older one its heartbeat still names, unless it helps on someone else's.
    const helping = beatTicket !== undefined && beatTicket.owner?.session !== one.session && isOwn(beatTicket)
    const ticket = session === undefined ? undefined : helping ? one.ticket :
      owned?.id ?? (beatTicket !== undefined && !isOwn(beatTicket) ? undefined : one.ticket) ??
      activeTickets.find(row => branch !== undefined && row.branch === branch && isOwn(row))?.id
    const quiet = one.ended === true || now !== undefined && now - one.at > LAST_SEEN_MS
    if (session !== undefined && ticket !== undefined && !quiet) shared.set(ticket, [...(shared.get(ticket) ?? []), session])
    const id = heartbeatActorId(one)
    if (session !== undefined && !one.ended && isInsideAny(one.cwd, repoFolders)) {
      const at = row?.lastActivityAt ?? Math.max(one.statusSince ?? one.at, one.doing?.since ?? 0)
      activity.set(id, { cwd: one.cwd, at })
    }
    const name = lookup(one).title ?? (session === undefined ? undefined : transcriptTitles?.get(session)) ?? readableChatName(one.name) ?? readableChatName(one.roleName) ?? one.name
    const asks = one.asks
    const compactOnly = one.status === 'waiting-on-you' && session !== undefined && asks !== undefined &&
      asks.length > 0 && asks.every(ask => isCompactWaitId(session, ask.id))
    const status = quiet || compactOnly ? 'idle' : one.status
    actors.push({ id, kind: 'chat', session: one.session, name, status, statusSince: quiet ? one.at : one.statusSince, seenAt: one.at, worktree: one.worktree ?? one.cwd, branch, ticket, activity: quiet ? 'sleeping' : one.activity, doing: quiet ? undefined : one.doing, lastToolSince: one.lastToolSince, uses: one.uses, did: one.did, context: one.context, contextPercent: one.contextPercent, lastTestFailedAt: one.lastTestFailedAt,
      ...(one.spend === undefined ? {} : { spend: one.spend }) })
    if (session !== undefined && claimants.includes(session)) stray(id, 'second-orchestrator')
    if (one.rulesVersion !== RULES_VERSION) stray(id, 'old-rules')
    if (one.session !== root && ticket === undefined && one.status === 'working' && !quiet) stray(id, 'no-ticket')
    // A branch with nothing ahead of the trunk is a fresh worktree, not unlinked work.
    const ahead = git.branches === undefined ? 1 : git.branches.find(row => row.name === branch)?.ahead ?? 0
    if (branch !== undefined && branch !== git.trunk && ahead > 0 && !activeTickets.some(row => row.branch === branch)) stray(id, 'unlinked-branch')
    if (!quiet) for (const { type, ...helper } of one.agents) actors.push({
      ...helper, id: `agent:${session ?? id}:${helper.id}`, kind: 'agent', parent: id, seenAt: one.at,
      agentType: type, activity: helper.activity ?? helper.doing?.activity,
    })
  }
  for (const row of withoutBeat) {
    if (folded.has(row)) continue
    const { session, parentSession } = row
    if (parentSession !== undefined && known.has(parentSession)) parents.set(session, parentSession)
    const id = `chat:${session}`
    noToolData.add(id)
    if (isInsideAny(row.cwd, repoFolders)) activity.set(id, { cwd: row.cwd, at: row.lastActivityAt ?? (row.isRunning ? now ?? 0 : 0) })
    const name = lookup(row).title ?? transcriptTitles?.get(session) ?? row.name
    const branch = treeContaining(git.worktrees, row.cwd)?.branch
    // #27: the app saying it runs is as good as a beat now; without one Crew took the chat as gone.
    actors.push({ id, kind: 'chat', session, name, status: row.isRunning ? 'working' : 'idle', worktree: row.cwd,
      ...(branch === undefined ? {} : { branch }), ...(!row.isRunning && row.lastActivityAt !== undefined ? { statusSince: row.lastActivityAt, desktopActivityAt: row.lastActivityAt } : {}),
      ...(row.isRunning === true && now !== undefined ? { seenAt: now } : {}) })
    stray(id, 'no-mod')
  }
  for (const actor of actors) {
    const parentSession = unresolved.get(actor.id)?.parentSession
    if (parentSession !== undefined && known.has(parentSession)) actor.parent = `chat:${parentSession}`
    if (actor.session === undefined) continue
    const parent = parents.get(actor.session)
    if (parent !== undefined && parent !== actor.session) actor.parent = `chat:${parent}`
    const visited = new Set<string>()
    let ancestor: string | undefined = actor.session
    while (ancestor !== undefined && ancestor !== root && !visited.has(ancestor)) {
      visited.add(ancestor)
      ancestor = parents.get(ancestor)
    }
    if (root !== undefined && ancestor !== root) stray(actor.id, 'outside-family')
  }
  const chats = [...activity].sort(([a, one], [b, two]) => two.at - one.at || a.localeCompare(b))
  let nextCodexAt = Infinity
  for (const { id, run, previous, pose, nextAt, ticket } of runs) {
    const tree = codexTree(git, run.cwd)
    if (tree === undefined) continue
    const owner = ticket?.owner === undefined ? undefined : `chat:${ticket.owner.session}`
    const sameCwd = chats.find(([, chat]) => codexPath(chat.cwd) === codexPath(run.cwd))?.[0]
    const parent = owner !== undefined && activity.has(owner) ? owner : sameCwd ?? chats[0]?.[0]
    const timestamp = Date.parse(run.timestamp)
    const since = Number.isFinite(timestamp) ? timestamp : previous?.startedAt ?? run.mtime
    nextCodexAt = Math.min(nextCodexAt, nextAt)
    actors.push({ id, kind: 'agent', name: noDrift.codexName(ticket?.id), status: 'working',
      seenAt: run.mtime, startedAt: since, statusSince: since, branch: tree.branch, activity: 'typing', codexPose: pose,
      doing: { tool: 'agents', label: noDrift.codexTyping, since, activity: 'typing' },
      ...(ticket === undefined ? {} : { ticket: ticket.id }), ...(parent === undefined ? {} : { parent }) })
  }
  return { actors: actors.map(actor => rosterActor(actor, now, root, noToolData.has(actor.id))), orchestrator: tickets.orchestrator, strays,
    sharedTicket: [...shared].filter(([, sessions]) => sessions.length > 1).map(([ticket, sessions]) => ({ ticket, sessions })),
    ...(Number.isFinite(nextCodexAt) ? { nextCodexAt } : {}) }
}
