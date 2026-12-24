import { textPx } from './bandfit.ts'
import { colors, neonLaneColor } from './draw/looks.ts'
import { ellipsis, ticketBand, ticketCard, ticketFacts, type ticketTab } from './words.ts'

export type TicketDetails = ReturnType<typeof ticketTab.selected>
type FactsPart = { key: string; text: string; color: string; bold: boolean; gap: number; minChars?: number; prefix?: string; optional?: boolean }
export type CardFacts = boolean | 'answers' | 'short'

function factsParts(facts: TicketDetails, card: CardFacts): FactsPart[] {
  const gap = ticketFacts.columnGap
  const separator = ticketFacts.factSeparator
  const parts: FactsPart[] = [
    { key: 'facts-number', text: facts.number, color: colors.text, bold: true, gap: 0 },
    { key: 'facts-title', text: card ? facts.cardTitle : facts.title, color: colors.text, bold: true, gap,
      minChars: card ? undefined : ticketFacts.minTitleChars },
  ]
  if (card === 'short') return parts
  if (card) {
    if (facts.question !== undefined) parts.push({ key: 'facts-question', text: facts.question, color: colors.amber, bold: true, gap,
      minChars: card === 'answers' ? undefined : ticketCard.minQuestionChars })
    else {
      parts.push(
        { key: 'facts-stage', text: separator + facts.stage, color: colors.muted, bold: false, gap: 0, optional: true },
        { key: 'facts-age', text: facts.age, color: colors.muted, bold: false, gap: 0, optional: true },
      )
      if (facts.cardLead) parts.push({ key: 'facts-lead', text: separator + facts.cardLead, color: colors.muted, bold: false, gap: 0, optional: true })
    }
  } else {
    parts.push({ key: 'facts-stage', text: facts.facts, color: colors.muted, bold: false, gap: 0,
      minChars: ticketFacts.minFactsChars, prefix: separator, optional: true })
    if (facts.lead !== undefined && facts.question !== undefined) parts.push(
      { key: 'facts-lead', text: facts.lead, color: colors.amber, bold: true, gap },
      { key: 'facts-question', text: facts.question, color: colors.text, bold: true, gap, minChars: ticketCard.minQuestionChars },
    )
  }
  if (facts.unsure !== undefined) parts.push(
    { key: 'facts-unsure-lead', text: facts.unsure.lead, color: colors.amber, bold: true, gap, optional: !!card },
    { key: 'facts-unsure', text: facts.unsure.text, color: card ? colors.muted : colors.text, bold: false, gap, minChars: 1, optional: !!card },
  )
  return parts.filter(part => part.text.trim())
}

export const textColumns = (text: string, cell: number, bold = false): number =>
  Math.ceil(textPx(text) * (bold ? 1 + ticketFacts.boldWidthAllowance : 1) / cell)

const cutOrder = ['facts-stage', 'facts-title', 'facts-unsure', 'facts-question']
const cardCutOrder = ['facts-age', 'facts-lead', 'facts-stage', 'facts-unsure', 'facts-unsure-lead', 'facts-question']

function measuredPart(part: FactsPart, cell: number) {
  const measure = (text: string) => ({ text, width: textColumns(text, cell, part.bold), gap: part.gap })
  const full = measure(part.text)
  const prefix = part.prefix ?? ''
  const chars = Array.from(part.text.slice(prefix.length).trim())
  const minChars = part.minChars ?? chars.length
  const clipped = (keep: number) => {
    const head = chars.slice(0, keep).join('')
    const trimmed = head.trimEnd()
    const text = prefix + (Array.from(trimmed).length >= minChars ? trimmed : head) + ellipsis
    return measure(text)
  }
  let minimum = full
  if (chars.length > minChars) {
    const shortened = clipped(minChars)
    if (shortened.width < full.width) minimum = shortened
  }
  if (part.optional) minimum = { text: '', width: 0, gap: 0 }

  return { ...part, full, minimum, fit(room: number) {
    if (full.width <= room) return full
    for (let keep = chars.length - 1; keep >= minChars; keep -= 1) {
      const shortened = clipped(keep)
      if (shortened.width <= room) return shortened
    }
    return minimum
  } }
}

/** T566: the columns a note never gives up: a held press's line keeps its seconds, any other line only its place. */
export function noteFloor(note: string | undefined, cell: number): number {
  const start = note && ticketBand.holdStart(note)
  return start ? textColumns(start === note ? note : start + ellipsis, cell) : 1
}

/** Reserve space for the note while keeping the details at or above their minimum on a shared row. A sheet's details give way below it to a held press's seconds. */
export function ticketFactsRoom(facts: TicketDetails | undefined, columns: number, cell: number, note?: string, card: CardFacts = false) {
  const minimum = facts === undefined ? 0 : factsParts(facts, card).reduce((sum, part) => {
    const { width, gap } = measuredPart(part, cell).minimum
    return sum + width + gap
  }, 0)
  const noteGap = facts && note ? ticketFacts.columnGap : 0
  const noteColumns = note ? Math.max(card ? 1 : Math.min(noteFloor(note, cell), columns), Math.min(textColumns(note, cell), columns - minimum - noteGap)) : 0
  const room = columns - noteColumns - noteGap
  return { fits: room >= minimum, columns: Math.max(0, room), noteColumns }
}

export function ticketFactsRuns(facts: TicketDetails, lane: number, columns: number, cell: number, card: CardFacts = false, isHeld = false) {
  const parts = factsParts(facts, card).map(part => {
    const measured = measuredPart(part, cell)
    return { ...measured, shown: measured.full }
  })
  let used = parts.reduce((sum, { shown }) => sum + shown.width + shown.gap, 0)
  // Select the prefixes here so the engine's proportional flex shrink cannot cut a later part first.
  for (const key of card ? cardCutOrder : cutOrder) {
    if (used <= columns) break
    const part = parts.find(part => part.key === key)
    if (!part) continue
    const { width, gap } = part.shown
    part.shown = part.fit(width - (used - columns))
    used -= width + gap - part.shown.width - part.shown.gap
  }
  // T566: beside a held press's seconds a sheet's title keeps one word, then none: the number still names the ticket.
  const title = card || !isHeld ? undefined : parts.find(part => part.key === 'facts-title')
  for (const text of title ? [title.text.split(/\s/)[0]! + ellipsis, ''] : []) {
    if (used <= columns) break
    used -= title!.shown.width + title!.shown.gap
    title!.shown = { text, width: text ? textColumns(text, cell, title!.bold) : 0, gap: text ? title!.gap : 0 }
    used += title!.shown.width + title!.shown.gap
  }
  if (card && parts.some(part => part.key === 'facts-unsure' && !part.shown.text)) {
    const label = parts.find(part => part.key === 'facts-unsure-lead')!
    used -= label.shown.width + label.shown.gap
    label.shown = label.minimum
  }
  return { width: used, parts: parts.filter(part => part.shown.text).map(({ key, color, bold, shown }) => ({
    key, color: key === 'facts-number' ? neonLaneColor(lane) : color, bold, ...shown,
  })) }
}
