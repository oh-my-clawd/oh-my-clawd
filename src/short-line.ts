// T540: the short line the person reads in the chat row for a prompt Oh My Clawd sent (words.ts: told, ticketTold, noDrift).
// Plain TypeScript, no engine calls. The sent text is never touched; this only reads it back.
//
// How it reads a text back without a second copy of the templates: each template is called with marker
// characters in place of its free fields, and the text that comes out is split at the markers into the
// template's fixed pieces. A text is read by trying every way its free fields can be cut out of it, and a cut
// counts only when the real function, given those fields, rebuilds the text exactly. If two cuts disagree on
// what the person sees (a title that holds a phrase of the template), nothing is shown short.
import { answerIs, pauseState } from './decisions.ts'
import { noDrift, shortRow, ticketApproval, told, ticketTold } from './words.ts'

/** The surfaces whose compact row passes through in full when the engine says the row is expanded (ctrl+o on the terminal). One line to change if the desktop turns out to report it always. */
export const FULL_WHEN_EXPANDED: readonly string[] = ['terminal']

/** The plugin whose prompts are ours. */
export const OUR_PLUGIN = 'oh-my-clawd'

type Seen = { line: string; key: string; rank: number }
type Shape = { slots: number; build: (v: readonly string[]) => string; read: (v: readonly string[]) => Seen | undefined }

const marker = (slot: number): string => String.fromCharCode(0xe000 + slot)
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
/** A title or a note on one line, cut at a word when it is too long; one long word is cut inside. */
function clip(s: string): string {
  const all = [...squash(s)]
  if (all.length <= shortRow.chars) return all.join('')
  const head = all.slice(0, shortRow.chars - 1).join('')
  const at = all[shortRow.chars - 1] === ' ' ? head.length : head.lastIndexOf(' ')
  return `${(at > 0 ? head.slice(0, at) : head).replace(/[\s,;:.\u2013\u2014-]+$/, '')}\u2026`
}

/** The note a `told.note` tail holds: '' is none, undefined is a tail that is not one. */
function noteOf(tail: string): string | null | undefined {
  if (tail === '') return null
  const start = told.note(marker(0)).split(marker(0))[0]
  if (!tail.startsWith(start)) return undefined
  const said = tail.slice(start.length)
  // told.note adds the closing full stop itself, so a note that ends in one was most likely given without it.
  for (const one of [said.endsWith('.') ? said.slice(0, -1) : said, said]) if (one !== '' && told.note(one) === tail) return one
  return undefined
}
/** Where a choice ends and a note begins in the text `told.answered` builds, for telling two readings of one text apart. */
const NOTE_MARK = '.' + told.note(marker(0)).split(marker(0))[0]

function answered(choice: string, title: string, tail: string, ticketId?: string): Seen | undefined {
  const note = noteOf(tail)
  if (note === undefined) return undefined
  const head = choice.split(NOTE_MARK)[0]
  return { line: squash(shortRow.answered(choice, clip(title), ticketId, note === null ? undefined : clip(note))), key: JSON.stringify(['a', ticketId, title, head]), rank: choice.length }
}
/** A line with no answer in it. The key holds the whole title, so two readings that differ only past the cut still count as two. */
const plain = (line: (title: string, ticketId: string) => string, title: string, ticketId = ''): Seen => ({ line: squash(line(clip(title), ticketId)), key: squash(line(title, ticketId)), rank: 0 })
const needsYes = (title: string, ticketId?: string): Seen => plain(one => shortRow.needsYes(one, ticketId), title)

/** A reading that is certain but has no short wording: the whole text then stays full, whatever else it could be read as. */
const inFull: Seen = { line: '', key: '', rank: 0 }

/** A merge press, or any press on a decision raised from git. The order key starts with the decision's id, which tells the id from a title with brackets. */
function order(choice: string, id: string, title: string, key: string): Seen | undefined {
  if (key !== id && !key.startsWith(`${id}@`)) return undefined
  if (pauseState(answerIs(choice)) !== undefined) return answered(choice, title, '')
  const isYes = (ticketApproval.affirmative.test(choice) || shortRow.mergeWords.test(choice)) && !ticketApproval.refusal.test(choice)
  return isYes ? needsYes(title) : inFull
}

const optional = <T>(on: boolean, v: T): T | undefined => on ? v : undefined

const SHAPES: Shape[] = [
  { slots: 4, build: v => told.answered(v[0], v[1], v[2], v[3]), read: v => answered(v[2], v[1], v[3]) },
  { slots: 3, build: v => told.answeredFromGit(v[0], v[1], v[2]), read: v => answered(v[1], v[0], v[2]) },
  { slots: 3, build: v => told.production(v[0], v[1], v[2]), read: v => needsYes(v[1]) },
  { slots: 4, build: v => ticketTold.answered(v[0], v[1], v[2], v[3]), read: v => answered(v[3], v[2], '', v[0]) },
  { slots: 3, build: v => ticketTold.confirmFirst(v[0], v[1], v[2]), read: v => needsYes(v[1]) },
  { slots: 4, build: v => ticketTold.confirmFirst(v[0], v[1], v[2], v[3]), read: v => needsYes(v[1], v[3]) },
  { slots: 2, build: v => ticketTold.parked(v[0], v[1]), read: v => plain(shortRow.parked, v[1], v[0]) },
  { slots: 2, build: v => ticketTold.dropped(v[0], v[1]), read: v => plain(shortRow.dropped, v[1], v[0]) },
  // A press that answers a decision names it after the ticket's own text.
  { slots: 3, build: v => noDrift.waitAttribution(v[2], ticketTold.parked(v[0], v[1])), read: v => plain(shortRow.parked, v[1], v[0]) },
  { slots: 3, build: v => noDrift.waitAttribution(v[2], ticketTold.dropped(v[0], v[1])), read: v => plain(shortRow.dropped, v[1], v[0]) },
  { slots: 4, build: v => noDrift.order(v[0], v[1], v[2], v[3]), read: v => order(v[2], v[0], v[1], v[3]) },
  // The card's question ends every title in one question mark of its own.
  { slots: 2, build: v => noDrift.requestLiveCard(v[0], v[1]), read: v => needsYes(`${v[1]}?`) },
]
// startThis names a lane, a reason and a key only when it has them: eight shapes.
for (let mask = 0; mask < 8; mask++) {
  const lane = (mask & 1) !== 0, why = (mask & 2) !== 0, key = (mask & 4) !== 0
  SHAPES.push({
    slots: 2 + Number(lane) + Number(why) + Number(key),
    build: v => {
      let at = 2
      return ticketTold.startThis(v[0], v[1], optional(lane, v[lane ? at++ : 0]), optional(why, v[why ? at++ : 0]), optional(key, v[key ? at++ : 0]))
    },
    read: v => plain(shortRow.startThis, v[1], v[0]),
  })
}

/** The fixed pieces of a shape and which slot each marker stands for. */
function pieces(shape: Shape): { lits: string[]; slotAt: number[] } {
  const sample = shape.build(Array.from({ length: shape.slots }, (_, i) => marker(i)))
  const parts = sample.split(/([\ue000-\uf8ff])/)
  const lits: string[] = [], slotAt: number[] = []
  parts.forEach((part, at) => { if (at % 2 === 0) lits.push(part); else slotAt.push(part.charCodeAt(0) - 0xe000) })
  return { lits, slotAt }
}
const READY = SHAPES.map(shape => ({ shape, ...pieces(shape) }))

/** Every way the text can be cut into the free fields between the fixed pieces. */
function cuts(text: string, lits: readonly string[], budget: { left: number }): string[][] {
  const out: string[][] = []
  const fields = lits.length - 1
  const end = text.length - lits[fields].length
  if (!text.startsWith(lits[0]) || end < lits[0].length || !text.endsWith(lits[fields])) return out
  const go = (k: number, pos: number, acc: string[]): void => {
    if (budget.left-- <= 0) return
    if (k === fields) { if (pos <= end) out.push([...acc, text.slice(pos, end)]); return }
    const lit = lits[k]
    if (lit === '') { go(k + 1, pos, [...acc, '']); return }
    for (let at = text.indexOf(lit, pos); at !== -1 && at + lit.length <= end; at = text.indexOf(lit, at + 1)) go(k + 1, at + lit.length, [...acc, text.slice(pos, at)])
  }
  go(1, lits[0].length, [])
  return out
}

/** The short line for a prompt Oh My Clawd sent, or undefined when the text is not one of ours or can be read two ways. */
export function shortLine(text: string): string | undefined {
  if (typeof text !== 'string' || text.length > 6000 || !text.startsWith('Oh My Clawd: ')) return undefined
  const budget = { left: 20000 }
  const seen: Seen[] = []
  for (const { shape, lits, slotAt } of READY) {
    for (const found of cuts(text, lits, budget)) {
      const values: string[] = Array.from({ length: shape.slots }, () => '')
      const filled = new Set<number>()
      slotAt.forEach((slot, at) => { if (!filled.has(slot)) { filled.add(slot); values[slot] = found[at] } })
      if (shape.build(values) !== text) continue
      const one = shape.read(values)
      if (one !== undefined) seen.push(one)
    }
  }
  if (budget.left <= 0 || seen.length === 0) return undefined
  if (seen.some(one => one.key !== seen[0].key)) return undefined
  return seen.reduce((best, one) => one.rank < best.rank ? one : best).line || undefined
}

/** What a chat row's props hold of it. */
export type RowFacts = { text: string; origin: { kind: string; name?: string }; isExpanded?: boolean }

/** The text the row should draw, or undefined to leave the row as it is. */
export function rowText(facts: RowFacts, surface: string): string | undefined {
  if (facts.origin?.kind !== 'plugin' || facts.origin.name !== OUR_PLUGIN) return undefined
  if (facts.isExpanded === true && FULL_WHEN_EXPANDED.includes(surface)) return undefined
  return shortLine(facts.text)
}
