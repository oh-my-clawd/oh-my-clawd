import { carSpots, CELL, outcomeRows, pillColumns, rowsOf, type Cell } from './answering.ts'
import { sourceBudget, ticketCardArt } from './draw/index.ts'
import { escapeNeon } from './draw/neon.ts'
import { fitPackedFacts, labelFactsControls, ownTitleRow, placeFactsSheet, type FactsControl } from './facts-row.ts'
import { graphemes, monoScale, textAdvance, textWidth } from './layout/text-width.ts'
import { carFacts, TICKET_GRID_MIN, type FleetCar, type FleetLane, type TicketScene } from './layout/tickets.ts'
import { raceSignalPose, ticketLanePartId } from './ticket-geometry.ts'
import { age, ageAgo, captionLimits, decisionCard, ellipsis, overflowCount, overlayPaddingPx, raceCar, tallCard, ticket as ticketWords, ticketBand, ticketCard, ticketFacts, ticketFold, ticketLane, ticketName, ticketReplay, ticketSignal, ticketTab } from './words.ts'
import type { Box, Scene } from '../types/scene.ts'
import type { Ticket, TicketWorkers } from '../types/tickets.ts'
import type { Decision } from '../types/yard.ts'
import { noteFloor, textColumns, ticketFactsRoom, ticketFactsRuns, type CardFacts, type TicketDetails as TicketFactsDetails } from './ticket-facts.ts'

const C = ticketCard
const halfStroke = ticketFacts.edgePx / 2
const pitch = (label: string) => textAdvance(label, 'words', 400, captionLimits.font)
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))
const rightOf = (b: Box) => b.x + b.w
const bottomOf = (b: Box) => b.y + b.h
const boxGap = (a: Box, b: Box) => Math.max(a.x - rightOf(b), b.x - rightOf(a), a.y - bottomOf(b), b.y - bottomOf(a), 0)
const meets = (a: Box, b: Box) => a.x < rightOf(b) && rightOf(a) > b.x && a.y < bottomOf(b) && bottomOf(a) > b.y

export type TicketPictureBand = { top: number; bottom: number; lane: number; tickets: string[]; strip?: { top: number; end: number } }
export type TicketPicture = {
  source: string; alt: string; width: number; height: number; scene: Scene & { buttonScene?: Scene }; hover: string;
  top: number; inset: number; bands: TicketPictureBand[]; selectedBand?: TicketPictureBand;
  cardTarget?: { car: FleetCar; cars: FleetCar[]; labelLanes: FleetLane[]; shift: number; railOffset?: number; folded: boolean };
  /** T400: a folded ticket's card points at its small car or at the count whose list picked it. */
  cardAnchor?: { box: Box; lane: FleetLane; shift: number };
  foot: number;
}

export type TicketCardFrame = Box & { pointer?: { x: number; h: number } }
export type TicketCardPlan = {
  frame: TicketCardFrame; lane: number; titleRow: number; row: number; column: number;
  words: ReturnType<typeof ticketFactsRuns>; note?: { text: string; column: number; columns: number };
  buttons: (FactsControl & { row: number; column: number; columns: number; y: number })[];
  down: boolean; clamped: boolean; rise: number;
}
type View = { offset: number; rows: number }
type TicketDetails = TicketFactsDetails & { livePill?: true }
export type TicketCardInput = {
  cell: Cell; facts: TicketDetails; controls: readonly FactsControl[]; view?: View; note?: string; anchor?: string;
  /** T469: whether the tall card has a place on these pictures, drawn with the picked lane's track where it is. If not, today's card is drawn. */
  tall?: (pictures: TicketPicture[], paneHeight: number) => boolean;
}
export type TicketAnswerSheet = 'answer' | 'fallback'

export function ticketDetailsOf(ticket: Ticket, at: number, wait?: Decision, rider?: TicketWorkers['rider'], livePill = false): TicketDetails {
  const car = carFacts(ticket, at, wait, { waiting: [], lead: ticket.workers?.lead, rider })
  const facts = ticketTab.selected(car)
  return livePill ? { ...facts, livePill: true, cardLead: car.lead && ticketReplay.lead(car.lead) } : facts
}

export function ticketDetailLines(facts: TicketDetails) {
  return facts.folder === undefined ? [facts.title] : [facts.title, ticketTab.folder(facts.folder)]
}

export function wrapTicketDetailLine(line: string, columns: number, cell: number, bold = false): string[] {
  if (textColumns(line, cell, bold) <= columns) return [line]
  // shortcut: rows break by code point, not by whole character; use Intl.Segmenter if accented names turn up
  const glyphs = Array.from(line)
  const rows: string[] = []
  let start = 0
  while (start < glyphs.length) {
    let end = start + 1
    let row = glyphs[start]!
    while (end < glyphs.length && textColumns(row + glyphs[end], cell, bold) <= columns) {
      row += glyphs[end++]!
    }
    if (end < glyphs.length) {
      let space = end
      while (space > start && !/\s/.test(glyphs[space]!)) space--
      if (space > start) {
        end = space
        row = glyphs.slice(start, end).join('').trimEnd()
      }
    }
    rows.push(row)
    start = end
    while (start < glyphs.length && /\s/.test(glyphs[start]!)) start++
  }
  return rows
}

/** `chat` (T492): a Crew list row's chat id, as `ticket` is a Tickets list row's ticket. */
export type DetailRow = { key: string; text: string; tone?: 'muted' | 'footnote'; bold?: boolean; answer?: string; ticket?: string; chat?: string; ink?: string; more?: { next?: ListPage } }
/** T558: a later page of a cut list: the ticket or chat it starts at, and the row it was on in case that one leaves. */
export type ListPage = { id?: string; at: number }

/** The Details rows. `tall` (T469) gives every answer a line, with or without an outcome, and the pill row after them. */
export function ticketOverlayRows(ticket: Ticket, facts: TicketDetails, lane: string, at: number, wait?: Decision, tall = false): DetailRow[] {
  const rows: DetailRow[] = [
    { key: 'title', text: `${facts.number} ${facts.title}`, bold: true },
    { key: 'facts', text: ticketTab.factsLine(lane, facts.stage, age(Math.max(0, at - ticket.stageSince), 'long'), facts.ownerName), tone: 'muted' },
  ]
  if (ticket.why?.trim()) rows.push({ key: 'why', text: ticket.why, tone: 'muted' })
  if (wait) {
    rows.push({ key: 'question', text: wait.title, bold: true })
    const answers = tall ? (wait.options ?? []).map(answer => ({ answer, what: wait.outcomes?.[answer]?.trim() }))
      : outcomeRows({ ...wait, options: wait.options ?? [], inChat: false })
    for (const { answer, what } of answers) {
      rows.push({ key: `outcome:${answer}`, text: what ? answer + ticketWords.arrow + what : answer, answer })
    }
  }
  if (tall) rows.push({ key: 'pills', text: '' })
  if (wait) rows.push({ key: 'asked', text: ticketWords.asked(ageAgo(at - wait.since), wait.askedByName), tone: 'footnote' })
  if (facts.folder) rows.push({ key: 'folder', text: ticketTab.folder(facts.folder), tone: 'footnote' })
  return rows
}

/** T469: the tall card, in pane pixels and cells. Its rows start at cell row `top`, one cell each; the frame has half a row above and below. */
export type TallTicketCard = {
  place: 'right' | 'left' | 'under' | 'above'; lane: number; frame: Box; left: number; top: number; columns: number; inset: number
  rows: DetailRow[]; buttons: (FactsControl & { row: number; column: number; columns: number; y: number })[]
  note?: { column: number; columns: number }; pointer: { x1: number; y1: number; x2: number; y2: number }
}
const tallDrops = ['folder', 'asked', 'why']

/** T469: one card beside the picked car and its light. Nothing on the board moves; with no place, undefined (today's card then shows). */
export function placeTallTicketCard(picture: TicketPicture, rows: DetailRow[], cell: Cell, pane: Box, protectedPills: readonly Box[],
  controls: readonly FactsControl[], note?: string): TallTicketCard | undefined {
  const target = picture.cardTarget
  if (!target) return undefined
  const { width: dx, height: dy } = cell
  // The slot width is rounded down to pixels. Recover the whole cells before reserving the side margins.
  const paneColumns = Math.round(pane.w / dx)
  if (target.folded && (pane.w >= TICKET_GRID_MIN || paneColumns < tallCard.sideMinColumns)) return undefined
  const lift = (box: Box) => ({ ...box, y: box.y + picture.top })
  const paint = paintBoxes(picture.scene, target.car, target.shift, true)
  const hull = lift(paint.sideTargets[0]!), sides = paint.sideTargets.map(lift)
  const anchorX = Math.min(...sides.map(box => box.x)), anchorY = Math.min(...sides.map(box => box.y))
  const anchor = { x: anchorX, y: anchorY, w: Math.max(...sides.map(rightOf)) - anchorX, h: Math.max(...sides.map(bottomOf)) - anchorY }
  const obstacles = [{ x: pane.x, y: 0, w: pane.w, h: dy }, ...protectedPills, ...paint.boxes.map(lift)]
  const columns = target.folded ? Math.min(decisionCard.columns, paneColumns - 2) : decisionCard.columns
  const firstColumn = Math.ceil(pane.x / dx) + 1, lastColumn = firstColumn + paneColumns - columns - 2
  const inset = 1 + Math.round(overlayPaddingPx / dx), w = columns * dx
  const radius = ticketLane.radiusPx, gap = tallCard.standOff
  const fits = (box: Box) => box.x >= pane.x && rightOf(box) <= rightOf(pane) && box.y >= pane.y && bottomOf(box) <= bottomOf(pane) &&
    obstacles.every(obstacle => !meets(box, obstacle)) && boxGap(box, anchor) >= tallCard.minStandOff
  const frameAt = (x: number, top: number, count: number) => ({ x, y: (top - .5) * dy, w, h: (count + 1) * dy })
  const midY = hull.y + hull.h / 2
  const pointerOf = (place: TallTicketCard['place'], frame: Box) => {
    if (place === 'right' || place === 'left') {
      if (midY < frame.y + radius || midY > bottomOf(frame) - radius) return undefined
      return place === 'right' ? { x1: frame.x, y1: midY, x2: rightOf(hull), y2: midY } : { x1: rightOf(frame), y1: midY, x2: hull.x, y2: midY }
    }
    const x = clamp(hull.x + hull.w / 2, frame.x + radius, rightOf(frame) - radius)
    if (x < hull.x || x > rightOf(hull)) return undefined
    return place === 'under' ? { x1: x, y1: frame.y, x2: x, y2: bottomOf(hull) } : { x1: x, y1: bottomOf(frame), x2: x, y2: hull.y }
  }
  const placed = cardButtons(controls, dx)
  let kept = rows
  for (let drop = 0; drop <= tallDrops.length; drop++) {
    if (drop) kept = kept.filter(row => row.key !== tallDrops[drop - 1])
    const fitted = fitDetailRows(kept, columns - 2 * inset, cell)
    const count = fitted.length
    const firstRow = Math.ceil(pane.y / dy + .5), lastRow = Math.floor(bottomOf(pane) / dy - .5) - count
    // Beside the car the card starts level with it and steps away a row at a time; on the right and under it snaps away from the car.
    const near = Math.ceil(anchor.y / dy + .5)
    const sideRows = Array.from({ length: Math.max(0, lastRow - firstRow + 1) }, (_, i) => firstRow + i)
      .sort((a, b) => Math.abs(a - near) - Math.abs(b - near) || a - b)
    const across = target.folded
      ? clamp(Math.floor(anchor.x / dx), firstColumn, lastColumn) * dx
      : Math.floor(clamp(anchor.x, pane.x, rightOf(pane) - w) / dx) * dx
    const places: [TallTicketCard['place'], number, number[]][] = [
      ['right', Math.ceil((rightOf(anchor) + gap) / dx) * dx, sideRows],
      ['left', Math.floor((anchor.x - gap - w) / dx) * dx, sideRows],
      ['under', across, [Math.ceil((bottomOf(anchor) + gap) / dy + .5)]],
      ['above', across, [Math.floor((anchor.y - gap - (count + 1) * dy) / dy + .5)]],
    ]
    for (const [place, x, tops] of places) {
      const left = target.folded ? Math.round(x / dx) : x / dx
      if (target.folded && (left < firstColumn || left > lastColumn)) continue
      for (const top of tops) {
        const frame = frameAt(x, top, count)
        const pointer = fits(frame) ? pointerOf(place, frame) : undefined
        if (!pointer) continue
        const pillRow = top + fitted.findIndex(row => row.key.startsWith('pills'))
        const buttons = placed.buttons.map(button => ({ ...button, row: pillRow, column: button.column + left + inset, y: pillRow * dy }))
        const noteColumn = left + inset + placed.width + (placed.width ? ticketFacts.columnGap : 0)
        const noteColumns = left + columns - inset - noteColumn
        return { place, lane: target.car.lane, frame, left, top, columns, inset, rows: fitted, buttons, pointer,
          note: note && noteColumns > 0 ? { column: noteColumn, columns: noteColumns } : undefined }
      }
    }
  }
}

/** T469: the soft boxes of the card's answer lines (one box per answer, however many lines) and of the list's ticket rows, in pane pixels. */
export function softRows(rows: readonly DetailRow[], top: number, cell: Cell) {
  const spans: { key: string; y: number; h: number }[] = []
  rows.forEach((row, index) => {
    const key = row.ticket ?? row.chat ?? (row.key.startsWith('outcome:') ? row.key.slice(0, row.key.lastIndexOf(':')) : undefined)
    if (key === undefined) return
    const last = spans.at(-1), y = (top + index) * cell.height
    if (last?.key === key && last.y + last.h === y) last.h += cell.height
    else spans.push({ key, y, h: cell.height })
  })
  return spans
}

/** Paint art given in pane pixels into one stage picture, hiding the car labels a target picture's card covers. */
export function paintPaneArt(picture: CardPaint & { top: number }, art: string, covers?: Box) {
  const local = `<g transform="translate(0 ${-(picture.top + picture.inset)})">${art}</g>`
  const source = covers && picture.cardTarget ? hideCoveredLabels(picture, { ...covers, y: covers.y - picture.top }) : picture.source
  if (source.length + local.length < sourceBudget) return { source: source.replace(/<\/svg>\s*$/, () => local + '</svg>') }
  const { width, height } = picture
  return { source, layer: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><g transform="translate(0 ${-picture.top})">${art}</g></svg>` }
}

/** The hover hints a card covers would show their tips over it, so they go while it is open. Boxes are in the hover's own pixels. */
export function hoverOutside(hover: string, card: Box) {
  return hover.replace(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*pointer-events="all">[\s\S]*?<\/rect>\n?/g,
    (hint, x: string, y: string, w: string, h: string) => meets({ x: +x, y: +y, w: +w, h: +h }, card) ? '' : hint)
}

function fitDetailRows(rows: DetailRow[], columns: number, cell: Cell) {
  return rows.flatMap(row => {
    const lines = row.text.split(/\r\n?|\n/).flatMap(line =>
      wrapTicketDetailLine(line, columns, cell.width, row.bold || row.answer !== undefined))
    let answer = row.answer ?? ''
    return lines.map((text, index) => {
      const boldPrefix = answer.startsWith(text) ? text : text.startsWith(answer) ? answer : ''
      answer = answer.slice(boldPrefix.length).trimStart()
      return { ...row, key: `${row.key}:${index}`, text, answer: boldPrefix || undefined }
    })
  })
}

type OverlayPlace = 'under' | 'right' | 'left' | 'above' | 'over'

// T377: the Details card (`details`) has half a row of room above and below its rows, as the engine draws them; the list keeps whole cells.
function ticketOverlayLayout(cell: Cell, pane: Box, obstacles: readonly Box[], details = false) {
  const paddingX = Math.round(overlayPaddingPx / cell.width)
  const paddingY = details ? Math.round(2 * overlayPaddingPx / cell.height) / 2 : Math.round(overlayPaddingPx / cell.height)
  const columns = decisionCard.columns
  const frameRows = details ? Math.ceil(2 * paddingY) : 2 * (1 + paddingY)
  const floorColumn = (x: number) => Math.floor((x + Number.EPSILON * Math.abs(x)) / cell.width)
  const fits = (box: Box) => box.x >= pane.x && rightOf(box) <= rightOf(pane) && box.y >= pane.y &&
    bottomOf(box) <= bottomOf(pane) && obstacles.every(obstacle => !meets(box, obstacle))
  const snap = (candidate: Box & { place: OverlayPlace }, rows: DetailRow[], avoid?: Box) => {
    const left = floorColumn(candidate.x), top = Math.floor(candidate.y / cell.height)
    const width = floorColumn(candidate.w), height = rows.length + frameRows
    const box = { x: left * cell.width, y: top * cell.height, w: width * cell.width, h: height * cell.height }
    if (!fits(box) || (avoid && meets(box, avoid))) return undefined
    return { place: candidate.place, bounds: { left, top, width, height, paddingX, paddingY }, rows }
  }
  return { columns, frameRows, textRoom: (width: number) => width - 2 * (1 + paddingX), floorColumn, fits, snap }
}

function aroundTicketAnchor(anchor: Box, w: number, h: number, pane: Box, under: number): (Box & { place: OverlayPlace })[] {
  const sideTop = Math.min(anchor.y, bottomOf(pane) - h)
  return [
    { place: 'under', x: anchor.x, y: under, w, h },
    { place: 'right', x: rightOf(anchor) + halfStroke, y: sideTop, w, h },
    { place: 'left', x: anchor.x - halfStroke - w, y: sideTop, w, h },
    { place: 'above', x: anchor.x, y: anchor.y - halfStroke - h, w, h },
  ]
}

export function placeTicketOverlay(picture: TicketPicture, pill: TicketCardPlan, rows: DetailRow[], cell: Cell,
  pane: Box, protectedPills: readonly Box[]) {
  const target = picture.cardTarget, anchor = picture.cardAnchor
  if (!target && !anchor) return undefined
  const { frame, buttons } = pill
  const pillBox = { ...frame, y: frame.y + picture.top }
  const wordWidth = buttons[0]!.column * cell.width - frame.x
  const picked = (target ? paintBoxes(picture.scene, target.car, target.shift, true).boxes : [anchor!.box])
    .map(box => ({ ...box, y: box.y + picture.top }))
  const controls = buttons.flatMap(button => {
    const x = button.column * cell.width, w = button.columns * cell.width
    return [{ x, w, y: button.y + picture.top, h: captionLimits.pillHeight },
      { x, w, y: button.row * cell.height + picture.top, h: cell.height }]
  })
  const { columns, frameRows, textRoom, floorColumn, fits, snap } = ticketOverlayLayout(cell, pane, [...protectedPills, ...controls], true)
  const fitRows = (columns: number) => fitDetailRows(rows, textRoom(columns), cell)
  const requestedHeight = (lines: DetailRow[]) => (lines.length + frameRows) * cell.height
  const fullRows = fitRows(columns)
  const w = columns * cell.width, h = requestedHeight(fullRows)
  const under = bottomOf(pillBox) + (frame.pointer?.h ?? 0) + halfStroke
  for (const candidate of aroundTicketAnchor(pillBox, w, h, pane, under)) {
    if (!fits(candidate) || picked.some(car => meets(candidate, car))) continue
    const snapped = snap(candidate, fullRows, candidate.place === 'above' ? pillBox : undefined)
    if (snapped) return snapped
  }

  // A fourth-place card can use just the words' space, up to the usual card width.
  if (wordWidth < 300) return undefined
  const overWidth = Math.min(w, wordWidth)
  const overColumns = floorColumn(overWidth)
  const fitted = overColumns === columns ? fullRows : fitRows(overColumns)
  const overHeight = requestedHeight(fitted)
  const over = { place: 'over' as const, x: pillBox.x, y: Math.min(pillBox.y, bottomOf(pane) - overHeight), w: overWidth, h: overHeight }
  if (fits(over)) return snap(over, fitted)
}

/** The text room of a "+N more" list row, in columns. */
export const listRowColumns = (cell: Cell, columns: number = decisionCard.columns) => ticketOverlayLayout(cell, { x: 0, y: 0, w: 0, h: 0 }, []).textRoom(columns)

/** Fit complete buttons, with the same card frame and places as Details. */
export function placeTicketList(anchor: Box, tickets: readonly Ticket[], cell: Cell, pane: Box, protectedPills: readonly Box[],
  inkOf?: (ticket: Ticket) => string, page?: ListPage) {
  // T549: over the side board the card keeps a column free on each side, and narrows where the pane has no room for its usual width.
  // The slot is rounded down to pixels and the card snaps to whole cells, so on the right the frame's stroke is all that is held back.
  const isSide = pane.w < TICKET_GRID_MIN
  const columns = isSide ? Math.min(decisionCard.columns, Math.round(pane.w / cell.width) - 2) : decisionCard.columns
  const space = isSide ? { ...pane, x: pane.x + cell.width, w: pane.w - cell.width - ticketFacts.edgePx } : pane
  const room = listRowColumns(cell, columns)
  const labelOf = (ticket: Ticket) => {
    const title = ticket.title.trim().split(/\s+/)
    const name = (title: string) => ticketName({ id: ticket.id, title })
    const full = name(title.join(' '))
    if (pillColumns(full, cell.width) <= room) return full
    let end = title.length - 1
    while (end > 0 && pillColumns(name(title.slice(0, end).join(' ') + ellipsis), cell.width) > room) end--
    return name(title.slice(0, end).join(' ') + ellipsis)
  }
  return placeList(anchor, tickets.map(ticket => ({ key: `ticket-list:${ticket.id}`, text: labelOf(ticket), ticket: ticket.id, ink: inkOf?.(ticket) })),
    cell, space, protectedPills, columns, page)
}

/** T492: Crew's "+N more" list on the same card, a chat a row, its words cut on whole characters to the row. */
export function placeCrewList(anchor: Box, chats: readonly { id: string; text: string }[], cell: Cell, pane: Box, protectedPills: readonly Box[], page?: ListPage) {
  const room = listRowColumns(cell)
  const cut = (text: string) => { const parts = graphemes(text); return parts.length <= room ? text : parts.slice(0, room - 1).join('').trimEnd() + ellipsis }
  const placed = placeList(anchor, chats.map(chat => ({ key: `crew-list:${chat.id}`, text: cut(chat.text), chat: chat.id })), cell, pane, protectedPills, decisionCard.columns, page)
  // T562: with room for only the last row there is nothing to page through, so no list is drawn (as on Tickets).
  return placed?.rows.some(row => row.chat !== undefined) ? placed : undefined
}

function listPage(rows: DetailRow[], seats: number, page?: ListPage): DetailRow[] {
  // The page follows its first ticket or chat, so one that comes or leaves above it neither moves the rows nor skips one.
  const idOf = (row: DetailRow) => row.ticket ?? row.chat
  const found = page ? rows.findIndex(row => idOf(row) === page.id) : 0
  const start = found >= 0 ? found : page!.at < rows.length ? page!.at : 0
  const next = start + seats, left = rows.length - next
  // A short last page keeps its empty rows, so the card and its last row stay under the pointer.
  return [...rows.slice(start, next), ...Array.from({ length: Math.max(0, -left) }, (_, i) => ({ key: `ticket-list:empty:${i}`, text: '' })),
    left > 0 ? { key: 'ticket-list:more', text: overflowCount(left), more: { next: { id: idOf(rows[next]!), at: next } } }
      : { key: 'ticket-list:more', text: ticketTab.listStart, more: {} }]
}

/** The "+N more" list card beside its count (T326, T469), its rows cut to what fits and ended by "+N more"; Crew's too (T492).
 *  T558: a cut list starts at `page`, and its last row's `more` says where the next page starts. */
export function placeList(anchor: Box, rows: DetailRow[], cell: Cell, pane: Box, protectedPills: readonly Box[],
  columns: number = decisionCard.columns, page?: ListPage) {
  const obstacles = [...protectedPills, anchor]
  const { frameRows, floorColumn, snap } = ticketOverlayLayout(cell, pane, obstacles)
  const w = columns * cell.width
  const available = Math.floor(pane.h / cell.height) - frameRows
  const right = floorColumn(rightOf(pane)) * cell.width
  for (let count = Math.min(rows.length, available); count > 0; count--) {
    const fitted = count === rows.length ? rows : listPage(rows, count - 1, page)
    const h = (count + frameRows) * cell.height
    const places = aroundTicketAnchor(anchor, w, h, pane, bottomOf(anchor))
    // The pane's own left wins where a card as wide as the pane rounds to a hair less.
    const left = Math.max(pane.x, Math.min(anchor.x, right - w))
    if (left !== anchor.x) places.push(...places.filter(place => place.place === 'under' || place.place === 'above')
      .map(place => ({ ...place, x: left })))
    for (const candidate of places) {
      if (candidate.place === 'right') candidate.x = Math.ceil(rightOf(anchor) / cell.width) * cell.width
      if (candidate.place === 'above') candidate.y = anchor.y - h
      const placed = snap(candidate, fitted)
      if (placed) return placed
    }
    // A pill may sit between the count and the first free row. Try that row
    // before taking tickets off the list.
    for (const candidate of places) {
      const tops = obstacles.filter(box => box.x < rightOf(candidate) && rightOf(box) > candidate.x)
        .flatMap(box => [Math.ceil(bottomOf(box) / cell.height) * cell.height, box.y - h])
        .filter(y => (candidate.place !== 'under' || y >= bottomOf(anchor)) && (candidate.place !== 'above' || y + h <= anchor.y))
        .sort((a, b) => Math.abs(a - candidate.y) - Math.abs(b - candidate.y))
      for (const y of tops) {
        const placed = snap({ ...candidate, y }, fitted)
        if (placed) return placed
      }
    }
  }
}

/** T377: the Details card for a bottom sheet. Its foot is on the row line above the sheet; if the top would leave the
 *  pane it sits on the first visible row and may cover the sheet's words row, never its buttons row. `sheet` is in cells. */
export function placeSheetOverlay(sheet: { left: number; top: number; buttonsTop: number }, rows: DetailRow[], cell: Cell,
  pane: Box, protectedPills: readonly Box[]) {
  const paddingX = Math.round(overlayPaddingPx / cell.width)
  const paddingY = Math.round(2 * overlayPaddingPx / cell.height) / 2
  const lines = fitDetailRows(rows, decisionCard.columns - 2 * (1 + paddingX), cell)
  const height = lines.length + Math.ceil(2 * paddingY), width = decisionCard.columns
  const top = Math.max(sheet.top - height, Math.ceil(pane.y / cell.height))
  const box = { x: sheet.left * cell.width, y: top * cell.height, w: width * cell.width, h: height * cell.height }
  const inside = box.x >= pane.x && rightOf(box) <= rightOf(pane) && box.y >= pane.y && bottomOf(box) <= bottomOf(pane)
  if (!inside || top + height > sheet.buttonsTop || protectedPills.some(pill => meets(box, pill))) return undefined
  return { place: 'sheet' as const, bounds: { left: sheet.left, top, width, height, paddingX, paddingY }, rows: lines }
}

export function outsideTicketOverlay(hit: Box, overlay: Box): Box[] | undefined {
  if (!meets(hit, overlay)) return undefined
  const left = Math.max(hit.x, overlay.x), right = Math.min(rightOf(hit), rightOf(overlay))
  const top = Math.max(hit.y, overlay.y), bottom = Math.min(bottomOf(hit), bottomOf(overlay))
  return [
    { ...hit, w: left - hit.x },
    { ...hit, x: right, w: rightOf(hit) - right },
    { x: left, y: hit.y, w: right - left, h: top - hit.y },
    { x: left, y: bottom, w: right - left, h: bottomOf(hit) - bottom },
  ].filter(box => box.w > 0 && box.h > 0)
}

export function endTicketDetailRow(row: string, columns: number, cell: number): string {
  const glyphs = Array.from(row.trimEnd())
  let marked = glyphs.join('') + ellipsis
  while (glyphs.length && textColumns(marked, cell) > columns) {
    glyphs.pop()
    marked = glyphs.join('').trimEnd() + ellipsis
  }
  return marked
}

/** T469: the tall card's pill row: the mock-up link when the ask has one, Undo while a press is held, Clear on an open ask (T566), then Hide. */
export function tallControls(link: string | undefined, holding: boolean, clear = false): FactsControl[] {
  return [...(link === undefined ? [] : [{ label: link }]), ...(holding ? [{ label: ticketBand.undo }] : []), ...(clear ? [{ label: ticketBand.clearIt }] : []), { label: ticketTab.hide }]
}

export function ticketControls(choices: readonly string[], selected: boolean, holding: boolean, clear = false) {
  const options: FactsControl[] = choices.map(choice => ({ label: choice, choice }))
  if (holding) options.push({ label: ticketBand.undo })
  if (clear) options.push({ label: ticketBand.clearIt })
  if (selected) options.push({ label: ticketTab.details }, { label: ticketTab.hide })
  return labelFactsControls(options)
}

const isClear = (control: FactsControl) => control.choice === undefined && control.label === ticketBand.clearIt

export function cardButtons(controls: readonly FactsControl[], cell: number) {
  const gap = Math.ceil(C.pillGap / cell)
  let end = 0
  const buttons = controls.map((control, index) => {
    const column = end + (index === 0 ? 0 : gap)
    const columns = Math.ceil((pitch(control.label) + C.pillPadding) / cell)
    end = column + columns
    return { ...control, column, columns }
  })
  return { buttons, width: end }
}

function paintBoxes(scene: TicketPicture['scene'], car: FleetCar, shift: number, selected: boolean) {
  const y = car.y - shift, scale = car.race?.scale ?? 1
  const rider = scene.parts.find(part => part.id === car.rider?.id)?.box
  const rise = selected ? C.selectedRise : -raceCar.deckY * scale
  const outset = selected ? C.selectedOutset + halfStroke : halfStroke
  const hull = { x: car.x - outset, y: y - rise - halfStroke, w: car.w + 2 * outset, h: rise + (selected ? C.selectedDrop : 0) + 2 * halfStroke }
  const boxes: Box[] = [hull]
  const sideTargets = [hull]
  if (rider) boxes.push(rider)
  let nose = car.x + car.w
  if (car.signalId) {
    const pose = raceSignalPose(car.signalOnNose)
    const { frame } = ticketSignal
    const reach = Math.max(pose.headReach, frame.width / 2 + frame.stroke / 2) * scale
    const lift = Math.max(ticketSignal.headRise + pose.headReach, frame.rise + frame.stroke / 2) * scale
    const signal = { x: car.x + pose.x * scale - reach, y: y + pose.foot * scale - lift, w: 2 * reach, h: lift }
    boxes.push(signal)
    sideTargets.push(signal)
    nose = Math.max(nose, rightOf(signal))
  }
  const tool = leadBox(car, shift)
  if (tool) boxes.push(tool)
  return { boxes, tool, nose, tail: car.x, sideTargets }
}

function leadBox(car: FleetCar, shift: number): Box | undefined {
  const mark = car.leadMark, scale = car.race?.scale ?? 1
  const bounds = mark && C.toolBounds[mark.id as keyof typeof C.toolBounds]
  if (!mark || !bounds) return undefined
  const [left, top, right, bottom] = bounds
  return { x: car.x + (mark.x + left * mark.scale) * scale,
    y: car.y - shift + (mark.y + top * mark.scale) * scale,
    w: (right - left) * mark.scale * scale, h: (bottom - top) * mark.scale * scale }
}

function numberBox(car: FleetCar, shift: number): Box | undefined {
  const { lettering, race } = car
  if (!lettering?.tag || !race) return undefined
  const { tag, size } = lettering
  const { glyphRatio, padX, top, extraHeight } = raceCar.idBacking
  const backingWidth = car.state === 'idea' ? tag.length * size * glyphRatio * monoScale() : 0
  const width = Math.max(textWidth(tag, 'git', 400, size) * (1 + ticketFacts.boldWidthAllowance), backingWidth)
  const pad = backingWidth ? padX : 0
  const descent = backingWidth ? Math.max(C.numberDescent, top + extraHeight) : C.numberDescent
  return { x: car.x + (raceCar.idRight - width - pad) * race.scale,
    y: car.y - shift + (raceCar.idBase - size) * race.scale,
    w: (width + 2 * pad) * race.scale, h: (size + descent) * race.scale }
}

function titleBox(car: FleetCar, shift: number): Box | undefined {
  const rise = car.race?.titleY, text = car.lettering?.text
  if (rise === undefined || !text) return undefined
  return { x: car.x + car.titleX - halfStroke, y: car.y - shift + rise - raceCar.titleSize,
    w: textWidth(text, 'words', raceCar.titleWeight, raceCar.titleSize) + ticketFacts.edgePx,
    h: raceCar.titleSize + C.titleEnd }
}

function fullTitleRow(car: FleetCar, cars: readonly FleetCar[], top: number, shift: number, dy: number) {
  const rail = Math.min(...cars.map(other => other.y))
  const titleY = car.race?.titleY ?? raceCar.titleBase
  return ownTitleRow(top + car.y - rail, car.y - shift + titleY + (titleY === raceCar.titleRaised ? C.raisedTitleEnd : C.titleEnd), dy).row
}

const frameFloor = (bandTop: number, viewTop = 0) => Math.max(viewTop, bandTop - C.laneGap) + halfStroke
const firstCardRow = (floor: number, dy: number) => Math.ceil((floor + C.padY) / dy)
const numberTop = (car: FleetCar, shift: number) =>
  car.y - shift + ((car.lettering?.idY ?? raceCar.idBase) - ticketReplay.numberRise) * (car.race?.scale ?? 1)

/** Use the space below the rail when a whole native cell needs more space above the cars. */
export function ticketCardRailOffset(scene: TicketScene, lane: FleetLane, car: FleetCar) {
  const dy = CELL.height
  const row = Math.max(fullTitleRow(car, lane.cars, lane.top, 0, dy), firstCardRow(frameFloor(lane.top), dy))
  const bottom = (row + 1) * dy + C.padY + halfStroke
  const pressed = paintBoxes(scene, car, 0, true)
  const obstacles = lane.cars.flatMap(other => {
    if (other === car) return pressed.boxes
    const { boxes } = paintBoxes(scene, other, 0, false)
    const title = other.race?.titleY === raceCar.titleBase && titleBox(other, 0)
    return title ? [...boxes, title] : boxes
  })
  const tip = (pressed.tool?.y ?? numberTop(car, 0)) - C.tipClearance - C.minPointer
  const needed = bottom - Math.min(tip, ...obstacles.map(box => box.y))
  const spare = lane.height - raceCar.rail - ticketLane.sleeperY - ticketLane.sleeperHeight - ticketLane.edgePx / 2
  return clamp(Math.ceil(needed), 0, spare)
}

export function lowerTicketRail(scene: TicketScene, laneId: string, dy: number): TicketScene {
  if (!dy || scene.folded) return scene
  const lane = scene.lanes.find(row => row.id === laneId)
  if (!lane) return scene
  const ids = new Set(lane.cars.flatMap(car => [car.partId, car.rider?.id, car.signalId]))
  const lanePart = ticketLanePartId(lane.id)
  const lower = <T extends { y: number }>(point: T): T => ({ ...point, y: point.y + dy })
  return { ...scene, parts: scene.parts.map(part => ids.has(part.id) || ids.has(part.parent ?? '') ||
    part.kind === 'label' && part.parent === lanePart ? { ...part, box: lower(part.box) } : part),
  lanes: scene.lanes.map(row => row !== lane ? row : { ...lane, railOffset: dy,
    chips: lane.chips.map(lower), cars: lane.cars.map(car => ({ ...lower(car), next: car.next && lower(car.next) })) }) }
}

/** Measure native rows first. All SVG openings for the controls come from those cells. */
type CardSpace = Pick<TicketPicture, 'scene' | 'width' | 'height' | 'inset' | 'foot' | 'selectedBand' | 'cardTarget' | 'cardAnchor'>
export function planTicketCard(picture: CardSpace, facts: TicketDetails, controls: readonly FactsControl[], cell: Cell,
  view?: View, sentNote?: string): TicketCardPlan | undefined {
  // T541: a pick from a count's list whose card finds no place above or beside the count stands over it, before the sheet.
  const planWith = (floor: number, controls: readonly FactsControl[]) => planCard(picture, facts, controls, cell, view, sentNote, floor, false) ??
    (picture.cardTarget ? undefined : planCard(picture, facts, controls, cell, view, sentNote, floor, true))
  // T566: a held press's seconds have their room before the ticket's title and its question, and at the last before Details.
  const floor = noteFloor(sentNote, cell.width)
  return (floor > 1 ? planWith(floor, controls) ?? planWith(floor, controls.filter(control => control.label !== ticketTab.details)) : undefined) ?? planWith(1, controls)
}

function planCard(picture: CardSpace, facts: TicketDetails, controls: readonly FactsControl[], cell: Cell,
  view: View | undefined, sentNote: string | undefined, floor: number, over: boolean): TicketCardPlan | undefined {
  const placeTicketCard = (...[picture, facts, controls, cell, mode, view, sentNote]: Parameters<typeof placeCarCard>) => picture.cardTarget
    ? placeCarCard(picture, facts, controls, cell, mode, view, sentNote, floor)
    : placeAnchoredCard(picture, facts, controls, cell, mode, view, sentNote, floor, over)
  if (facts.question === undefined) return placeTicketCard(picture, facts, controls, cell, true, view, sentNote) ??
    placeTicketCard(picture, facts, controls, cell, 'short', view)
  const inline = placeTicketCard(picture, facts, controls, cell, 'answers', view, sentNote)
  if (inline) return inline
  const pills = controls.some(control => control.choice !== undefined)
    ? [{ label: ticketTab.answer }, ...controls.filter(control => control.choice === undefined)] : controls
  const withPills = (pills: readonly FactsControl[]) => placeTicketCard(picture, facts, pills, cell, 'answers', view, sentNote) ??
    placeTicketCard(picture, facts, pills, cell, true, view, sentNote)
  // T566: where Clear does not fit beside Answer, the sheet that Answer opens has it.
  return (facts.livePill ? placeTicketCard(picture, facts, controls, cell, true, view, sentNote) : undefined) ?? withPills(pills) ??
    (pills !== controls && pills.some(isClear) ? withPills(pills.filter(pill => !isClear(pill))) : undefined)
}

function pillWordFit(facts: TicketDetails, lane: number, cell: number, mode: Exclude<CardFacts, false>, floor: number) {
  // Replay and stills use the lettering of their original card.
  if (!facts.livePill) return (room: number, note?: string) => {
    const fitted = ticketFactsRoom(facts, room, cell, note, mode)
    if (fitted.fits) return { words: ticketFactsRuns(facts, lane, fitted.columns, cell, mode), noteColumns: fitted.noteColumns }
  }
  const runs = ticketFactsRuns(facts, lane, Infinity, cell, mode).parts
  const [number, title] = runs
  if (!number || !title) return () => undefined
  const change = (part: typeof title, text: string) => ({ ...part, text, width: textColumns(text, cell, part.bold) })
  const span = (parts: typeof runs) => parts.reduce((sum, part) => sum + part.gap + part.width, 0)
  const prefixes = (text: string, minimum: number) => [...text.matchAll(/\S+(?=\s+\S)/g)]
    .slice(minimum - 1).map(match => text.slice(0, match.index + match[0].length) + ellipsis).reverse()
  const singleLine = (text: string) => text.trim().replace(/\s+/g, ' ')
  const titleText = singleLine(facts.title)
  const titles = [titleText, ...prefixes(titleText, 1)].map(text => change(title, text))
  const stages = runs.filter(part => ['facts-stage', 'facts-age', 'facts-lead'].includes(part.key))
  const questionRun = runs.find(part => part.key === 'facts-question')
  const question = questionRun && change(questionRun, singleLine(questionRun.text))
  const factOptions = question ? [[question], ...(mode === 'answers' ? [] :
    prefixes(question.text, 2).map(text => [change(question, text)]))] : [stages]
  if (mode !== 'answers') factOptions.push([])
  const shortest = titles.at(-1)
  return (room: number, note?: string) => {
    const noteGap = note ? ticketFacts.columnGap : 0
    for (const option of factOptions) {
      const fixed = span([number, ...option]) + noteGap
      const minimumTitle = shortest ?? change(title, ellipsis)
      const noteColumns = note ? Math.max(1, Math.min(textColumns(note, cell), room - fixed - span([minimumTitle]))) : 0
      if (note && noteColumns < floor) continue
      const limit = room - fixed - noteColumns
      const shown = titles.find(part => span([part]) <= limit) ??
        (!option.length && span([change(title, ellipsis)]) <= limit ? change(title, ellipsis) : undefined)
      if (!shown) continue
      const parts = [number, shown, ...option]
      return { words: { parts, width: span(parts) }, noteColumns }
    }
    const left = room - span([number]) - noteGap
    if (note && floor > 1 && mode !== 'answers' && left >= floor) return { words: { parts: [number], width: span([number]) }, noteColumns: Math.min(textColumns(note, cell), left) }
  }
}

/** A card on the row above its anchor, inside the lane, with its pointer on the anchor's middle. */
function placeAnchoredCard(picture: CardSpace, facts: TicketDetails, controls: readonly FactsControl[], cell: Cell,
  mode: Exclude<CardFacts, false>, view?: View, sentNote?: string, floor = 1, over = false): TicketCardPlan | undefined {
  const target = picture.cardAnchor, band = picture.selectedBand
  if (!target || !band || !controls.length) return undefined
  const { box: anchor, lane, shift } = target
  const { width: dx, height: dy } = cell
  const firstVisible = view?.offset ?? 0, lastVisible = firstVisible + (view?.rows ?? picture.height / dy)
  const rowFloor = Math.max(frameFloor(band.top, picture.inset), firstVisible * dy + halfStroke)
  const rowCeiling = Math.min(picture.height, picture.foot, band.bottom, lastVisible * dy) - halfStroke
  const placedButtons = cardButtons(controls, dx)
  const fitWords = pillWordFit(facts, lane.index, dx, mode, floor)
  const wordsGap = Math.ceil(C.wordsGap / dx), padding = Math.ceil(C.padX / dx)
  const left = ticketFacts.gutterPx + halfStroke, right = picture.width - ticketFacts.gutterPx - halfStroke
  const { nameX, nameY, nameSize } = ticketLane
  const name = { x: nameX, y: lane.top - shift + nameY - nameSize, w: textWidth(lane.name, 'words', 600, nameSize), h: nameSize + C.titleEnd }
  const counts = picture.scene.parts.filter(part => part.id.startsWith('more:')).map(part => part.box)
  const painted = lane.cars.map(car => paintBoxes(picture.scene, car, shift, false).boxes)
  const lettered = lane.cars.map(car => [titleBox(car, shift), numberBox(car, shift)].filter(box => box !== undefined))
  const kept = [name, ...counts, ...painted.flat()]
  const clear = [...kept, ...lettered.flat()]
  // Nothing moves for a folded pick, so when no row clears the lettering the card may cover titles.
  // A pill near the top of its lane has no row above it: the card then stands beside it, with no pointer.
  if (over) {
    // T541: a count dropped under its car's nose has that car over it; last of all, the card may stand on that car.
    const under = new Set(lane.cars.flatMap((car, i) => car.x < rightOf(anchor) && car.x + car.w > anchor.x ? [...painted[i]!, ...lettered[i]!] : []))
    const off = (boxes: readonly Box[]) => boxes.filter(box => !under.has(box))
    return overRow(clear) ?? overRow(kept) ?? (under.size ? overRow(off(clear)) ?? overRow(off(kept)) : undefined)
  }
  return anchoredRow(clear) ?? anchoredRow(kept) ?? besideRow(clear) ?? besideRow(kept)

  // T541: the nearest row above the count whose strip around the count's middle holds the card, with no pointer.
  // The frame is lifted by its padding, so it ends on its own row and leaves the count's presses whole.
  function overRow(obstacles: readonly Box[]): TicketCardPlan | undefined {
    const tipX = anchor.x + anchor.w / 2, rise = C.padY
    for (let row = Math.floor((anchor.y - halfStroke) / dy) - 1; row >= Math.max(0, firstVisible); row--) {
      const y = row * dy - C.padY, bottom = (row + 1) * dy + C.padY
      if (y - rise < rowFloor) return undefined
      if (bottom > rowCeiling || row + 1 > lastVisible) continue
      let start = left, end = right, blocked = false
      for (const box of obstacles) {
        if (box === anchor || box.y >= bottom - rise + halfStroke || bottomOf(box) <= y - rise - halfStroke) continue
        if (rightOf(box) + halfStroke <= tipX) start = Math.max(start, rightOf(box) + halfStroke)
        else if (box.x - halfStroke >= tipX) end = Math.min(end, box.x - halfStroke)
        else blocked = true
      }
      if (blocked) continue
      const minColumn = Math.ceil(start / dx), contentEnd = Math.floor((end - C.padX) / dx)
      const usable = contentEnd - minColumn - padding
      if (placedButtons.width > usable) continue
      const fitted = fitWords(usable - placedButtons.width - wordsGap, sentNote)
      if (!fitted) continue
      const { words, noteColumns } = fitted
      const noteGap = sentNote ? ticketFacts.columnGap : 0
      const wordColumns = words.width + noteGap + noteColumns
      const used = wordColumns + wordsGap + placedButtons.width
      const column = clamp(Math.floor(anchor.x / dx), minColumn, contentEnd - padding - used)
      const x = column * dx, endX = (column + padding + used) * dx + C.padX
      const wordColumn = column + padding, buttonColumn = wordColumn + wordColumns + wordsGap
      const made = plan({ x, y: y - rise, w: endX - x, h: bottom - y }, row, wordColumn, words, noteColumns, buttonColumn)
      return { ...made, rise, buttons: made.buttons.map(button => ({ ...button, y: row * dy - Math.min(rise, C.pillAlignment) })) }
    }
  }

  function besideRow(obstacles: readonly Box[]): TicketCardPlan | undefined {
    for (let row = Math.max(0, Math.ceil(Math.max(firstVisible, (rowFloor + C.padY) / dy))); row * dy - C.padY < anchor.y + C.besideGap; row++) {
      const y = row * dy - C.padY, bottom = (row + 1) * dy + C.padY
      if (bottom > rowCeiling || row + 1 > lastVisible) return undefined
      if (bottom < anchor.y - C.besideGap) continue
      const inRow = obstacles.filter(box => box !== anchor && box.y < bottom + halfStroke && bottomOf(box) > y - halfStroke)
      const start = rightOf(anchor) + halfStroke, end = anchor.x - halfStroke
      for (const side of ['right', 'left'] as const) {
        const from = side === 'right' ? start : Math.max(left, ...inRow.filter(box => box.x < end).map(box => rightOf(box) + halfStroke))
        const to = side === 'left' ? end : Math.min(right, ...inRow.filter(box => rightOf(box) > start).map(box => box.x - halfStroke))
        const first = Math.ceil(from / dx), last = Math.floor((to - C.padX) / dx) - padding
        const fitted = fitWords(last - first - placedButtons.width - wordsGap, sentNote)
        if (!fitted) continue
        const { words, noteColumns } = fitted
        const noteGap = sentNote ? ticketFacts.columnGap : 0
        const wordColumns = words.width + noteGap + noteColumns
        const used = wordColumns + wordsGap + placedButtons.width
        const column = side === 'right' ? first : last - used
        const x = column * dx, endX = (column + padding + used) * dx + C.padX
        const wordColumn = column + padding, buttonColumn = wordColumn + wordColumns + wordsGap
        return plan({ x, y, w: endX - x, h: bottom - y }, row, wordColumn, words, noteColumns, buttonColumn)
      }
    }
  }

  function anchoredRow(obstacles: readonly Box[]): TicketCardPlan | undefined {
  const tipX = anchor.x + anchor.w / 2, tipY = anchor.y - C.tipClearance, reach = C.pointer / 2
  const margin = ticketLane.radiusPx + C.cornerClearance
  for (let row = Math.floor((tipY - C.minPointer - halfStroke - C.padY) / dy) - 1; row >= Math.max(0, firstVisible); row--) {
    const y = row * dy - C.padY, bottom = (row + 1) * dy + C.padY
    if (y < rowFloor) return undefined
    if (bottom > rowCeiling || row + 1 > lastVisible) continue
    const h = Math.min(C.pointer, tipY - bottom - halfStroke)
    let start = left, end = right, blocked = false
    for (const box of obstacles) {
      if (box.x < tipX + reach && rightOf(box) > tipX - reach && box.y < bottom + h && bottomOf(box) > bottom) blocked = true
      if (box.y >= bottom + halfStroke || bottomOf(box) <= y - halfStroke) continue
      if (rightOf(box) + halfStroke <= tipX) start = Math.max(start, rightOf(box) + halfStroke)
      else if (box.x - halfStroke >= tipX) end = Math.min(end, box.x - halfStroke)
      else blocked = true
    }
    if (blocked) continue
    const minColumn = Math.ceil(start / dx)
    const contentEnd = Math.floor((end - C.padX) / dx)
    const usable = contentEnd - minColumn - padding
    if (placedButtons.width > usable) continue
    const fitted = fitWords(usable - placedButtons.width - wordsGap, sentNote)
    if (!fitted) continue
    const { words, noteColumns } = fitted
    const noteGap = sentNote ? ticketFacts.columnGap : 0
    const wordColumns = words.width + noteGap + noteColumns
    const used = wordColumns + wordsGap + placedButtons.width
    const low = Math.max(minColumn, Math.ceil((tipX + margin - C.padX) / dx) - padding - used)
    const high = Math.min(contentEnd - padding - used, Math.floor((tipX - margin) / dx))
    if (low > high) continue
    const column = clamp(Math.floor(anchor.x / dx), low, high)
    const x = column * dx, endX = (column + padding + used) * dx + C.padX
    const wordColumn = column + padding, buttonColumn = wordColumn + wordColumns + wordsGap
    return plan({ x, y, w: endX - x, h: bottom - y, pointer: { x: tipX, h } }, row, wordColumn, words, noteColumns, buttonColumn)
  }
  }

  function plan(frame: TicketCardFrame, row: number, column: number, words: TicketCardPlan['words'], noteColumns: number, buttonColumn: number): TicketCardPlan {
    const noteGap = sentNote ? ticketFacts.columnGap : 0
    return { frame, lane: lane.index, titleRow: row, row, column,
      words, note: sentNote ? { text: sentNote, column: column + words.width + noteGap, columns: noteColumns } : undefined,
      buttons: placedButtons.buttons.map(button => ({ ...button, row, column: button.column + buttonColumn, y: row * dy })),
      down: !frame.pointer, clamped: false, rise: 0 }
  }
}

function placeCarCard(picture: CardSpace, facts: TicketDetails, controls: readonly FactsControl[], cell: Cell,
  mode: Exclude<CardFacts, false>, view?: View, sentNote?: string, floor = 1): TicketCardPlan | undefined {
  const target = picture.cardTarget, band = picture.selectedBand
  if (!target || !band || !controls.length) return undefined
  const { car, cars, shift, folded, railOffset = 0 } = target
  const plate = picture.scene.parts.find(part => part.id === 'nameplate:' + car.partId)?.box
  const letters = car.lettering
  if (!plate || !letters) return undefined

  const { width: dx, height: dy } = cell
  const paint = paintBoxes(picture.scene, car, shift, true)
  const scale = car.race?.scale ?? 1
  const numberX = car.x + (letters.idX - textAdvance(letters.tag, 'git', 400, letters.size) / 2) * scale
  const tipLimit = (paint.tool?.y ?? numberTop(car, shift)) - C.tipClearance
  const clearTop = Math.min(...paint.boxes.map(box => box.y))
  const titleRow = folded ? Math.max(0, Math.floor(clearTop / dy) - 1) :
    fullTitleRow(car, cars, band.top, shift + railOffset, dy)
  const firstVisible = view?.offset ?? 0, lastVisible = firstVisible + (view?.rows ?? picture.height / dy)
  const visible = (row: number) => row >= Math.max(0, firstVisible) && row + 1 <= Math.min(lastVisible, picture.height / dy)
  const hull = paint.sideTargets[0]!
  if (hull.y >= lastVisible * dy || bottomOf(hull) <= firstVisible * dy) return undefined

  const laneFloor = frameFloor(band.top, picture.inset)
  const rowFloor = Math.max(laneFloor, firstVisible * dy + halfStroke)
  const cardRow = Math.max(titleRow, firstCardRow(laneFloor, dy))
  const rowCeiling = Math.min(picture.height, picture.foot, band.bottom, lastVisible * dy) - halfStroke
  const placedButtons = cardButtons(controls, dx)
  const fitWords = pillWordFit(facts, car.lane, dx, mode, floor)
  const wordsGap = Math.ceil(C.wordsGap / dx), padding = Math.ceil(C.padX / dx)
  const left = ticketFacts.gutterPx + halfStroke, right = picture.width - ticketFacts.gutterPx - halfStroke
  const foldLeft = picture.width - captionLimits.right - ticketFold.pillWidth
  const foldButtonLeft = (Math.round(picture.width / dx) - Math.round(captionLimits.right / dx) - Math.ceil(ticketFold.pillWidth / dx)) * dx
  const foldBottom = (C.compactPillRow + 1) * dy
  const nearbyPaint = target.labelLanes.flatMap(lane => lane.cars.map(other =>
    other === car ? paint : paintBoxes(picture.scene, other, shift, false)))
  const tiny = picture.scene.parts.filter(part => part.kind === 'label' && part.data?.tiny).map(part => part.box)
  const nearby = [...nearbyPaint.flatMap(({ boxes }) => boxes), ...tiny]
  const neighbours = cars.filter(other => other !== car)
  const titles = neighbours.map(other => titleBox(other, shift)).filter(box => box !== undefined)
  const numbers = neighbours.map(other => numberBox(other, shift)).filter(box => box !== undefined)
  const overlapsX = (box: Box, a: number, b: number) => box.x < b + halfStroke && rightOf(box) > a - halfStroke

  function place(row: number, start: number, end: number, beside?: 'nose' | 'tail', obstacles = nearby): TicketCardPlan | undefined {
    if (!visible(row)) return undefined
    const down = beside !== undefined
    const y = row * dy - C.padY, bottom = (row + 1) * dy + C.padY
    if (y < rowFloor || bottom > rowCeiling) return undefined
    if (beside) {
      // End the available strip at the first obstruction on this row.
      for (const box of obstacles) {
        if (box.y >= bottom + halfStroke || bottomOf(box) <= y - halfStroke) continue
        if (beside === 'nose' && rightOf(box) > start - halfStroke) end = Math.min(end, box.x - halfStroke)
        if (beside === 'tail' && box.x < end + halfStroke) start = Math.max(start, rightOf(box) + halfStroke)
      }
    }
    if (folded && y - halfStroke < foldBottom) end = Math.min(end, foldLeft - halfStroke, foldButtonLeft - halfStroke)
    const minColumn = Math.ceil(start / dx)
    const contentEnd = Math.floor((end - C.padX) / dx)
    const usable = contentEnd - minColumn - padding
    if (placedButtons.width > usable) return undefined
    const fitted = fitWords(usable - placedButtons.width - wordsGap, sentNote)
    if (!fitted) return undefined
    const { words, noteColumns } = fitted
    const noteGap = sentNote ? ticketFacts.columnGap : 0
    const textWidth = words.width + noteGap + noteColumns
    const used = textWidth + wordsGap + placedButtons.width
    const maxColumn = contentEnd - padding - used
    const anchor = beside === 'tail' ? maxColumn : beside === 'nose' ? minColumn : Math.floor(plate!.x / dx)
    const margin = ticketLane.radiusPx + C.cornerClearance
    const minTipColumn = Math.ceil((numberX + margin - C.padX) / dx) - padding - used
    const maxTipColumn = Math.floor((numberX - margin) / dx)
    const canPoint = !down && Math.max(minColumn, minTipColumn) <= Math.min(maxColumn, maxTipColumn)
    const column = canPoint ? clamp(anchor, Math.max(minColumn, minTipColumn), Math.min(maxColumn, maxTipColumn)) :
      clamp(anchor, minColumn, maxColumn)
    const x = beside === 'nose' ? start : column * dx
    const endX = beside === 'tail' || anchor > maxColumn && column === maxColumn ? end : (column + padding + used) * dx + C.padX
    if (down && !paint.sideTargets.some(box => boxGap({ x, y, w: endX - x, h: bottom - y }, box) <= C.besideGap)) return undefined
    // Keep the whole native row inside the frame when lifting the outline.
    const maxRise = !down ? Math.min(C.laneGap, C.padY, y - rowFloor) : 0
    const clearance = Math.min(...obstacles
      .filter(box => overlapsX(box, x, endX) && bottomOf(box) > y - maxRise - halfStroke)
      .map(box => box.y))
    const needed = Math.max(0, bottom + halfStroke - clearance)
    if (needed > maxRise) return undefined
    const reach = C.pointer / 2
    const pointerCeiling = Math.min(tipLimit, rowCeiling, ...[...nearby, ...titles, ...numbers]
      .filter(box => overlapsX(box, numberX - reach, numberX + reach) && bottomOf(box) > bottom - maxRise)
      .map(box => box.y))
    const room = pointerCeiling - bottom - halfStroke
    const pointerRise = C.minPointer - room
    const rise = canPoint && pointerRise <= maxRise ? Math.max(needed, pointerRise) : needed
    const h = Math.min(C.pointer, room + rise)
    const pointer = canPoint && h >= C.minPointer ? { x: numberX, h } : undefined
    if (!down && !pointer && mode !== 'short' && (endX < paint.tail || x > paint.nose)) return undefined
    // Use the padding before shifting the pills away from their hitboxes.
    const pillY = row * dy - Math.min(rise, C.pillAlignment)
    const wordColumn = column + padding
    const buttonColumn = wordColumn + textWidth + wordsGap
    const frameWidth = endX - x
    // Converting the endpoints to a width can round the stroked edge past an obstacle.
    const overhang = x - halfStroke + (frameWidth + ticketFacts.edgePx) - (endX + halfStroke)
    return { frame: { x, y: y - rise, w: frameWidth - Math.max(0, overhang), h: bottom - y, pointer }, lane: car.lane, titleRow, row, column: wordColumn,
      words, note: sentNote ? { text: sentNote, column: wordColumn + words.width + noteGap, columns: noteColumns } : undefined,
      buttons: placedButtons.buttons.map(button => ({ ...button, row, column: button.column + buttonColumn, y: pillY })),
      down, clamped: row !== titleRow, rise }
  }

  const nose = Math.max(left, ...paint.boxes.map(box => rightOf(box) + halfStroke))
  const tail = Math.min(right, ...paint.boxes.map(box => box.x - halfStroke))
  const bodyRow = Math.floor((car.y - shift + raceCar.deckY * scale / 2) / dy)
  const clear = place(cardRow, left, right) ??
    place(cardRow, nose, right, 'nose') ?? place(bodyRow, nose, right, 'nose') ??
    place(cardRow, left, tail, 'tail') ?? place(bodyRow, left, tail, 'tail') ??
    place(bodyRow - 1, nose, right, 'nose') ?? place(bodyRow - 1, left, tail, 'tail') ??
    place(cardRow - 1, left, right)
  if (clear) return clear

  // A tool mark, number or title can be hidden whole when a card uses its space.
  const bodyObstacles = [...nearbyPaint.flatMap(({ boxes, tool }) => boxes.filter(box => box !== tool)), ...tiny]
  function inGaps(row: number) {
    const y = row * dy - C.padY, bottom = (row + 1) * dy + C.padY
    const blockers = bodyObstacles.filter(box => box.y < bottom + halfStroke && bottomOf(box) > y - halfStroke)
      .sort((a, b) => a.x - b.x)
    let start = left
    let nearest: TicketCardPlan | undefined
    const distance = (plan: TicketCardPlan) => boxGap(plan.frame, hull)
    for (const box of blockers) {
      const plan = place(row, start, Math.min(right, box.x - halfStroke), undefined, bodyObstacles)
      if (plan && mode !== 'short') return plan
      if (plan && (!nearest || distance(plan) < distance(nearest))) nearest = plan
      start = Math.max(start, rightOf(box) + halfStroke)
    }
    const last = place(row, start, right, undefined, bodyObstacles)
    return last && (!nearest || distance(last) < distance(nearest)) ? last : nearest
  }
  const gap = inGaps(cardRow)
  if (gap) return gap
  const strip = place(cardRow, left, right, undefined, bodyObstacles)
  if (strip || mode !== 'short') return strip

  // A stacked car can use another clear row in its lane when its title strip is full.
  const firstRow = firstCardRow(rowFloor, dy)
  const lastRow = Math.floor((rowCeiling - C.padY) / dy) - 1
  const clearRow = (row: number) => place(row, left, right, undefined, bodyObstacles) ?? inGaps(row)
  for (let step = 1; cardRow - step >= firstRow || cardRow + step <= lastRow; step += 1) {
    const plan = clearRow(cardRow + step) ?? clearRow(cardRow - step)
    if (plan) return plan
  }
}

const ticketAnswerControls = (controls: readonly FactsControl[]) =>
  controls.filter(control => control.choice !== undefined || control.label !== ticketTab.details)

export const packTicketSheet = (controls: readonly FactsControl[], width: number, cell: number) =>
  fitPackedFacts(ticketAnswerControls(controls), width, cell)

export function ticketDetailsFor(picture: TicketPicture, layers: readonly TicketPicture[], cell: Cell, facts: TicketDetails | undefined,
  controls: readonly FactsControl[], factsWidth: number, view?: View, note?: string, answering?: TicketAnswerSheet) {
  const band = picture.selectedBand
  if (!facts || !band) return {}
  const top = picture.top / cell.height
  const localView = view && { offset: view.offset - top, rows: view.rows }
  if (!answering) return { card: planTicketCard(picture, facts, controls, cell, localView, note) }
  const last = layers.at(-1)!
  const shortSide = picture.width < TICKET_GRID_MIN && view && picture.height > view.rows * cell.height
  if (answering === 'fallback' && !shortSide) {
    // On other boards the fallback stays below every layer to keep signals and riders clear.
    const sheet = fitPackedFacts(controls, factsWidth, cell.width) // T377: a sheet keeps Details; only the word list drops it
    return { sheet: sheet && { ...sheet, top: (last.top - picture.top) / cell.height + rowsOf(last.height, cell), outsideBand: true } }
  }

  const otherCarRows = new Set<number>()
  if (view) for (const layer of layers) {
    const origin = layer.top / cell.height
    if (origin >= view.offset + view.rows || origin + rowsOf(layer.height, cell) <= view.offset) continue
    for (const part of layer.scene.parts) {
      if (part.kind !== 'train') continue
      const { y, h } = part.box
      if (layer === picture && y >= band.top && y + h <= band.bottom) continue
      const first = origin - top + Math.floor(y / cell.height)
      const end = origin - top + Math.ceil((y + h) / cell.height)
      for (let row = first; row < end; row += 1) otherCarRows.add(row)
    }
  }
  const carRow = carSpots(picture.scene, cell).find(spot => spot.ticket === facts.number)?.row
  const sheet = placeFactsSheet(band, picture.foot / cell.height, controls, factsWidth, cell.width,
    localView && { ...localView, carRow, otherCarRows, footRow: (last.top + last.foot) / cell.height - top })
  // T520: on an overflowing side board use the visible rows near the car. Keep the fallback's
  // own cover above the car presses so only the rows occupied by the controls are covered.
  return { sheet: sheet && answering === 'fallback' ? { ...sheet, outsideBand: true as const } : sheet }
}

export function nativeCardBox(plan: TicketCardPlan, dx: number) {
  const { frame, row: top } = plan
  // Use the widest whole-cell fill that stays inside the rounded frame.
  const radius = Math.min(ticketLane.radiusPx, frame.w / 2, frame.h / 2)
  const cornerY = Math.max(0, radius - (C.padY - plan.rise))
  const inset = radius - Math.sqrt(radius ** 2 - cornerY ** 2)
  const start = frame.x + inset, end = rightOf(frame) - inset
  const left = Math.ceil((start - Number.EPSILON * start) / dx)
  const right = Math.floor((end + Number.EPSILON * end) / dx)
  return { top, left, width: right - left, height: 1 }
}

type CardPaint = Pick<TicketPicture, 'source' | 'inset' | 'width' | 'height' | 'cardTarget'>
export function paintTicketCard(picture: CardPaint, plan: TicketCardPlan, cell: Cell, withPills = true) {
  const art = ticketCardArt(plan.frame, plan.lane, withPills ? plan.buttons : [], cell.width)
  const local = picture.inset === 0 ? art : `<g transform="translate(0 ${-picture.inset})">${art}</g>`
  const source = hideCoveredLabels(picture, plan.frame)
  if (source.length + local.length < sourceBudget) {
    return { source: source.replace(/<\/svg>\s*$/, () => local + '</svg>') }
  }
  // Keep the animated picture intact if it is already close to the engine's SVG limit.
  const { width, height } = picture
  return { source, layer: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${art}</svg>` }
}

function hideCoveredLabels(picture: CardPaint, frame: TicketCardFrame) {
  const target = picture.cardTarget
  if (!target) return picture.source
  const radius = Math.min(ticketLane.radiusPx, frame.w / 2, frame.h / 2)
  const nearX = frame.x + radius, farX = rightOf(frame) - radius
  const nearY = frame.y + radius, farY = bottomOf(frame) - radius
  // Compare the box to the core of the rounded frame. The pointer already
  // stops above neighbouring car labels.
  const covers = (box: Box) => {
    const nearDx = Math.max(nearX - rightOf(box), box.x - farX, 0)
    const nearDy = Math.max(nearY - bottomOf(box), box.y - farY, 0)
    return Math.hypot(nearDx, nearDy) < radius + halfStroke
  }
  const hidden = new Set<string>()
  for (const lane of target.labelLanes) {
    if (!target.folded) {
      const { nameX: x, nameY, nameSize: size } = ticketLane
      if (covers({ x, y: lane.top - target.shift + nameY - size,
        w: textWidth(lane.name, 'words', 600, size), h: size + C.titleEnd })) hidden.add('lane:' + lane.index)
    }
    for (const [index, chip] of lane.chips.entries()) {
      if (chip.tiny) continue
      const w = textWidth(chip.text, 'words', 400, raceCar.chipSize)
      if (covers({ x: chip.x - w, y: chip.y - target.shift - raceCar.chipSize,
        w, h: raceCar.chipSize + C.titleEnd })) hidden.add(`chip:${lane.index}:${index}`)
    }
    for (const car of lane.cars) {
      const next = car.next && { x: car.next.x, y: car.next.y - target.shift - raceCar.chipSize,
        w: textWidth(car.next.text, 'words', 400, raceCar.chipSize), h: raceCar.chipSize + C.titleEnd }
      const boxes = { number: numberBox(car, target.shift), lead: leadBox(car, target.shift), title: titleBox(car, target.shift), next }
      for (const [part, box] of Object.entries(boxes)) {
        if (box && covers(box)) hidden.add(escapeNeon(car.id) + ':' + part)
      }
    }
  }
  if (!hidden.size) return picture.source
  // Remove the marked SVG leaves, including the backing underneath a number tag.
  return picture.source.replace(/<(?:rect|use|text) data-card-label="([^"]+)"[^>]*(?:\/>|>[^<]*<\/text>)/g,
    (node, label: string) => hidden.has(label) ? '' : node)
}
