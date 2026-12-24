import { textAdvance } from './layout/text-width.ts'
import { chatsAtWork } from './layout/crew.ts'
import { advancePoses, askerFrame, askerOf, askerPicture, bandColumn, bandCritter, bandMeasures, bandStatusPicture, buttonRowSpacer, captionFor, cardPicture, ownHelpers, ownSend, stagePicture, startOnCard, seatBand, type BandClock, type BandCritter, type CardMode, type CardPose, type BandHistory, type CardPicture, type Poses } from './draw/band.ts'
import { bandGaugePicture, type CompactState, type gaugeReading } from './draw/band-gauge.ts'
import type { DeployPose } from './draw/deploy-wait.ts'
import type { Decision, ToolFamily, Yard, YardEvent } from '../types/yard.ts'
import { BAND_ROWS, bandOf, bandQueue, goProgress, openWaits, type Band, type BandRow } from './tickets.ts'
import { answerIs, waitStopAt } from './decisions.ts'
import { deployGo, deployId, type DeployLandings } from './deploy.ts'
import { bandArrivalAt, cueDecision, cueWaitKey, type Cue } from './draw/playlist.ts'
import { metrics } from './layout/metrics.ts'
import { askLink, bandCard, bandColumns, bandGauge, crewWords, deployLandedMs, deployTotalMs, deployWait, ellipsis, idleWarning, isBurst, moveTimes, paneRowPx, shortLabel, waitIsRed, ticketBand } from './words.ts'
import { colors, neonInk } from './draw/looks.ts'

export type BandMode = 'card' | 'compact' | 'compact-text' | 'narrow' | 'text'
export function bandMode(columns: number, maxRows: number, compact = false): BandMode {
  if (compact || maxRows < bandCard.fullRows) return columns < bandColumns.noPicture ? 'compact-text' : 'compact'
  if (columns < bandColumns.noPicture) return 'text'
  return columns < bandColumns.narrow ? 'narrow' : 'card'
}

export function compactBandCaption(yard: Yard, card: CardPicture | undefined, caption?: ReturnType<typeof captionFor>) {
  return (!card && goProgress(yard, true)) || caption?.map(run => run.text).join('')
}

const headerPx = bandMeasures.asker.height + bandCard.headAirPx
const contentX = bandCard.borderPx + bandCard.paddingPx
const contentY = bandCard.borderPx + bandCard.topPx
export const bandGaugeRows = Math.ceil(bandGauge.height / paneRowPx)
const statusFootPx = bandGaugeRows * paneRowPx + bandCard.rowFootPx
// Keep the question-row reservation that set the frame heights before T233.
const framePx = bandCard.glassHeight - bandColumn.beforeDropsHeight
export const bandRecallRow = Math.ceil(bandMeasures.asker.height / paneRowPx)

export function bandRowCapacity(columns: number, pixelsPerColumn: number, maxRows: number): number {
  if (columns < Math.round(moveTimes.referenceWidth / pixelsPerColumn)) return BAND_ROWS
  const room = maxRows * paneRowPx - framePx - headerPx
  return Math.max(BAND_ROWS, Math.floor(room / bandMeasures.asker.height))
}

/** The asker a band row shows: a departing row's is the one from the reading before its answer. */
function rowAsker(yard: Yard, row: BandRow, rowCue: Cue | undefined) {
  if (row.setup) return
  return rowCue?.move === 'landing' && rowCue.before
    ? askerOf(rowCue.before,{...row,decision:cueDecision(rowCue.before,rowCue.event)?.id ?? row.decision}) : askerOf(yard,row)
}
/** T237: the height of a row's asker as `bandPictures` draws it (a baton holder's is taller); undefined where the row draws none. */
export function rowAskerPx(yard: Yard, row: BandRow, cue?: Cue): number | undefined {
  const asker = rowAsker(yard, row, cue && travellingRow(yard,cue,row.decision) ? cue : undefined)
  return !asker || asker.kind === 'none' || asker.kind === 'me' ? undefined : askerFrame(asker.held).height
}

/**
 * T237: the band a full card draws, its row limit fitted to the rows it really draws (a departing row included) at their real
 * asker heights. It starts from the usual limit and gives up a row while those rows need more than the pane's rows, down to
 * the usual minimum. The frame reserves room for both the questions and the status row.
 */
export function fittedBand(yard: Yard, limit: number, maxRows: number, progress: 'first' | 'hidden', cue: Cue | undefined, now: number, full: boolean | 'narrow', hasPressFeedback = false) {
  const shownAt = (count: number) => {
    const live = bandOf(yard, count, progress, hasPressFeedback)
    return { limit: count, live, band: cue && full ? bandAt(yard, cue, now, live, count, full === 'narrow') : live }
  }
  const fits = (band: Band) => {
    const { rows } = bandWaitingFit(yard, band, 'card', false)
    return bandFrameRows(rows.length, rows.map(row => rowAskerPx(yard, row, cue))) <= maxRows
  }
  let shown = shownAt(limit)
  while (full === true && shown.limit > BAND_ROWS && !fits(shown.band)) shown = shownAt(shown.limit - 1)
  return shown
}

/** `heights`: each shown row's real asker height, where one is drawn; a row without one counts the usual asker height. */
export function bandFrameRows(rows: number, heights: readonly (number | undefined)[] = []): number {
  const rowsPx = Array.from({ length: rows }, (_, i) => heights[i] ?? bandMeasures.asker.height).reduce((sum, px) => sum + px, 0)
  const reserved = Math.ceil((framePx + headerPx + rowsPx) / paneRowPx) * paneRowPx
  const questionFoot = contentY + headerPx + rowsPx + bandCard.statusClearancePx + statusFootPx
  return Math.max(bandCard.glassHeight, reserved, questionFoot) / paneRowPx
}

/** Clip each colour run in its own font, keeping the board's one-line caption. */
export function fitCaption(runs: { text: string; ink: string; mono?: boolean }[], size: number, width: number = bandCard.captionWidth) {
  let room = width
  return runs.map(run => {
    const measure = (s: string) => textAdvance(s, run.mono ? 'git' : 'words', 400, size)
    const chars = Array.from(run.text.slice(0, bandCard.titleLimit))
    let text = chars.join('')
    if (measure(text) > room) {
      while (chars.length && measure(chars.join('') + '…') > room) chars.pop()
      text = chars.length ? chars.join('').trimEnd() + '…' : ''
    }
    room -= measure(text)
    return { ...run, text }
  })
}

// T537: measured when asked, not at load, so they use the widths of the platform the wiring tells (text-width.ts).
const gaugeWordsWidth = () => Math.ceil(textAdvance(crewWords.context(crewWords.percent(100)), 'words', 400, metrics.panel.doingSize))
const warningWidth = () => Math.ceil(textAdvance(idleWarning, 'words', 400, metrics.panel.doingSize))

export function fitBandGauge({ rows, questionsEnd, contentPx, bodyWidth, stage, stageTop, reading, window, control, cell, native = false, warn = false }: {
  rows: number; questionsEnd: number; contentPx: number; bodyWidth: number
  stage?: CardPicture & { occupiedRight: number }; stageTop: number
  reading: ReturnType<typeof gaugeReading>; window?: number; control: CompactState; cell: number; native?: boolean; warn?: boolean
}) {
  const gaugeY = contentPx - bandGaugeRows * paneRowPx
  if (rows > BAND_ROWS || questionsEnd > gaugeY) return undefined
  const stageRight = stage && gaugeY < stageTop + stage.height && contentPx > stageTop ? stage.occupiedRight : 0
  const fit = (wordsWidth: number, warningPx = 0) => {
    const picture = bandGaugePicture(reading, window, control, wordsWidth, cell, native, warningPx)
    const columns = Math.ceil(picture.width / cell)
    return columns * cell <= bodyWidth - stageRight ? { picture, columns } : undefined
  }
  return (warn ? fit(gaugeWordsWidth(), warningWidth()) : undefined) ?? fit(gaugeWordsWidth()) ?? fit(0)
}

export function bandStatusRow(caption: ReturnType<typeof captionFor>, width: number, glassHeight: number, gaugeWidth = 0) {
  const clipWidth = Math.min(bandCard.statusMaxWidthPx, width - (gaugeWidth ? gaugeWidth + bandCard.statusGapPx : 0))
  if (clipWidth <= 0) return undefined
  return {
    x: contentX,
    y: glassHeight - statusFootPx,
    picture: bandStatusPicture(fitCaption(caption, metrics.panel.doingSize, clipWidth), clipWidth, caption),
  }
}

// Band D: how much room the band's words have and how they are cut. Plain TypeScript. It lives here, not in src/draw/, because the drawing may import
// only layout/metrics.ts and the measure needs the layout's own `textAdvance`.

/**
 * What the engine will not do: shorten a question inside a shrinking box. So the mod cuts the words itself, from the room it has, and what stands
 * at the right of a row (buttons, Undo, "+k more waiting") is never cut.
 * Round 3: a flat width a letter was wrong for wide words (64 characters took 434 px, 70 took 476, 76 took 535: 6.8, 6.8, 7.0 px
 * a letter, and row C's "No" was cut). The words are now measured by their letters with the mod's own `textAdvance` (src/layout/text-width.ts),
 * at the size where an English question comes to 6.8 px a character (`size`, from the sample sentences the question rows are made of), then 3 % is
 * added (`slack`: the wide words of row C came to 7.0) and 12 px are kept spare. A button is its label and a pill (Yes 45 px, No 40 px measured). Losing a
 * few letters does not matter; a cut button does.
 */
export const bandText = { size: 15.75, weight: 400, slack: 0.03, buttonPad: 23, spare: 12, /** T565: the characters of a question that get their room before any answer. */ minQuestion: 24 } as const
export const textPx = (text: string): number => textAdvance(text, 'words', bandText.weight, bandText.size) * (1 + bandText.slack)
export const buttonPx = (label: string): number => textPx(label) + bandText.buttonPad

/** The words, cut at a word to end in "…" when they need more than `room` px. A word that would leave half the room empty is cut by its letters unless `atWord`, never by its last one alone (T566). */
export function fitWords(text: string, room: number, atWord = false): string {
  if (textPx(text) <= room) return text
  const cutAt = (end: number) => `${text.slice(0, end).replace(/[\s·,;:]+$/, '')}${ellipsis}`
  const fits = (end: number) => textPx(cutAt(end)) <= room
  const word = [...text.matchAll(/\s+/g)].map(space => space.index).filter(end => end > 0).findLast(fits)
  if (word !== undefined && (atWord || textPx(cutAt(word)) >= room / 2)) return cutAt(word)
  for (let end = text.length - 2; end > 0; end -= 1) if (fits(end)) return cutAt(end)
  return ellipsis
}

export type FittedButtons = { buttons: { label: string; choice: string }[]; more: number; moreText: string | undefined }

/**
 * T43: the answers of one row, made to fit `room` px (each button costs its width and one gap). The desktop never shrinks or wraps a Button, so the mod does:
 * 1. full labels, if they fit;
 * 2. each label cut to its lead token (`shortLabel`); two that come out the same ("A, with D's ends", "A · Boxcar") both keep their full label, so they stay apart;
 * 3. still too wide: the primary (first) and as many more as fit, then "+N" (bandRowFit words it longer where it can). The press always sends `choice`, the full original.
 * `room` is what the row has for buttons alone. With `keepLong` an answer after the first leaves room for the long count, for the question's words.
 */
export function fitButtons(options: readonly string[], room: number, gap: number, keepLong = false): FittedButtons {
  const cost = (labels: readonly string[]) => labels.reduce((sum, one) => sum + buttonPx(one) + gap, 0)
  const all = (labels: readonly string[]): FittedButtons => ({ buttons: labels.map((label, i) => ({ label, choice: options[i]! })), more: 0, moreText: undefined })
  if (cost(options) <= room) return all(options)
  const shorts = options.map(shortLabel)
  const count = (one: string) => shorts.filter(other => other.toLowerCase() === one.toLowerCase()).length
  const labels = shorts.map((one, i) => (count(one) > 1 ? options[i]! : one))
  if (cost(labels) <= room) return all(labels)
  // Fewest dropped first.
  for (let keep = labels.length - 1; keep >= 0; keep -= 1) {
    const kept = labels.slice(0, keep), more = labels.length - keep
    const moreText = ticketBand.moreAnswers(more)
    if (cost(kept) + textPx(keepLong && keep > 1 ? ticketBand.moreInChat(more) : moreText) + gap <= room || keep === 0) return { buttons: kept.map((label, i) => ({ label, choice: options[i]! })), more, moreText }
  }
  return all(labels)
}

/** The px a row's words may take: the band's width less the picture and its gap, what stands at the right (each with its gap), and the spare. */
export function wordsRoom(widthPx: number, gapPx: number, hasPicture: boolean, right: readonly number[], hasAsker = false): number {
  return widthPx - (hasPicture ? bandMeasures.boxWidth + gapPx : 0) - (hasAsker ? bandMeasures.asker.width + gapPx : 0) - right.reduce((sum, one) => sum + one + gapPx, 0) - bandText.spare
}

type BandChat = { session: string | undefined; location: string }

function bandChat(yard: Yard, decision: Decision): BandChat {
  const session = decision.session ?? yard.actors.find(a => a.id === decision.askedBy)?.session
    ?? yard.roster?.actors.find(a => a.id === decision.askedBy)?.session
  return { session, location: ticketBand.startIsIn(decision.askedByName) }
}

const isWaitingRow = (row: BandRow) => row.inChat === true || row.options.length > 0

export function bandRowFit(row: BandRow, room: number, gap: number, narrow: boolean, holding?: string,
  context?: { yard: Yard; full: boolean }) {
  const waiting = isWaitingRow(row)
  const decision = waiting ? context?.yard.decisions.find(d => d.id === row.decision) : undefined
  const chat = context && decision ? bandChat(context.yard, decision) : undefined
  const startCard = decision?.asks === 'start'
  const opensOnly = row.inChat || decision?.openOnly
    || (startCard && row.options.length === 1 && row.options[0] === ticketBand.startOpen)
  const open = { buttons: [{ label: ticketBand.startOpen, choice: undefined }], more: 0, moreText: undefined }
  const empty: FittedButtons = { buttons: [], more: 0, moreText: undefined }
  // T566: an old row has "Clear" at every width, whatever else gives way: a question that cannot be cleared here is the fault it is there for.
  const clear = row.old === true && waiting && holding === undefined
  // Where no answer fits: "Open it", or beside "Clear" their count.
  const lone = !clear ? open : opensOnly ? empty : { ...empty, more: row.options.length, moreText: ticketBand.moreAnswers(row.options.length) }
  const openCost = buttonPx(ticketBand.startOpen) + gap
  const title = row.shorter?.at(-1) ?? row.question
  // T565: the question's own room is its first 24 characters after the ticket's number, then with the number inside the 24, then a word less at a time.
  const start = row.shorter ? Math.max(0, title.indexOf(row.title)) : 0
  const wordEnds = [...title.matchAll(/\s+/g)].map(space => space.index).filter(end => end > start && end < bandText.minQuestion).reverse()
  const kept = [...[start + bandText.minQuestion, bandText.minQuestion].map(end => title.slice(0, end)), ...wordEnds.map(end => title.slice(0, end) + ellipsis)].map(textPx)
  const fitAt = (available: number, none: typeof open | typeof empty = lone, wanted = 1) => {
    if (!waiting || holding !== undefined) return empty
    if (opensOnly) return none
    // That room comes first. The question gives way below it only where not one answer and the count of the rest fit beside it: none folds unsaid.
    // At the last a lone answer has the room "Open it" would take; beside "Clear" the count takes less, and a word of the question stays.
    // In the narrow band the answers have a line of their own.
    for (const px of narrow ? [available] : [...kept.map(px => available - px), ...(none === open ? [Math.min(available, openCost)] : [])]) {
      const beside = fitButtons(row.options, px, gap, !narrow && !clear)
      if (beside.buttons.length >= wanted) return beside
    }
    return none
  }
  // The narrow band's line of buttons has no words to spare for: it runs to the borders of the band and its picture, and no gap follows its last button.
  const space = room - (narrow ? 4 * bandCard.borderPx - gap : bandText.spare) - (clear ? buttonPx(ticketBand.clearIt) + gap : 0)
  let fit = fitAt(space)
  const costOf = (one: typeof fit) => one.buttons.reduce((n,b) => n + buttonPx(b.label) + gap, 0) + (one.moreText ? textPx(one.moreText) + gap : 0)
  // T462: the mock-up link's room comes out of the question's words, never out of the answers: the words give way until as many answers stand beside it, or more.
  let link: string | undefined
  let linkCost = 0
  if (row.link !== undefined && !narrow) {
    const cost = textPx(askLink(row.asks, 'band')) + gap
    const withMockup = fitAt(space - cost, empty, Math.max(1, fit.buttons.length))
    if (withMockup.buttons[0]?.choice !== undefined && withMockup.buttons.length >= fit.buttons.length) {
      fit = withMockup
      link = row.link
      linkCost = cost
    }
  }
  // The count says where the rest are only while the question still shows whole.
  if (fit.moreText !== undefined) {
    const long = { ...fit, moreText: ticketBand.moreInChat(fit.more) }, left = space - linkCost - costOf(long)
    if (narrow ? left >= 0 && textPx(title) <= room - bandText.spare : textPx(title) <= left) fit = long
  }
  let chatLink: BandChat | undefined
  const undoCost = buttonPx(ticketBand.undo) + gap
  if (context?.full && row.old !== true && chat?.session !== undefined && (holding !== undefined || (!opensOnly && !startCard))) {
    const withLink = fitAt(space - linkCost - openCost, empty)
    // T565: nor does it take a question's own room, or cut one that is whole without it.
    const wordsPx = space - linkCost - costOf(fit)
    const cuts = textPx(title) > wordsPx - openCost && (textPx(title) <= wordsPx || kept[0]! > wordsPx - openCost)
    if (holding === undefined ? withLink.buttons[0]?.choice !== undefined && withLink.buttons.length === fit.buttons.length && !cuts : openCost + undoCost <= space) {
      fit = { ...withLink, moreText: fit.moreText }
      chatLink = chat
    }
  }
  const cost = holding !== undefined ? undoCost : costOf(fit)
  const wordsPx = (narrow ? room - bandText.spare : space - cost) - linkCost - (chatLink ? openCost : 0)
  const forms = holding !== undefined ? [holding] : [row.question, ...(row.shorter ?? [])]
  return { ...fit, chat, chatLink, link, clear, line: forms.find(one => textPx(one) <= wordsPx) ?? fitWords(forms.at(-1)!, wordsPx, !narrow && wordsPx < kept[1]!) }
}

/** Keep the ordinary row. Give the guide's title priority over its optional chat link and trailing attribution. */
export function guidedRowFit(row: BandRow, room: number, gap: number, narrow: boolean, yard: Yard, full: boolean) {
  let fit = bandRowFit(row, room, gap, narrow, undefined, { yard, full })
  if (!fit.line.startsWith(row.title)) {
    const context = { yard, full: false }
    fit = bandRowFit(row, room, gap, narrow, undefined, context)
    if (!fit.line.startsWith(row.title)) return bandRowFit({ ...row, question: row.title }, room, gap, narrow, undefined, context)
  }
  return fit.line.length - row.title.length < 8 ? { ...fit, line: row.title } : fit
}

export function compactWaitTone(yard: Yard): 'error' | 'warning' | 'text' {
  const waits = bandQueue(yard) // T228: the lamp counts exactly the waits the band lists, so an archived ticket's ask no longer keeps it lit
  const actors = new Map([...(yard.roster?.actors ?? []), ...yard.actors].map(a => [a.session ?? a.id, a]))
  const current = [...actors.values()]
  const stopped = waits.some(d => current.some(a => waitIsRed(yard.at,waitStopAt(d,a))))
  return stopped ? 'error' : waits.length ? 'warning' : 'text'
}

/** The board-comparison HTML uses the board's own fixed dark palette. */
export function compactWaitInk(yard: Yard) {
  const tone = compactWaitTone(yard)
  return tone === 'error' ? neonInk.stop : tone === 'warning' ? neonInk.wait : colors.siding
}

type BandDecoration = { tone: ReturnType<typeof compactWaitTone>; pose: BandCritter | undefined }
type BandReading = { shown: BandDecoration; pending?: { until: number } }

/** The band without its clock text: an old row carries the wait's ticking age ("2 d"), which is no change of reading. */
function readingOf(band: Band): Band {
  const still = (row: BandRow): BandRow => ({...row, question: '', shorter: undefined, old: undefined})
  if (band.kind === 'off') return band
  return band.kind === 'busy' ? {...band, rows: band.rows.map(still)} : band
}

/** Gather only the lamp and Clawd. Once a hold starts, it has one deadline. */
export function gatherBand(previous: BandReading | undefined, yard: Yard, band: Band, now: number): BandReading {
  const shown = { tone: compactWaitTone(yard), pose: bandCritter(yard,band) }
  if (!previous || previous.pending && now >= previous.pending.until) return { shown }
  if (shown.tone === previous.shown.tone && shown.pose?.state === previous.shown.pose?.state) return { ...previous, shown }
  return { shown: previous.shown, pending: previous.pending ?? { until: now + bandCard.gatherMs } }
}

export type BandPoses = Poses & { reading: string }

/** Tool holds belong to the current rows. The gather can only hold the decorative pose. */
export function poseForBand(yard: Yard, band: Exclude<Band, { kind: 'off' }>, now: number, motion: boolean,
  reading: BandReading, previous?: BandPoses, noted = false) {
  const key = JSON.stringify([reading.shown.pose?.state, readingOf(band)])
  const continuing = previous?.reading === key
  const live = bandCritter(yard, band, noted)!
  const want = motion && reading.pending && reading.shown.pose && reading.shown.pose.state !== live.state
    && !(noted && reading.shown.pose.state === 'asleep') ? reading.shown.pose : live
  const held = motion && continuing && previous.shown.state === want.state ? previous : undefined
  const poses: BandPoses = { ...advancePoses(held, want, now, noted)!, reading: key }
  return { poses, continuing }
}

export function visibleBandRows(band: Band, narrow = false): BandRow[] {
  if (band.kind !== 'busy') return []
  if (!narrow) return band.rows
  const own = band.rows.find(row => row.decision === band.ownAsk)
  return own ? [own] : band.rows.slice(0, 1)
}

/** A departing row can still be drawn, but only live questions count towards the queue. */
export function bandWaitingFit(yard: Yard, band: Band, mode: BandMode, narrow: boolean) {
  const pictureRows = visibleBandRows(band, narrow)
  const rows = mode === 'compact' || mode === 'compact-text' ? [] : pictureRows
  if (band.kind !== 'busy') return { rows, pictureRows, more: undefined }
  const shown = new Set(rows.filter(isWaitingRow).map(row => row.decision))
  const count = band.waiting - shown.size
  const first = count > 0 ? bandQueue(yard).find(decision => !shown.has(decision.id)) : undefined
  const more = first && { label: shown.size ? ticketBand.more(count) : bandCard.waits(count), count, decision: first.id, chat: bandChat(yard, first) }
  return { rows, pictureRows, more }
}

function travellingRow(yard:Yard,cue:Cue,id:string) {
  const decision=cueDecision(cue.move==='landing' ? cue.before : cue.yard,cue.event)
  const row=yard.decisions.find(d=>d.id===id)
  return decision ? cueWaitKey(decision)===(row ? cueWaitKey(row) : id) : id===cue.event.decision
}

const takeoffEnd = (cue: Cue) => cue.paneAt - moveTimes.gap

function departingBandRow(yard: Yard, cue: Cue, limit: number, narrow: boolean) {
  const before = cue.before
  if (!before || openWaits(yard.decisions).some(d => travellingRow(yard, cue, d.id))) return
  const oldRows = visibleBandRows(bandOf(before, limit), narrow)
  const i = oldRows.findIndex(row => travellingRow(before, cue, row.decision))
  const row = oldRows[i]
  if (row && (yard.tickets?.isOn || row.ticket === undefined)) return { row, i }
}

export function bandCueFor(yard: Yard, mode: BandMode, motion: boolean, cue: Cue | undefined) {
  const full = mode === 'narrow' ? 'narrow' : mode === 'card'
  const skipTakeoff = full === 'narrow' && cue?.move === 'landing' && openWaits(yard.decisions).length > 0
  return { cue: motion && !skipTakeoff ? cue : undefined, full }
}

/** A departing row can use a spare card slot or hold the one narrow slot until the asker has left. */
export function bandAt(yard:Yard,cue:Cue|undefined,now:number,band=bandOf(yard),limit=BAND_ROWS,narrow=false):Band {
  if (!cue || band.kind==='off' || !cue.event.decision) return band
  if (cue.move==='landing' && cue.before && now<takeoffEnd(cue)) {
    const rows = band.kind==='busy' ? [...band.rows] : []
    if (narrow ? band.kind === 'busy' : rows.length >= limit) return band
    const departing = departingBandRow(yard, cue, limit, narrow)
    if (!departing) return band
    const { row, i } = departing
    const departed=cue.before.decisions.find(d=>d.id===row.decision)
    rows.splice(i,0,{...row,decision:departed ? cueWaitKey(departed) : row.decision,options:[],inChat:undefined})
    return band.kind==='busy' ? {...band,rows}
      : {kind:'busy',head:band.line,rows,waiting:0}
  }
  return band
}

/** Confirmed deliveries take the card before waiting crates. A started landing keeps its clock. */
function deployForBand(yard: Yard, band: Exclude<Band, { kind: 'off' }>, mode: CardMode, clock: BandClock,
  landings?: DeployLandings) {
  const now = clock.now
  const asking = band.kind === 'busy' && band.waiting > 0
  const visible = (ticket: string | undefined) => !ticket || !yard.tickets?.archivedIds?.includes(ticket)
  const picture = (beat: DeployPose['beat'], id: string, lane: string | undefined, at: number, nextAt?: number) =>
    ({ pose: { beat, lane, elapsed: now - at }, id, nextAt })
  const landed = (id: string, lane: string | undefined, at: number) =>
    picture('landed', id, lane, at, !clock.motion && now < at + deployLandedMs ? at + deployLandedMs : at + deployTotalMs)
  const pending: { id: string; goAt: number }[] = []
  for (const [id, landing] of landings ?? []) {
    if (!landing || landing.event.at > now) continue
    const { startedAt } = landing
    if (startedAt !== undefined) {
      if (now < startedAt + deployTotalMs) return landed(id, landing.lane, startedAt)
      landings?.set(id, null)
    } else if (!visible(landing.ticket) || now > landing.event.at + deployWait.landingWindowMs) {
      landings?.set(id, null)
    } else {
      pending.push({ id, goAt: landing.goAt })
    }
  }
  if (!yard.tickets?.isOn) return undefined
  const oldest = (a: { id: string; goAt: number }, b: { id: string; goAt: number }) =>
    a.goAt - b.goAt || a.id.localeCompare(b.id)
  const ready = pending.sort(oldest)[0]
  const landing = ready && landings?.get(ready.id)
  if (landing) {
    if (asking) return { pose: 'asking' as const }
    // The first eligible card draw is phase zero, including a return within the window.
    landing.startedAt = now
    return landed(ready.id, landing.lane, now)
  }

  if (mode === 'compact') return undefined
  const candidates = yard.decisions.filter(deployGo).filter(one => one.answer.at <= now && visible(one.ticket)).flatMap(one => {
    const id = deployId(cueWaitKey(one), one.answer.at)
    return landings?.has(id) ? [] : [{ id, goAt: one.answer.at, one }]
  })
  const waiting = candidates.sort(oldest)[0]
  if (!waiting) return undefined
  if (asking) return { pose: 'asking' as const }
  const { id, goAt, one } = waiting
  const lane = yard.tickets?.list.find(ticket => ticket.id === one.ticket)?.lane ?? one.on.lane
  const liftMs = deployWait.raiseMs + deployWait.riseMs
  const elapsed = now - goAt
  if (one.delivery !== 'delivered') return picture('held', id, lane, goAt)
  if (elapsed < liftMs) return picture('lift', id, lane, goAt, goAt + liftMs)
  return elapsed < deployWait.calmAfterMs
    ? picture('wait', id, lane, goAt, goAt + deployWait.calmAfterMs) : picture('calm', id, lane, goAt)
}

export function bandPictures(yard: Yard, band: Exclude<Band,{ kind: 'off' }>, c: BandCritter, mode: CardMode,
  clock: BandClock, width: number, held: ReadonlyMap<string,number> = new Map(), returnTile?: { tool: ToolFamily; at: number }, previous?: BandHistory,
  landings?: DeployLandings) {
  clock = { ...clock, decisions:yard.decisions }
  const deploy = deployForBand(yard,band,mode,clock,landings)
  if (deploy?.pose === 'asking') c = {...c,state:'asking'}
  else if (deploy && c.state === 'asking') c = bandCritter(yard,band) ?? c
  const start=clock.pending ?? startOnCard(yard,clock.now)
  const label=c.state !== 'asking' ? start?.name : undefined
  const poseForCard: BandCritter = label ? {...c,state:'working',tool:'agents',label} : c
  const runs=captionFor(poseForCard, mode === 'card')
  const caption = mode === 'compact' ? fitCaption(runs,13,width - bandCard.framePx.compact[0] - buttonPx(bandCard.details) - 85)
    : mode === 'card' ? runs : fitCaption(runs,metrics.panel.doingSize)
  const mountedAt = clock.first ? clock.now : previous?.mountedAt
  const recent = (at: number) => at > (mountedAt ?? -Infinity) && at <= clock.now && clock.now - at < bandCard.swapMs
  const deployPress = (e: YardEvent) => {
    const question = cueDecision(clock.cue?.before,e) ?? cueDecision(yard,e)
    return e.kind === 'press' && e.choice !== undefined && answerIs(e.choice) === 'go' && (question?.asks === 'merge' || question?.asks === 'release')
  }
  const recentPress = yard.events?.findLast(e => e.kind === 'press' && recent(e.at) && !deployPress(e))
  const own = yard.actors.find(a => a.kind === 'this-chat')?.session
  const dispatch = own === undefined ? undefined : yard.events?.findLast(e => e.kind === 'newcomer' && e.parent === own && recent(e.at))
  const happy=clock.cue?.move==='landing' && clock.now>=clock.cue.settle && !deployPress(clock.cue.event)
  const firstHold=[...held.values()].some(at=>clock.now-at<bandCard.swapMs)
  const pose: CardPose | undefined = deploy?.pose ?? (!clock.motion || clock.first ? undefined : firstHold || recentPress ? 'nod'
    : happy || (dispatch && clock.cue?.event.id !== dispatch.id) || label ? 'off' : undefined)
  const helpers = ownHelpers(yard,clock.now)
  // Some engine lists omit a finished agent immediately. Give its previously
  // occupied slot the same report and happy second as an explicit done row.
  const lastCard = mode === 'card' && previous?.mode === 'card' && clock.now - previous.at <= moveTimes.drawnAgo ? previous : undefined
  if (lastCard) {
    const present = new Set(yard.actors.filter(a => a.kind === 'agent').map(a => a.id))
    for (const a of lastCard.actors) {
      if (a.kind !== 'agent' || a.codexPose !== undefined || present.has(a.id) || helpers.some(b => b.id === a.id)) continue
      const ended = a.status === 'done' ? a.statusSince ?? a.seenAt : clock.now
      if (clock.now - ended < bandCard.finishMs) helpers.push({...a,status:'done',statusSince:ended,doing:undefined})
    }
  }
  // B12: the crew is this chat's helpers and the chats it started. B10: in the calm band, with motion on and no question on its way, they play on the stage.
  // T460: a started chat this card drew keeps its seat a moment after its turn ends, counted from the draw that first heard it idle.
  const heardIdle = new Map((yard.roster?.actors ?? yard.actors).flatMap(a => a.kind === 'chat' && a.status === 'idle' &&
    lastCard?.actors.some(b => b.id === a.id) ? [[a.id, lastCard.heardIdle?.get(a.id) ?? clock.now] as const] : []))
  const crew = mode === 'card' ? [...helpers,...chatsAtWork(yard,clock.now,heardIdle)] : helpers
  const calm = mode === 'card' && band.kind === 'calm'
  const lineupWidth = Math.max(1,Math.floor(width-bandCard.columnPx-bandCard.columnGap))
  const count = clock.eventCount
  const events = count !== undefined && previous?.eventCount !== undefined ? count - previous.eventCount : 0
  const mounted = clock.first || previous?.mode !== mode ? undefined : previous
  // Questions get the band immediately. After one clears, give the crew a beat at home before sending it out.
  const free = calm && clock.motion && !clock.stay
  const crewLeavesAt = free && mounted
    ? mounted.kind !== 'calm' || mounted.crewHeld ? clock.now + bandCard.crewHoldMs : mounted.crewLeavesAt
    : undefined
  const mayPlay = free && (crewLeavesAt === undefined || crewLeavesAt <= clock.now)
  const send = yard.party ? undefined : ownSend(clock, own)
  const burst = isBurst(events)
  const history = seatBand(clock.first ? undefined : previous, crew, mayPlay ? lineupWidth : undefined, mode,
    band.kind, poseForCard, clock.now, clock.motion && !burst, burst, send?.event.session)
  history.crewLeavesAt = crewLeavesAt
  history.heardIdle = heardIdle
  history.crewHeld = clock.stay
  history.mountedAt = mountedAt
  const event = clock.cue?.event
  history.eventCount = count
  history.event = event?.id ?? previous?.event
  history.deploy = deploy?.id
  if (previous && (events > 0 || event && event.id !== previous.event)) {
    if (history.handover?.at !== clock.now && !history.queuedHandovers?.length && !history.handoverFromQueue) history.handover = undefined
    if (history.report?.at !== clock.now) history.report = undefined
    // Deferred returns still need the departure hops to know when their origins clear.
    if (history.moved?.at !== clock.now && history.returnsAt === undefined) history.moved = undefined
  }
  // M1: a step that began with a cue stays in the pictures, frozen at its end, until the cue ends, so their sources hold through the cue.
  if (!history.moved && previous?.moved && clock.cue && !clock.first && previous.moved.at >= clock.cue.at && clock.now < clock.cue.end) history.moved = previous.moved
  clock = {...clock,history}
  const cue=clock.cue
  const recalling = history.moved !== undefined && clock.now < history.moved.at + bandCard.stepMs
  const stage = mode === 'card' && (calm || recalling)
    ? stagePicture(yard,lineupWidth,clock,calm ? undefined : bandRecallRow * paneRowPx) : undefined
  const card = cardPicture(yard,band,poseForCard,mode,caption,{...clock,bridge: !!stage && clock.bridge !== false},returnTile,pose)
  // B3: the slot holds the asking chat's critter; where there is none to draw (a card waiting in its chat, a git question), the slot is not drawn.
  history.askers = new Map()
  const arrivals = clock.arrivals ?? (cue?.move === 'leap' ? [cue] : [])
  const arrivalWakes: number[] = []
  const askers = new Map((mode === 'compact' ? [] : visibleBandRows(band, mode === 'narrow')).flatMap((row,i) => {
    const rowCue = cue && travellingRow(yard,cue,row.decision) ? cue : undefined
    const asker = rowAsker(yard,row,rowCue)
    if (!asker || asker.kind === 'none' || asker.kind === 'me') return []
    const queued = clock.motion ? arrivals.find(one => clock.now < one.end && travellingRow(yard,one,row.decision)) : undefined
    const arrival = queued && { ...queued, bandRow:i }
    if (arrival) {
      const enters = Math.max(arrival.at,bandArrivalAt(arrival))
      arrivalWakes.push(enters,arrival.end)
      if (clock.now < enters) return [[row.decision, buttonRowSpacer(0,bandMeasures.asker.width)] as const]
    }
    const since = held.get(row.decision)
    const pose = {id:row.askedBy ?? row.decision,grumpy:asker.grumpy,wave:i === 0 && since === undefined,
      crouch:clock.motion && since !== undefined && clock.now - since >= bandCard.swapMs}
    const old = !clock.first && clock.motion ? previous?.askers?.get(row.decision) : undefined
    const transition = old?.pose.id === pose.id && (old.pose.crouch !== pose.crouch || old.pose.grumpy !== pose.grumpy)
      ? {pose,before:old.pose,at:clock.now} : old?.at !== undefined && clock.now - old.at < bandCard.peerChangeMs ? {...old,pose} : {pose}
    history.askers!.set(row.decision,transition)
    const askerCue = rowCue?.move === 'landing' ? rowCue : arrival
    return [[row.decision,askerPicture(asker,row.inChat === true,pose.wave,pose.crouch,
      {...clock,cue:askerCue},pose.id,transition)] as const]
  }))
  // P26: every invalidation redraws every open surface. A running SVG owns
  // its clock; only wake the host when a new source or a row is actually due.
  let nextAt: number | undefined
  const due = (at: number | undefined, after = 0) => {
    if (at !== undefined && at + after > clock.now) nextAt = Math.min(nextAt ?? Infinity,at + after)
  }
  for (const a of crew) if (a.status === 'done') due(a.statusSince ?? a.seenAt,bandCard.finishMs)
  // T460: a chat seated through its hold wakes the card for its done second.
  for (const [id,at] of heardIdle) if (crew.some(b => b.id === id && b.status === 'working')) due(at,bandCard.poseHold.holdMs)
  due(deploy?.nextAt)
  due(start?.at,bandCard.noteMs)
  if (crew.some(a => a.status === 'working')) due(crewLeavesAt)
  if (clock.motion) {
    due(history.handover?.at,bandCard.handoverMs)
    if (history.queuedHandovers?.length && !history.handover) due(clock.now,moveTimes.beat)
    due(history.report?.at,bandCard.dotMs)
    due(history.moved?.at,bandCard.stepMs)
    due(history.returnsAt)
    if (calm) due(history.landing?.until)
    due(history.actorsAt,bandCard.peerChangeMs)
    due(history.changedAt,bandCard.peerChangeMs)
    for (const asker of history.askers.values()) due(asker.at,bandCard.peerChangeMs)
    for (const at of held.values()) due(at,bandCard.swapMs)
    due(recentPress?.at,bandCard.swapMs)
    if (!cue) due(dispatch?.at,bandCard.swapMs)
    if (mode === 'card' && band.kind === 'calm') {
      const trip = returnTile?.at ?? yard.actors.find(a=>a.kind==='this-chat')?.doing?.since
      if (trip !== undefined && trip > (history.mountedAt ?? -Infinity)) due(trip,bandCard.liftMs)
    }
    for (const at of arrivalWakes) due(at)
    if (cue?.move === 'landing') { due(cue.paneAt,-moveTimes.gap); due(cue.settle) }
    due(cue?.end)
  }
  return { card, stage, askers, caption, history, nextAt }
}

/** Reuse ordinary mounted sources when the choreography is unchanged. */
export function keepBandSources(fresh: ReturnType<typeof bandPictures>, old?: ReturnType<typeof bandPictures>) {
  if (!old || old.history.mode !== fresh.history.mode) return fresh
  const phaseFree = (p: CardPicture) => p.source.replace(/ begin="-[\d.]+s"/g,'')
  const a = fresh.history, b = old.history
  const cast = (history: BandHistory) => JSON.stringify(history.actors.map(actor => [actor.id, actor.name, actor.shortName, actor.look, actor.move, actor.moveSince]))
  const sameCast = cast(a) === cast(b)
  const keep = (p: CardPicture, was?: CardPicture) => was && was.alt === p.alt && !p.source.includes('repeatCount="indefinite"') &&
    (a.event === b.event || !p.source.includes('fill="freeze"')) && phaseFree(p) === phaseFree(was) ? was : p
  // P58: a redraw restarts SMIL. Both halves of a bridged feed must seek to this draw's shared clock.
  const bridged = fresh.card.width > bandCard.columnPx && !!fresh.stage
  if (!bridged && sameCast) {
    if (!(a.deploy && fresh.card.source.includes('<animate')) && a.pose.askSince === b.pose.askSince && a.deploy === b.deploy && a.handover?.at === b.handover?.at && a.report?.at === b.report?.at && a.changedAt === b.changedAt && a.actorsAt === b.actorsAt && a.moved?.at === b.moved?.at)
      fresh.card = keep(fresh.card,old.card)
    if (fresh.stage && a.moved?.at === b.moved?.at && a.actorsAt === b.actorsAt) fresh.stage = keep(fresh.stage,old.stage)
  }
  for (const [id, asker] of fresh.askers) if (a.askers?.get(id)?.at === b.askers?.get(id)?.at) fresh.askers.set(id,keep(asker,old.askers.get(id)))
  return fresh
}

