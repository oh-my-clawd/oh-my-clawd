import type { Actor, ToolFamily, Yard } from '../../types/yard.ts'
import { TOOL_FAMILIES } from '../../types/yard.ts'
import type { Crew, CrewChat, CrewContext, CrewFork, CrewLabel, CrewLayout, CrewLine, Stop, Unmanned } from '../../types/crew.ts'
import type { ChatContext } from '../events.ts'
import { rosterKey, type Roster } from '../roster.ts'
import { LAST_SEEN_MS } from '../heartbeat.ts'
import { askedByActor, chatLabel, oldestAskSince, waitsStopAt } from '../decisions.ts'
import { isFinished } from '../activity.ts'
import { heldOf, isOrchestrator, readableChatName } from '../names.ts'
import { critterAction } from './scene.ts'
import { bandOf, openWaits } from '../tickets.ts'
import { isEmptyAgentBranch } from '../git/parse.ts'
import { bandCard, captionLimits, crewLimits, crewWide, crewWords as cw, ellipsis, leadHat, noDrift, paneRowPx, thresholds, waitIsRed, words } from '../words.ts'
import { graphemes, textAdvance, textWidth } from './text-width.ts'

type CrewActor = Omit<Actor, 'seenAt'> & { seenAt?: number; context?: ChatContext }

const caption = crewLimits.caption
const captionBounds = {
  right: Math.ceil(caption.x + textWidth(cw.header, 'words', caption.weight, caption.font)) + caption.pad,
  bottom: caption.baseline + caption.pad,
}

/** The MCP result may carry the usage as structured data or as JSON text. */
export function crewUsageOf(value: unknown): CrewContext | undefined {
  if (typeof value === 'string') {
    try { return crewUsageOf(JSON.parse(value)) } catch { return undefined }
  }
  if (value === null || typeof value !== 'object') return undefined
  const { isError, context, structuredContent, content } = value as Record<string, unknown>
  if (isError === true) return undefined
  if (context !== null && typeof context === 'object') {
    const { tokensUsed, contextWindow, percentUsed, autoCompactsAtPercent } = context as Record<string, unknown>
    const number = (n: unknown, min = 0, max = Infinity) => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max ? n : undefined
    const tokens = number(tokensUsed), window = number(contextWindow, 1)
    const percent = number(percentUsed, 0, crewLimits.usagePercentMax), compactAt = number(autoCompactsAtPercent, 0, crewLimits.usagePercentMax)
    if (tokens !== undefined || percent !== undefined) return { tokens, window, percent, compactAt }
  }
  const structured = crewUsageOf(structuredContent)
  if (structured !== undefined) return structured
  if (Array.isArray(content)) for (const block of content) {
    const parsed = crewUsageOf(block?.text)
    if (parsed !== undefined) return parsed
  }
  return undefined
}

export function crewContextText(context: (CrewContext & ChatContext) | undefined): string | undefined {
  if (context === undefined) return undefined
  const { tokens, window, percent, compactAt } = context
  const bits = [
    tokens === undefined ? undefined : cw.contextTokens(tokens, window),
    percent === undefined ? undefined : cw.percent(Math.round(percent)),
    compactAt === undefined ? undefined : cw.compactAt(compactAt),
  ].filter(bit => bit !== undefined)
  return bits.length ? cw.context(bits.join(words.separator)) : undefined
}

/** CR3: a chat is named by its title; one with none, or whose name is a raw id, is "Chat 2573", dim. */
const chatName = (a: { name?: string; session?: string; id: string }): { name: string; dim?: true } => {
  const name = readableChatName(a.name)
  return name ? { name } : { name: chatLabel(undefined, a.session ?? a.id), dim: true }
}

const isHere = (a: CrewActor, current?: Actor) => a.kind === 'this-chat' || a.id === current?.id || (a.session !== undefined && a.session === current?.session)
const isQuiet = (a: CrewActor, now: number, waiting: boolean) => !waiting && a.status !== 'waiting-on-you' &&
  (a.seenAt === undefined || now - a.seenAt > LAST_SEEN_MS)

/** B12: this chat's direct children that Crew would show as working, newest first. T460: a seated chat the band first drew idle
 * at `heardIdle` stays seated as working for the band's pose hold from then, then has the helpers' happy done second. The hold runs
 * from when the band heard it, not from the turn end, because other chats are heard only on the store poll. */
export function chatsAtWork(yard: Yard, now = yard.at, heardIdle: ReadonlyMap<string, number> = new Map()): Actor[] {
  const current = yard.actors.find(a => a.kind === 'this-chat')
  const started = (yard.roster?.actors ?? yard.actors).filter(a => a.kind === 'chat' && a.parent !== undefined &&
    (a.parent === current?.id || current?.session !== undefined && a.parent === 'chat:' + current.session))
  if (!started.length) return started
  const waits = openWaits(yard.decisions)
  const activityAt = (a: Actor) => Math.max(a.doing?.since ?? 0, a.statusSince ?? a.seenAt ?? 0)
  const hold = bandCard.poseHold.holdMs
  const idleFor = (a: Actor) => a.status === 'idle' && heardIdle.has(a.id) ? now - heardIdle.get(a.id)! : Infinity
  return started.filter(a => (a.status === 'working' || idleFor(a) < hold + bandCard.finishMs) && !isQuiet(a,yard.at,false) &&
    !waits.some(d => askedByActor(d,a) || current !== undefined && isHere(a,current) && askedByActor(d,current)))
    .sort((a,b) => activityAt(b)-activityAt(a))
    .map(a => a.status === 'working' ? a : idleFor(a) < hold ? { ...a, status: 'working' as const }
      : { ...a, status: 'done' as const, statusSince: heardIdle.get(a.id)! + hold, doing: undefined })
}

export function crewOf(yard: Yard, liveContext: ReadonlyMap<string, CrewContext> = new Map(),
  home: ReadonlyMap<string, Actor> = new Map()): Crew {
  const roster = yard.roster
  const current = yard.actors.find(a => a.kind === 'this-chat')
  const actors = new Map((roster?.actors ?? yard.actors).map(a => [a.id, a]))
  // Live actors keep the helper-to-helper links. Heartbeats group the same
  // descendants under their chat, even when a parent helper has finished.
  const lead = roster?.actors.find(a => isHere(a, current))
  const parent = lead?.id ?? (current && (roster ? rosterKey(current, current.session) : current.id))
  const chatId = (a: Actor) => a.kind === 'this-chat' && parent ? parent : a.id
  const agents = yard.actors.filter(a => a.kind === 'agent')
  const children = Map.groupBy(agents, a => a.parent)
  const liveChats = yard.actors.filter(a => a.kind !== 'agent')
  const chatByActor = new Map(liveChats.map(a => [a.id, chatId(a)]))
  for (const [id, chat] of chatByActor) {
    for (const child of children.get(id) ?? []) {
      if (!chatByActor.has(child.id)) chatByActor.set(child.id, chat)
    }
  }
  const chatParent = (helper: Actor) => helper.parent && (chatByActor.get(helper.parent) ?? helper.parent)
  // Live helper reports may reach the band before a roster heartbeat. Match
  // both spellings of the current chat and its helper before adding a row.
  if (roster) {
    const parents = new Set(agents.filter(a => a.status === 'working' || a.status === 'waiting-on-you').map(chatParent))
    for (const actor of yard.actors) {
      if (roster.actors.length && actor.kind !== 'agent' && !parents.has(chatId(actor)) &&
        !(actor.session && parents.has('chat:' + actor.session))) continue
      const key = actor.kind === 'this-chat' ? chatId(actor) : rosterKey(actor, current?.session)
      const prior = actors.get(key) ?? actors.get(actor.id)
      if (prior && !(actor.kind === 'agent' && actor.status === 'working' &&
        prior.status !== 'working' && (actor.seenAt ?? yard.at) >= (prior.seenAt ?? 0))) continue
      const id = prior?.id ?? key
      actors.set(id, { ...actor, id, parent: actor.parent === 'this-chat' ? parent : actor.parent })
    }
  }
  const cast = [...actors.values()]
  const floor = cast.filter(a => a.kind === 'agent' && (a.status === 'working' || a.status === 'waiting-on-you' || home.has(a.id)))
  const present = new Set(floor.map(a => a.id))
  for (const actor of home.values()) if (!present.has(actor.id)) floor.push(actor)
  const helpersByChat = Map.groupBy(floor, chatParent)
  const people: CrewActor[] = cast.filter(a => a.kind !== 'agent')
  const appointment = roster === undefined ? yard.tickets?.orchestrator : roster.orchestrator
  const root: CrewActor | undefined = appointment === undefined || appointment.session === ''
    ? undefined
    : people.find(a => isOrchestrator(yard, a)) ?? {
      id: `chat:${appointment.session}`, kind: 'chat' as const, session: appointment.session,
      name: appointment.name ?? appointment.session, status: 'idle' as const, seenAt: undefined,
    }
  // T154: every open question counted by the band leaves the asker's seat empty, including folded rows.
  const band = bandOf(yard, Infinity)
  const inBand = new Set(band.kind === 'busy' ? band.rows.filter(row => !row.isGit).map(row => row.decision) : [])
  const castInBand = new Set(yard.actors.filter(a => a.kind === 'chat').map(a => a.id))
  const waits = openWaits(yard.decisions)
  const reasons = new Map<string, Roster['strays']>()
  for (const reason of roster?.strays ?? []) reasons.set(reason.actor, [...(reasons.get(reason.actor) ?? []), reason])
  const shared = new Map<string, string>()
  for (const one of roster?.sharedTicket ?? []) for (const session of one.sessions) shared.set(session, one.ticket)
  const open = yard.tickets?.list.filter(t => t.state === 'open') ?? []

  const all = (root === undefined ? people : [root, ...people.filter(a => a !== root)]).map((a): CrewChat => {
    const here = isHere(a,current)
    // A reported asker owns the question. Session identifies older questions
    // without an asker, except for git waits where session names the recipient.
    const seats = here && current !== undefined ? [a, current] : [a]
    const ownWaits = waits.filter(d => seats.some(seat => askedByActor(d, seat)))
    const bandWait = ownWaits.find(d => inBand.has(d.id))
    const wait = bandWait?.isBlocking ? bandWait : ownWaits.find(d => d.isBlocking) ?? bandWait ?? ownWaits[0]
    const quiet = isQuiet(a,yard.at,wait !== undefined)
    const state = quiet ? 'dormant' : wait || a.status === 'waiting-on-you' ? 'waiting' : a.status === 'working' ? 'working' : 'dormant'
    const actor = here && current ? current : a
    const held = a.look === 'plain' ? undefined : a.look ?? heldOf(a)
    const askSince = oldestAskSince(ownWaits, ...seats)
    const directorAction = state === 'working' && a === root &&
      (actor.moveSince === undefined ? critterAction('working', 0, actor.doing, actor.activity) : actor.move) === 'typing'
    const readingRoot = a === root && leadHat(held) === 'h-beret' && actor.move === 'reading' && actor.moveSince !== undefined
    const since = wait?.since ?? a.statusSince ?? a.seenAt
    const seen = quiet ? a.seenAt : a.statusSince ?? a.seenAt
    const took = a.ticket === undefined
      ? a.session === undefined ? undefined : open.find(t => (a.branch !== undefined && t.branch === a.branch) || t.owner?.session === a.session)
      : open.find(t => t.id === a.ticket)
    const strays = (reasons.get(a.id) ?? []).map(one => one.reason === 'outside-family' ? cw.outside : one.label)
    const fallback = a.context === undefined && a.contextPercent === undefined ? undefined : { ...a.context, percent: a.context?.percent ?? a.contextPercent }
    const live = a.session === undefined ? undefined : liveContext.get(a.session)
    const context = live === undefined || fallback?.autoCompactThreshold === undefined ? live ?? fallback : {
      ...live, tokens: live.tokens ?? fallback.tokens, autoCompactThreshold: fallback.autoCompactThreshold,
    }
    const tools = (Object.entries(a.uses ?? {}) as [ToolFamily, number][])
      .filter(([tool, count]) => TOOL_FAMILIES.includes(tool) && count > 0).sort((a, b) => b[1] - a[1]).slice(0, crewLimits.tools)
    const helpers = helpersByChat.get(a.id) ?? []
    return {
      id: a.id, session: a.session, parent: a.parent,
      ...(a.seenAt !== undefined && yard.at - a.seenAt >= crewLimits.meter.coldMs ? { cold: true } : {}),
      ...(a.look === undefined ? chatName(a) : { name:a.name, dim:a.unnamed }), root: a === root, here,
      quiet, nightcap: seen !== undefined && yard.at - seen >= thresholds.nightcapMinutes * thresholds.minuteMs,
      state, away: !here && bandWait?.askedBy === a.id && castInBand.has(a.id), platform: !here && wait !== undefined,
      wait: wait?.title,
      ...(held === undefined ? {} : { held }), ...(askSince === undefined ? {} : { askSince }),
      ...(directorAction ? { directorAction: true as const } : {}),
      red: waitIsRed(yard.at,waitsStopAt(ownWaits,[here && current ? current : a])),
      tool: a.doing?.tool ?? (wait === undefined ? 'model' : tools[0]?.[0] ?? 'you'),
      ticket: a.ticket ?? took?.id, title: took?.title, branch: a.branch ?? (a === root ? yard.repo.trunk : undefined),
      did: a.did ?? a.doing?.label, ago: since === undefined ? undefined : cw.time(yard.at - since), seen: seen === undefined ? undefined : cw.time(yard.at - seen),
      // T556: a finished helper that is just landing takes a free seat, and is never counted in "+N".
      helpers: Math.max(helpers.filter(one => !isFinished(one)).length, Math.min(helpers.length, crewLimits.helpers)), helperActors: helpers.map(({id,name,look,move,moveSince,codexPose}) =>
        ({id,name,look,move,moveSince,...(codexPose === undefined ? {} : {codexPose})})),
      ...(state === 'working' && (readingRoot || !here && a !== root) ? { move:actor.move, moveSince:actor.moveSince } : {}),
      tools,
      shared: a.session === undefined ? undefined : shared.get(a.session), context, strays,
      ...(a.spend === undefined ? {} : { spend: a.spend }),
    }
  })
  const chats = all.filter(c => c.root || !c.quiet || c.helpers > 0)
  const byId = new Map(all.map(c => [c.id, c]))
  const visible = new Set(chats.map(c => c.id))
  for (const chat of chats) {
    const visited = new Set([chat.id])
    let parent = chat.parent
    while (parent !== undefined && !visible.has(parent) && !visited.has(parent)) {
      visited.add(parent)
      parent = byId.get(parent)?.parent
    }
    chat.parent = parent === undefined || visited.has(parent) ? undefined : parent
  }
  const manned = new Set(chats.filter(c => !c.quiet).map(c => c.branch))
  const branchNames = new Set<string>()
  let staleBranches = 0
  const unmanned = yard.work.flatMap(work => work.branches.flatMap(branch => {
    if (work.stage === 'live' || branch.name === yard.repo.trunk || isEmptyAgentBranch(branch.name, branch.ahead) || manned.has(branch.name) || branchNames.has(branch.name)) return []
    branchNames.add(branch.name)
    if (branch.updatedAt === undefined || yard.at - branch.updatedAt >= crewLimits.branchAgeMs) {
      staleBranches++
      return []
    }
    return [{ branch: branch.name, ago: cw.time(yard.at - branch.updatedAt) }]
  }))
  const gone = people.filter(a => !visible.has(a.id) && a.seenAt !== undefined && yard.at - a.seenAt < crewLimits.chatAgeMs).length
  return { root: chats.find(c => c.root), chats, unmanned, gone, staleBranches, at:yard.at }
}

export function crewSecond(c: CrewChat): string {
  if (c.state === 'waiting') return [cw.waits(c.wait ?? noDrift.question), c.ago].filter(Boolean).join(words.separator)
  if (c.state === 'dormant') return [c.seen && (c.here && !c.quiet ? cw.idle(c.seen) : cw.seen(c.seen)), c.did].filter(Boolean).join(words.separator)
  return [c.ticket ? [c.ticket, c.title].filter(Boolean).join(' ') : c.branch, ...crewWorkingTail(c)].filter(Boolean).join(words.separator)
}

const crewWorkingTail = (c: CrewChat): string[] => [c.did, c.ago].filter(part => part !== undefined)
const branchAdvance = (name: string) => crewText(name, 11, 400, true)
const branchTail = (tail: string) => words.separator.trimStart() + tail
export const unmannedWords = (u: Unmanned): string[] => [cw.nobody, ...(u.ago === undefined ? [] : [cw.lastCommit(u.ago)])]
const crewText = (s: string, size = 11.5, weight = 600, mono = false) => textAdvance(s, mono ? 'git' : 'words', weight, size)
function fitCrewText(s: string, room: number, size = 11.5, weight = 600, mono = false): string {
  if (crewText(s, size, weight, mono) <= room) return s
  if (crewText(ellipsis, size, weight, mono) > room) return ''
  const chars = graphemes(s)
  let low = 0, high = chars.length
  while (high - low > 1) {
    const n = Math.floor((high + low) / 2)
    if (crewText(chars.slice(0, n).join('') + ellipsis, size, weight, mono) <= room) low = n
    else high = n
  }
  return chars.slice(0, low).join('').trimEnd() + ellipsis
}

// Round nineteen's group measures. The text starts after the largest cast
// pose, tool, signal and helper cluster that actually stands at this stop.
const crewScale = 3
const crewHand = 4
const crewTile = 16
const crewHelperCount = (c: CrewChat) => c.helpers
export function crewGroupWidth(c: CrewChat): number {
  const helpers = crewHelperCount(c)
  return 11 * crewScale + crewHand + crewTile + (c.state === 'waiting' ? 16 : 0)
    + (helpers ? 5 + (11 * (crewScale - 1) + 2) * Math.min(helpers, crewLimits.helpers) : 0)
    + (helpers > crewLimits.helpers ? 3 + crewText(cw.more(helpers - crewLimits.helpers), 10.5, 400) : 0)
}
const crewTextX = (c: CrewChat, x: number): number => x + 8 + crewGroupWidth(c) + 10
const branchRoomTo = (edge: number, textX: number) => Math.max(0, edge - textX - crewLimits.branchAir)
const crewHereWidth = (c: CrewChat): number => c.here ? crewText(cw.here, 10.5) + 10 : 0

const meter = crewLimits.meter
function meterLabel(chat: CrewChat): string {
  return [chat.spend === undefined ? undefined : cw.shortSpend(chat.spend), chat.cold && cw.cold].filter(Boolean).join(' ')
}

function visibleStops(layout: CrewLayout): Stop[] {
  const stops = layout.lines.flatMap(line => 'stops' in line ? line.stops : [])
  if (layout.root) stops.push(layout.root)
  return stops
}

// Give the name and "you are here" their original space. Use only what is left on the line.
function addMeters(layout: CrewLayout): CrewLayout {
  const stops = visibleStops(layout)
  const total = stops.reduce((sum, stop) => sum + (stop.chat.spend ?? 0), 0)
  for (const stop of stops) {
    const { spend } = stop.chat
    let value = meterLabel(stop.chat)
    if (!value) continue
    const name = stop.labels[0]!
    const here = stop.labels.find(label => label.tone === 'here')
    let x = here ? here.x + crewText(here.value, here.size) : name.x + crewText(name.value)
    x += meter.tagGap
    const room = stop.textX + stop.room - x
    const labelWidth = crewText(value, meter.tagFont, 400)
    if (spend !== undefined && room >= meter.width + meter.tagGap + labelWidth) {
      stop.bar = { x, y: name.y - meter.baseline, width: meter.width, share: total ? spend / total : 0 }
      x += meter.width + meter.tagGap
    } else if (room < labelWidth) {
      if (!stop.chat.cold || room < crewText(cw.cold, meter.tagFont, 400)) continue
      value = cw.cold
    }
    stop.labels.push({ value, x, y: name.y, tone: stop.chat.cold ? 'faint' : 'muted', size: meter.tagFont })
  }
  return layout
}

function desiredNameRoom(c: CrewChat): number {
  const label = meterLabel(c)
  if (!label) return 0
  return Math.ceil(crewText(c.name) + crewHereWidth(c) + meter.tagGap + crewText(label, meter.tagFont, 400)
    + (c.spend === undefined ? 0 : meter.width + meter.tagGap))
}

const fixed = (c: CrewChat) => crewTextX(c, 0) + 26
const endPad = 26
const housekeeping = (c: CrewChat, outside = false) => c.strays[0] ?? (outside ? cw.outside : undefined)
const crewExtra = (c: CrewChat, outside = false) => c.state === 'waiting'
  ? (c.wait === undefined ? undefined : housekeeping(c, outside)) ?? c.did
  : undefined
const natural = (c: CrewChat, outside = false) => Math.ceil(Math.max(crewText(c.name) + crewHereWidth(c),
  c.state === 'working' && !c.ticket && c.branch
    ? branchAdvance(c.branch) + (crewWorkingTail(c).length ? crewLimits.branchAir + crewText(branchTail(crewWorkingTail(c).join(words.separator)), 11.5, 400) : 0)
    : crewText(crewSecond(c), 11.5, c.state === 'waiting' ? 600 : 400) + (c.ticket && c.state === 'working' ? 14 : 0),
  crewText(!outside && c.wait === undefined ? housekeeping(c) ?? '' : '', 11.5, 400),
  crewText(crewExtra(c, outside) ?? '', 10.5, 400), c.tools.length * 16))

function workingLine(c: CrewChat, x: number, y: number, room: number, branchRoom: number): Pick<Stop, 'labels' | 'chip'> {
  const tail = crewWorkingTail(c).join(words.separator)
  if (c.ticket === undefined) {
    const branch = fitCrewText(c.branch ?? '', branchRoom, 11, 400, true)
    const advance = branch ? Math.ceil(branchAdvance(branch)) + crewLimits.branchAir : 0
    const detail = branch && tail ? branchTail(tail) : tail
    return { labels: [
      { value: branch, x, y, tone: 'muted', mono: true, size: 11 },
      { value: fitCrewText(detail, room - advance, 11.5, 400), x: x + advance, y, tone: 'muted' },
    ] }
  }
  const onRoom = room - (tail ? crewText(words.separator + tail, 11.5, 400) : 0)
  const id = fitCrewText(c.ticket, onRoom - 8, 10.5, 400, true)
  const chip = !id ? undefined : { id, x, y, width: Math.ceil(crewText(id, 10.5, 400, true)) + 8 }
  const size = 11.5, mono = false
  const label = fitCrewText(c.title ?? '', onRoom - (chip ? chip.width + 5 : 0), size, 400)
  const labelOffset = chip === undefined ? 0 : chip.width + (label ? 5 : 0)
  const onWidth = labelOffset + Math.ceil(crewText(label, size, 400, mono))
  const rest = onWidth && tail ? words.separator + tail : tail
  return {
    chip,
    labels: [
      { value: label, x: x + labelOffset, y, tone: 'muted', mono, size },
      { value: fitCrewText(rest, room - onWidth, 11.5, 400), x: x + onWidth, y, tone: 'muted' },
    ],
  }
}

/** `slim` (T122): an idle chat of a crowded wide pane is one line, the figure and its name. */
function placeStop(c: CrewChat, x: number, y: number, room: number, siding = false, outside = false, slim = false, branchRoom = room): Stop {
  const textX = crewTextX(c, x)
  const here = c.here && !siding
  const nameRoom = room - (here ? crewHereWidth(c) : 0)
  const name = fitCrewText(c.name, nameRoom)
  const extra = slim ? '' : fitCrewText(crewExtra(c, outside) ?? '', room, 10.5, 400)
  const lastLine = y - 8
  const base = extra ? lastLine - crewLimits.labelPitch : lastLine
  const nameY = slim ? lastLine : base - crewLimits.labelPitch
  const labels: CrewLabel[] = [{ value: name, x: textX, y: nameY, tone: c.dim || c.cold ? 'faint' : outside ? 'name' : c.state === 'dormant' || siding ? 'muted' : 'name', weight: 600 }]
  if (here) labels.push({ value: cw.here, x: textX + crewText(name) + 10, y: nameY, tone: 'here', size: 10.5, weight: 600 })
  const reason = c.wait === undefined ? housekeeping(c, outside) : undefined
  const second = crewSecond(c)
  let chip: Stop['chip']
  if (slim) {
    // no second line
  } else if (reason !== undefined) {
    labels.push({ value: fitCrewText(reason, room, 11.5, 400), x: textX, y: base, tone: 'muted' })
  } else if (c.state === 'dormant') {
    labels.push({ value: fitCrewText(second, room, 11.5, 400), x: textX, y: base, tone: 'faint' })
  } else if (c.state === 'waiting') {
    const tone = c.red ? 'stop' : c.wait === undefined && siding ? 'muted' : 'wait'
    labels.push({ value: fitCrewText(second, room), x: textX, y: base, tone, weight: 600 })
  } else {
    const line = workingLine(c, textX, base, room, branchRoom)
    labels.push(...line.labels)
    chip = line.chip
  }
  if (extra) labels.push({ value: extra, x: textX, y: lastLine, tone: 'muted', size: 10.5 })
  const helpers = crewHelperCount(c)
  return {
    chat: c, x, y, room, textX, groupWidth: crewGroupWidth(c),
    helpers: Math.min(helpers, crewLimits.helpers),
    moreHelpers: helpers > crewLimits.helpers ? cw.more(helpers - crewLimits.helpers) : undefined,
    hover: crewStopText(c), labels, chip, ...(slim ? { slim: true as const } : {}),
  }
}

/** CR4: rows keep their distance: the pitch is at least 56 px, and a row's chip and tools clear the next row's name by 4 px or more. */
export const crewPitch = 64
/**
 * CR1 to CR3: one tree. The orchestrator is the root at the vertical middle of the map; each row of the fan leaves it alternately above and
 * below (the family first, then branches with nobody, then the chats not started from here, outermost). A chat's own started chats stand
 * on its row, further right. Every chat hangs from the root; one that was not started from here has a dashed line and says so.
 */
// Every text keeps clear of the pane's top edge (4 px below it, measured at its cap height); a tall root label drops the whole tree.
export function crewLayout(crew: Crew, width: number, minHeight: number = crewLimits.svgHeight): CrewLayout {
  return addMeters(treeLayout(crew, width, minHeight))
}

function treeLayout(crew: Crew, width: number, minHeight: number): CrewLayout {
  if (width >= crewWide.minWidth && minHeight < crewWide.maxHeight) return alone(wideLaidOut(crew, width, minHeight))
  const fit: Fit = { under: new Set(), rootRoom: Infinity }
  let first = laidOut(crew, width, minHeight, 0, false, fit)
  for (let pass = 0; pass <= crew.chats.length && refit(first, fit); pass++) first = laidOut(crew, width, minHeight, 0, false, fit)
  const stops = visibleStops(first)
  let expand = false
  if (stops.some(s => s.room < desiredNameRoom(s.chat))) {
    // Narrow chains share a line. Extend an upstream stop only if every downstream name still fits as before.
    const wider = laidOut(crew, width, minHeight, 0, true, fit)
    expand = visibleStops(wider).every((s, i) => {
      const name = s.labels[0]!.value, before = stops[i]!.labels[0]!.value
      return name === before || name === s.chat.name || name.length > before.length
    })
    if (expand) first = wider
  }
  const labels = [...(first.root?.labels ?? []), ...first.lines.flatMap(line => 'labels' in line ? line.labels : line.stops.flatMap(stop => stop.labels))]
  const topmost = Math.min(...labels.map(label => label.y - (label.size ?? 11.5) * crewLimits.capHeight))
  return alone(topmost >= crewLimits.topClear ? first : laidOut(crew, width, minHeight, Math.ceil(crewLimits.topClear - topmost), expand, fit))
}

/** T492: the chats that start their own row under their starter, and the most room the root's text may take. */
type Fit = { under: Set<string>; rootRoom: number }
const nameRoomOf = (s: Stop) => s.room - (s.labels.some(label => label.tone === 'here') ? crewHereWidth(s.chat) : 0)
const shortName = (s: Stop) => nameRoomOf(s) < Math.min(crewLimits.nameRoom, crewText(s.chat.name))

/** T492: a chat whose name would get less than `nameRoom` leaves its starter's row for one of its own under it; a row's first chat still
 *  short of it takes the root's text room, down to the root's own. Says whether the fit changed, so the layout runs again. */
function refit(layout: CrewLayout, fit: Fit): boolean {
  const short = layout.lines.flatMap(line => 'stops' in line ? line.stops.map((stop, i) => ({ stop, own: i === 0 && line.from === undefined })) : [])
    .filter(({ stop }) => shortName(stop))
  const moving = short.filter(({ stop, own }) => !own && !fit.under.has(stop.chat.id))
  for (const { stop } of moving) fit.under.add(stop.chat.id)
  const root = layout.root
  if (moving.length || !short.length || root === undefined) return moving.length > 0
  const need = Math.max(...short.map(({ stop }) => crewLimits.nameRoom - nameRoomOf(stop)))
  const room = Math.max(Math.ceil(crewLimits.nameRoom + crewHereWidth(root.chat)), root.room - Math.ceil(need))
  if (room >= root.room) return false
  fit.rootRoom = room
  return true
}

/** The footer line at the picture's foot (T111 F1: never a zero), and where its "+N more" stands when no note row says it (T492). */
export function crewFooter(crew: Crew, layout: CrewLayout): { text: string; y: number; more?: { x: number; w: number } } {
  const more = layout.more && !layout.lines.some(line => line.kind === 'note') ? cw.moreRows(layout.more) : undefined
  const before = [crew.gone > 0 && cw.gone(crew.gone), crew.staleBranches && cw.unmanned(crew.staleBranches)].filter(Boolean).join(words.separator)
  const text = [before, more].filter(Boolean).join(words.separator), y = layout.height - 14
  if (more === undefined) return { text, y }
  return { text, y, more: { x: crewWide.footerText + (before ? crewText(before + words.separator, 11.5, 400) : 0), w: Math.ceil(crewText(more, 11.5, 400)) } }
}

/** T492: every drawn chat shows its whole name or `nameLetters` letters of it; else the pane shows the words list. */
export function crewNamesRead(layout: CrewLayout): boolean {
  return visibleStops(layout).every(({ chat, labels }) => labels[0]!.value === chat.name || graphemes(labels[0]!.value).length - 1 >= crewLimits.nameLetters)
}

/** T111 F4: the orchestrator alone stands at the left at mid-height, with one muted line to its right and no line over empty columns. */
function alone(layout: CrewLayout): CrewLayout {
  if (layout.root === undefined || layout.lines.length > 0) return layout
  const rest = layout
  // The caption's size and colour, so the line reads as the caption does.
  const value = fitCrewText(cw.alone, layout.width - layout.start - endPad, captionLimits.font, 400)
  return { ...rest, root: { ...layout.root, labels: [...layout.root.labels, { value, x: layout.start, y: layout.middle + 4, tone: 'muted', size: captionLimits.font }] } }
}

/** A fork's rail leaves its parent's row this far left of the fork's own stop. */
const forkRun = 34

function laidOut(crew: Crew, width: number, minHeight: number, drop: number, expand = false, fit?: Fit): CrewLayout {
  const root = crew.root
  const wantedRoom = (c: CrewChat, outside = false) => Math.max(natural(c, outside), expand ? desiredNameRoom(c) : 0)
  const rootRoom = root === undefined ? 0 : Math.min(fit?.rootRoom ?? Infinity, 320, wantedRoom(root), Math.max(0, Math.floor(width / 2) - fixed(root)))
  const joint = root === undefined ? 20 : 20 + fixed(root) + rootRoom - 12
  const start = joint + 60
  const children = new Map<string | undefined, CrewChat[]>()
  for (const c of crew.chats) if (!c.root) children.set(c.parent, [...(children.get(c.parent) ?? []), c])

  // CR6: a row is a chain, each chat started by the one before. A second child of a chat is a row of its own that forks from it.
  // T492: an `under` fork starts under its starter, not under the starter's next chat.
  type Chain = { kind: 'family' | 'stray'; chats: CrewChat[]; forks: Chain[]; parent?: Chain; at: number; y: number; under: boolean }
  type Siding = { kind: 'unmanned'; branch: Unmanned; y: number }
  const firstOutside = (row: Chain, i: number) => row.kind === 'stray' && row.parent === undefined && i === 0
  // N11: the name lifts to make room for the small last line, and tool tiles can reach below the rail.
  const rowReach = (row: Chain | Siding) => row.kind === 'unmanned'
    ? { above: 20 + crewLimits.labelPitch, below: -3 }
    : { above: Math.max(...row.chats.map((c, i) => 20 + crewLimits.labelPitch * (crewExtra(c, firstOutside(row, i)) ? 2 : 1))),
      below: row.chats.some(c => c.tools.length) ? 16 : -3 }
  const visited = new Set<string>()
  function chain(first: CrewChat, kind: Chain['kind'], parent?: Chain, at = 0, under = false): Chain {
    const row: Chain = { kind, chats: [first], forks: [], parent, at, y: 0, under }
    visited.add(first.id)
    for (let c = first; ;) {
      const kids = (children.get(c.id) ?? []).filter(k => !visited.has(k.id))
      const next = kids.find(k => !fit?.under.has(k.id)), starter = row.chats.length - 1
      if (next !== undefined) {
        visited.add(next.id)
        row.chats.push(next)
      }
      for (const k of kids) if (k !== next && !visited.has(k.id)) row.forks.push(chain(k, kind, row, starter, !!fit?.under.has(k.id)))
      if (next === undefined) return row
      c = next
    }
  }
  // Forks from a later stop sit nearer their parent row, so no fork's rail crosses another's.
  const flat = (row: Chain): Chain[] => [row, ...[...row.forks].sort((a, b) => b.at - a.at).flatMap(flat)]
  const family = root === undefined ? [] : (children.get(root.id) ?? []).flatMap(c => visited.has(c.id) ? [] : [flat(chain(c, 'family'))])
  const outside = [...(children.get(undefined) ?? []), ...crew.chats].filter(c => !c.root && !visited.has(c.id))
    .flatMap(c => visited.has(c.id) ? [] : [flat(chain(c, 'stray'))])
  const blocks: (Chain | Siding)[][] = [...family, ...crew.unmanned.map((branch): Siding[] => [{ kind: 'unmanned', branch, y: 0 }]), ...outside]
  let spare = crewLimits.rows - Number(root !== undefined), more = 0
  const shown: (Chain | Siding)[][] = []
  for (const block of blocks) {
    const take = block.slice(0, Math.max(0, spare))
    spare -= take.length
    if (take.length) shown.push(take)
    more += block.slice(take.length).reduce((sum, row) => sum + (row.kind === 'unmanned' ? 1 : row.chats.length), 0)
  }

  // Slots round the root: 0, -1, +1, -2, +2 ... (an even number sits half a pitch off the root), the nearest to the root first.
  const slots = shown.map((_, i) => i - (shown.length - 1) / 2).sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)
  const blockSlots = root === undefined ? shown.map((_, i) => i) : slots
  const top = (root?.state === 'waiting' ? 63 : 52) + drop
  // N11: a row clears the one above by 64 px, or by what its boxes need to keep rowAir between them.
  let y = top, before: Chain | Siding | undefined
  for (const at of shown.map((_, i) => i).sort((a, b) => blockSlots[a]! - blockSlots[b]!)) for (const item of shown[at]!) {
    if (before !== undefined) y = Math.max(y + crewPitch, y + rowReach(before).below + rowReach(item).above + crewLimits.rowAir)
    item.y = y
    before = item
  }
  const all = shown.flat()
  // T111: the orchestrator alone (a new repository) has no rows to centre on.
  const middle = root === undefined || all.length === 0 ? top : Math.round((Math.min(...all.map(item => item.y)) + Math.max(...all.map(item => item.y))) / 2)
  const lines: CrewLine[] = []
  const placed = new Map<Chain, CrewLine & { stops: Stop[] }>()
  for (const item of all) {
    const { y } = item
    if (item.kind === 'unmanned') {
      const branch = item.branch
      const x = start + 8 + 53 + 10, room = width - x - endPad
      const description = unmannedWords(branch)
      const end = Math.min(width - endPad, x + Math.max(crewText(branch.branch, 11, 400, true), crewText(description.join(words.separator), 11.5, 400)) + 12)
      const label = fitCrewText(description[0], room, 11.5, 400)
      const labelWidth = crewText(label, 11.5, 400)
      const labels: CrewLabel[] = [
        { value: fitCrewText(branch.branch, room, 11, 400, true), x, y: y - 8 - crewLimits.labelPitch, tone: 'muted', size: 11, mono: true },
        { value: label, x, y: y - 8, tone: 'muted' },
      ]
      if (description[1]) labels.push({ value: fitCrewText(words.separator + description[1], room - labelWidth, 11.5, 400), x: x + labelWidth, y: y - 8, tone: 'faint' })
      lines.push({ kind: 'unmanned', branch, y, end, labels, hover: [branch.branch, ...description].join(words.separator) })
      continue
    }
    const stops: Stop[] = []
    const parent = item.parent && placed.get(item.parent)
    let x = parent ? Math.min(parent.stops[item.at + (item.under ? 0 : 1)]!.x + (item.under ? forkRun : 0), width - endPad - 60) : start, end = width - endPad - 14
    const from: CrewFork | undefined = parent ? { of: parent.stops[item.at]!.chat.id, x: x - forkRun, y: parent.y, entry: x - 12 } : undefined
    item.chats.forEach((chat, at) => {
      const last = at === item.chats.length - 1
      const full = Math.max(0, width - endPad - x - fixed(chat))
      const outside = firstOutside(item, at)
      const wanted = wantedRoom(chat, outside)
      const room = last ? full : Math.min(full, Math.max(60, wanted))
      const used = Math.min(room, wanted)
      const textX = crewTextX(chat, x)
      const next = textX + used + 36
      const branchRoom = branchRoomTo(last ? width - endPad : next, textX)
      const stop = placeStop(chat, x, y, room, item.kind === 'stray' || chat.strays.length > 0, outside, false, branchRoom)
      stops.push(stop)
      if (last) end = Math.min(width - endPad - 14, Math.round(stop.textX + used + 30))
      else x = next
    })
    const line = { kind: item.kind, stops, y, end, ...(from ? { from } : {}) }
    placed.set(item, line)
    lines.push(line)
  }
  const bottom = Math.max(middle, ...lines.map(line => line.y))
  const height = Math.max(minHeight, Math.ceil((bottom + 27) / paneRowPx) * paneRowPx)
  return { width, height, joint, start, middle, captionBounds, scale: crewScale, hand: crewHand, tile: crewTile,
    root: root && placeStop(root, 20, middle, rootRoom, false, false, false, branchRoomTo(joint, crewTextX(root, 20))), lines, more }
}

/**
 * CR7 (T122): a wide, short pane grows the tree sideways, one column per generation, as the 0.12.1 fan did: the root at the left at the middle of
 * the height, each parent at the middle of its own children, children leaving it upwards and downwards, an only child straight on. A branch runs
 * along its parent's line and bends in the last stretch before its column. Children come working first, then waiting on the person, then idle,
 * then one line for the branches with nobody. A short pane is fitted in this order: rows at the least pitch that keeps their text clear; idle
 * chats down to one line; only then does the picture grow taller than the pane (the root stays at the middle while the top allows it).
 */
function wideLaidOut(crew: Crew, width: number, height: number): CrewLayout {
  const root = crew.root
  let rootRoom = root === undefined ? 0 : Math.min(320, natural(root), Math.max(0, Math.floor(width / 2) - fixed(root)))
  let joint = root === undefined ? 20 : 20 + fixed(root) + rootRoom - 12
  let start = joint + crewWide.bend + crewWide.entry
  const children = new Map<string | undefined, CrewChat[]>()
  for (const c of crew.chats) if (!c.root) children.set(c.parent, [...(children.get(c.parent) ?? []), c])

  type Cell = { chat: CrewChat; stray: boolean; top: boolean } | { note: string; hover: string }
  type Node = { cell: Cell; kids: Node[]; depth: number; y: number; slim: boolean }
  const rank = (n: Node) => 'chat' in n.cell ? ['working', 'waiting', 'dormant'].indexOf(n.cell.chat.state) : 3
  const visited = new Set<string>()
  const grow = (chat: CrewChat, stray: boolean, depth: number): Node => {
    visited.add(chat.id)
    const kids: Node[] = []
    for (const k of children.get(chat.id) ?? []) if (!visited.has(k.id)) kids.push(grow(k, stray, depth + 1))
    return { cell: { chat, stray, top: depth === 1 }, kids: kids.sort((a, b) => rank(a) - rank(b)), depth, y: 0, slim: false }
  }
  const family: Node[] = []
  for (const c of root === undefined ? [] : children.get(root.id) ?? []) if (!visited.has(c.id)) family.push(grow(c, false, 1))
  const outside: Node[] = []
  for (const c of [...(children.get(undefined) ?? []), ...crew.chats]) if (!c.root && !visited.has(c.id)) outside.push(grow(c, true, 1))
  const count = (list: Node[]): number => list.reduce((sum, n) => sum + 1 + count(n.kids), 0)
  const tree = [...family, ...outside].sort((a, b) => rank(a) - rank(b))
  const total = count(tree)
  const preorder = (list: Node[]): Node[] => list.flatMap(n => [n, ...preorder(n.kids)])
  const rowsAt = (depth: number) => {
    let budget: number = crewWide.rows
    const trim = (list: Node[]): Node[] => {
      const kept: Node[] = []
      for (const n of list) {
        if (budget === 0) break
        if (n.depth > depth) continue
        budget--
        kept.push({ ...n, kids: trim(n.kids) })
      }
      return kept
    }
    const tops = trim(tree)
    const hidden = total - (crewWide.rows - budget)
    const more = hidden > 0 ? hidden + crew.unmanned.length : 0
    if (more) tops.push({ cell: { note: cw.moreRows(more), hover: cw.moreRows(more) }, kids: [], depth: 1, y: 0, slim: false })
    else if (crew.unmanned.length) {
      const text = cw.nobodyBranches(crew.unmanned.length)
      tops.push({ cell: { note: text, hover: [text, ...crew.unmanned.map(u => u.branch)].join(words.separator) }, kids: [], depth: 1, y: 0, slim: false })
    }
    return { tops, nodes: preorder(tops), more }
  }

  const offset = (n: Node) => 'chat' in n.cell ? crewTextX(n.cell.chat, 0) : 16
  const wanted = (n: Node) => offset(n) + ('chat' in n.cell ? natural(n.cell.chat, n.cell.stray && n.cell.top) : Math.ceil(crewText(n.cell.note, 11.5, 400)))
  const fixedWidth = (n: Node) => offset(n) + ('chat' in n.cell ? Math.max(crewHereWidth(n.cell.chat), n.cell.chat.tools.length * crewTile) : 0)
  const minimum = (n: Node) => 'chat' in n.cell
    ? Math.min(wanted(n), Math.max(fixedWidth(n), offset(n) + crewWide.room))
    : offset(n)
  const run = crewWide.bend + crewWide.gap + crewWide.entry
  const limit = width - endPad - 14
  const packColumns = (nodes: Node[], original: boolean) => {
    const groups = [...Map.groupBy(nodes, n => n.depth).values()]
    const spans = groups.map(here => Math.min(crewWide.span, Math.max(...here.map(wanted))))
    const avail = width - endPad - start - run * Math.max(0, spans.length - 1)
    const sum = spans.reduce((a, b) => a + b, 0)
    if (sum > avail) {
      const floors = groups.map(here => original ? Math.max(...here.map(offset)) + crewWide.room
        : Math.max(...here.map(minimum)))
      spans.forEach((span, i) => { spans[i] = Math.max(floors[i]!, Math.floor(span * avail / sum)) })
      if (!original) {
        let excess = spans.reduce((a, b) => a + b, 0) - avail
        for (let i = spans.length - 1; i >= 0 && excess > 0; i--) {
          const shrink = Math.min(excess, spans[i]! - floors[i]!)
          spans[i]! -= shrink
          excess -= shrink
        }
        if (excess > 0) return undefined
      }
    }
    const columns: number[] = []
    let x = start
    for (const [i, span] of spans.entries()) {
      // Tool tiles can extend past the text room into the gap or right margin.
      if (x >= limit || x + Math.max(span, ...groups[i]!.map(fixedWidth)) > width) return undefined
      columns.push(x)
      x += span + run
    }
    return { columns, spans }
  }
  const fitColumns = (nodes: Node[]) => packColumns(nodes, true) ?? packColumns(nodes, false)
  let rows = rowsAt(Infinity)
  let packed = fitColumns(rows.nodes)
  let depth = Math.max(0, ...rows.nodes.map(n => n.depth))
  // Keep the original packing if it fits. When folding a generation, refill the row budget from the whole tree.
  while (packed === undefined) {
    rows = rowsAt(--depth)
    packed = fitColumns(rows.nodes)
  }
  const { tops, nodes, more } = rows
  const { columns, spans } = packed
  // Spend unused pane width only after the original columns and visible generations fit.
  let spare = Math.max(0, width - endPad - ((columns.at(-1) ?? start) + (spans.at(-1) ?? 0)))
  let shift = root ? Math.min(spare, Math.max(0, desiredNameRoom(root) - rootRoom)) : 0
  rootRoom += shift
  joint += shift
  start += shift
  spare -= shift
  for (let i = 0; i < spans.length; i++) {
    columns[i]! += shift
    const wanted = Math.max(spans[i]!, ...nodes.map(n =>
      n.depth === i + 1 && 'chat' in n.cell ? offset(n) + desiredNameRoom(n.cell.chat) : 0))
    const extra = Math.min(spare, wanted - spans[i]!)
    spans[i]! += extra
    spare -= extra
    shift += extra
  }

  /** How far a row's boxes reach above and below its line, measured: name (a second extra line lifts it), the figure on a platform; the tool tiles. */
  const reach = (n: Node) => {
    if (!('chat' in n.cell)) return { above: crewWide.noteTop, below: crewWide.noteBottom }
    const c = n.cell.chat
    if (n.slim) return { above: crewWide.slimTop, below: crewWide.slimBottom }
    const extra = crewExtra(c, n.cell.stray && n.cell.top)
    return { above: Math.max(crewWide.nameTop + (extra ? crewLimits.labelPitch : 0), c.platform ? crewWide.figureTop : 0), below: c.tools.length ? 16 : -3 }
  }
  const rootReach = root === undefined ? { above: 0, below: 0 } : { above: crewWide.nameTop + (crewExtra(root) ? crewLimits.labelPitch : 0), below: root.tools.length ? 16 : -3 }

  // Siblings' subtrees stack down the pane as close as their rows allow, level by level (a row of one level may stand beside a deeper row of
  // its neighbour); a parent stands at the middle of its first and last child.
  type Contour = { top: number[]; bottom: number[] }
  const pack = (kids: Node[], own: { above: number; below: number }, air: number): Contour & { at: number[] } => {
    const parts = kids.map(k => sub(k, air))
    const top: number[] = [], bottom: number[] = [], rel: number[] = []
    parts.forEach((p, i) => {
      let o = 0
      if (i > 0) { o = -Infinity; p.top.forEach((t, k) => { if (bottom[k] !== undefined) o = Math.max(o, bottom[k]! - t + air) }) }
      rel.push(o)
      p.top.forEach((t, k) => { top[k] = Math.min(top[k] ?? Infinity, o + t); bottom[k] = Math.max(bottom[k] ?? -Infinity, o + p.bottom[k]!) })
    })
    const mid = kids.length ? Math.round((rel[0]! + rel.at(-1)!) / 2) : 0
    return { at: rel.map(r => r - mid), top: [-own.above, ...top.map(t => t - mid)], bottom: [own.below, ...bottom.map(b => b - mid)] }
  }
  const at = new Map<Node, number[]>()
  const sub = (n: Node, air: number): Contour => { const p = pack(n.kids, reach(n), air); at.set(n, p.at); return p }
  const settle = (list: Node[], offsets: number[], y: number) => list.forEach((n, i) => { n.y = y + offsets[i]!; settle(n.kids, at.get(n)!, n.y) })
  const lay = (slimIdle: boolean, air: number) => {
    for (const n of nodes) n.slim = slimIdle && 'chat' in n.cell && n.cell.chat.state === 'dormant'
    const whole = pack(tops, rootReach, air)
    settle(tops, whole.at, 0)
    return { up: -Math.min(...whole.top), down: Math.max(...whole.bottom) }
  }
  const fits = (m: { up: number; down: number }) => m.up + crewWide.top + m.down + crewWide.bottom <= height
  // Short of room, the 4 px of air between rows goes first, then idle chats shrink to a line; a waiting chat is never touched.
  let measure = lay(false, crewLimits.rowAir)
  let settled = { slim: false, air: crewLimits.rowAir as number }
  for (const [slim, air] of [[false, crewWide.tightAir], [true, crewLimits.rowAir], [true, crewWide.tightAir]] as const) if (!fits(measure)) { measure = lay(slim, air); settled = { slim, air } }
  // T476: a tree that fits spends the height it has to spare on air between rows, up to the normal row pitch, and keeps its top row clear of
  // the header line when its names start under it. Only a tree that fits with that much room is touched; the last layout run stands.
  const headed = start < captionBounds.right ? captionBounds.bottom : crewWide.top
  // The footer ("N gone quiet", "N branches with no one") is drawn at the foot from x 20; a column starting left of its end keeps clear of it too.
  const footerLine = [crew.gone > 0 && cw.gone(crew.gone), crew.staleBranches && cw.unmanned(crew.staleBranches)].filter(Boolean).join(words.separator)
  const floor = footerLine && start < crewWide.footerText + crewText(footerLine, 12, 400) ? crewWide.footer : crewWide.bottom
  const fitsBelow = (m: { up: number; down: number }) => m.up + headed + m.down + floor <= height
  const gapsOf = () => { const ys = nodes.map(n => n.y).sort((a, b) => a - b); return ys.slice(1).map((y, i) => y - ys[i]!) }
  let clear: number = crewWide.top, foot: number = crewWide.bottom
  if (fits(measure) && fitsBelow(measure)) {
    clear = headed
    foot = floor
    // No gap grows past the normal pitch, nor past what it already is (rows with tools or a second line are taller than a plain one).
    const base = gapsOf()
    let grown = false
    for (let air = crewWide.maxAir; air > settled.air && !grown; air--) {
      measure = lay(settled.slim, air)
      grown = fitsBelow(measure) && gapsOf().every((g, i) => g <= Math.max(crewWide.pitch, base[i]!))
    }
    if (!grown) measure = lay(settled.slim, settled.air)
  }
  // The root stands at the middle of the height; where the tree is lopsided it slides only as far as keeps it in the pane; only a tree that
  // cannot fit at all makes the picture taller than the pane.
  const centre = Math.round(height / 2)
  const lowest = measure.up + clear, highest = height - measure.down - foot
  const middle = fits(measure) ? Math.max(lowest, Math.min(centre, highest)) : Math.max(centre, lowest)
  const picture = fits(measure) ? height : Math.max(height, Math.ceil((middle + measure.down + crewWide.bottom) / paneRowPx) * paneRowPx)
  for (const n of nodes) n.y += middle

  const lines: CrewLine[] = []
  const place = (n: Node, parent: { id: string; y: number } | undefined) => {
    const col = columns[n.depth - 1]!, span = spans[n.depth - 1]!
    const from: CrewFork = { of: parent?.id ?? root?.id ?? '', x: col - crewWide.entry - crewWide.bend, y: parent?.y ?? middle, entry: col - crewWide.entry }
    const bendAt = columns[n.depth] === undefined ? undefined : columns[n.depth]! - crewWide.entry - crewWide.bend
    if (!('chat' in n.cell)) {
      const label = fitCrewText(n.cell.note, span - 16, 11.5, 400)
      lines.push({ kind: 'note', x: col, y: n.y, end: Math.min(bendAt === undefined ? limit : bendAt - 4, limit,Math.round(col + 16 + crewText(label, 11.5, 400) + 30)), from,
        labels: [{ value: label, x: col + 16, y: n.y - 8, tone: 'faint' }], hover: n.cell.hover })
      return
    }
    const { chat, stray, top } = n.cell
    const room = Math.max(0, span - offset(n))
    const branchRoom = branchRoomTo(bendAt ?? width - endPad, col + offset(n))
    const stop = placeStop(chat, col, n.y, room, stray || chat.strays.length > 0, stray && top, n.slim, branchRoom)
    const onward = n.kids.length > 0 && bendAt !== undefined
    lines.push({ kind: stray ? 'stray' : 'family', stops: [stop], y: n.y, from,
      end: onward ? bendAt : Math.min(bendAt === undefined ? limit : bendAt - 4, limit, Math.round(stop.textX + Math.min(room, natural(chat, stray && top)) + 30)),...(onward ? { onward: true as const } : {}) })
    for (const k of n.kids) place(k, { id: chat.id, y: n.y })
  }
  for (const n of tops) place(n, undefined)
  return { width, height: picture, joint, start, middle, captionBounds, scale: crewScale, hand: crewHand, tile: crewTile,
    root: root && placeStop(root, 20, middle, rootRoom, false, false, false, branchRoomTo(joint, crewTextX(root, 20))), lines, more }
}

export function crewStopText(c: CrewChat): string {
  return [c.name, crewSecond(c), c.state === 'waiting' && c.did, ...c.strays,
    c.shared && cw.shared(c.shared), crewContextText(c.context)].filter(Boolean).join(words.separator)
}
