// Decisions: everything waiting on the person, as signals. Pure: no engine, no
// clock, no files. Ported from Signalbox 2 (hooks/decisions.ts, hooks/needs.ts),
// with the log moved out of `.git`:
// one file per session at <.claude>/oh-my-clawd/<repo key>/decisions/<session>.jsonl,
// rewritten whole by its one writer, merged by every reader.
//
// Two kinds of decision:
// - filed: a chat called the ask tool. The log holds it, and its answer.
// - detected: nobody filed it. A permission prompt or a question this chat or
//   another is stopped on (from the crew and the heartbeats), a sub-agent
//   waiting, a ready branch (merge) and a UAT ahead of live (release), from git.
//   An answer to a detected decision is logged too, with the question, so it
//   stays answered on every reader.

import type { Actor, Answer, Clash, Decision, Evidence, Lane, Stage, Work, Yard } from '../types/yard.ts'
import type { PausedStage } from '../types/tickets.ts'
import { questionText, type Crew } from './events.ts'
import { heartbeatActorId, type HeartAsk, type Heartbeat } from './heartbeat.ts'
import { isQuietPress } from './quiet.ts'
import { readableChatName } from './names.ts'
import { askNoLink, clip, crewWords, mergeTitle, noDrift, productionAnswer, shortRow, thresholds, told, ticketApproval, ticketBand, ticketTold, toolSaid, waitRedAt } from './words.ts'

/** Git can name an answer recipient who is not the asker. Other decisions
 * can identify the same chat by its local actor id or by its session. */
export function askedByActor(decision: Pick<Decision, 'askedBy' | 'source' | 'session'>, actor: Pick<Actor, 'id' | 'session'>): boolean {
  if (decision.askedBy !== undefined) {
    return decision.askedBy === actor.id || actor.session !== undefined && decision.askedBy === `chat:${actor.session}`
  }
  return decision.source !== 'git' && decision.session !== undefined && decision.session === actor.session
}

/** A single figure stands for the oldest open question of its asker. */
export function oldestAskSince(decisions: readonly Decision[], ...actors: Pick<Actor, 'id' | 'session'>[]): number | undefined {
  let since: number | undefined
  for (const decision of decisions) {
    if (decision.answer !== undefined || decision.settledAt !== undefined || !actors.some(actor => askedByActor(decision, actor))) continue
    if (since === undefined || decision.since < since) since = decision.since
  }
  return since
}

/** A waiting rider asks about the question shown on its own car. */
export function riderAskSince(decision: Decision | undefined, actor: Actor): number | undefined {
  if (actor.status === 'waiting-on-you' && decision && askedByActor(decision, actor)) return decision.since
}

/** R2: only an open blocking question from the chat currently stopped on it can turn red. */
export function waitStopAt(decision: Decision | undefined, actor: Pick<Actor, 'id' | 'session' | 'status'> | undefined): number | undefined {
  if (!decision?.isBlocking || decision.answer !== undefined || decision.settledAt !== undefined ||
      actor?.status !== 'waiting-on-you' || !askedByActor(decision, actor)) return undefined
  return waitRedAt(decision.since)
}

/** R2 over every wait a surface stands for, each judged with its own asker
 * from `actors`: the earliest red deadline. A non-blocking git merge on the
 * same branch or ticket never hides the chat's own blocking question. */
export function waitsStopAt(decisions: readonly (Decision | undefined)[], actors: readonly Pick<Actor, 'id' | 'session' | 'status'>[]): number | undefined {
  let at: number | undefined
  for (const decision of decisions) for (const actor of actors) {
    const stop = waitStopAt(decision, actor)
    if (stop !== undefined && (at === undefined || stop < at)) at = stop
  }
  return at
}

// ---- The log -------------------------------------------------------------------

/** Who wrote a log line. */
export type By = { session: string; name?: string; cwd?: string; branch?: string }

/** One line of a session's log. */
export type DecisionEvent =
  | {
      kind: 'asked'
      id: string
      at: number
      by: By
      title: string
      asks: Decision['asks']
      source: Decision['source']
      version?: number
      revision?: string
      quiet?: true | string[]
      auto?: 'question' | 'wrap-up' | 'start' | 'permission' | 'compact' | 'setup'
      boxOptions?: string[]
      /** T358: an AskUserQuestion card's whole first question, kept when its title is cut short. */
      said?: string
      card?: string
      toolUseId?: string
      why?: string
      lane?: string
      branch?: string
      stage?: Stage
      options: string[]
      isProduction?: boolean
      /** What each answer sets off, keyed by the answer (the ask tool's `outcomes`). */
      outcomes?: Record<string, string>
      /** The technical why, for Details. */
      details?: string
      /** T75: an https link to what the ask is about (a mock-up's artifact or canvas item), shown next to Details. */
      link?: string
      /** The branch held commits the trunk lacked when asked: only then does its merge settle the decision. */
      hadWork?: boolean
      atAsk?: Evidence
      /** T157: a release ask's lane when asked: its live version and the merged commits waiting for release. A newer tag on the lane that contains all of them settles it. */
      waits?: { live?: string; shas: string[] }
      /** Who the answer goes to, where it is not the writer: a git decision is answered to the chat driving its train. */
      to?: string
      /** The ticket this decision belongs to (T12): its answer is a fact in the ticket log. */
      ticket?: string
    }
  | { kind: 'answered'; id: string; at: number; by: By; version?: number; choice: string; is: Answer['is']; ticket?: string; ticketFact?: { approves: boolean; preceding: number; pausedStage?: PausedStage; keepsState?: true }; note?: string; subject?: string; wasBlocking?: boolean }
  | { kind: 'closed'; id: string; at: number; by: By; version?: number; reason: string; fromPress?: true; /** T566: the person cleared the question away. Not an answer: one written beside it stands instead. */ cleared?: true }
  | { kind: 'pressed'; id: string; at: number; by: 'person'; session: string; version: number; choice: string; to?: string; message?: string }
  | { kind: 'delivery-claimed'; id: string; at: number; by: By; version: number; pressAt: number; pressSession: string; ticket?: string }
  /** `cleared`: the asking chat was told of the clear, not of an answer. */
  | { kind: 'delivered'; id: string; at: number; by: By; version: number; pressAt?: number; pressSession?: string; ticket?: string; cleared?: true }
  /** The last try stayed unclear: the answer is left showing as not delivered, in every chat. */
  | { kind: 'delivery-failed'; id: string; at: number; by: By; version: number; pressAt: number; pressSession: string; ticket?: string }
  /** The claim ended without a receipt and the answer can be tried again. */
  | { kind: 'delivery-released'; id: string; at: number; by: By; version: number; pressAt: number; pressSession: string; ticket?: string }
  /** T566: the person sent a message in the asking chat while this question was open. It closes nothing; an older mod skips the line. */
  | { kind: 'messaged'; id: string; at: number; by: By; version: number }

export type AskedEvent = Extract<DecisionEvent, { kind: 'asked' }>
export type PressEvent = Extract<DecisionEvent, { kind: 'pressed' }>
type Folded = { asked: AskedEvent; firstAt: number; answered?: Extract<DecisionEvent, { kind: 'answered' }>; closed?: Extract<DecisionEvent, { kind: 'closed' }>; press?: PressEvent; claimedAt?: number; deliveryTries?: number; delivered?: true; deliveredAt?: number; undelivered?: true; toldCleared?: true; messagedAt?: number }

/** The answers offered where the asker names none. */
export const DEFAULT_OPTIONS = ['Go', 'Later', 'No']
/** The one answer a production decision offers in the pane: the yes itself is a click on a question card in the asking chat. */
export const CONFIRM_IN_CHAT = 'Confirm in chat'
const PRODUCTION_WORDS = /\b(production|prod|go[- ]?live|to live|deploy live)\b/i

/** A settled decision's lines stay this long in its session's file. */
export const KEEP_MS = 7 * 24 * 3600_000
/** Ordinary decision lines retained per session, beyond the permanent ticket facts. */
export const MOST_LINES = 400
/** An answered decision nothing else settles is settled this long after its answer. */
export const ANSWERED_MS = 60 * 60_000
/** T554: how long an answer about a branch that is gone still goes to its chat; an older one is dead. */
const GONE_ANSWER_MS = 7 * 24 * 60 * 60_000

const KINDS: readonly Decision['asks'][] = ['merge', 'release', 'mock-up', 'build', 'allow', 'answer', 'drop', 'start']
const SOURCES: readonly Decision['source'][] = ['filed', 'permission', 'question', 'git']
const IS: readonly Answer['is'][] = ['go', 'mock-up', 'later', 'no', 'allow', 'deny', 'build', 'drop']

const text = (value: unknown, most: number): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, most) : '')

/**
 * What each answer sets off, as the asker wrote it (`{ Go: 'the Platform lead
 * deploys it' }`): at most five, each answer as an option is cut (24) and each
 * line to 160 characters. Anything else is left out; nothing kept is undefined.
 */
export function outcomesOf(value: unknown): Record<string, string> | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  const kept: Record<string, string> = {}
  for (const [key, said] of Object.entries(value as Record<string, unknown>).slice(0, 5)) {
    const answer = text(key, 24)
    const line = clip(said, 160)
    if (answer !== '' && line !== '') kept[answer] = line
  }
  return Object.keys(kept).length > 0 ? kept : undefined
}

/** The outcomes of the answers offered, keyed as offered; an asker's `go` finds the option `Go`. */
export function outcomesFor(options: readonly string[], outcomes: Record<string, string> | undefined): Record<string, string> | undefined {
  if (outcomes === undefined) return undefined
  const byWord = new Map(Object.entries(outcomes).map(([answer, line]) => [answer.toLowerCase(), line]))
  const kept = Object.fromEntries(options.flatMap(option => {
    const line = byWord.get(option.toLowerCase())
    return line === undefined ? [] : [[option, line]]
  }))
  return Object.keys(kept).length > 0 ? kept : undefined
}

/** An ask's optional plain extras, from the tool's input or a log line: what each answer does, and the technical detail. */
const extrasOf = (one: Record<string, unknown>): { outcomes?: Record<string, string>; details?: string; link?: string } => {
  const outcomes = outcomesOf(one.outcomes)
  const details = clip(one.details, 600)
  // T75: only a whole https address, so the pane opens nothing else.
  const link = typeof one.link === 'string' && one.link.trim().length <= 500 && /^https:\/\/[^\s"<>]+$/.test(one.link.trim()) ? one.link.trim() : ''
  return { ...(outcomes === undefined ? {} : { outcomes }), ...(details === '' ? {} : { details }), ...(link === '' ? {} : { link }) }
}

/** A session id as a file name. */
export const logName = (session: string): string => `${session.replace(/[^\w.-]/g, '_').slice(0, 80)}.jsonl`

/** One log line, checked; anything else is skipped, as half a line from a file being rewritten is. */
export function parseEvent(line: string): DecisionEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  const one = value as Record<string, unknown> | null
  if (one === null || typeof one !== 'object' || typeof one.id !== 'string' || !Number.isFinite(one.at)) return undefined
  // #34: an optional field of the wrong type is left out, so one bad line cannot stop the whole fold.
  if (one.version !== undefined && !Number.isSafeInteger(one.version)) delete one.version
  if (one.kind === 'pressed') return one.by === 'person' && typeof one.session === 'string' && typeof one.choice === 'string' && Number.isSafeInteger(one.version) && (one.to === undefined || typeof one.to === 'string') && (one.message === undefined || typeof one.message === 'string') ? one as unknown as PressEvent : undefined
  const by = one.by as Record<string, unknown> | null
  if (by === null || typeof by !== 'object' || typeof by.session !== 'string') return undefined
  for (const key of ['name', 'cwd', 'branch']) if (by[key] !== undefined && typeof by[key] !== 'string') delete by[key]
  if (one.kind === 'asked') {
    if (typeof one.title !== 'string' || !KINDS.includes(one.asks as Decision['asks']) || !SOURCES.includes(one.source as Decision['source'])) return undefined
    for (const key of ['why', 'lane', 'branch', 'card', 'toolUseId', 'revision', 'to', 'ticket', 'auto', 'said']) if (one[key] !== undefined && typeof one[key] !== 'string') delete one[key]
    if (one.boxOptions !== undefined && !(Array.isArray(one.boxOptions) && one.boxOptions.every(o => typeof o === 'string'))) delete one.boxOptions
    if (one.quiet !== undefined && one.quiet !== true && !(Array.isArray(one.quiet) && one.quiet.every(o => typeof o === 'string'))) delete one.quiet
    const waits = one.waits as Record<string, unknown> | null | undefined
    if (waits !== undefined && (waits === null || typeof waits !== 'object' || !Array.isArray(waits.shas) ||
      !waits.shas.every(sha => typeof sha === 'string') || (waits.live !== undefined && typeof waits.live !== 'string'))) delete one.waits
    const { outcomes: _, details: __, link: ___, ...rest } = one as unknown as DecisionEvent & { kind: 'asked' }
    return { ...rest, options: Array.isArray(one.options) ? one.options.map(o => text(o, 24)).filter(o => o !== '') : [], ...extrasOf(one) }
  }
  if (one.kind === 'answered') {
    for (const key of ['note', 'subject', 'ticket']) if (one[key] !== undefined && typeof one[key] !== 'string') delete one[key]
    return typeof one.choice === 'string' && IS.includes(one.is as Answer['is']) ? (one as unknown as DecisionEvent) : undefined
  }
  if (one.kind === 'closed') return typeof one.reason === 'string' ? (one as unknown as DecisionEvent) : undefined
  if (one.kind === 'delivery-claimed' || one.kind === 'delivery-released' || one.kind === 'delivery-failed') return Number.isSafeInteger(one.version) && Number.isFinite(one.pressAt) && typeof one.pressSession === 'string' ? one as unknown as DecisionEvent : undefined
  if (one.kind === 'delivered' || one.kind === 'messaged') return Number.isSafeInteger(one.version) ? one as unknown as DecisionEvent : undefined
  return undefined
}

// ---- Signalbox 2's log, read only ------------------------------------------------
//
// Signalbox 2 (hooks/decisions.ts) keeps its filed decisions in git's common
// folder, <common>/signalbox/decisions/<session>.jsonl, one event a line. The
// mod reads them so a decision filed there is a signal here too, and never
// writes there: an answer given in this pane goes to this mod's own log and
// to the asking chat.

/** Where Signalbox 2 keeps its decisions, from git's common folder. */
export const signalboxFolder = (common: string): string => `${common.replace(/\\/g, '/').replace(/\/+$/, '')}/signalbox/decisions`

/** One line of Signalbox 2's log, read into this mod's shape; anything that does not parse is skipped. */
export function parseSignalboxEvent(line: string): DecisionEvent | undefined {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return undefined
  }
  const one = value as Record<string, unknown> | null
  if (one === null || typeof one !== 'object' || typeof one.id !== 'string' || typeof one.at !== 'number') return undefined
  const raw = one.by as Record<string, unknown> | null
  if (raw === null || typeof raw !== 'object' || typeof raw.sessionId !== 'string') return undefined
  const id = text(one.id, 32).replace(/[^\w.-]/g, '')
  if (id === '') return undefined
  const by: By = {
    session: raw.sessionId,
    ...(text(raw.name, 80) === '' ? {} : { name: text(raw.name, 80) }),
    ...(typeof raw.cwd === 'string' ? { cwd: raw.cwd.replace(/\\/g, '/') } : {}),
    ...(text(raw.branch, 120) === '' ? {} : { branch: text(raw.branch, 120) }),
  }
  if (one.kind === 'asked') {
    const title = clip(one.title, 120)
    if (title === '') return undefined
    const options = (Array.isArray(one.options) ? one.options : []).map(o => text(o, 24)).filter(o => o !== '').slice(0, 5)
    return {
      kind: 'asked',
      id,
      at: one.at,
      by,
      title,
      asks: kindOf(text(one.asks, 24)),
      source: 'filed',
      ...(clip(one.why, 400) === '' ? {} : { why: clip(one.why, 400) }),
      ...(text(one.lane, 32) === '' ? {} : { lane: text(one.lane, 32) }),
      ...(text(one.branch, 120) === '' ? {} : { branch: text(one.branch, 120) }),
      options: one.isProduction === true ? [CONFIRM_IN_CHAT] : options.length >= 2 ? options : DEFAULT_OPTIONS,
      ...(one.isProduction === true ? { isProduction: true } : {}),
      ...(one.hadWork === true ? { hadWork: true } : {}),
      // Signalbox 2 has no such fields yet; read under the same names should it gain them.
      ...extrasOf(one),
    }
  }
  if (one.kind === 'answered') {
    const choice = text(one.choice, 40)
    if (choice === '') return undefined
    return { kind: 'answered', id, at: one.at, by, choice, is: answerIs(choice), ...(text(one.note, 400) === '' ? {} : { note: text(one.note, 400) }) }
  }
  if (one.kind === 'closed') return { kind: 'closed', id, at: one.at, by, reason: text(one.reason, 120) || 'closed' }
  return undefined
}

/** Signalbox 2's files, each read into this mod's lines, so `mergeLogs` takes them beside this mod's own. */
export function signalboxLines(files: readonly string[]): string {
  return files.flatMap(file => file.split('\n').flatMap(line => {
    const one = line.trim() === '' ? undefined : parseSignalboxEvent(line)
    return one === undefined ? [] : [JSON.stringify(one)]
  })).join('\n')
}

/** Every session's file merged, oldest first; at the same moment a question comes before its answer. */
export function mergeLogs(files: readonly string[]): DecisionEvent[] {
  const events = files.flatMap(file => file.split('\n').flatMap(line => (line.trim() === '' ? [] : [parseEvent(line)].filter(one => one !== undefined))))
  const rank = (one: DecisionEvent): number => one.kind === 'asked' ? 0 : one.kind === 'pressed' ? 1 : one.kind === 'answered' ? 2 : one.kind === 'closed' ? 3 : 4
  return events.sort((a, b) => a.at - b.at || rank(a) - rank(b) || (a.kind === 'pressed' && b.kind === 'pressed' ? a.session.localeCompare(b.session) : 0))
}

/** Ticket answers are permanent facts. Keep their wait histories, even where the question was filed by another chat. */
export function prunedLines(lines: readonly string[], now: number, shared: readonly DecisionEvent[] = []): string[] {
  const events = lines.map(parseEvent)
  const lastQuiet = events.findLast(one => one?.kind === 'pressed' && isQuietPress(one.id))
  const ticketWaits = new Set([...shared, ...events].flatMap(one => one && 'ticket' in one && one.ticket ? [`${one.id}@${waitVersion(one)}`] : []))
  // #12: a version is done once answered or closed, kept by its own version, and an open one (its ask, presses and deliveries) is never cut.
  const key = (one: DecisionEvent) => `${one.id}@${waitVersion(one)}`
  // T383: an answered copy that still hides an older open copy of its question keeps its lines, or the older copy shows again.
  const hiders = new Set(olderCopies(foldWaits(events.filter((one): one is DecisionEvent => one !== undefined))).values())
  const ownAsks = new Set(events.flatMap(one => one?.kind === 'asked' ? [key(one)] : []))
  // A terminal row in this file can be the only one closing an ask in another
  // file, including an older log that was keyed by the CLI session.
  const otherAsks = new Set(shared.flatMap(one => one.kind === 'asked' && !ownAsks.has(key(one)) ? [key(one)] : []))
  const sharedSettledAt = new Map<string, number>()
  for (const one of shared) {
    // T566: an answer outlives a clear written after it in another window.
    if ((one.kind !== 'answered' && one.kind !== 'closed') || (one.kind === 'closed' && one.cleared === true)) continue
    const id = key(one)
    if (otherAsks.has(id)) sharedSettledAt.set(id, Math.max(one.at, sharedSettledAt.get(id) ?? -Infinity))
  }
  const settled = new Map<string, DecisionEvent>()
  for (const one of events) {
    if (one?.kind !== 'answered' && one?.kind !== 'closed') continue
    const id = key(one)
    const prior = settled.get(id)
    // A quiet ticket press writes its answer and closing marker at the same time. The answer carries the ticket fact.
    const quietMarker = one.kind === 'closed' && one.fromPress === true && prior?.kind === 'answered' && one.at === prior.at
    if (one.at >= (prior?.at ?? -Infinity) && !(quietMarker && otherAsks.has(id) && ticketWaits.has(id))) settled.set(id, one)
  }
  // A ticket wait's answer carries the ticket's outcome: a newer close in another file must not erase it.
  const ticketAnswer = new Map<string, DecisionEvent>()
  for (const one of events) if (one?.kind === 'answered' && ticketWaits.has(key(one)) && one.at >= (ticketAnswer.get(key(one))?.at ?? -Infinity)) ticketAnswer.set(key(one), one)
  const recent = new Set(events.filter(one => {
    const done = one === undefined ? undefined : settled.get(key(one))?.at
    return done !== undefined && now - done < KEEP_MS
  }).slice(-MOST_LINES))
  // T566: a mark is of no use once its question is settled, in whichever file; until then it is kept once.
  const done = new Set([...shared, ...events].flatMap(one => one?.kind === 'answered' || one?.kind === 'closed' ? [key(one)] : []))
  const marked = new Set<string>()
  return lines.filter((_, i) => {
    const one = events[i]
    if (one === undefined) return false
    const id = key(one)
    if (one.kind === 'messaged') return !done.has(id) && !marked.has(id) && marked.add(id) !== undefined
    if (otherAsks.has(id)) {
      if (one.kind !== 'answered' && one.kind !== 'closed') return true
      return ticketAnswer.get(id) === one || (settled.get(id) === one && one.at >= (sharedSettledAt.get(id) ?? -Infinity))
    }
    return one.id === lastQuiet?.id || !settled.has(id) || recent.has(one) || ticketWaits.has(id) || hiders.has(one.id)
  })
}

// ---- The ask and close tools -----------------------------------------------------

/** A decision id: the asker's own (`A4`), or one made from the time. Letters, digits, `.`, `_`, `-` only. */
export function idOf(asked: unknown, now: number): string {
  const own = text(asked, 32).replace(/[^\w.-]/g, '')
  return own !== '' ? own : `D-${now.toString(36)}`
}

/** What kind of decision a word names; anything else is a question. */
export function kindOf(asks: string): Decision['asks'] {
  const word = asks.toLowerCase().trim()
  if (word === 'mockup' || word === 'mock up') return 'mock-up'
  if (word === 'move' || word === 'approve') return 'build'
  return (KINDS as readonly string[]).includes(word) ? (word as Decision['asks']) : 'answer'
}

export type Ask = { id: string; ticket?: string; title: string; why?: string; lane?: string; branch?: string; asks: Decision['asks']; options: string[]; isProduction?: boolean; outcomes?: Record<string, string>; details?: string; link?: string; quiet?: true | string[] }

/** #15: answers cut to a button's 24 characters; where two would read the same, each keeps its end instead, so a click still says which. */
export function choiceLabels(said: readonly string[]): string[] {
  const head = said.map(one => one.slice(0, 24))
  return said.map((one, i) => one.length > 24 && head.some((other, j) => j !== i && other === head[i]) ? `…${one.slice(-23)}` : head[i] as string)
}

/** The ask tool's input made safe: every field checked, text cut short, two to five options. */
export function askOf(input: unknown, now: number): Ask {
  // A copy: the engine may hand the input over frozen, and the caller's object stays as it was.
  const raw = { ...((input ?? {}) as Record<string, unknown>) }
  const said = (Array.isArray(raw.options) ? raw.options : []).map(one => text(one, 200)).filter(one => one !== '').slice(0, 5)
  const options = choiceLabels(said)
  // An outcome keyed by the whole answer follows it to its label.
  if (raw.outcomes !== null && typeof raw.outcomes === 'object' && !Array.isArray(raw.outcomes)) {
    raw.outcomes = Object.fromEntries(Object.entries(raw.outcomes as Record<string, unknown>).map(([key, line]) => {
      const at = said.findIndex(one => one.toLowerCase() === text(key, 200).toLowerCase())
      return [at < 0 ? key : options[at], line]
    }))
  }
  const title = clip(raw.title, 120)
  const isProduction = raw.production === true || PRODUCTION_WORDS.test(`${title} ${text(raw.asks, 24)}`) || (raw.production !== false && kindOf(text(raw.asks, 24)) === 'release')
  const ticket = text(raw.ticket, 16).replace(/[^\w.-]/g, '')
  const kind = text(raw.asks, 24)
  const asks = kind === '' && ticket !== '' && asksForTicketApproval(title) ? 'build' : kindOf(kind)
  return {
    id: idOf(raw.id, now),
    ...(ticket === '' ? {} : { ticket }),
    title: title === '' ? 'A decision' : title,
    ...(clip(raw.why, 400) === '' ? {} : { why: clip(raw.why, 400) }),
    ...(text(raw.lane, 32) === '' ? {} : { lane: text(raw.lane, 32) }),
    ...(text(raw.branch, 120) === '' ? {} : { branch: text(raw.branch, 120) }),
    asks,
    // A start card has one button, and it starts nothing: the card itself is in the asking chat.
    options: isProduction ? [CONFIRM_IN_CHAT] : asks === 'start' ? [ticketBand.startOpen] : options.length >= 2 ? options : DEFAULT_OPTIONS,
    ...(isProduction ? { isProduction: true } : {}),
    ...(!isProduction && (raw.quiet === true || asks === 'start') ? { quiet: true as const } : !isProduction && Array.isArray(raw.quiet) ? { quiet: options.filter(option => (raw.quiet as unknown[]).includes(option)) } : {}),
    ...extrasOf(raw),
  }
}

/** The JSON schema the ask tool declares. */
export const ASK_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: "A stable id for the decision, such as the project's change id (A4). Left out, one is made." },
    title: {
      type: 'string',
      description:
        'The outcome the person is choosing, in plain words, as they read it on the ticket: what will happen, not how. ' +
        'At most 30 characters, a whole question the band can show uncut; the detail goes in why. ' +
        'No file names, branch names, ids or jargon. "Turn on calmer clash marks?", not "Merge data/generated-files?".',
    },
    why: { type: 'string', description: 'One plain sentence: why it is needed now, or what waits on it. Leave the technical detail to details.' },
    ticket: { type: 'string', description: ticketApproval.ticket },
    outcomes: {
      type: 'object',
      additionalProperties: { type: 'string' },
      description:
        'What each answer sets off, in plain words, keyed by the answer as in options: ' +
        '{"Go": "the Platform lead deploys it tonight", "Later": "it waits until Monday", "No": "the branch is dropped"}. Shown beside each answer.',
    },
    details: { type: 'string', description: 'The technical why, for anyone who opens Details on the ticket: branches, files, ids, checks.' },
    link: { type: 'string', description: noDrift.askLink },
    lane: { type: 'string', description: "The lane it belongs to, by the lanes file's id." },
    branch: { type: 'string', description: 'The branch it is about, where there is one: the question is shown on that branch.' },
    asks: { type: 'string', description: ticketApproval.asks },
    options: { type: 'array', items: { type: 'string' }, description: ticketApproval.options },
    production: { type: 'boolean', description: 'True when the yes would put something live in production. The pane then sends the person to this chat, and you put a question card (Yes / No) to them here: their click on it is the yes.' },
    quiet: { anyOf: [{ type: 'boolean' }, { type: 'array', items: { type: 'string' } }], description: noDrift.quiet },
  },
  required: ['title'],
}

/** The close tool's schema. */
export const CLOSE_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string', description: 'The id of the decision, as filed (A4, D-…).' },
    reason: { type: 'string', description: 'A few words: "withdrawn", "answered in chat", "merged", "superseded by A5".' },
  },
  required: ['id', 'reason'],
}

/** What the ask tool tells the model. */
export function filedText(ask: Ask): string {
  // The words are in src/words.ts (toolSaid).
  const filed = ask.isProduction === true ? toolSaid.filedProduction(ask.id, ask.title, productionAnswer()) : toolSaid.filed(ask.id, ask.title, ask.options)
  return ask.asks === 'mock-up' && ask.link === undefined ? `${filed}\n${askNoLink}` : filed
}

// ---- Answers ---------------------------------------------------------------------

function asksForTicketApproval(title: string): boolean {
  const question = title.trim().replace(ticketApproval.questionLead, '')
  return ticketApproval.advanceQuestions.some(pattern => pattern.test(question))
}

export function ticketApprovalQuestion(asks: string, title?: string, decision?: string): boolean {
  return decision === '' || asks === 'build' || (asks === 'mock-up' && title !== undefined && asksForTicketApproval(title))
}

export function pauseState(is: string) {
  if (is === 'later') return 'parked'
  if (is === 'no' || is === 'deny') return 'dropped'
}

/** A lever colour or a selected label does not carry permission to advance a ticket. */
export function allowsTicketApproval(choice: string, asks: string, title?: string, decision?: string): boolean {
  const said = choice.replace(/\s*\(recommended\)\s*$/i, '').trim()
  return ticketApproval.affirmative.test(said) && !ticketApproval.refusal.test(said) && ticketApprovalQuestion(asks, title, decision)
}

/** A pressed merge or release is a Go only when its words say so (T559). A production press asks for its card, and a record without words stands as it was. */
export const goesAhead = (one: Pick<Decision, 'choice' | 'isProduction'>): boolean => one.isProduction === true || one.choice === undefined ||
  (ticketApproval.affirmative.test(one.choice) || shortRow.mergeWords.test(one.choice)) && !ticketApproval.refusal.test(one.choice)

/** The answer word a choice stands for, for the lever and the log. */
export function answerIs(choice: string): Answer['is'] {
  const c = choice.toLowerCase().trim().replace(/[.!]+$/, '')
  // A refusal word refuses alone or before a separator ("No.", "No, keep it", "No - keep current"); followed by plain words
  // it is an answer: "No number" (T82: it dropped T48), "Stop the line later".
  // shortcut: "Don't merge" reads as an answer, not a No; upgrade by passing the card's options and marking which refuse.
  const refusal = /^(no|never|don['’]?t|reject|stop|deny)(?:$|\s*[,;:·–—-])/.exec(c)
  if (refusal) return refusal[1] === 'deny' ? 'deny' : 'no'
  if (/^(later|wait|not now|hold)\b/.test(c)) return 'later'
  if (/mock/.test(c)) return 'mock-up'
  if (/^build\b/.test(c)) return 'build'
  if (/^drop\b/.test(c)) return 'drop'
  if (/^allow\b/.test(c)) return 'allow'
  return 'go'
}

/** LAYOUT §15 "The log": the thing and a word for the kind; for a permission prompt or a question, the title without its question mark. */
export function subjectOf(decision: Pick<Decision, 'id' | 'title' | 'asks'>): string {
  if (decision.asks === 'allow' || decision.asks === 'answer') return decision.title.replace(/\?\s*$/, '')
  const thing = decision.title.includes(' · ') ? decision.title.split(' · ')[0]!.trim() : decision.id
  const word = { merge: 'Merge', release: 'Release', 'mock-up': 'idea', build: 'Build', drop: 'Drop', start: 'Start' }[decision.asks]
  return `${thing} ${word}`
}

/** The message the asking chat receives. */
export function answerText(decision: Pick<Decision, 'id' | 'title' | 'source'> & { isProduction?: boolean; branch?: string; asks?: Decision['asks'] }, choice: string, note?: string): string {
  // The words are in src/words.ts (told).
  const tail = note === undefined || note === '' ? '' : told.note(note)
  if (decision.isProduction === true) return told.production(decision.id, decision.title, choice)
  // D1: a merge or a release may be pressed, and the chat still confirms with the person in a question card before it acts.
  if ((decision.asks === 'merge' || decision.asks === 'release') && answerIs(choice) !== 'later' && answerIs(choice) !== 'no') return ticketTold.confirmFirst(decision.id, decision.title, choice)
  if (decision.source === 'git') return told.answeredFromGit(decision.title, choice, tail)
  return told.answered(decision.id, decision.title, choice, tail)
}

export function pressMessage(decision: Decision, choice: string, ticketMessage?: string): string {
  if (decision.isProduction === true || decision.options?.[0] === CONFIRM_IN_CHAT) return noDrift.requestLiveCard(waitKey(decision), decision.title)
  if (ticketMessage !== undefined && pauseState(answerIs(choice))) return ticketMessage
  if (decision.asks === 'merge' || decision.source === 'git') return noDrift.order(decision.id, decision.title, choice, waitKey(decision))
  return ticketMessage ?? answerText(decision, choice)
}

// ---- Folding: the decisions now -----------------------------------------------------

/** What the decisions are built from. */
export type Inputs = {
  now: number
  /** This session's id. */
  session?: string
  observer?: string
  /** Every session's log, merged. */
  events: readonly DecisionEvent[]
  crew?: Crew
  beats: readonly Heartbeat[]
  work: readonly Work[]
  lanes: readonly Lane[]
  actors: readonly Actor[]
  clashes: readonly Clash[]
  trunk: string
  /** T157: whether a release tag of this lane contains the commit; absent where tickets (and so tag history) are off. */
  isTagged?: (sha: string, lane: string) => boolean
  /** T48 routes live decisions through a question card. */
  orchestrator?: { session: string; name?: string }
}

/** N6: a chat with no readable title is "Chat 2573", the same in Crew and as a ticket's owner; a raw session id is never shown. */
export function chatLabel(name: string | undefined, session: string): string {
  return readableChatName(name) ?? crewWords.unnamed(session.replace(/^chat:/, '').replace(/^local_/, '').replace(/[^0-9a-z]/gi, ''))
}

/** A chat's name for the ticket: what its sidebar title names it before a colon ("Data Clawd: Build 5, …" reads "Data Clawd"), else the whole title. */
export function shortName(name: string): string {
  const head = name.split(':')[0]?.trim() ?? ''
  return name.includes(':') && head !== '' ? head : name.trim()
}

/**
 * The branches open filed decisions name, each with the lane the asker gave:
 * those that are no train yet stand as idea stops.
 * Open means asked, neither closed nor answered.
 */
export function ideaBranches(events: readonly DecisionEvent[], trunk: string): { name: string; lane?: string }[] {
  const open = new Map<string, { name: string; lane?: string }>()
  for (const { asked: one, closed, answered } of foldWaits(events).values()) {
    if (closed === undefined && answered === undefined && one.source === 'filed' && one.branch !== undefined && one.branch !== trunk) open.set(one.id, { name: one.branch, ...(one.lane === undefined ? {} : { lane: one.lane }) })
  }
  const found = new Map<string, { name: string; lane?: string }>()
  for (const branch of open.values()) if (!found.has(branch.name)) found.set(branch.name, branch)
  return [...found.values()]
}

/** A shortened session id, for the ids of detected decisions. */
const shortSession = (session: string): string => session.replace(/^local_/, '').replace(/[^\w]/g, '').slice(0, 8) || 'chat'

/** T566: every tool-use id starts alike ("toolu_01"), so its end tells the waits apart. The start stays in front of it: there a mod older than
 *  this one, running beside it, finds the question already filed. At most 28 characters, below `closeIdPrefixLength`. */
export const waitId = (session: string, toolUseId: string): string =>
  ['W', session.replace(/^local_/, '').slice(0, 8), toolUseId.slice(0, 8), toolUseId.slice(8).slice(-8)].filter(part => part !== '').join('-').replace(/[^\w-]/g, '_')
export const isCompactWaitId = (session: string, id: string): boolean => id === waitId(session, 'compact')
export const waitVersion = (wait: { version?: number }): number => wait.version ?? 1
export const waitKey = (wait: { id: string; version?: number; revision?: string }): string =>
  wait.revision !== undefined ? `${wait.id}@${waitVersion(wait)}~${encodeURIComponent(wait.revision)}` : waitVersion(wait) === 1 ? wait.id : `${wait.id}@${waitVersion(wait)}`
export function readWaitKey(key: string): { id: string; version: number; revision?: string } {
  const suffix = /@(\d+)(?:~([^@]+))?$/.exec(key)
  return suffix === null ? { id: key, version: 1 } : { id: key.slice(0, suffix.index), version: Number(suffix[1]), ...(suffix[2] === undefined ? {} : { revision: decodeURIComponent(suffix[2]) }) }
}

/** A press without a destination waits for its filed recipient to resolve. */
const pressRecipient = (press: PressEvent, ask: AskedEvent): string | undefined =>
  (press.to ?? ask.to ?? ask.by.session) || undefined

const isClaimLapsed = (fold: Folded, now: number): boolean =>
  fold.claimedAt !== undefined && !fold.delivered && !fold.undelivered && now - fold.claimedAt >= thresholds.deliveryClaimMs
/** The mod sends this answer no more: a try said so, or the last one never reported back. */
const hasGivenUp = (fold: Folded, now: number): boolean =>
  fold.undelivered === true || (isClaimLapsed(fold, now) && (fold.deliveryTries ?? 0) >= thresholds.unclearDeliveryTries)

/** A version owns its own answer. Old log lines without versions retain their original replay rules. */
export function foldWaits(events: readonly DecisionEvent[], onVersion?: (fold: Folded) => void, now = -Infinity): Map<string, Folded> {
  const logged = new Map<string, Folded>()
  // Each delivery line looks up its press and its answer. Searching the whole log for every line made a fold quadratic (T553).
  let pressesAndAnswers: Map<string, DecisionEvent[]> | undefined
  const answersOf = (id: string): readonly DecisionEvent[] => {
    if (pressesAndAnswers === undefined) {
      pressesAndAnswers = new Map()
      for (const event of events) {
        if (event.kind !== 'pressed' && event.kind !== 'answered') continue
        const same = pressesAndAnswers.get(event.id)
        if (same === undefined) pressesAndAnswers.set(event.id, [event])
        else same.push(event)
      }
    }
    return pressesAndAnswers.get(id) ?? []
  }
  for (const one of events) {
    const was = logged.get(one.id)
    if (one.kind === 'asked') {
      if (was !== undefined && waitVersion(one) < waitVersion(was.asked)) continue
      // Two chats can file the same version before either sees the other's ask.
      if (was !== undefined && one.version !== undefined && waitVersion(one) === waitVersion(was.asked) &&
        one.source === 'filed' && was.asked.source === 'filed' && one.by.session !== was.asked.by.session) continue
      const fresh = was === undefined || waitVersion(one) > waitVersion(was.asked) || (one.version === undefined && (was.closed !== undefined || (was.answered !== undefined && was.answered.at < one.at && one.source === 'filed')))
      if (fresh && was !== undefined) onVersion?.(was)
      logged.set(one.id, fresh ? { asked: one, firstAt: one.at } : { ...was!, asked: { ...one, at: was!.firstAt } })
      continue
    }
    if (was === undefined || (one.version !== undefined && one.version !== waitVersion(was.asked))) continue
    // T566: two windows can clear and answer the same question. The answer stands in every reader, whichever came first.
    if (one.kind === 'closed' && one.cleared === true && (was.press !== undefined || was.answered !== undefined)) continue
    if ((one.kind === 'pressed' || one.kind === 'answered') && was.closed?.cleared === true) delete was.closed
    if (one.kind === 'delivered' && one.cleared === true) {
      if (one.by.session === was.asked.by.session) was.toldCleared = true
      continue
    }
    if (one.kind === 'messaged') {
      if (one.by.session === was.asked.by.session) was.messagedAt ??= one.at
      continue
    }
    if (one.kind === 'delivery-failed') {
      if (one.pressSession !== '' && was.press?.at === one.pressAt && was.press.session === one.pressSession) was.undelivered = true
      continue
    }
    if (one.kind === 'delivery-released') {
      if (!was.delivered && one.pressSession !== '' && was.press?.at === one.pressAt && was.press.session === one.pressSession) delete was.claimedAt
      continue
    }
    if (one.kind === 'delivery-claimed' || one.kind === 'delivered') {
      if (was.delivered || one.by.session === '' || one.pressSession === '') continue
      if (one.pressSession === undefined || one.pressAt === undefined) {
        if (was.press?.to === one.by.session) {
          was.delivered = true
          if (one.kind === 'delivered') was.deliveredAt = one.at
        }
        continue
      }
      // A claim pins the press being handed to the engine. A competing file
      // that arrived later with an earlier timestamp cannot replace it.
      // A completed receipt can settle the press in a chat that still lacks the alias.
      const saved = answersOf(one.id).find((event): event is PressEvent => event.kind === 'pressed' && event.id === one.id && event.version === one.version && event.session === one.pressSession && event.at === one.pressAt &&
        (pressRecipient(event, was.asked) === one.by.session || (one.kind === 'delivered' && event.to === undefined && (was.asked.to ?? was.asked.by.session) === '')))
      const answer = answersOf(one.id).find((event): event is NonNullable<Folded['answered']> => event.kind === 'answered' && event.id === one.id && event.version === one.version && event.by.session === one.pressSession && event.at === one.pressAt)
      if (saved !== undefined && answer !== undefined) {
        const accepted = { ...saved, to: pressRecipient(saved, was.asked) }
        if (one.kind === 'delivery-claimed') {
          was.deliveryTries = (samePress(was.press, accepted) ? was.deliveryTries ?? 0 : 0) + 1
          was.claimedAt = one.at
        }
        was.press = accepted
        was.answered = answer
        if (was.closed?.fromPress === true) delete was.closed
        if (one.kind === 'delivered') {
          was.delivered = true
          was.deliveredAt = one.at
        }
      }
    } else if (one.kind === 'pressed') {
      if (was.press === undefined && was.answered === undefined && was.closed === undefined) {
        const to = pressRecipient(one, was.asked)
        was.press = to === one.to ? one : { ...one, to }
      }
    } else if (one.kind === 'answered') {
      if (one.version === undefined || (was.answered === undefined && was.closed === undefined && (was.press === undefined || (one.by.session !== '' && was.press.session === one.by.session && was.press.at === one.at)))) was.answered = one
    } else if (one.version === undefined || (was.closed === undefined && (one.fromPress !== true || (one.by.session !== '' && was.press?.at === one.at && was.press.session === one.by.session)))) was.closed = one
  }
  for (const fold of logged.values()) {
    if (isClaimLapsed(fold, now)) {
      if (hasGivenUp(fold, now)) fold.undelivered = true
      delete fold.claimedAt
    }
    onVersion?.(fold)
  }
  return logged
}

export function versionedAsk(event: AskedEvent, events: readonly DecisionEvent[]): AskedEvent | undefined {
  const prior = foldWaits(events).get(event.id)
  if (prior === undefined) return { ...event, version: 1 }
  const words = ({ at: _, by: __, version: ___, ...ask }: AskedEvent) => JSON.stringify(ask)
  if (prior.answered === undefined && prior.closed === undefined && words(prior.asked) === words(event)) return undefined
  return { ...event, version: waitVersion(prior.asked) + 1 }
}

/** The same call keeps the id it was first filed under, by this mod or an older one. Two calls whose short ids collide are told apart by a number. */
export function uniqueWait(event: AskedEvent, events: readonly DecisionEvent[]): AskedEvent {
  if (event.toolUseId === undefined) return event
  const asks = events.filter((one): one is AskedEvent => one.kind === 'asked')
  const same = asks.find(one => one.by.session === event.by.session && one.toolUseId === event.toolUseId)
  if (same !== undefined) return { ...event, id: same.id }
  let id = event.id
  for (let n = 2; asks.some(one => one.id === id); n += 1) id = `${event.id}-${n}`
  return { ...event, id }
}

/**
 * The asking chat's next prompt starts: its earlier turns' start cards have had their moment, so they close as superseded.
 * Never an answer and never an order: the person's words answer nothing, the wait just stops asking.
 * T358: a typed reply clears no wrap-up question, since the mod cannot tell which one it answered. A question
 * clears only by a press, or when the chat closes it with the close tool; the chat is shown its open ones (openQuestions).
 */
export function supersededWaits(events: readonly DecisionEvent[], by: By, now: number, thisTurn: ReadonlySet<string> = new Set(), before = Infinity): DecisionEvent[] {
  // T203: A reply found on reload can only supersede waits it came after.
  return [...foldWaits(events).values()]
    .filter(({ asked, answered, closed }) => answered === undefined && closed === undefined && asked.by.session === by.session && !thisTurn.has(asked.id) && asked.at < before && asked.auto === 'start')
    .map(({ asked }): DecisionEvent => ({ kind: 'closed', id: asked.id, at: now, by, version: waitVersion(asked), reason: noDrift.superseded }))
}

// A living child with the same title also closes a new card. Compare first-seen times if that happens.
export function startedWaits(events: readonly DecisionEvent[], by: By, others: readonly Heartbeat[], now: number): DecisionEvent[] {
  return [...foldWaits(events).values()]
    .filter(({ asked, answered, closed }) => answered === undefined && closed === undefined && asked.by.session === by.session && asked.auto === 'start'
      && others.some(beat => beat.parentSession === by.session && beat.name === asked.title && beat.at > asked.at))
    .map(({ asked }): DecisionEvent => ({ kind: 'closed', id: asked.id, at: now, by, version: waitVersion(asked), reason: noDrift.started }))
}

/** A question a chat put to the person: filed with the ask tool, or a next-step question or card. Not the engine's prompts, git's own merges and releases, or the guide's. */
const isChatQuestion = ({ source, auto }: AskedEvent): boolean =>
  source === 'filed' ? auto === undefined || auto === 'start' : source === 'question' && (auto === 'wrap-up' || auto === 'question')

/**
 * T358, T566: this chat's open questions as the panes show them (one per question), oldest first: what its next message may answer.
 * Read from the log alone, so a reload or a /clear loses none. A start card closes by itself, so it is not
 * named; a production question is, until it is pressed or closed. `onScreen` holds the calls whose card is still up in this chat.
 */
export function openQuestions(events: readonly DecisionEvent[], session: string, onScreen: ReadonlySet<string> = new Set()): AskedEvent[] {
  if (session === '') return []
  const folds = foldWaits(events)
  const hidden = olderCopies(folds)
  return [...folds].filter(([id, fold]) => fold.answered === undefined && fold.closed === undefined && fold.asked.by.session === session && !hidden.has(id)
    && isChatQuestion(fold.asked) && fold.asked.auto !== 'start' && !(fold.asked.toolUseId !== undefined && onScreen.has(fold.asked.toolUseId)))
    .sort(([a, one], [b, two]) => one.firstAt - two.firstAt || (a < b ? -1 : 1)).map(([, { asked }]) => asked)
}

/** T566: the open older copies behind this question: a chat that withdraws it withdraws them too, or the next copy would show. */
export function hiddenCopies(events: readonly DecisionEvent[], id: string): AskedEvent[] {
  const folds = foldWaits(events)
  return [...olderCopies(folds)].flatMap(([copy, newest]) => newest === id ? [folds.get(copy)!.asked] : [])
}

/**
 * T566: what the pane needs to let the person clear an open question: the key `clearFromPane` takes and the question's age.
 * Undefined where there is nothing to clear: git raises its merges and releases again, a prompt is answered in its chat, the guide has its own Skip.
 * So is the engine's own question card, until its chat is gone.
 */
export function clearOffer(decision: Decision, yard: Pick<Yard, 'at' | 'actors'>): { key: string; ageMs: number } | undefined {
  if ((decision.source !== 'filed' && decision.openOnly !== true) || decision.setup === true || isQuietPress(decision.id) || decision.answer !== undefined || decision.settledAt !== undefined) return undefined
  if (decision.isCard === true && yard.actors.some(actor => askedByActor(decision, actor))) return undefined
  // The pane's yard already carries the version in the id.
  return { key: readWaitKey(decision.id).id === decision.id ? waitKey(decision) : decision.id, ageMs: Math.max(0, yard.at - decision.since) }
}

/** T566: this chat's open questions the person has now sent a message past, each marked once. */
export function messagedMarks(events: readonly DecisionEvent[], open: readonly AskedEvent[], by: By, now: number): DecisionEvent[] {
  const folds = foldWaits(events)
  return open.filter(one => folds.get(one.id)?.messagedAt === undefined).map(one => ({ kind: 'messaged', id: one.id, at: now, by, version: waitVersion(one) }))
}

/**
 * T566: a question that may be answered already: the person has sent a message in the asking chat since, it has waited a day,
 * or that chat is gone (no actor stands for it, as its dashed outline says). Never one the person could not clear, nor a start card.
 */
export function isOldQuestion(yard: Pick<Yard, 'at' | 'actors'>, decision: Decision): boolean {
  const offer = clearOffer(decision, yard)
  if (offer === undefined || decision.asks === 'start') return false
  return decision.messaged === true || offer.ageMs >= thresholds.oldQuestionHours * thresholds.hourMs || !yard.actors.some(actor => askedByActor(decision, actor))
}

/** T566: the line that clears one open question for the person, checked against the latest log, or why there is none. Never an answer. */
export function clearPlan(events: readonly DecisionEvent[], key: string, now: number, by: By): { close: DecisionEvent; why?: undefined } | { close?: undefined; why: string } {
  const { id, version } = readWaitKey(key)
  const fold = foldWaits(events).get(id)
  if (fold === undefined || !isChatQuestion(fold.asked)) return { why: noDrift.notOpen }
  if (waitVersion(fold.asked) !== version) return { why: noDrift.changed }
  const answer = fold.answered?.choice ?? fold.press?.choice
  if (answer !== undefined) return { why: noDrift.alreadyDecided(answer) }
  if (fold.closed !== undefined) return { why: noDrift.alreadyClosed }
  return { close: { kind: 'closed', id, at: now, by, version, reason: noDrift.clearedReason, cleared: true } }
}

/** T566: the log as if nobody had cleared this question: what an answer held meanwhile is judged by. */
export const withoutClears = (events: readonly DecisionEvent[], id: string): DecisionEvent[] =>
  events.filter(one => !(one.kind === 'closed' && one.cleared === true && one.id === id))

/** T566: this chat's questions the person cleared and it has not been told of. */
export function clearedQuestions(events: readonly DecisionEvent[], session: string): AskedEvent[] {
  if (session === '') return []
  return [...foldWaits(events).values()].filter(one => one.closed?.cleared === true && one.toldCleared !== true && one.asked.by.session === session).map(one => one.asked)
}

const questionSaid = (title: string) => title.trim().replace(/\s+/g, ' ').toLowerCase()

/** T358: an AskUserQuestion card whose title was cut short keeps its whole question, so it merges only with that very question. */
export function withCardText(ask: AskedEvent, input: unknown): AskedEvent {
  const said = ask.auto === 'question' ? questionText(input) : undefined
  return said === undefined || said === ask.title ? ask : { ...ask, said }
}

/**
 * T358: a chat that asks the same next-step question again shows it once, as its newest copy. The older copies still open
 * hide behind it, and stay hidden once that copy is answered, so one answer clears them all. Filed and git asks never merge.
 * A copy withdrawn unanswered (a dismissed card) clears nothing: the newest copy still open shows instead.
 * Each hidden copy maps to the newest copy hiding it.
 */
function olderCopies(logged: ReadonlyMap<string, Folded>): Map<string, string> {
  const keys = new Map<string, string>()
  for (const [id, { asked: ask }] of logged) {
    // A card's cut title merges by its whole question; a cut card logged without it merges with nothing longer.
    if (ask.source === 'question' && (ask.auto === 'wrap-up' || ask.auto === 'question') && ask.by.session !== '') keys.set(id, `${ask.by.session}\n${questionSaid(ask.said ?? ask.title)}`)
  }
  const newest = new Map<string, [string, Folded]>()
  for (const [id, key] of keys) {
    const fold = logged.get(id)!
    if (fold.answered === undefined && fold.closed?.reason === noDrift.withdrawn) continue
    const was = newest.get(key)
    if (was === undefined || was[1].firstAt < fold.firstAt || (was[1].firstAt === fold.firstAt && was[0] < id)) newest.set(key, [id, fold])
  }
  const hidden = new Map<string, string>()
  for (const [id, key] of keys) {
    const fold = logged.get(id)!
    if (fold.answered === undefined && fold.closed === undefined && newest.get(key)![0] !== id) hidden.set(id, newest.get(key)![0])
  }
  return hidden
}

/** A prompt can carry the receipt of a quiet choice already recorded against a wait. */
export function quietAnswers(events: readonly DecisionEvent[], session: string): Folded[] {
  if (session === '') return []
  return [...foldWaits(events).values()].filter(one => one.press?.to === session && one.press.message === undefined && (one.answered !== undefined || one.closed?.fromPress === true)
    && (one.closed === undefined || one.closed.fromPress === true) && !one.delivered)
}

/** A train's evidence now: what the ticket compares with what it was when asked. */
export function evidenceOf(work: Work | undefined, clashes: readonly Clash[]): Evidence | undefined {
  const top = work?.branches.at(-1)
  if (work === undefined || top === undefined) return undefined
  return {
    merge: top.merge,
    behind: top.behind,
    sharesFilesWith: clashes.filter(clash => clash.a === work.id || clash.b === work.id).length,
    isStacked: work.branches.length > 1,
  }
}

const sameEvidence = (a: Evidence, b: Evidence): boolean => a.merge === b.merge && a.behind === b.behind && a.sharesFilesWith === b.sharesFilesWith && a.isStacked === b.isStacked

/** This chat's open asks, for its heartbeat and its own signals: each loop stopped on a permission prompt or a question, and each sub-agent waiting. */
export function ownAsks(crew: Crew, session?: string, observer?: string): (HeartAsk & { loop?: string })[] {
  const s = session === undefined ? observer ?? shortSession('') : shortSession(session)
  const found: (HeartAsk & { loop?: string })[] = []
  for (const [loop, ask] of Object.entries(crew.asking)) {
    const agent = loop === '' ? undefined : crew.agents.find(row => row.id === loop)
    const who = agent?.name ?? 'A sub-agent'
    const asks = ask.kind ?? 'answer'
    const title = ask.title ?? (asks === 'allow' ? 'Allow?' : loop === '' ? 'A question for you' : `${who} waits on you`)
    found.push({ id: `ask-${s}-${loop === '' ? 'main' : loop.slice(0, 16)}`, asks, title, ...(ask.what === undefined ? {} : { what: ask.what }), since: ask.since, ...(loop === '' ? {} : { loop }) })
  }
  return found
}

/** The decisions, newest answers too, and the log of answers, from everything that was read. */
export function decisionsOf(input: Inputs): Pick<Yard, 'decisions' | 'answers' | 'pendingReleases'> {
  const { now, session, work, lanes, actors, clashes, isTagged } = input
  const actorById = new Map(actors.map(actor => [actor.id, actor]))
  const workOfBranch = new Map<string, Work>()
  for (const one of work) for (const branch of one.branches) workOfBranch.set(branch.name, one)
  const actorOf = (asker: string): string => (asker === session ? 'this-chat' : `chat:${asker}`)
  const workOfActor = (id: string): Work | undefined => {
    const actor = actorById.get(id)
    if (id === 'this-chat') return work.find(one => one.isYours)
    return actor?.branch === undefined ? undefined : workOfBranch.get(actor.branch)
  }
  const nameOf = (id: string): string | undefined => {
    const actor = actorById.get(id)
    // This chat is called "Claude" until its own name is known (model.ts): no name at all is better than that one for a second.
    if (actor?.kind === 'this-chat' && actor.name === 'Claude') return undefined
    const name = actor?.name
    return name === undefined ? undefined : shortName(name)
  }

  const logged = foldWaits(input.events)
  const copies = olderCopies(logged)

  const decisions: Decision[] = []
  const answers: Answer[] = []
  const pendingReleases: string[] = []
  const seen = new Set<string>()

  /** Settled when its answer has taken effect: the asker went back to work after it, or long ago. */
  const answeredSettled = (askedBy: string | undefined, at: number): boolean => {
    const asker = askedBy === undefined ? undefined : actorById.get(askedBy)
    if (now - at > ANSWERED_MS) return true
    return asker !== undefined && asker.status === 'working' && (asker.statusSince ?? 0) > at
  }

  const blockingOf = (askedBy: string | undefined): boolean => {
    const asker = askedBy === undefined ? undefined : actorById.get(askedBy)
    return asker !== undefined && asker.status !== 'working'
  }

  // Git's decisions now: ready branches and UATs ahead of live.
  const gitNow = new Map<string, { asks: Decision['asks']; title: string; on: Decision['on']; to?: string; lane?: string; branch?: string; revision?: string }>()
  for (const one of work) {
    if (one.stage !== 'ready' || !one.branches.some(branch => branch.isReady === true)) continue
    const top = one.branches.at(-1)!
    gitNow.set(`merge-${top.name}`, { asks: 'merge', title: mergeTitle(one.title, top.name), on: { work: one.id, ...(one.lane === undefined ? {} : { lane: one.lane }), stage: 'ready' }, ...(one.driver !== undefined && one.driver.startsWith('chat:') ? { to: one.driver } : {}), branch: top.name, revision: top.sha })
  }
  for (const lane of lanes) {
    if (lane.isParked === true || lane.uat === undefined || lane.uat.aheadOfLive <= 0) continue
    gitNow.set(`release-${lane.id}`, { asks: 'release', title: noDrift.releaseQuestion(lane.name), on: { lane: lane.id, stage: 'uat' }, lane: lane.id, revision: `${lane.uat.since}:${lane.uat.holds ?? ''}:${lane.live?.version ?? ''}` })
  }

  for (const [id, fold] of logged) {
    if (copies.has(id)) continue
    const ask = fold.asked
    const raised = ask.source === 'git' ? gitNow.get(id) : undefined
    if (raised?.revision !== undefined && ask.revision !== undefined && raised.revision !== ask.revision) {
      if (fold.answered !== undefined) answers.push(answerOf(id, ask, fold.answered))
      continue
    }
    if (fold.closed !== undefined && releaseYesAt(fold) === undefined) {
      // A git question that became ineligible may arise again, with a fresh version.
      if (!(ask.source === 'git' && fold.closed.reason === noDrift.notOpen) && (ask.auto !== undefined || ask.version !== undefined)) seen.add(id)
      if (fold.answered !== undefined && ask.version !== undefined) answers.push(answerOf(id, ask, fold.answered))
      continue
    }
    // Keep answers to retired notices and detected prompts in history. Current prompts are read live.
    if (ask.auto === 'compact' || ask.auto === 'permission' || ((ask.source === 'permission' || ask.source === 'question') && ask.auto === undefined)) {
      if (fold.answered !== undefined) answers.push(answerOf(id, ask, fold.answered))
      seen.add(id)
      continue
    }
    const isGit = ask.source === 'git'
    const now$ = isGit ? gitNow.get(id) : undefined
    // A git decision git no longer raises is settled: merged, released or gone.
    if (isGit && now$ === undefined) {
      if (fold.answered !== undefined) answers.push(answerOf(id, ask, fold.answered))
      seen.add(id)
      continue
    }
    // A branch that is no train yet may stand as an idea stop, under its own name.
    const train = ask.branch === undefined ? undefined : workOfBranch.get(ask.branch) ?? work.find(one => one.stage === 'idea' && one.id === ask.branch)
    const askedBy = isGit ? now$?.to : ask.by.session ? actorOf(ask.by.session) : undefined
    // A filed decision about a branch is settled once that branch is merged; a gone branch settles it only once answered (T229: a deleted branch must not drop an open question).
    const top = train?.branches.find(branch => branch.name === ask.branch)
    const waits = ask.waits
    const byTag = waits !== undefined && isTagged !== undefined
    // Only a branch that held commits when asked is settled so: a fresh branch with nothing committed is no train yet, neither merged nor gone (Signalbox's rule).
    // T554: an answer still on its way keeps the question open, or its chat waits for ever. Only a merge or release whose branch is seen merged needs no order any more.
    const isOwed = fold.closed === undefined && fold.answered !== undefined && fold.press?.message !== undefined && !fold.delivered && !hasGivenUp(fold, now) && now - fold.press.at < GONE_ANSWER_MS
    const isLanded = top !== undefined && top.ahead === 0
    const isSettledByGit = !isGit && !byTag && ask.hadWork === true && ask.branch !== undefined && ask.branch !== input.trunk &&
      (isOwed ? isLanded && (ask.asks === 'merge' || ask.asks === 'release') : isLanded || (train === undefined && fold.answered !== undefined))
    // A release ask whose branch still has commits to ship is not released, whatever the lane's UAT says: a branch that goes live without passing UAT
    // leaves UAT level with live, and settling it here dropped the ask: no signal, nothing waiting (20 November).
    const isStillAhead = ask.branch !== undefined && top !== undefined && top.ahead > 0
    const lane = ask.asks === 'release' && ask.lane !== undefined ? lanes.find(lane => lane.id === ask.lane) : undefined
    // T157: a newer tag on its lane settles a release card when it covers what the card waited on, as a merge settles a merge card.
    // shortcut: a waiting commit older than the ticket-history walk (ticketHistorySince) reads as untagged, so its card stays open; widen the walk if that bites.
    const isReleased = !isGit && !isStillAhead && ask.asks === 'release' && (byTag
      ? lane?.live?.version !== undefined && lane.live.version !== waits.live && waits.shas.every(sha => isTagged(sha, lane.id))
      : ask.lane !== undefined && lane?.uat?.aheadOfLive === 0)
    // The card closed the question, but Git still decides when its release lands.
    if (fold.closed !== undefined) {
      if (!isReleased && !isSettledByGit) pendingReleases.push(waitKey(ask))
      if (fold.answered !== undefined && ask.version !== undefined) answers.push(answerOf(id, ask, fold.answered))
      seen.add(id)
      continue
    }
    const on: Decision['on'] = isGit
      ? now$!.on
      : train !== undefined
        ? { work: train.id, ...(train.lane === undefined ? {} : { lane: train.lane }), stage: train.stage }
        : ask.lane !== undefined
          ? { lane: ask.lane, ...(ask.asks === 'release' ? { stage: 'uat' as const } : {}) }
          : (() => {
              const theirs = askedBy === undefined ? undefined : workOfActor(askedBy)
              return theirs === undefined ? {} : { work: theirs.id, ...(theirs.lane === undefined ? {} : { lane: theirs.lane }), stage: theirs.stage }
            })()
    const evidenceNow = evidenceOf(on.work === undefined ? undefined : work.find(one => one.id === on.work), clashes)
    const answered = fold.answered
    const production = isProductionWait(fold)
    const delivery = fold.press?.message === undefined ? undefined : fold.delivered ? 'delivered' : 'queued'
    const settledAt = isSettledByGit || isReleased ? now : !production && delivery !== 'queued' && answered !== undefined && ((fold.delivered === true && !isGit && (ask.asks !== 'merge' && ask.asks !== 'release' || !goesAhead(answered))) || answeredSettled(askedBy, answered.at)) ? answered.at : undefined
    if (answered !== undefined) answers.push(answerOf(id, ask, answered))
    seen.add(id)
    if (settledAt !== undefined) continue
    const openOnly = ask.auto === 'question' || ask.auto === 'wrap-up'
    const isBlocking = answered === undefined && !isGit && ask.auto !== 'setup' && (ask.auto === 'question' || blockingOf(askedBy))
    const askedByName = askedBy !== undefined && nameOf(askedBy) !== undefined ? nameOf(askedBy)! : ask.by.name === undefined ? undefined : shortName(ask.by.name)
    // Production: the one answer says where the yes is typed, naming the asking chat.
    const isProduction = production
    const options = isProduction ? [productionAnswer(input.orchestrator?.name === undefined ? askedByName : shortName(input.orchestrator.name))] : ask.options.length > 0 ? ask.options : DEFAULT_OPTIONS
    const outcomes = isProduction ? undefined : outcomesFor(options, ask.outcomes)
    decisions.push({
      id,
      ...(delivery === undefined ? {} : { delivery }),
      ...(ask.version === undefined ? {} : { version: ask.version }),
      ...(ask.revision === undefined ? {} : { revision: ask.revision }),
      ...(ask.quiet === undefined ? {} : { quiet: ask.quiet }),
      ...(openOnly ? { openOnly: true as const } : {}),
      ...(ask.auto === 'question' ? { isCard: true as const } : {}),
      ...(ask.boxOptions === undefined ? {} : { boxOptions: ask.boxOptions }),
      asks: ask.asks,
      title: ask.title,
      ...(ask.ticket === undefined ? {} : { ticket: ask.ticket }),
      ...(ask.why === undefined ? {} : { why: ask.why }),
      on,
      ...(askedBy === undefined ? {} : { askedBy }),
      since: fold.firstAt,
      isBlocking,
      source: ask.source,
      ...(ask.auto === 'setup' ? { setup: true as const } : {}),
      ...(ask.atAsk === undefined ? {} : { evidenceAtAsk: ask.atAsk }),
      ...(ask.atAsk !== undefined && evidenceNow !== undefined && !sameEvidence(ask.atAsk, evidenceNow) ? { hasChanged: true } : {}),
      ...(answered === undefined ? {} : { answer: { is: answered.is, ...(answered.note === undefined ? {} : { note: answered.note }), at: answered.at, ...(answered.wasBlocking === undefined ? {} : { wasBlocking: answered.wasBlocking }) }, choice: answered.choice }),
      options,
      ...(outcomes === undefined ? {} : { outcomes }),
      ...(ask.details === undefined ? {} : { details: ask.details }),
      ...(ask.link === undefined ? {} : { link: ask.link }),
      ...(isProduction ? { isProduction: true as const } : {}),
      session: (ask.to ?? (isGit ? (now$?.to?.replace(/^chat:/, '') ?? session) : ask.by.session)) || undefined,
      ...(askedByName === undefined ? {} : { askedByName }),
      ...(fold.messagedAt === undefined ? {} : { messaged: true as const }),
    })
  }

  // Git's decisions nobody has answered yet.
  for (const [id, raised] of gitNow) {
    if (seen.has(id)) continue
    const evidence = evidenceOf(raised.on.work === undefined ? undefined : work.find(one => one.id === raised.on.work), clashes)
    const production = raised.asks === 'release'
    const recipient = input.orchestrator
    const name = recipient?.name === undefined ? undefined : shortName(recipient.name)
    const previous = logged.get(id)
    decisions.push({
      id,
      ...(raised.revision === undefined ? {} : { revision: raised.revision, version: previous === undefined ? 1 : waitVersion(previous.asked) + 1 }),
      asks: raised.asks,
      title: raised.title,
      on: raised.on,
      ...(raised.to === undefined ? {} : { askedBy: raised.to }),
      since: sinceOf(raised, work, lanes, now),
      isBlocking: false,
      source: 'git',
      ...(evidence === undefined ? {} : { evidenceAtAsk: evidence }),
      ...(production ? { isProduction: true as const } : {}),
      options: production ? [productionAnswer(name)] : DEFAULT_OPTIONS,
      session: (recipient?.session ?? raised.to?.replace(/^chat:/, '') ?? session) || undefined,
      ...(raised.to !== undefined && nameOf(raised.to) !== undefined ? { askedByName: nameOf(raised.to)! } : {}),
    })
  }

  // Prompts and questions now: this chat's, from its crew; the others', from their heartbeats.
  const prompt = (ask: HeartAsk, askedBy: string, onWork: Work | undefined, toSession?: string): Decision => ({
    id: ask.id,
    asks: ask.asks,
    title: ask.title,
    ...(ask.what === undefined ? {} : { what: ask.what }),
    on: onWork === undefined ? {} : { work: onWork.id, ...(onWork.lane === undefined ? {} : { lane: onWork.lane }), stage: onWork.stage },
    askedBy,
    since: ask.since,
    isBlocking: true,
    source: ask.asks === 'allow' ? 'permission' : 'question',
    ...(toSession ? { session: toSession } : {}),
    ...(nameOf(askedBy) === undefined ? {} : { askedByName: nameOf(askedBy)! }),
  })
  if (input.crew !== undefined) {
    for (const ask of ownAsks(input.crew, session, input.observer)) {
      const askedBy = ask.loop ?? 'this-chat'
      const beside = ask.loop === undefined ? undefined : actorById.get(ask.loop)?.beside
      decisions.push(prompt(ask, askedBy, beside === undefined ? workOfActor('this-chat') : work.find(one => one.id === beside), session))
    }
  }
  const newest = new Map<string, Heartbeat>()
  const self = heartbeatActorId(input)
  for (const beat of input.beats) {
    const id = heartbeatActorId(beat)
    if (id !== self && (newest.get(id)?.at ?? -1) < beat.at) newest.set(id, beat)
  }
  for (const beat of newest.values()) {
    const askedBy = heartbeatActorId(beat)
    const chat = actorById.get(askedBy)
    if (chat === undefined || beat.ended) continue
    // Only what the chat names as asked counts: a status alone says nothing (F2).
    const seen = new Set<string>()
    const prefix = beat.session === undefined && beat.observer !== undefined ? `ask-${beat.observer}-` : undefined
    for (const ask of beat.asks ?? []) {
      if (beat.session !== undefined && isCompactWaitId(beat.session, ask.id)) continue
      const id = prefix === undefined || ask.id.startsWith(prefix) ? ask.id : `${prefix}${ask.id.replace(/^ask-chat-/, '')}`
      if (logged.has(ask.id) || seen.has(id)) continue
      seen.add(id)
      decisions.push(prompt({ ...ask, id }, askedBy, workOfActor(askedBy), beat.session))
    }
  }

  answers.sort((a, b) => b.at - a.at)
  return { decisions, answers, ...(pendingReleases.length ? { pendingReleases } : {}) }
}

function answerOf(id: string, ask: DecisionEvent & { kind: 'asked' }, answered: DecisionEvent & { kind: 'answered' }): Answer {
  return { decision: id, subject: answered.subject ?? subjectOf({ id, title: ask.title, asks: ask.asks }), is: answered.is, at: answered.at, by: answered.by.session }
}

/** When git's decision arose: the ready branch's last change, or the UAT's. */
function sinceOf(raised: { on: Decision['on']; lane?: string }, work: readonly Work[], lanes: readonly Lane[], now: number): number {
  if (raised.lane !== undefined) return Math.min(now, lanes.find(lane => lane.id === raised.lane)?.uat?.since ?? now)
  const train = work.find(one => one.id === raised.on.work)
  return Math.min(now, train?.branches.at(-1)?.updatedAt ?? now)
}

/**
 * The actors as the decisions leave them: a chat that filed a decision and
 * stopped is waiting on the person (the header counts it), from the moment it asked.
 */
export function actorsWaiting(actors: readonly Actor[], decisions: readonly Decision[]): Actor[] {
  return actors.map(actor => {
    if (actor.status === 'waiting-on-you') return actor
    const holding = decisions.filter(d => d.askedBy === actor.id && d.isBlocking && d.answer === undefined)
    if (holding.length === 0) return actor
    if (actor.status === 'working' && (!holding.some(one => one.openOnly) || actors.some(one => one.parent === actor.id && one.kind === 'agent' && one.status === 'working'))) return actor
    return { ...actor, status: 'waiting-on-you', statusSince: Math.min(...holding.map(d => d.since)) }
  })
}

// ---- Asking and answering, as log lines ------------------------------------------------

/** The `asked` line for a filed decision. */
export function askedEvent(ask: Ask, now: number, by: By, work: readonly Work[], clashes: readonly Clash[], yard?: Pick<Yard, 'lanes' | 'unreleased'>): DecisionEvent & { kind: 'asked' } {
  const train = ask.branch === undefined ? undefined : work.find(one => one.branches.some(branch => branch.name === ask.branch))
  const top = train?.branches.find(branch => branch.name === ask.branch)
  const atAsk = evidenceOf(train, clashes)
  const lane = ask.asks === 'release' && ask.lane !== undefined ? yard?.lanes.find(lane => lane.id === ask.lane) : undefined
  let waits: AskedEvent['waits']
  if (lane !== undefined) {
    const live = lane.live?.version
    const shas = new Set<string>()
    for (const tip of yard?.unreleased ?? []) {
      if (tip.lane === lane.id || tip.lane === undefined) shas.add(tip.sha)
    }
    if (top !== undefined && top.ahead > 0 && top.sha !== undefined) shas.add(top.sha)
    waits = { ...(live === undefined ? {} : { live }), shas: [...shas] }
  }
  return {
    kind: 'asked',
    id: ask.id,
    at: now,
    by,
    title: ask.title,
    asks: ask.asks,
    source: 'filed',
    ...(ask.ticket === undefined ? {} : { ticket: ask.ticket }),
    ...(ask.why === undefined ? {} : { why: ask.why }),
    ...(ask.lane === undefined ? {} : { lane: ask.lane }),
    ...(ask.branch === undefined ? {} : { branch: ask.branch }),
    options: ask.options,
    ...(ask.quiet === undefined ? {} : { quiet: ask.quiet }),
    ...(ask.isProduction === true ? { isProduction: true } : {}),
    ...(ask.outcomes === undefined ? {} : { outcomes: ask.outcomes }),
    ...(ask.details === undefined ? {} : { details: ask.details }),
    ...(ask.link === undefined ? {} : { link: ask.link }),
    ...(top !== undefined && top.ahead > 0 ? { hadWork: true } : {}),
    ...(atAsk === undefined ? {} : { atAsk }),
    ...(waits === undefined ? {} : { waits }),
  }
}

/**
 * The lines an answer adds: for a decision nobody filed (git's), its question
 * first, so every reader holds it; then the answer, with its subject.
 */
export function answerEvents(decision: Decision, choice: string, now: number, by: By, isFiled: boolean, note?: string): DecisionEvent[] {
  const said = text(choice, 40)
  const lines: DecisionEvent[] = []
  if (!isFiled) {
    lines.push({
      kind: 'asked',
      id: decision.id,
      at: decision.since,
      by,
      title: decision.title,
      asks: decision.asks,
      source: decision.source,
      ...(decision.ticket === undefined ? {} : { ticket: decision.ticket }),
      ...(decision.revision === undefined ? {} : { revision: decision.revision }),
      ...(decision.on.lane === undefined ? {} : { lane: decision.on.lane }),
      ...(decision.on.stage === undefined ? {} : { stage: decision.on.stage }),
      // A production decision's answer names a chat; the log keeps its plain marker.
      options: decision.isProduction === true ? [CONFIRM_IN_CHAT] : decision.options ?? DEFAULT_OPTIONS,
      ...(decision.isProduction === true ? { isProduction: true } : {}),
      ...(decision.evidenceAtAsk === undefined ? {} : { atAsk: decision.evidenceAtAsk }),
      ...(decision.session === undefined ? {} : { to: decision.session }),
    })
  }
  const why = note === undefined ? '' : text(note, 400)
  lines.push({ kind: 'answered', id: decision.id, at: now, by, choice: said, is: answerIs(said), subject: subjectOf(decision), wasBlocking: decision.isBlocking, ...(decision.ticket === undefined ? {} : { ticket: decision.ticket }), ...(why === '' ? {} : { note: why }) })
  return lines
}

/** Whether the button opens a card that must be answered in its chat. */
export const opensCard = (decision: Decision): boolean => decision.openOnly === true || decision.asks === 'start'

/** Whether the pane can answer a decision: a permission prompt or the engine's own question is answered in the chat. */
export const canAnswer = (decision: Decision): boolean => decision.source !== 'permission' && decision.source !== 'question' && !opensCard(decision) && decision.answer === undefined

export type PressPlan = { why: string; events?: undefined; openOnly?: undefined } | { events?: undefined; openOnly: true; why?: undefined } | { events: DecisionEvent[]; press: PressEvent; openOnly?: undefined }

/** Check the words, version and latest log before recording a person's press. */
export function pressPlan(decision: Decision | undefined, id: string, version: number, choice: string, now: number, by: By, events: readonly DecisionEvent[], to: string | undefined, message: string, current: readonly Decision[] = [], revision?: string): PressPlan {
  const folds = foldWaits(events, undefined, now)
  const prior = folds.get(id)
  const shownVersion = decision === undefined ? undefined : waitVersion(decision)
  const loggedVersion = prior === undefined ? undefined : waitVersion(prior.asked)
  const revisionChanged = decision?.revision !== undefined && prior?.asked.revision !== decision.revision
  const supersedes = loggedVersion !== undefined && shownVersion !== undefined &&
    (loggedVersion < shownVersion || (loggedVersion === shownVersion && revisionChanged))
  const fold = supersedes ? undefined : prior
  if ((fold !== undefined && loggedVersion !== version) || (decision !== undefined && (shownVersion !== version || decision.revision !== revision))) return { why: noDrift.changed }
  const previous = fold?.answered?.choice ?? fold?.press?.choice ?? (fold?.closed?.cleared === true ? undefined : fold?.closed?.reason) ?? decision?.choice ?? decision?.answer?.is
  if (previous !== undefined) return { why: noDrift.alreadyDecided(previous) }
  if (decision === undefined || decision.settledAt !== undefined || (!canAnswer(decision) && !opensCard(decision))) return { why: noDrift.notOpen }
  if (decision.isProduction && current.some(one => one.id !== id && one.isProduction && one.answer !== undefined && one.settledAt === undefined && !deliveryFailed(folds.get(one.id)))) return { why: noDrift.productionPending }
  if (decision.options !== undefined && !decision.options.includes(choice)) return { why: noDrift.changed }
  if (opensCard(decision)) return { openOnly: true }
  const quiet = decision.quiet === true || decision.quiet?.includes(choice) === true
  // A re-raised ask may share git's original timestamp. Log its new version after the previous one's history.
  const lines = answerEvents(decision, choice, now, by, fold !== undefined)
    .map(one => ({ ...one, version, ...(one.kind === 'asked' && supersedes ? { at: now } : {}) }))
  const recipient = (quiet ? decision.session : to) || undefined
  const deferred = recipient === undefined && fold !== undefined && (fold.asked.to ?? fold.asked.by.session) === ''
  const press: PressEvent = { kind: 'pressed', id, at: now, version, choice, by: 'person', session: by.session, ...(recipient === undefined ? {} : { to: recipient }), ...(!quiet && (deferred || recipient !== undefined) ? { message } : {}) }
  const question = lines.filter(one => one.kind === 'asked')
  const answer = lines.filter(one => one.kind === 'answered')
  const close: DecisionEvent[] = quiet ? [{ kind: 'closed', id, version, at: now, by, reason: choice, fromPress: true }] : []
  return { press, events: [...question, press, ...answer, ...close] }
}

/** C90: sending a chat message leaves this value for each unanswered card question. */
const unansweredCard = '[User did not answer this question — they sent a message instead. Treat that message as their response; do not re-ask.]'

export function cardDismissed(result: unknown): boolean {
  const answers = (result as { answers?: unknown } | null | undefined)?.answers
  return typeof answers === 'object' && answers !== null && !Array.isArray(answers) &&
    Object.values(answers).every(answer => answer === unansweredCard)
}

/** A confirmation belongs to the id and version named in the question presented by this call. */
export function productionCardClose(events: readonly DecisionEvent[], by: By, now: number, result: unknown, questions: unknown): DecisionEvent | undefined {
  const answers = (result as { answers?: unknown } | null)?.answers
  if (answers === null || typeof answers !== 'object' || !Array.isArray(questions)) return undefined
  for (const one of foldWaits(events).values()) {
    const { asked, press, closed, claimedAt, delivered } = one
    if (closed !== undefined || press?.to !== by.session || !isProductionWait(one) || (claimedAt === undefined && !delivered)) continue
    // The orchestrator may omit the revision suffix. A bare id only identifies the first version.
    const version = waitVersion(asked)
    const keys = [waitKey(asked), `${asked.id}@${version}`]
    if (version === 1) keys.push(asked.id)
    const asks = new Set(keys.map(key => noDrift.liveCardQuestion(asked.title, key)))
    const question = questions.map(entry => entry?.question).find(text => asks.has(text))
    if (question === undefined) continue
    const choice = (answers as Record<string, unknown>)[question]
    if (choice === 'Yes' || choice === 'No') return { kind: 'closed', at: now, by, id: asked.id, version, reason: noDrift.liveCardAnswered(choice) }
  }
  return undefined
}

/** Match productionCardClose's version and receiving chat. The card can finish before the delivery receipt. */
export function releaseYesAt(fold: Folded): number | undefined {
  const { asked, closed, press, claimedAt, deliveredAt } = fold
  if (asked.asks !== 'release' || !isProductionWait(fold) || closed?.reason !== noDrift.liveCardAnswered('Yes') ||
    closed.version !== waitVersion(asked) || closed.fromPress || !press?.to || press.to !== closed.by.session ||
    press.at > closed.at) return undefined
  if ((claimedAt !== undefined && claimedAt <= closed.at) || (deliveredAt !== undefined && deliveredAt <= closed.at)) return closed.at
}

export function waitingDeliveries(events: readonly DecisionEvent[], session: string, current?: readonly Decision[], now?: number): PressEvent[] {
  const folds = deliveryFolds(events, session, now)
  const blocked = blockedProduction(folds, current)
  return folds.filter(one => one.claimedAt === undefined && !one.delivered && !one.undelivered && isDeliveryOpen(one, current) && !blocked.has(one)).map(one => one.press)
}

type PendingDelivery = Folded & { press: PressEvent }
export const samePress = (one: PressEvent | undefined, press: PressEvent): boolean =>
  one?.id === press.id && one.version === press.version && one.session === press.session && one.at === press.at
const isDeliveryOpen = (one: Folded, current?: readonly Decision[]): boolean => {
  if (one.closed !== undefined) return false
  if (current === undefined) return true
  if (one.asked.source === 'git' && one.asked.revision === undefined) return false
  return current.some(decision => waitKey(decision) === waitKey(one.asked) && decision.settledAt === undefined)
}

export function claimedDeliveryMessage(wait: Folded | undefined, press: PressEvent, current: readonly Decision[]): string | undefined {
  if (wait?.claimedAt === undefined || wait.delivered || !samePress(wait.press, press) || !isDeliveryOpen(wait, current)) return undefined
  return isProductionWait(wait) ? noDrift.requestLiveCard(waitKey(wait.asked), wait.asked.title) : press.message
}

export const deliveryNeedsGit = (ask: AskedEvent): boolean => ask.source === 'git' || ask.hadWork === true || (ask.asks === 'release' && ask.lane !== undefined)

export function retireGoneDeliveries(events: readonly DecisionEvent[], by: By, now: number, current: readonly Decision[]): DecisionEvent[] {
  return deliveryFolds(events, by.session, now).flatMap(one => one.closed !== undefined || (one.claimedAt !== undefined && !one.undelivered) || one.delivered || isDeliveryOpen(one, current) ? []
    : [{ kind: 'closed', id: one.asked.id, version: waitVersion(one.asked), at: Math.max(now, one.press.at), by, reason: noDrift.notOpen }])
}

export const isProductionWait = (one: Pick<Folded, 'asked'>) => one.asked.isProduction === true || one.asked.options[0] === CONFIRM_IN_CHAT
const deliveryFailed = (one: Folded | undefined): boolean => one?.undelivered === true && one.delivered !== true
const deliveryFolds = (events: readonly DecisionEvent[], session: string, now?: number): PendingDelivery[] =>
  [...foldWaits(events, undefined, now).values()].filter((one): one is PendingDelivery => one.press?.to === session && one.press.message !== undefined && one.answered !== undefined)

function blockedProduction(folds: readonly PendingDelivery[], current: readonly Decision[] | undefined): Set<PendingDelivery> {
  const production = folds.filter(isProductionWait).sort((a, b) => a.press.at - b.press.at || a.press.session.localeCompare(b.press.session) || a.asked.id.localeCompare(b.asked.id))
  const blocked = new Set<PendingDelivery>()
  let until = -Infinity
  for (const one of production) {
    if (one.closed?.reason === noDrift.productionPending || deliveryFailed(one)) continue
    if (one.press.at < until) blocked.add(one)
    else until = one.closed?.at ?? (isDeliveryOpen(one, current) ? Infinity : until)
  }
  return blocked
}

export function closeConflictingProduction(events: readonly DecisionEvent[], by: By, now: number, current?: readonly Decision[]): DecisionEvent[] {
  return [...blockedProduction(deliveryFolds(events, by.session, now), current)].flatMap(({ asked, delivered, closed }) =>
    delivered || closed !== undefined ? [] : [{ kind: 'closed', id: asked.id, version: waitVersion(asked), by, at: now, reason: noDrift.productionPending }])
}

export const wakeForPress = (press: PressEvent, own: string, isRunning: boolean): { session_id: string; message: string } | undefined =>
  press.message === undefined || !press.to || press.to === own || isRunning ? undefined : { session_id: press.to, message: noDrift.wake }

/** The app's send tool reports acceptance in its reply. An unknown receipt is unsafe to retry. */
export function appDelivery(result: { isError?: boolean; content?: readonly { type: string; text?: string }[] } | undefined): 'sent' | 'queued' | 'unsent' | 'unclear' {
  if (result?.isError === true) return 'unsent'
  const reply = result?.content?.find(part => part.type === 'text')?.text?.trim() ?? ''
  if (noDrift.appSendAccepted.test(reply)) return 'sent'
  if (noDrift.appSendQueued.test(reply)) return 'queued'
  if (noDrift.appSendRejected.test(reply)) return 'unsent'
  return 'unclear'
}

// ---- The review page (backlog 17) -------------------------------------------------
// A project's track file may name its review page. A
// decision whose id reads as a row's there carries the link to that row while it is
// open. There is no mapping table: the id is the row's.

/** A review row's id: one to three capitals, then a number (SR6, AR11, A7). `PL-1` and `review-phone-story` are not. */
export const REVIEW_ROW = /^[A-Z]{1,3}\d{1,5}$/

/** The link to a row: the page, then the id. The one place the joining lives, should the page want `?row=` instead. */
export function reviewRowLink(review: string, id: string): string {
  return `${review}#${encodeURIComponent(id)}`
}

/** Each open decision whose id is a row's, with its row's link; answered and settled ones carry none. */
export function withReviewLinks(decisions: readonly Decision[], review: string | undefined): Decision[] {
  return decisions.map(decision => {
    const { review: _, ...rest } = decision
    const isOpen = decision.answer === undefined && decision.settledAt === undefined
    return review !== undefined && isOpen && REVIEW_ROW.test(decision.id) ? { ...rest, review: reviewRowLink(review, decision.id) } : rest
  })
}
