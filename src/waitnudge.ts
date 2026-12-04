// The wait nudge (ticket T30): the person's yellow signal is their single source of "does anything need me", so a chat
// whose turn ended leaving them something to do, with no ask to show it, is told once at its next turn.
// Plain TypeScript; the hooks only gather what the turn did and read the decisions.

import type { Decision } from '../types/yard.ts'
import { questionTitle } from './events.ts'
import { waitId, type AskedEvent, type By } from './decisions.ts'
import { noDrift, ticketBand } from './words.ts'

export const TYPED_LINE = '"timestamp":"[^"]+"(,"[A-Za-z]+":("[^"]*"|\\[[0-9,]*\\]))*,"origin":\\{"kind":"human"\\}'

/** The newest timestamp in the human fragments returned by git grep. */
export function typedAt(grepOutput: string): number | undefined {
  let newest: number | undefined
  for (const line of grepOutput.split('\n')) {
    const timestamp = /"timestamp":"([^"]+)"/.exec(line)?.[1]
    if (timestamp === undefined) continue
    const at = Date.parse(timestamp)
    if (Number.isFinite(at) && (newest === undefined || at > newest)) newest = at
  }
  return newest
}

/** What the person is left to do, said in a turn's final text. */
const WAIT_WORDS = /your review|your go|type yes|typed yes|your call/i

/** Whether a tool call leaves the person something to do: a wrap_up with an ask, or a session card (offer, own_initiative) that waits for a click. */
export function toolLeavesWait(tool: string, input: { ask?: unknown; initiation?: unknown }): boolean {
  if (tool.endsWith('__wrap_up')) return typeof input.ask === 'string' && input.ask.trim() !== ''
  if (tool.endsWith('__start_session')) return input.initiation === 'own_initiative' || input.initiation === 'offer'
  return false
}

/** Whether a turn's final text asks the person for something. */
export function textLeavesWait(answer: string | undefined): boolean {
  return typeof answer === 'string' && WAIT_WORDS.test(answer)
}

/** Whether an ask is open that this chat filed, or one on a ticket it owns. */
export function hasOpenAsk(decisions: readonly Decision[], session: string, owned: readonly string[]): boolean {
  return decisions.some(one => one.source !== 'git' && one.answer === undefined && one.settledAt === undefined && (one.session === session || (one.ticket !== undefined && owned.includes(one.ticket))))
}

export type TurnWatch = {
  /** A call this turn left the person something to do (wrap_up with an ask, a session card). */
  toolWait: boolean
  /** The chat filed an ask this turn. */
  asked: boolean
}

export const freshWatch = (): TurnWatch => ({ toolWait: false, asked: false })

const said = (value: unknown): string | undefined => typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

/** The question is filed from a tool input, with its exact in-chat options retained for stale clicks. */
export function toolWait(tool: string, input: Record<string, unknown>, by: By, at: number, hasOwnAsk = false): AskedEvent | undefined {
  if (typeof input.tool_use_id !== 'string') return undefined
  const questions: unknown[] = Array.isArray(input.questions) ? input.questions : []
  const base = { kind: 'asked' as const, id: waitId(by.session, input.tool_use_id), toolUseId: input.tool_use_id, by, at, options: [ticketBand.startOpen], quiet: true as const }
  const optionWords = (options: unknown): string[] => Array.isArray(options) ? options.flatMap(one => {
    const label = said(typeof one === 'string' ? one : one?.label ?? one?.text)
    return label === undefined ? [] : [label]
  }) : []
  if (tool === 'AskUserQuestion') return { ...base, title: questionTitle(input) ?? noDrift.question, source: 'question', asks: 'answer', auto: 'question', boxOptions: questions.flatMap(question => optionWords((question as { options?: unknown } | null)?.options)) }
  if (tool === 'mcp__ccd_turn__wrap_up') {
    const title = said(input.ask)
    return hasOwnAsk || title === undefined ? undefined : { ...base, title, source: 'question', asks: 'answer', auto: 'wrap-up', boxOptions: optionWords(input.options ?? input.choices) }
  }
  if (tool === 'mcp__ccd_session__start_session' && toolLeavesWait(tool, input)) {
    const card = said(input.task_id ?? input.card_id)
    return { ...base, title: said(input.title) ?? said(input.caption) ?? noDrift.start, source: 'filed', asks: 'start', auto: 'start', card }
  }
  return undefined
}

/** Whether to nudge at the end of a turn: something was left to do, no ask was filed this turn, and none is open for this chat. */
export function needsNudge(watch: TurnWatch, answer: string | undefined, isOpenAsk: boolean): boolean {
  return (watch.toolWait || textLeavesWait(answer)) && !watch.asked && !isOpenAsk
}
