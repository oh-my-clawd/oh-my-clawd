// Answering in the pane (DESIGN §6 rules 7 to 9): where the unseen buttons go
// over each open decision's signal, where the ticket stands, and what it holds.
// Pure: the scene in, cells out. The hook draws them with the engine's Buttons.

import type { Decision, Yard } from '../types/yard.ts'
import type { Box, Scene } from '../types/scene.ts'
import { canAnswer, CONFIRM_IN_CHAT } from './decisions.ts'
import { textAdvance, textWidth } from './layout/text-width.ts'
import { askLink, captionLimits, decisionCard, nativePillPadPx, overlayPaddingPx, pillPadColumns, productionAnswer, raceCar, reviewRowLabel, ticket as words, ticketCard, ticketSiding, ticketSignal } from './words.ts'

/** The pane's grid: one cell is 8.46 px wide and 20 tall at 100 % (DESIGN §6 rule 1). */
export type Cell = { width: number; height: number }
export const CELL: Cell = { width: 8.46, height: 20 }

/** An unseen button: a plain Button whose label is non-breaking spaces. 12 px wide with none, 3.75 more for each (S1c). */
export const UNSEEN = { base: 12, perSpace: 3.75, headSpaces: 4 }
export const NBSP = ' '

/** The preview draws its own label in the measured font. */
export const pixelPillColumns = (label: string, cell = CELL.width) =>
  Math.ceil(textWidth(label, 'words', 400, captionLimits.font) / cell) + 2 * pillPadColumns

/** Reserve one cell per native character and the Button's own inset on both sides. */
export const pillColumns = (label: string, cell?: number) =>
  cell === undefined ? pixelPillColumns(label) : Math.ceil(([...label].length * cell + 2 * nativePillPadPx) / cell)

/** The glass already spans whole cells, measured from the picture's right edge. */
export function pillButtonBox(pill: Pick<Box, 'x' | 'y' | 'w'>, width: number, cell: Cell = CELL) {
  const inset = width - pill.x - pill.w
  return {top: Math.round(pill.y / cell.height), right: Math.round(inset / cell.width), width: Math.round(pill.w / cell.width)}
}

/** One unseen button, in cells. */
export type Spot = { decision: string; over: 'head' | 'words' | 'lever' | 'need'; key: string; row: number; column: number; spaces: number; head?: Box }

const partId = (id: string): string => id.replaceAll('%', '%25').replaceAll(':', '%3A')

/** How many spaces make a button at most `width` wide; at least one. */
export function spacesFor(width: number): number {
  return Math.max(1, Math.floor((width - UNSEEN.base) / UNSEEN.perSpace))
}

const buttonWidth = (spaces: number): number => UNSEEN.base + UNSEEN.perSpace * spaces

/** T492 (P49): the blank an unseen Button draws: its children when a name is its label, else the label. */
export const blankOf = (button: { label?: string; children?: unknown }): string =>
  typeof button.children === 'string' ? button.children : button.label ?? ''

/**
 * The unseen buttons over every open decision: one over its signal's head and
 * one over its words, where a signal is drawn; and over its lever in the
 * header, always. A lever pulses for every open decision, and some (one on no
 * train, a chat's question) have no signal on a track, so the lever is their
 * only mark: it must press.
 */
export function spotsOf(scene: Scene, decisions: readonly Decision[], cell: Cell = CELL): Spot[] {
  const spots: Spot[] = []
  const columns = Math.max(1, Math.floor(scene.width / cell.width))
  const open = decisions.filter(decision => decision.answer === undefined && decision.settledAt === undefined)
  for (const decision of open) {
    for (const signalId of [`signal:${partId(decision.id)}`, `signal:panel:${partId(decision.id)}`]) {
      const signal = scene.parts.find(part => part.id === signalId)
      if (signal === undefined) continue
      const children = scene.parts.filter(part => part.parent === signalId)
      const head = (children.find(part => part.data?.tag === 'use')
        ?? children.find(part => part.data?.role === 'signal-upper'))?.box
      const words = children.find(part => part.data?.tag === 'text' && (part.words?.[0] ?? '') !== '')?.box
      const surface = signalId.startsWith('signal:panel:') ? 'panel' : 'track'
      if (head !== undefined) spots.push({ ...place(decision.id, 'head', `${surface}:head`, head, UNSEEN.headSpaces, cell, columns), head })
      if (words !== undefined) spots.push(place(decision.id, 'words', `${surface}:words`, words, spacesFor(words.w), cell, columns))
    }
  }
  // The header lines ("App lead: Start the designer…?"), one part `need:<id>` each.
  for (const decision of open) {
    const line = scene.parts.find(part => part.id === `need:${partId(decision.id)}`)?.box
    if (line !== undefined) spots.push(place(decision.id, 'need', 'panel:need', line, spacesFor(line.w), cell, columns))
  }
  return [...spots, ...leverSpots(scene, open, cell, columns)]
}

/**
 * Buttons over the levers, one per row the lever stands in. Levers stand 12 to
 * 14 px apart, less than a one-space button (15.75 px), so each starts in the
 * cell under its lever's middle, a cell right of the last when they meet; the
 * next lever's button is drawn later and so lies on top where they overlap.
 */
function leverSpots(scene: Scene, open: readonly Decision[], cell: Cell, columns: number): Spot[] {
  const levers = open
    .flatMap(decision => {
      const box = scene.parts.find(part => part.id === `lever:${partId(decision.id)}`)?.box
      return box === undefined ? [] : [{ decision: decision.id, box }]
    })
    .sort((a, b) => a.box.x - b.box.x)
  const spots: Spot[] = []
  let last = -1
  for (const { decision, box } of levers) {
    const column = Math.min(Math.max(last + 1, Math.floor((box.x + box.w / 2) / cell.width)), Math.max(0, columns - 1))
    last = column
    // The rows the lever's body crosses: its knob's row, and the one below while the lever reaches well into it.
    const first = Math.max(0, Math.floor(box.y / cell.height))
    const end = Math.max(first, Math.floor((box.y + box.h - cell.height / 2) / cell.height))
    for (let row = first; row <= end; row += 1) spots.push({ decision, over: 'lever', key: `answer:${decision}:lever:${row - first}`, row, column, spaces: 1 })
  }
  return spots
}

/** A button aimed at a box's centre, snapped to whole cells and kept inside the picture. */
function place(decision: string, over: Spot['over'], surface: string, box: Box, spaces: number, cell: Cell, columns: number): Spot {
  const width = buttonWidth(spaces)
  const centreX = over === 'words' || over === 'need' ? box.x + width / 2 : box.x + box.w / 2
  const centreY = box.y + box.h / 2
  const span = Math.max(1, Math.round(width / cell.width))
  const column = Math.min(Math.max(0, Math.round((centreX - width / 2) / cell.width)), Math.max(0, columns - span))
  const row = Math.max(0, Math.round((centreY - cell.height / 2) / cell.height))
  return { decision, over, key: `answer:${decision}:${surface}`, row, column, spaces }
}

/** One unseen button over a clash's cross: a press copies the clash's line (backlog 13). `clash` indexes `yard.clashes`. */
export type ClashSpot = { clash: number; key: string; row: number; column: number; spaces: number }

/**
 * The unseen buttons over each clash drawn: one over the cross, as wide as the
 * cross and its words, centred on them. A cross stands for the first clash
 * where several meet; that one is copied.
 */
export function clashSpots(scene: Scene, clashes: Yard['clashes'], cell: Cell = CELL): ClashSpot[] {
  const columns = Math.max(1, Math.floor(scene.width / cell.width))
  const spots: ClashSpot[] = []
  clashes.forEach((clash, index) => {
    const key = `clash:${partId(clash.a)}:${partId(clash.b)}`
    const box = scene.parts.find(part => part.id === key)?.box
    if (box === undefined) return
    const spaces = Math.max(2, spacesFor(box.w))
    const span = Math.max(1, Math.round(buttonWidth(spaces) / cell.width))
    const column = Math.min(Math.max(0, Math.round((box.x + box.w / 2 - buttonWidth(spaces) / 2) / cell.width)), Math.max(0, columns - span))
    const row = Math.max(0, Math.round((box.y + box.h / 2 - cell.height / 2) / cell.height))
    spots.push({ clash: index, key: `copy:${key}`, row, column, spaces })
  })
  return spots
}

/** One unseen button over a car on the Tickets tab: a press selects it (Slice 2, item 6). */
export type TicketSpot = { key: string; row: number; column: number; spaces: number; ticket?: string }
export type CarSpot = TicketSpot & { ticket: string }

export function carSpotBox(spot: TicketSpot, cell: Cell): Box {
  return { x: spot.column * cell.width, y: spot.row * cell.height, w: buttonWidth(spot.spaces), h: cell.height }
}

/** A roof and body can straddle a cell boundary. Give every occupied row a press. */
function carSpotRows(spot: CarSpot, box: Box, cell: Cell): CarSpot[] {
  const first = Math.max(0, Math.floor(box.y / cell.height))
  const end = Math.ceil((box.y + box.h) / cell.height)
  return Array.from({ length: end - first }, (_, i) => ({
    ...spot, row: first + i, key: i === 0 ? spot.key : spot.key + (i === 1 ? ':body' : ':body:' + i),
  }))
}

/** Each car's unseen press covers its whole plate (T121: the click wins over the hover callout). */
export function carSpots(scene: Scene, cell: Cell = CELL): CarSpot[] {
  const columns = Math.max(1, Math.floor(scene.width / cell.width))
  return scene.parts.filter(part => part.kind === 'nameplate' && part.id.startsWith('nameplate:car:')).flatMap(part => {
    const box = part.box, ticket = part.id.slice('nameplate:car:'.length).replaceAll('%3A', ':').replaceAll('%25', '%')
    const key = `car:${part.id}`
    const first = Math.ceil(box.x / cell.width)
    const spaces = spacesFor(box.x + box.w - first * cell.width)
    const span = Math.ceil(buttonWidth(spaces) / cell.width)
    const column = Math.min(first, Math.max(0, columns - span))
    const row = Math.max(0, Math.round((box.y + box.h / 2 - cell.height / 2) / cell.height))
    const spot = { ticket, key, row, column, spaces }
    return part.data?.siding === true ? carSpotRows(spot, box, cell) : [spot]
  })
}

export function smallCarSpots(scene: Scene, cell: Cell = CELL): CarSpot[] {
  const cars = scene.parts.flatMap(part => part.id.startsWith('fold-car:') && typeof part.data?.ticket === 'string'
    ? [{ ticket: part.data.ticket, key: part.id, box: part.box }] : [])
    .sort((a, b) => b.box.x - a.box.x)
  return cars.flatMap(({ ticket, key, box }) => {
    const column = Math.max(0, Math.floor(box.x / cell.width))
    const left = column * cell.width
    const right = Math.ceil((box.x + box.w) / cell.width) * cell.width
    const spaces = Math.ceil((right - left - UNSEEN.base) / UNSEEN.perSpace)
    return carSpotRows({ ticket, key, row: 0, column, spaces }, box, cell).map(spot => {
      // Paint the left target last when the cell boundary crosses its tail.
      // Its label must end in the gap before the next drawn car starts.
      const top = spot.row * cell.height
      const edge = Math.min(...cars.filter(({ box: other }) => other.x > box.x &&
        other.y < top + cell.height && other.y + other.h > top).map(({ box: other }) => other.x))
      return left + buttonWidth(spaces) <= edge ? spot : { ...spot, spaces: spacesFor(edge - left) }
    })
  })
}

/** A Tickets signal opens the facts for the car that carries it. */
export function ticketSignalSpots(scene: Scene, cell: Cell = CELL): CarSpot[] {
  const tickets = new Map(carSpots(scene, cell).map(spot => [partId(spot.ticket), spot.ticket]))
  const columns = Math.max(1, Math.floor(scene.width / cell.width))
  return scene.parts.flatMap(part => {
    if (part.kind !== 'signal' || !part.parent?.startsWith('car:') || part.state === 'answered') return []
    const ticket = tickets.get(part.parent.slice('car:'.length))
    if (ticket === undefined) return []
    const { box } = part
    const y = box.y + box.h*(ticketSignal.targetRise-ticketSignal.headRise)/ticketSignal.targetRise
    const spaces = spacesFor(box.w)
    const { row, column } = place(part.id, 'head', 'ticket', { ...box, y, h:0 }, spaces, cell, columns)
    return [{ ticket, key:part.id, row, column, spaces }]
  })
}

/** Keep a pressable siding count on a whole row above its small-car roof. */
export function sidingCountSpot(ticket: string, key: string, box: Box, cell: Cell, width: number): CarSpot {
  return { ticket, ...sidingCount(key, box, cell, width) }
}

function sidingCount(key: string, box: Box, cell: Cell, width: number): TicketSpot {
  const columns = Math.max(1, Math.floor(width / cell.width))
  const { row, column } = place(key, 'head', 'ticket', box, spacesFor(box.w), cell, columns)
  const roof = box.y + raceCar.chipHitRise + ticketSiding.chipLift - ticketSiding.height
  const right = box.x + box.w
  const spaces = Math.max(1, Math.round((right - column * cell.width - UNSEEN.base) / UNSEEN.perSpace))
  return { key, row: Math.min(row, Math.max(0, Math.floor(roof / cell.height) - 1)), column, spaces }
}

/** A count chip opens the most urgent hidden ticket in its cell. */
export function ticketOverflowSpots(scene: Scene, cell: Cell = CELL): CarSpot[] {
  const columns = Math.max(1, Math.floor(scene.width / cell.width))
  return scene.parts.flatMap(part => {
    const ticket = part.data?.ticket
    if (!part.id.startsWith('more:') || typeof ticket !== 'string') return []
    if (part.data?.siding === true) return [sidingCountSpot(ticket, part.id, part.box, cell, scene.width)]
    const spaces = spacesFor(part.box.w)
    const { row, column } = place(part.id, 'head', 'ticket', part.box, spaces, cell, columns)
    return [{ ticket, key:part.id, row, column, spaces }]
  })
}

/** Both Full and Small have list targets for plain counts as well as waiting counts. */
export function ticketListSpots(scene: Scene, cell: Cell = CELL): TicketSpot[] {
  const legacy = new Map(ticketOverflowSpots(scene, cell).map(spot => [spot.key, spot]))
  const smallCars = scene.parts.filter(part => part.id.startsWith('fold-car:'))
  const columns = Math.max(1, Math.floor(scene.width / cell.width))
  return scene.parts.flatMap(part => {
    if (!part.id.startsWith('more:')) return []
    const key = part.id, { box } = part
    const existing = legacy.get(key)
    if (existing) return [existing]
    // A plain count has no signal data. Its siding ends directly below the count's right end.
    const roof = box.y + raceCar.chipHitRise + ticketSiding.chipLift - ticketSiding.height
    const siding = smallCars.some(car => car.parent === part.parent && Math.round(car.box.y) === Math.round(roof) &&
      Math.round(car.box.x + car.box.w) === Math.round(box.x + box.w))
    if (siding) return [sidingCount(key, box, cell, scene.width)]
    const spaces = spacesFor(box.w)
    const { row, column } = place(key, 'head', 'ticket', box, spaces, cell, columns)
    return [{ key, row, column, spaces }]
  })
}

/** The rows the picture fills, so the stage holding it and its buttons is no taller. */
export const rowsOf = (height: number, cell: Cell = CELL): number => Math.max(1, Math.ceil(height / cell.height))

/**
 * Where the ticket stands, in cells: above a signal in the lower half of the
 * picture, else below it, centred on it. If that covers the signal, try the
 * other side, then beside it; then the same at narrower widths. The card is
 * never cut or scrolled: it takes only a width whose whole height fits the
 * stage's visible whole rows (T314, T315). With no decision spots, start at
 * the top right.
 */
export function ticketPlace(scene: Scene, spots: readonly Spot[], decision: string, cardWidth: number, cardHeight: number, cell: Cell = CELL, view?: { offset: number; rows: number }, heightAt = (_width: number) => cardHeight): { row: number; column: number; width: number; height: number } {
  const columns = Math.max(1, Math.floor(scene.width / cell.width))
  const rows = rowsOf(scene.height, cell)
  const visible = view !== undefined && view.rows > 0 ? view : { offset: 0, rows }
  // T315: whole cells inside the stage; a fractional window shows only its whole rows.
  const endRow = Math.max(0, Math.min(rows, Math.floor(visible.offset + visible.rows)))
  const firstRow = Math.min(Math.max(0, Math.ceil(visible.offset)), endRow)
  const room = endRow - firstRow
  const widest = Math.min(cardWidth, columns)
  const heightOf = (width: number) => width === cardWidth ? cardHeight : heightAt(width)
  const widths = Array.from({ length: widest }, (_, i) => widest - i)
  const fitting = widths.filter(width => heightOf(width) <= room)
  const clamp = (row: number, height: number) => Math.max(firstRow, Math.min(row, endRow - height))

  const mine = spots.filter(spot => spot.decision === decision && spot.key.includes(':track:'))
  const all = mine.length > 0 ? mine : spots.filter(spot => spot.decision === decision)
  if (all.length === 0) {
    const width = fitting[0] ?? widest
    return { row: firstRow, column: columns - width, width, height: heightOf(width) }
  }

  const head = all.find(spot => spot.head !== undefined)?.head
  const top = Math.min(...all.map(spot => spot.row), head === undefined ? Infinity : Math.floor(head.y / cell.height))
  const bottom = Math.max(...all.map(spot => spot.row + 1), head === undefined ? -Infinity : Math.ceil((head.y + head.h) / cell.height))
  const left = Math.min(...all.map(spot => spot.column), head === undefined ? Infinity : Math.floor(head.x / cell.width))
  const right = Math.max(...all.map(spot => spot.column + Math.ceil(buttonWidth(spot.spaces) / cell.width)), head === undefined ? -Infinity : Math.ceil((head.x + head.w) / cell.width))
  const gap = decisionCard.signalGap
  const preferAbove = top > rows / 2
  const centred = (width: number) => Math.min(Math.max(0, Math.round((left + right - width) / 2)), columns - width)
  const rowAt = (above: boolean, height: number) => clamp(above ? top - height - gap : bottom + gap, height)
  const clear = (row: number, height: number) => row + height <= top || row >= bottom

  for (const width of fitting.length > 0 ? fitting : [widest]) {
    const height = heightOf(width)
    for (const above of [preferAbove, !preferAbove]) {
      const row = rowAt(above, height)
      if (clear(row, height)) return { row, column: centred(width), width, height }
    }
    // Beside the signal, level with it as far as the stage allows.
    const row = clamp(top, height)
    if (right + gap + width <= columns) return { row, column: right + gap, width, height }
    if (left - gap - width >= 0) return { row, column: left - gap - width, width, height }
  }
  // Nothing clears the signal: the widest card that fits the stage (else the widest, from the top) covers it on its usual side.
  const width = fitting[0] ?? widest
  const height = heightOf(width)
  return { row: rowAt(preferAbove, height), column: centred(width), width, height }
}

/**
 * The rows the pane's window shows, from the Pane's `scroll`; none where the engine
 * leaves it out or gives no rows, and the ticket then stands as in the picture alone.
 */
export function viewOf(scroll?: { offset?: number; bodyRows?: number }): { offset: number; rows: number } | undefined {
  const rows = scroll?.bodyRows
  if (typeof rows !== 'number' || !Number.isFinite(rows) || rows <= 0) return undefined
  const offset = scroll?.offset
  return { offset: typeof offset === 'number' && Number.isFinite(offset) && offset > 0 ? offset : 0, rows }
}

/** What the ticket says: the full title, why, who asked and how long ago, what changed, and the answers. */
export type Ticket = {
  id: string
  title: string
  why?: string
  askedBy?: string
  since: number
  isBlocking: boolean
  hasChanged: boolean
  /** The answers, or none where the person answers in the chat. */
  options: string[]
  inChat: boolean
  /** The answer already given to a decision that waits only on git: the card says so in place of a question. */
  given?: string
  /** Backlog 17: the decision's row on the review page, while it is open. */
  review?: string
  /** T75: the ask's own https link (a mock-up's artifact), next to Details. */
  link?: string; asks?: string // T477: the kind names the link
  /** What each answer sets off, keyed by the answer as offered: the ticket's plain rows. */
  outcomes?: Record<string, string>
  /** The technical why, behind Details, closed until pressed. */
  details?: string
  /** Its one answer sends the person to the asking chat to type the yes. */
  isProduction?: true
}

/** The ticket's plain rows, in the answers' order: each answer offered that says what it sets off. */
export function outcomeRows(ticket: Ticket): { answer: string; what: string }[] {
  if (ticket.outcomes === undefined) return []
  return ticket.options.flatMap(answer => {
    const what = ticket.outcomes![answer]
    return what === undefined || what.trim() === '' ? [] : [{ answer, what }]
  })
}

function controlRows(ticket: Ticket, width: number, isOpen: boolean, cell: Cell): number {
  const room = width * cell.width - 2 * (cell.width + overlayPaddingPx) // border and padding on both sides
  const gap = decisionCard.controlGap * cell.width
  const labelWidth = (label: string) => textAdvance(label, 'words', decisionCard.labelWeight, decisionCard.labelSize)
  const controls = [...ticket.options, words.close].map(label => labelWidth(label) + ticketCard.pillPadding)
  if (ticket.details !== undefined) controls.push(labelWidth(isOpen ? words.hideDetails : words.showDetails) + UNSEEN.base)
  if (ticket.link !== undefined) controls.push(labelWidth(askLink(ticket.asks, 'card')))
  if (ticket.review !== undefined) controls.push(labelWidth(reviewRowLabel))

  // T314: a width a single control cannot fit is no width for the card.
  if (controls.some(control => control > room)) return Infinity
  let lines = 1, used = 0
  for (const control of controls) {
    if (used > 0 && used + gap + control > room) { lines++; used = 0 }
    used += (used > 0 ? gap : 0) + control
  }
  return lines * decisionCard.rowsPerControlLine
}

/**
 * About how many rows the ticket card stands, in the order the hook draws it: the border,
 * the title, a row per outcome (or the production line), the why, what holds it, who
 * asked, the buttons and links (including wraps on a mock-up ask), and the details while open.
 */
export function ticketRows(ticket: Ticket, width: number, isOpen = false, cell: Cell = CELL): number {
  // The pane's words are not monospaced: about 1.25 characters fit one column (seen in
  // the real pane: 40 bold characters in 30 columns), and lines break between words.
  const fits = Math.max(8, Math.floor((width - 4) * 1.25)) // the border and a column of padding each side
  const lines = (said: string | undefined): number => {
    if (said === undefined || said === '') return 0
    let rows = 1, used = 0
    for (const word of said.split(/\s+/)) {
      if (used > 0 && used + 1 + word.length > fits) { rows++; used = 0 }
      used += (used > 0 ? 1 : 0) + word.length
      while (used > fits) { rows++; used -= fits }
    }
    return rows
  }
  const outcomes = outcomeRows(ticket).reduce((sum, row) => sum + lines(`${row.answer}${words.arrow}${row.what}`), 0)
  const production = ticket.isProduction === true ? lines(words.production) : 0
  const holds = (ticket.isBlocking ? lines(words.stopped) : 0) + (ticket.hasChanged ? lines(words.changed) : 0) + (ticket.inChat ? lines(words.inChat) : 0)
  const details = isOpen ? lines(ticket.details) : 0
  return 2 + lines(ticket.title) + outcomes + production + lines(ticket.why) + holds + lines(words.asked('59 min ago', ticket.askedBy)) + controlRows(ticket, width, isOpen, cell) + details
}

export function ticketOf(yard: Yard, id: string): Ticket | undefined {
  const decision = yard.decisions.find(one => one.id === id)
  if (decision === undefined) return undefined
  const inChat = !canAnswer(decision)
  return {
    id,
    title: decision.title,
    ...(decision.why === undefined ? {} : { why: decision.why }),
    ...(decision.askedByName === undefined ? {} : { askedBy: decision.askedByName }),
    since: decision.since,
    isBlocking: decision.isBlocking,
    hasChanged: decision.hasChanged === true,
    // A production decision's one answer names where the yes is typed, never the log's bare marker.
    options: inChat ? [] : (decision.options ?? []).map(one => one === CONFIRM_IN_CHAT ? productionAnswer(decision.askedByName) : one),
    inChat,
    ...(decision.answer !== undefined && decision.answer.is !== 'later' && decision.answer.is !== 'no' && decision.answer.is !== 'deny' ? { given: words.given(decision.choice ?? decision.answer.is) } : {}),
    ...(decision.review === undefined ? {} : { review: decision.review }),
    ...(decision.link === undefined ? {} : { link: decision.link, asks: decision.asks }),
    ...(decision.outcomes === undefined || inChat ? {} : { outcomes: decision.outcomes }),
    ...(decision.details === undefined ? {} : { details: decision.details }),
    ...(decision.isProduction === true ? { isProduction: true as const } : {}),
  }
}

/** The decisions the menu under the picture lists: every open one, stopped first, then oldest (as the levers). */
export function menuOf(yard: Yard): Decision[] {
  return yard.decisions
    .filter(one => one.answer === undefined && one.settledAt === undefined)
    .sort((a, b) => Number(b.isBlocking) - Number(a.isBlocking) || a.since - b.since)
}

/** T96: the side Yard's one menu line steps through the waiting decisions: the one after the open card, the first when none is open. */
export const nextWaiting = (waiting: Decision[], open?: string): string | undefined =>
  waiting[(waiting.findIndex(one => one.id === open) + 1) % waiting.length]?.id
