import type { Yard } from '../types/yard.ts'
import { colors, fonts, neonInk } from './draw/looks.ts'
import { escapeNeon } from './draw/neon.ts'
import { moveBegin } from './draw/moves.ts'
import { fitLabel, textAdvance } from './layout/text-width.ts'
import { logSentence, routineEntry, type LogEntry } from './sharedlog.ts'
import { captionLimits as limits, captionWords, clockTime, logWords, moveTimes, noDrift, paneRowPx } from './words.ts'

/** P14: a Tickets board ends on a whole row, so the caption strip starts on one and the Log pill, placed in rows, sits on it. */
export const seatFoot = (board: number) => Math.ceil(board/paneRowPx)*paneRowPx+limits.height

export type CaptionLine = {
  key: string; text: string; ink: string; count: number; time?: string; dimAt?: number
}
export const emptyCaption: CaptionLine = {key:'', text:captionWords.empty, ink:colors.muted, count:0}
const hiddenCaption: CaptionLine = {...emptyCaption, text:''}
export type CaptionState = {repo:string; readAt:number; seen:ReadonlySet<string>; line:CaptionLine}

function eventInk(entry: LogEntry, yard: Yard) {
  // Older log files carry the same stable git/yard IDs, without separate location fields.
  const [kind, name, part] = entry.id.split(':')
  const branch = entry.branch ?? (kind === 'yard' ? part
    : kind === 'branch' ? name?.replace(/^refs\/(?:heads\/|remotes\/[^/]+\/)/u, '')
    : kind === 'git' || kind === 'merge' || kind === 'delete' ? name : undefined)
  const actor = entry.session ? [...yard.actors, ...yard.roster?.actors ?? []].find(a => a.session === entry.session || a.id === entry.session) : undefined
  const tickets = yard.tickets?.list ?? []
  const ticket = tickets.find(t => t.id === entry.ticket) ?? (branch ? tickets.find(t => t.branch === branch) : undefined)
  const work = branch ? yard.work.find(w => w.branches.some(b => b.name === branch)) : undefined
  const queued = branch ? yard.unreleased?.find(q => q.branch === branch) : undefined
  const lane = ticket?.lane ?? entry.lane ?? work?.lane ?? queued?.lane
    ?? ((kind === 'release' || kind === 'live') ? name : undefined)
    ?? tickets.find(t => t.id === actor?.ticket)?.lane
  const index = yard.lanes.findIndex(l => l.id === lane)
  return index < 0 ? neonInk.cool : neonInk.lanes[index % neonInk.lanes.length]
}

/** Log reads are merged oldest first. A first read shows history as one still. */
export function readCaption(previous: CaptionState | undefined, entries: readonly LogEntry[], yard: Yard, now: number): CaptionState {
  const repo = yard.repo.name
  if (yard.readNotice !== undefined) return {repo, readAt:now, seen:new Set(), line:hiddenCaption}
  const helpers = (yard.roster?.actors ?? yard.actors).filter(actor => actor.id.startsWith('codex:') && actor.status === 'working')
  if (helpers.length) entries = [...entries, ...helpers.map(actor => routineEntry('helper', actor.id,
    actor.startedAt ?? actor.seenAt, noDrift.helperStarted(actor.name), undefined, actor.ticket))].sort((a, b) => a.at - b.at)
  const old = previous?.repo === repo && previous.readAt <= now && previous.line !== hiddenCaption ? previous : undefined
  const newest = entries.at(-1)
  if (old && old.line.key === (newest?.id ?? '') && old.seen.size === entries.length && entries.every(e => old.seen.has(e.id))) return old
  const seen = new Set(entries.map(e => e.id))
  let line = emptyCaption
  if (newest && old?.line.key === newest.id) line = old.line
  else if (newest) {
    // Older rows appearing late cannot turn a single new event into a burst.
    const since = old?.line.dimAt === undefined ? -Infinity : old.line.dimAt - limits.dimMs
    const fresh = old ? entries.filter(e => e.at >= since && !old.seen.has(e.id)) : []
    const count = Math.max(1, fresh.reduce((sum, e) => sum + (e.changes ?? 1), 0))
    const what = logSentence(newest)
    const sentence = newest.by && !what.includes(newest.by) ? captionWords.credited(newest.by, what) : what
    line = {key:newest.id, text:count > moveTimes.burstLimit ? captionWords.burst(count, sentence) : sentence,
      time:clockTime(newest.at), ink:eventInk(newest, yard), count, dimAt:newest.at + limits.dimMs}
  }
  return {repo, readAt:now, seen, line}
}

export function captionLine(state: CaptionState, now: number): CaptionLine {
  const line = state.line
  return line.dimAt !== undefined && now >= line.dimAt ? {...line, ink:colors.muted} : line
}

/** SVG coordinates are shared with the picture; only the event fades, never the Log button. */
export function drawCaption(line: CaptionLine, x: number, y: number, right: number, fade: boolean | number = false) {
  if (line === hiddenCaption) return ''
  let clock = ''
  if (line.time) {
    const dot = x + textAdvance(line.time, 'git', 400, limits.font - 1) + 11
    clock = `<text x="${x}" y="${y}" fill="${colors.muted}" font-family="${fonts.git}" font-size="${limits.font - 1}">${escapeNeon(line.time)}</text><circle cx="${dot}" cy="${y-4}" r="3" fill="${line.ink}"/>`
    x = dot + 11
  }
  const text = fitLabel(line.text.replace(/\s+/gu, ' ').trim(), right - x, limits.font, 400)
  const begin = typeof fade === 'number' ? ` begin="${moveBegin(fade)}"` : ''
  const appear = fade !== false && line.time && line.ink !== colors.muted && line.count <= moveTimes.burstLimit
    ? `<animate attributeName="opacity" from="0" to="1" dur="${limits.fadeMs/1000}s"${begin} fill="freeze"/>` : ''
  return `<g data-caption="true">${appear}${clock}<text x="${x}" y="${y}" font-family="${fonts.words}" font-size="${limits.font}" fill="${line.ink}">${escapeNeon(text)}</text></g>`
}

export function drawTicketFoot(line: CaptionLine, width: number, height: number, fade: boolean | number = false) {
  const strip = limits.height + limits.grow, top = height - strip
  return `<g data-ticket-foot="true"><rect x="0" y="${top}" width="${width}" height="${strip}" fill="${colors.band}"/><path d="M0 ${top+.5}H${width}" stroke="${colors.line}"/>`
    + glassPill(width - limits.right - limits.pillWidth, height - limits.pillHeight, limits.pillWidth, logWords.tab)
    + drawCaption(line, 14, height - strip / 2 + 4, width - limits.right - limits.pillWidth - limits.gap, fade) + '</g>'
}

/** Dark glass with a thin border. Pass a label when the picture draws the words. */
export const glassPill = (x: number, y: number, w: number, label?: string, stroke: string = neonInk.cool) =>
  `<rect x="${x+.5}" y="${y+.5}" width="${w-1}" height="${limits.pillHeight-1}" rx="6" fill="${colors.canvas}" fill-opacity=".55" stroke="${stroke}" stroke-opacity=".5"/>`
  + (label ? `<text data-pill-label="true" x="${x+w/2}" y="${y+limits.pillHeight/2+4}" text-anchor="middle" font-family="${fonts.words}" font-size="${limits.font}" fill="${colors.text}">${escapeNeon(label)}</text>` : '')
