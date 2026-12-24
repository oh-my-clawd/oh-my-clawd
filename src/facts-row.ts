import { buttonPx } from './bandfit.ts'
import { ellipsis, paneRowPx, quoteAnswer, ticketBand, ticketFacts, ticketTab } from './words.ts'

/** T159: where a pressed car's details row sits: on its own lane's title line (the line of car titles at the top of the lane's band), never over the pressed car, its rider or signal, another lane or the stage header. */
export const GLYPH_PX = ticketFacts.glyphPx

/**
 * `top`..`end` is the free strip of the pressed lane in the picture's pixels: the band's top down to just under the pressed car's own title.
 * P94: a Box is whole cells, so the row is the cell whose centred glyphs (GLYPH_PX tall) stray least outside the strip; a cell that lies wholly inside it also takes the fill.
 * `spill` is how far the glyphs reach outside the strip, in px (0 when clear).
 */
export function ownTitleRow(top: number, end: number, cell: number): { row: number; whole: boolean; spill: number } {
  const spillOf = (row: number) => {
    const mid = row * cell + cell / 2
    return Math.max(0, top - (mid - GLYPH_PX / 2)) + Math.max(0, mid + GLYPH_PX / 2 - end)
  }
  const aim = Math.max(0, Math.round((top + end) / 2 / cell - .5))
  let row = aim
  for (const r of [aim - 1, aim + 1]) if (r >= 0 && spillOf(r) < spillOf(row)) row = r
  return { row, whole: row * cell >= top && (row + 1) * cell <= end, spill: spillOf(row) }
}

export type FactsControl = { label: string; choice?: string }
export type PackedFacts = NonNullable<ReturnType<typeof packFactsControls>> & { showFacts: boolean }

const isControlLabel = (label: string): boolean =>
  label === ticketTab.hide || label === ticketBand.undo || label === ticketBand.clearIt || label === ticketTab.answer || label === ticketTab.details

export function labelFactsControls(controls: readonly FactsControl[]): FactsControl[] {
  const used = new Set(controls.map(control => control.label))
  return controls.map(control => {
    if (control.choice === undefined || !isControlLabel(control.label)) return control
    let label = quoteAnswer(control.label)
    while (used.has(label)) label = quoteAnswer(label)
    used.add(label)
    return { ...control, label }
  })
}

/** Reserve whole columns in reading order. An oversized button requires a new pack. */
export function packFactsControls(controls: readonly FactsControl[], width: number, cell: number) {
  let rows = 0, used = 0
  const buttons = []
  for (const control of controls) {
    const columns = Math.ceil(buttonPx(control.label) / cell)
    if (columns > width) return undefined
    if (rows === 0 || used + ticketFacts.columnGap + columns > width) {
      rows += 1
      used = 0
    }
    const column = used === 0 ? 0 : used + ticketFacts.columnGap
    buttons.push({ ...control, row: rows - 1, column, columns })
    used = column + columns
  }
  return { rows, buttons }
}

/** The board's short layouts retain their existing text and button placement. */
export const needsFactsSheet = (pack: ReturnType<typeof packFactsControls>): boolean =>
  pack === undefined || pack.rows + 1 > ticketFacts.maxRows

function shortenAnswers(controls: readonly FactsControl[], labels: string[][], limit: number) {
  const cut = controls.map((control, i) => control.choice === undefined || isControlLabel(control.choice) || labels[i].length <= limit
    ? control : { ...control, label: labels[i].slice(0, limit - 1).join('') + ellipsis })
  const collisions = cut.map((control, i) => control !== controls[i] && cut.some(other =>
    other.choice !== control.choice && other.label === control.label))
  if (!collisions.includes(true)) return cut

  const middle = Math.floor(limit / 2)
  const heads = Array.from({ length: limit - 2 }, (_, i) => i + 1).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
  const elide = (i: number, head: number) => labels[i].slice(0, head).join('') + ellipsis + labels[i].slice(head + 1 - limit).join('')
  // Try the same middle cut on all collisions, so their differing text is easier to compare.
  for (const head of heads) {
    const parts = cut.map((control, i) => collisions[i] ? { ...control, label: elide(i, head) } : control)
    if (parts.every((control, i) => !collisions[i] || parts.every(other => other.choice === control.choice || other.label !== control.label))) return parts
  }
  const used = new Set(cut.filter((_, i) => !collisions[i]).map(control => control.label))
  for (const [i, control] of cut.entries()) {
    if (!collisions[i]) continue
    const label = heads.map(head => elide(i, head)).find(label => !used.has(label))
    if (label === undefined) return undefined
    cut[i] = { ...control, label }
    used.add(label)
  }
  return cut
}

/** Keep the original choice on every shortened button. Hide and Undo keep their labels. */
export function fitPackedFacts(options: readonly FactsControl[], width: number, cell: number, capacity = Infinity,
  minAnswerChars: number = ticketFacts.minAnswerChars): PackedFacts | undefined {
  const controls = labelFactsControls(options)
  let pack = packFactsControls(controls, width, cell)
  if (pack && pack.rows < capacity) return { ...pack, rows: pack.rows + 1, showFacts: true }
  let withoutFacts = pack && pack.rows <= capacity ? pack : undefined

  const labels = controls.map(control => Array.from(control.label))
  const longest = Math.max(...labels.map((label, index) => controls[index].choice === undefined ? 0 : label.length))
  for (let limit = longest - 1; limit >= minAnswerChars; limit -= 1) {
    const shortened = shortenAnswers(controls, labels, limit)
    if (!shortened) continue
    pack = packFactsControls(shortened, width, cell)
    if (pack && pack.rows < capacity) return { ...pack, rows: pack.rows + 1, showFacts: true }
    if (pack && pack.rows === capacity) withoutFacts ??= pack
  }
  return withoutFacts && { ...withoutFacts, showFacts: false }
}

type SheetView = { offset: number; rows: number; carRow?: number; otherCarRows?: ReadonlySet<number>; footRow?: number }
type PlacedFacts = PackedFacts & { top: number; outsideBand?: true }

/** The cover stays in the lane. At a scroll edge the controls can use nearby whole pane rows. */
export function placeFactsSheet(band: { top: number; bottom: number }, room: number,
  controls: readonly FactsControl[], width: number, cell: number, view?: SheetView): PlacedFacts | undefined {
  const viewFirst = view ? Math.ceil(view.offset) : -Infinity
  const viewEnd = view ? Math.floor(Math.min(view.offset + view.rows, view.footRow ?? Infinity)) : Infinity
  const first = Math.max(Math.ceil(band.top / paneRowPx), viewFirst)
  const laneEnd = Math.min(Math.floor(Math.min(band.bottom / paneRowPx, room)), viewEnd)
  const inside = laneEnd > first ? fitPackedFacts(controls, width, cell, laneEnd - first) : undefined
  if (!view || inside?.showFacts) return inside && { ...inside, top: first }
  if (viewEnd <= viewFirst) return undefined

  const car = view.carRow ?? (band.top + band.bottom) / paneRowPx / 2
  const near = (pack: PackedFacts, start: number, end: number): PlacedFacts => {
    const top = Math.max(start, Math.min(end - pack.rows, Math.round(car - (pack.rows - 1) / 2)))
    return { ...pack, top, outsideBand: top < first || top + pack.rows > laneEnd ? true : undefined }
  }
  const distance = (plan: PlacedFacts) => Math.abs(car - (plan.top + (plan.rows - 1) / 2))
  const clear = (minimum: number) => {
    let best: PlacedFacts | undefined, start = viewFirst
    for (let row = viewFirst; row <= viewEnd; row += 1) {
      if (row < viewEnd && !view.otherCarRows?.has(row)) continue
      const pack = row > start ? fitPackedFacts(controls, width, cell, row - start, minimum) : undefined
      if (pack) {
        const plan = near(pack, start, row)
        if (!best || (plan.showFacts === best.showFacts ? distance(plan) < distance(best) : plan.showFacts)) best = plan
      }
      start = row + 1
    }
    return best
  }
  const visible = clear(ticketFacts.minAnswerChars)
  if (visible?.showFacts) return visible
  if (inside) return { ...inside, top: first }
  if (visible) return visible

  // A partial car row can still take presses when only one whole pane row is available.
  // Use shorter labels in that case before letting controls cover another car.
  const shorter = clear(ticketFacts.edgeAnswerChars)
  if (shorter) return shorter
  const overlap = fitPackedFacts(controls, width, cell, viewEnd - viewFirst, ticketFacts.edgeAnswerChars)
  return overlap && near(overlap, viewFirst, viewEnd)
}
