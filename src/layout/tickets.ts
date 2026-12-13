// Tickets to Ride, Slice 2: the Tickets tab. Lanes as rows, the six stages as columns,
// a car per ticket, drawn only from the yard's own parts: today's train plate without
// its nose, its signal head and lamps, its rider, its lane band, tile and Live ring.
// Pure: the Yard in, a Scene (or the list's lines) out.

import type { Actor, Decision, ToolFamily, Yard } from '../../types/yard.ts'
import type { Ticket, TicketStage, TicketWorkers } from '../../types/tickets.ts'
import { TICKET_STAGES } from '../../types/tickets.ts'
import type { Part, Scene } from '../../types/scene.ts'
import { neonState, type NeonState } from './scene.ts'
import { metrics as m } from './metrics.ts'
import { seatFoot } from '../caption.ts'
import { raceSignalBox, raceSignalPose, ticketLanePartId, ticketPartId as partId, ticketSlice } from '../ticket-geometry.ts'
import { critterArt, sceneBuilder } from './scene.ts'
import { fitLabel, graphemes, raceFeet, raceLettering, textAdvance } from './text-width.ts'
import * as w from '../words.ts'
import { chatLabel, riderAskSince, shortName } from '../decisions.ts'
import { decisionForTicket, keptLiveTickets, orchestratorName, ticketAttention } from '../tickets.ts'
import { pairClashes } from '../yard-branches.ts'
import { fitCastName, heldOf, isOrchestrator, type Held } from '../names.ts'
import { ticketLead } from '../ticket-workers.ts'
import { LAST_SEEN_MS } from '../heartbeat.ts'

const { ticketsPerCell } = w.neonLimits
const { raceCar } = w
/** Narrower than this, the tab is the list grouped by stage. */
export const TICKET_GRID_MIN = 640
/** 0.9.7, grid C: from this width two cars stand side by side in a cell (half a cell each, two lines of title); narrower, one car a row as before. */
export const TWO_UP_MIN = 1300
/** A two-line car's height, and the gap between a pair; a car with a signal gives up this much for its head: the 10 px head then has 3 px of air each side, between its car and the next. */
export const CAR_TALL = 32, PAIR_GAP = 6, SIGNAL_GIVES = 10
/** The amber mark on a stuck car (0.9.9): its radius, and how far its centre stands in from the plate's right end. */
export const STUCK_RADIUS = 3.5, STUCK_INSET = 8
/** The small mark beside the id of a ticket whose facts disagree (0.9.11; the muted `detail` tone, like the id). */
const { UNSURE_MARK } = w
export { UNSURE_MARK }
/** Spare height shared among the lanes as headroom: at most this much a lane. */
export const HEADROOM = 16

/** The grid's own spacing; every part's size is the yard's (metrics.ts). */
export const grid = {
  pad: 12, headY: 18, firstY: 28, laneGap: 6, laneTop: 8, laneBottom: 8, minLane: 34,
  gutterMin: 96, gutterMax: 170, cellPad: 6, carGap: 6, riderRoom: 18, signalRoom: 14,
  chipInset: 4, chipHeight: 12, chipPad: 4, idSize: 10.5, ruleOut: 4,
}
/** 0.9.4: when the bar is too short for the grid, the spaces between close up before anything scrolls; every car and lane stays. */
const tighter = [{ ...grid, carGap: 3, laneTop: 5, laneBottom: 5, laneGap: 4, minLane: 28 }, { ...grid, carGap: 1, laneTop: 3, laneBottom: 3, laneGap: 2, minLane: 24 }]

const NO_LANE = ''

function fit(value: string, room: number, size: number, weight: number, mono = false): string {
  const face = mono ? 'git' : 'words'
  if (textAdvance(value, face, weight, size) <= room) return value
  const chars = graphemes(value)
  let low = 0, high = chars.length
  while (low < high) {
    const n = Math.ceil((low+high)/2)
    if (textAdvance(chars.slice(0,n).join('')+w.ellipsis,face,weight,size) <= room) low = n
    else high = n-1
  }
  return low ? chars.slice(0,low).join('')+w.ellipsis : ''
}

/** A title on two lines: whole words on the first, the rest cut with an ellipsis on the second. */
function fitTwo(value: string, room1: number, room2: number, size: number, weight: number): [string, string] {
  const width = (t: string) => textAdvance(t, 'words', weight, size)
  if (width(value) <= room1) return [value, '']
  const words = value.split(/\s+/)
  let at = 0
  while (at < words.length && width(words.slice(0, at + 1).join(' ')) <= room1) at++
  if (at === 0) return [fit(value, room1, size, weight), '']
  return [words.slice(0, at).join(' '), fit(words.slice(at).join(' '), room2, size, weight)]
}

const laneOf = (t: Ticket, known: ReadonlySet<string>): string => t.lane !== undefined && known.has(t.lane) ? t.lane : NO_LANE

/** A ticket without a known lane uses the slot after the named lanes. */
export function ticketLaneIndex(yard: Yard, t: Ticket): number {
  const index = yard.lanes.findIndex(lane => lane.id === t.lane)
  return index < 0 ? yard.lanes.length : index
}

/** Count rows that a full board would actually draw, including the unassigned row. */
export function ticketLaneCount(yard: Yard): number {
  const known = new Set(yard.lanes.map(l => l.id))
  return new Set(yard.tickets?.list.filter(t => t.state !== 'dropped').map(t => laneOf(t,known))).size
}

export function autoFoldTickets(yard: Yard, width: number, laneCount: number): boolean {
  if (!yard.tickets?.isOn || laneCount === 0) return false
  return laneCount > w.ticketFold.laneLimit || (width >= TICKET_GRID_MIN && Array.isArray(neonTicketGrid(yard, width)))
}

/** The board keeps the latest Live ticket in each row. Dropped tickets never take a place. */
function shownTickets(yard: Yard): Ticket[] {
  const all = (yard.tickets?.list ?? []).filter(t => t.state !== 'dropped')
  const kept = keptLiveTickets(all, yard.lanes)
  return all.filter(t => t.stage !== 'live' || kept.has(t))
}

const isLive = (t: Ticket) => t.stage === 'live' && t.state === 'open'

// The former rider lookup is now also the source of the team's mark.
export const riderOf = ticketLead
const roofWorkers = (t: Ticket) => t.state === 'open' && t.stage !== 'live' ? t.workers : undefined
const onRoof = (t: Ticket) => roofWorkers(t)?.rider
// Only live helpers and replay visits take roof cues or affect priority. The steering chat has no visit.
export const hasHelperRider = (workers?: TicketWorkers) =>
  workers?.rider !== undefined && (workers.rider.actor.kind === 'agent' || workers.replay !== undefined)
const riderPriority = (t: Ticket) => Number(hasHelperRider(roofWorkers(t)))
const leadLastSeen = (lead: Actor | undefined, now: number) => lead?.kind === 'chat' &&
  (lead.status === 'failed' || lead.status === 'idle' && now - lead.seenAt > LAST_SEEN_MS)
  ? w.yardLastSeen(Math.max(0, now - lead.seenAt)) : undefined

/** The Clawd with one arm up, outlined (a dashed stroke, no fill) at this size: the same shape as the band's gone asker (`OUTLINE` in src/draw/band.ts), 11 x 8 units with the raised arm above. */

export function ticketWaitFor(yard: Yard, t: Ticket): Decision | undefined {
  return ticketAttention(yard).waitOf(t).wait
}

const waitRank = { red: 0, person: 1, open: 2, none: 3 } as const
const waitColor = (rank: number) => rank === waitRank.red ? 'stop' : rank < waitRank.none ? 'wait' : undefined
function waitPriority({ wait, stopAt }: { wait?: Decision; stopAt?: number }, now: number): number {
  return w.waitIsRed(now, stopAt) ? waitRank.red : stopAt !== undefined ? waitRank.person
    : wait !== undefined ? waitRank.open : waitRank.none
}

/** The state a ticket's car is painted in: 'stop', 'wait', or none (the lane's colour). */
export function ticketCarState(yard: Yard, t: Ticket): 'stop' | 'wait' | undefined {
  return waitColor(waitPriority(ticketAttention(yard).waitOf(t), yard.at))
}

/** A Full count names a lane and stage. A Small count has no parent and spans the whole stage. */
export function foldedTicketsFor(yard: Yard, scene: Pick<Scene, 'parts'>, key: string, workers?: ReadonlyMap<string, TicketWorkers>) {
  const count = scene.parts.find(part => part.id === key)
  if (!count) return []
  const { parent } = count
  const stage = TICKET_STAGES[Number(key.slice(key.lastIndexOf(':') + 1))]
  const lanes = new Set(yard.lanes.map(lane => lane.id))
  const full = new Set(scene.parts.filter(part => part.kind === 'train').map(part => part.id))
  const hidden = (yard.tickets?.list ?? []).filter(ticket => ticket.state !== 'dropped' && ticket.stage === stage &&
    (parent === undefined || ticketLanePartId(ticket.lane !== undefined && lanes.has(ticket.lane) ? ticket.lane : '') === parent) &&
    !full.has('car:' + partId(ticket.id)))
  // Seat counts and fit checks need only the membership. Order the rows when the list is open.
  if (!workers) return hidden
  const { waitOf } = ticketAttention(yard)
  return hidden
    .map(ticket => ({ ticket, waits: !!waitOf(ticket).wait, worker: ticket.state === 'open' && hasHelperRider(workers.get(ticket.id)) }))
    .sort((a, b) => Number(b.waits) - Number(a.waits) || Number(b.worker) - Number(a.worker) ||
      b.ticket.stageSince - a.ticket.stageSince || Number(a.ticket.id.slice(1)) - Number(b.ticket.id.slice(1)))
    .map(row => row.ticket)
}

/** Stable priority within a crowded cell. Each lane and stage gets its own places. */
export function carsShown(yard: Yard): Set<string> {
  const cars = shownTickets(yard)
  const { waitOf } = ticketAttention(yard)
  const priority = new Map(cars.map(t => [t.id, waitPriority(waitOf(t), yard.at)]))
  return fullCarsShown(yard, cars, priority)
}

function fullCarsShown(yard: Yard, cars: Ticket[], priority: ReadonlyMap<string, number>): Set<string> {
  const order = [...cars].sort((a, b) => riderPriority(b) - riderPriority(a)
    || priority.get(a.id)! - priority.get(b.id)!
    || Number(a.state !== 'open') - Number(b.state !== 'open')
    || b.stageSince - a.stageSince
    || Number(a.id.slice(1)) - Number(b.id.slice(1)))
  const known = new Set(yard.lanes.map(l => l.id)), occupied = new Map<string,number>()
  return new Set(order.filter(t => {
    const key = JSON.stringify([laneOf(t, known),t.stage])
    const n = occupied.get(key) ?? 0
    occupied.set(key,n+1)
    return n < ticketsPerCell
  }).map(t => t.id))
}

/** The narrow list, and the fallback when the drawing is over the size cap: one heading per stage, then its tickets. */
export function ticketLines(yard: Yard): string[] {
  if (yard.tickets === undefined || !yard.tickets.isOn) return [w.ticketList.off]
  const all = shownTickets(yard)
  const { waitOf } = ticketAttention(yard)
  const laneName = (id?: string) => yard.lanes.find(l => l.id === id)?.name
  const lines: string[] = all.length === 0 ? [w.ticketEmpty(orchestratorName(yard.tickets))] : []
  for (const stage of [...TICKET_STAGES].reverse()) {
    const here = all.filter(t => t.stage === stage)
    if (here.length === 0) continue
    lines.push(w.ticketTab.listHead(w.ticketTab.stages[stage]!, here.length))
    if (stage === 'live') continue
    for (const t of here) lines.push(w.ticketTab.listRow({
      id: t.id, title: w.shortTicketTitle(t.title), lane: laneName(t.lane), waits: waitOf(t).wait?.title,
      ...(t.state === 'open' ? {} : { state: t.state }),
      ...(t.owner === undefined ? {} : { owner: shortName(chatLabel(t.owner.name, t.owner.session)) }),
    }))
  }
  return lines
}

/** A car's hover and the line under the grid share these facts. */
export function carFacts(t: Ticket, now: number, wait?: Decision, workers: TicketWorkers | null = t.workers ?? null) {
  const owner = t.owner && shortName(chatLabel(t.owner.name, t.owner.session))
  return {
    id: t.id, title: t.title, stage: w.ticketTab.stages[t.stage]!.toLowerCase(), age: w.age(Math.max(0, now - t.stageSince), 'short'),
    owner, lead: workers?.lead?.name ?? owner, rider: workers?.rider?.actor.name, lastSeen: leadLastSeen(workers?.lead, now),
    ...(t.branch === undefined ? {} : { branch: t.branch }),
    ...(wait === undefined ? {} : { waits: wait.title }),
    ...(t.state === 'open' ? {} : { state: t.state }),
    ...(t.isUnsure === true ? { unsure: t.unsureWhy ?? 'the facts disagree' } : {}),
    ...(t.held === undefined ? {} : { held: `${t.held.choice} for ${t.held.toName}, nobody could be told` }),
  }
}

/**
 * The Tickets tab at this width. Each car carries its stage's start (`data.since`, the
 * ticket's stageSince), so a later motion can be drawn from it across redraws (D9).
 * `selected` is the pressed car's ticket id. `room` is the height the bar can show: the
 * first spacing that fits is used, the last when none does (the pane then scrolls, nothing is cut).
 */
export function ticketGrid(yard: Yard, width: number, now = yard.at, selected?: string, room?: number): Scene | string[] {
  if (width < TICKET_GRID_MIN) return ticketLines(yard)
  if (yard.tickets === undefined || !yard.tickets.isOn || shownTickets(yard).length === 0) return ticketLines(yard)
  let scene = gridAt(yard, width, now, selected, grid, room)
  for (const g of tighter) if (room !== undefined && scene.height > room) scene = gridAt(yard, width, now, selected, g, room)
  return scene
}

/** The same scene drawn taller: the picture keeps the room of the lanes it is still settling from (a change in motion). */
export const grown = (scene: Scene, height: number): Scene => height <= scene.height ? scene
  : { ...scene, height, parts: scene.parts.map(p => p.data?.role === 'canvas' || p.data?.role === 'dots' ? { ...p, data: { ...p.data, height } } : p) }

function gridAt(yard: Yard, width: number, now: number, selected: string | undefined, g: typeof grid, room?: number): Scene {
  const all = shownTickets(yard)
  const b = sceneBuilder(width, 0)
  const { group, rect, circle, line, use, text } = b
  // Source poses and movement anchors. The outer neon layout places the visible cars.
  const shown = new Set(all.filter(t => !isLive(t)).map(t => t.id))
  const { waitOf } = ticketAttention(yard)

  // Rows: the track file's lanes that hold a ticket, in its order, then the tickets with no lane.
  const known = new Set(yard.lanes.map(l => l.id))
  const rows = [
    ...yard.lanes.filter(l => all.some(t => t.lane === l.id)).map(l => ({ id: l.id, name: l.name, colour: l.colour, index: yard.lanes.indexOf(l) })),
    ...(all.some(t => t.lane === undefined || !known.has(t.lane)) ? [{ id: NO_LANE, name: w.ticketTab.noLane, colour: undefined, index: yard.lanes.length }] : []),
  ]
  const nameSize = m.paused.nameSize, nameWeight = m.lane.nameWeight
  const gutter = Math.min(g.gutterMax, Math.max(g.gutterMin, ...rows.map(r => Math.ceil(textAdvance(r.name, 'words', nameWeight, nameSize)) + 34)))
  const left = g.pad + gutter, colW = (width - g.pad - left) / TICKET_STAGES.length
  const colX = (i: number) => left + i * colW
  const perRow = width >= TWO_UP_MIN ? 2 : 1
  const cellW = colW - 2 * g.cellPad
  // One car a row: the whole cell less the room for a signal. Two: half a cell each, a pair's gap between; a car with a signal gives up room for its head.
  const carW = perRow === 1 ? Math.floor(cellW - g.signalRoom) : Math.floor((cellW - PAIR_GAP) / 2)

  // Each lane's height: its fullest cell in rows, a slot per row, the rider's room where a car has one.
  const lanes = rows.map(row => {
    const mine = all.filter(t => laneOf(t, known) === row.id)
    const cells = TICKET_STAGES.map(stage => {
      const here = mine.filter(t => t.stage === stage)
      // In the order they came into the stage, so a new car takes the next free place, right of the last or a new row, and nothing makes way for it.
      const cars = here.filter(t => shown.has(t.id)).sort((a, z) => a.stageSince - z.stageSince || Number(a.id.slice(1)) - Number(z.id.slice(1)))
      return { stage, cars, hidden: stage === 'live' ? 0 : here.length - cars.length, live: here.filter(isLive).map(t => t.id) }
    })
    const riders = cells.some(c => c.cars.some(onRoof))
    // A lane with no car (only a Live ring) keeps the one-line height.
    const ph = perRow === 2 && cells.some(c => c.cars.length > 0) ? CAR_TALL : m.train.plateHeight
    const slot = (riders ? g.riderRoom : 0) + ph + g.carGap
    const most = Math.max(1, ...cells.map(c => Math.ceil(c.cars.length / perRow) + (c.hidden > 0 ? 1 : 0)))
    const height = Math.max(g.minLane, g.laneTop + most * slot - g.carGap + g.laneBottom)
    return { ...row, cells, top: 0, height, slot, riders, ph, extra: 0 }
  })
  // The spare height of the bar is shared out as headroom above each lane's cars, at most HEADROOM a lane.
  const natural = Math.ceil(g.firstY + lanes.reduce((sum, l) => sum + l.height, 0) + (lanes.length - 1) * g.laneGap + g.pad)
  const extra = room === undefined || lanes.length === 0 ? 0 : Math.max(0, Math.min(HEADROOM, Math.floor((room - natural) / lanes.length)))
  let top = g.firstY
  for (const l of lanes) { l.extra = extra; l.height += extra; l.top = top; top += l.height + g.laneGap }
  const bottom = top - g.laneGap
  b.scene.height = Math.ceil(bottom + g.pad)
  const plateTopOf = (l: typeof lanes[number], row: number) => l.top + g.laneTop + l.extra + row * l.slot + (l.riders ? g.riderRoom : 0)

  const laneId = (l: { id: string }) => ticketLanePartId(l.id)
  rect(0, 0, width, b.scene.height, 0, 'canvas')
  rect(0, 0, width, b.scene.height, 0, 'dots')
  for (const l of lanes) {
    const band = rect(g.pad, l.top, width - 2 * g.pad, l.height, m.lane.radius, 'lane-band')
    band.id = laneId(l); band.kind = 'lane'; band.state = 'active'
  }
  group('stages', 'stage-head', '', undefined, () => TICKET_STAGES.forEach((stage, i) => {
    const head = text(w.ticketTab.stages[stage]!, colX(i) + colW / 2, g.headY, 'secondary', m.frame.headSize, m.detail.normalWeight, false, 'middle', { 'letter-spacing': m.frame.headSpacing })
    head.id = `stage:${stage}`; head.kind = 'stage-head'
  }))
  group('rules', 'line', '', undefined, () => {
    for (let i = 1; i < TICKET_STAGES.length; i++) line(colX(i), g.firstY - g.ruleOut, colX(i), bottom + g.ruleOut, 'panel-rule')
  })
  // The name sits level with the top row of its cars (the rider's room stays above), so it never moves when a row comes or goes (0.9.5).
  for (const l of lanes) group(`lane-name:${partId(l.id)}`, 'label', '', undefined, () => {
    const level = plateTopOf(l, 0) + l.ph / 2 - 9
    rect(g.pad + 10, level + 3, m.lane.tileSize, m.lane.tileSize, m.lane.tileRadius, 'lane-tile', { ...(l.colour == null ? {} : { identity: l.colour }), laneIndex: l.index })
    text(fit(l.name, gutter - 30, nameSize, nameWeight), g.pad + 24, level + 12, 'primary', nameSize, nameWeight)
  }).data!.lane = laneId(l)

  const signals = new Set<string>()
  for (const l of lanes) l.cells.forEach((cell, i) => {
    const x = colX(i) + g.cellPad
    const plateTop = (row: number) => plateTopOf(l, row)
    // The native pose layer's Live ring has only the ticket that the board kept.
    if (cell.stage === 'live' && cell.live.length > 0) {
      // The ring and its count stand at the far right end of the Live column, so a car going live rides across the whole cell to it (0.9.6).
      const count = w.ticketTab.live(cell.live.length), countWidth = Math.ceil(textAdvance(count, 'words', m.train.titleWeight, m.station.versionSize))
      const cy = plateTop(0) + l.ph / 2, cx = colX(i + 1) - g.cellPad - countWidth - 6 - m.station.liveRadius
      const ring = group(`station:${partId(l.id)}:live`, 'station', 'live', w.ticketTab.liveTitle(l.name, cell.live.length), () => {
        circle(cx, cy, m.station.liveRadius, 'live-ring')
        circle(cx, cy, m.station.liveDotRadius, 'live-dot')
        text(count, cx + m.station.liveRadius + 6, cy + 4, 'done', m.station.versionSize, m.train.titleWeight)
      })
      // Slice 3: the tickets in the ring, so a car that went live rides here and the count changes when it is in.
      Object.assign(ring.data!, { live: cell.live.join(' '), lane: laneId(l) })
    }
    cell.cars.forEach((t, at) => {
      const y = plateTop(Math.floor(at / perRow))
      const { wait } = waitOf(t)
      const rider = onRoof(t)
      const state = wait === undefined ? rider === undefined ? 'idle' : 'working' : wait.isBlocking ? 'stopped' : 'waiting'
      // An answer that lands at the car stays green until the yard has caught up (Slice 3); but a Later or No parks or drops the ticket, and a parked car
      // has no signal at all: a green lamp beside it reads as "go" (0.9.7).
      const answered = wait !== undefined || t.state !== 'open' ? undefined : yard.decisions.find(d => d.ticket === t.id && d.answer !== undefined && d.settledAt === undefined && !['later', 'no', 'deny'].includes(d.answer.is))
      const lamp = wait ?? answered
      const hasSignal = lamp !== undefined && !signals.has(lamp.id)
      // Two to a row: this car's place in the pair, and its width (a car with a signal gives up room for the head).
      const cx0 = x + (at % perRow) * (carW + PAIR_GAP), plateW = perRow === 2 && hasSignal ? carW - SIGNAL_GIVES : carW
      // 0.9.11: only a held answer keeps the amber mark; an unsure ticket carries a small muted "?" beside its id instead (its reason is on the line under the grid when it is pressed).
      const stuck = t.held !== undefined, room = stuck ? 2 * STUCK_RADIUS + 6 : 0
      const unsureW = t.isUnsure === true ? Math.ceil(textAdvance(UNSURE_MARK, 'git', m.detail.normalWeight, g.idSize)) + 4 : 0
      const car = group(`car:${partId(t.id)}`, 'train', state, w.ticketTab.carTitle(carFacts(t, now, wait)), () => {
        const plate = rect(cx0, y, plateW, l.ph, m.train.plateRadius, 'car-plate', {
          ...(l.colour == null ? {} : { identity: l.colour }), laneIndex: l.index, uncommitted: t.branch === undefined, state: selected === t.id ? 'selected' : state,
        })
        plate.id = `nameplate:car:${partId(t.id)}`; plate.kind = 'nameplate'
        // 0.9.9: a ticket whose answer is held carries a small amber mark at the plate's right end, and the title gives it room.
        if (stuck) circle(cx0 + plateW - STUCK_INSET, y + 9, STUCK_RADIUS, 'stuck-mark')
        // The id chip, then the title: one name, as on the Yard's train. A tall car wraps the title onto a second line.
        const idW = Math.ceil(textAdvance(t.id, 'git', m.detail.normalWeight, g.idSize))
        rect(cx0 + g.chipInset, y + 3, idW + 2 * g.chipPad, g.chipHeight, 3, 'lane-band')
        text(t.id, cx0 + g.chipInset + g.chipPad, y + 13, 'detail', g.idSize, m.detail.normalWeight, true)
        if (unsureW > 0) text(UNSURE_MARK, cx0 + g.chipInset + idW + 2 * g.chipPad + 3, y + 13, 'detail', g.idSize, m.detail.normalWeight, true)
        const titleX = cx0 + g.chipInset + idW + 2 * g.chipPad + 5 + unsureW, look = t.state === 'open' ? 'primary' : 'secondary'
        if (l.ph === m.train.plateHeight) {
          const title = fit(w.shortTicketTitle(t.title), cx0 + plateW - 6 - titleX - room, m.train.titleSize, m.train.titleWeight)
          if (title !== '') text(title, titleX, y + 13, look, m.train.titleSize, m.train.titleWeight)
        } else {
          const second = cx0 + g.chipInset + g.chipPad
          const [one, two] = fitTwo(w.shortTicketTitle(t.title), cx0 + plateW - 6 - titleX - room, cx0 + plateW - 6 - second, m.train.titleSize, m.train.titleWeight)
          if (one !== '') text(one, titleX, y + 13, look, m.train.titleSize, m.train.titleWeight)
          if (two !== '') text(two, second, y + 26, look, m.train.titleSize, m.train.titleWeight)
        }
      })
      // D8 and engine test 7: the car entered this column when this stage's work started; motion is drawn from that.
      // 0.9.4: a new car rolls in from the left edge of the first column, right of the lane's name (`home`), and never crosses it.
      Object.assign(car.data!, { since: t.stageSince, home: colX(0) + g.cellPad + (at % perRow) * (carW + PAIR_GAP), lane: laneId(l), stage: i })
      // Today's signal head in front of a car waiting on the person; its id is the decision's, so a press opens its ticket.
      // Slice 3: once answered it stays, green as on the Yard, until the yard has caught up: the press is seen to land at the car.
      if (lamp !== undefined && hasSignal) {
        signals.add(lamp.id)
        const sx = cx0 + plateW + (perRow === 2 ? 3 : 4) - m.signal.headX, foot = y + l.ph, lit = wait === undefined ? 'answered' : state
        const signal = group(`signal:${partId(lamp.id)}`, 'signal', lit, wait === undefined ? lamp.title : w.press.signal(lamp.title), () => {
          use('sig-head', sx, foot)
          circle(sx, foot - 14.5, m.signal.lampRadius, 'signal-upper', { state: lit })
          circle(sx, foot - 6, m.signal.lampRadius, 'signal-lower', { state: lit })
        })
        signal.data!.lane = laneId(l)
        signal.data!.stage = i
      }
      if (rider !== undefined) {
        const scale = m.critter.agentScale, cx = cx0 + (plateW - m.critter.gridWidth * scale) / 2, cy = y - m.critter.gridHeight * scale
        const held = rider.actor.look === 'plain' ? undefined : rider.actor.look
        const look = critterArt('working', 0, false, held)
        const critter = group(`critter:car:${partId(t.id)}`, 'critter', 'working', rider.actor.name, () => {
          for (const id of [look.body, look.leftArm, look.rightArm, look.face, look.held]) {
            if (!id) continue
            const p = use(id, 0, 0, undefined, undefined, 'cast', { transform: `translate(${cx} ${cy}) scale(${scale})` })
            p.box = { x: cx, y: cy, w: m.critter.gridWidth * scale, h: m.critter.gridHeight * scale }
          }
        })
        Object.assign(critter.data!, { actor:rider.actor.id, lane:laneId(l), stage:i, action:rider.actor.move ?? undefined,
          moveSince:rider.actor.moveSince, roof:true })
        const codex = rider.actor.codexPose
        if (codex) Object.assign(critter.data!, {codexAction:codex.action, codexSince:codex.since})
      }
    })
    if (cell.hidden > 0) text(w.ticketTab.more(cell.hidden), x + 2, plateTop(Math.ceil(cell.cars.length / perRow)) + 13, 'detail').id = `more:${laneId(l)}:${cell.stage}`
  })
  return b.scene
}

export type FleetCar = {
  id: string; title: string; stage: string; reserveSignal: boolean; lane: number; narrow: boolean; work?:string; branch?:string;
  hullWidth?: number; laneName?: string
  x: number; y: number; w: number; titleWidth: number; titleX: number; feetX: number
  lettering?: ReturnType<typeof raceLettering>
  race?: { scale: number; titleX: number; titleY?: number; doorWord?: string; tool?: { family: ToolFamily; running: boolean } }
  leadMark?: { id: string; x: number; y: number; scale: number }
  next?: { text: string; x: number; y: number }
  state: NeonState; trailWorking?: boolean; partId: string; titleText: string; signalTitle?: string; signalId?: string; signalOnNose: boolean
  rider?: { id: string; worker: NonNullable<TicketWorkers['rider']>; replay?: TicketWorkers['replay']; askSince?: number; director?: true }
  selected: boolean; answered: boolean; unsure: string; held: boolean; lastSeen?: string; stopAt?: number
}
export type FleetLane = { id: string; name: string; index: number; top: number; height: number; railOffset?: number;
  cars: FleetCar[]; counts: number[]; chips: { x: number; y: number; text: string; state?: 'stop' | 'wait' }[] }
type TicketHeader = { stage: TicketStage; label: string; total: string; x: number; y?: number }
export type TicketWelcomeCopy = { title: string[]; detail: string[]; command?: { prefix: string; value: string; ownLine: boolean } }
export type TicketWelcomeLayout = { carX: number; carScale: number; textX: number; copy: TicketWelcomeCopy }
export type TicketScene = Scene & { native: Scene; lanes: FleetLane[]; left: number; pitch: number; at?: number; columns?: { x: number; w: number }[]; clashes?:Yard['clashes']
  headers: TicketHeader[]; folded?: boolean; side?: boolean; noFoot?: boolean; welcome?: TicketWelcomeLayout; legend?: { x:number; name:string; index:number }[] }

/** Pack whole signs from Live leftwards, starting at the existing stage columns. */
export function ticketHeaders({ width, left, pitch, columns, lanes }: Pick<TicketScene, 'width' | 'left' | 'pitch' | 'columns' | 'lanes'>): TicketHeader[] {
  const { inset, gap, iconLeft, iconStroke, labelX, fontSize, weight, letterSpacing, countGap } = w.ticketStage
  const tracking = parseFloat(letterSpacing) * fontSize
  const halo = (iconStroke + Math.max(...w.ticketSignal.haloStrokes)) / 2
  const headers = TICKET_STAGES.map((stage, i) => {
    const label = w.ticketTab.stages[stage]
    const count = lanes.reduce((sum, lane) => sum + lane.counts[i], 0)
    const total = stage === 'live' || count === 0 ? '' : String(count)
    const x = (columns?.[i]?.x ?? left + i * pitch) + inset
    const right = labelX + textAdvance(label, 'words', weight, fontSize) + label.length * tracking +
      (total ? countGap + textAdvance(total, 'git', weight, fontSize) : 0)
    return { stage, label, total, x, right }
  })
  // Keep Live at its usual mark clear of the Full/Compact pill.
  const live = headers.at(-1)!
  live.x = Math.min(live.x, width - w.captionLimits.right - w.ticketFold.pillWidth - w.ticketFold.signGap - w.ticketFold.signRoom)
  for (let i = headers.length - 2; i >= 0; i--) {
    const head = headers[i], next = headers[i + 1]
    head.x = Math.min(head.x, next.x + iconLeft[next.stage] - halo - gap - head.right)
  }
  return headers
}

export function ticketWelcomeCopy(width: number, x: number, title: string, detail: string, command = false): TicketWelcomeCopy {
  const { font, bold, right, switch: prefix, command: value } = w.ticketWelcome
  const room = width - x - right
  function wrap(text: string, weight = 400) {
    const lines: string[] = []
    for (const word of text.split(' ')) {
      const previous = lines.at(-1)
      if (previous && textAdvance(`${previous} ${word}`, 'words', weight, font) <= room) lines[lines.length - 1] += ` ${word}`
      else lines.push(word)
    }
    return lines
  }
  const ownLine = command && textAdvance(prefix, 'words', 400, font) + textAdvance(value, 'git', 400, font) > room
  return { title:wrap(title,bold), detail:wrap(detail), ...(command ? { command:{prefix,value,ownLine} } : {}) }
}

/** The tool tile beside a rider: the tool in hand, or the one it has used most. */
const toolOf = (a: Actor): ToolFamily | undefined => a.doing?.tool ?? (Object.entries(a.uses ?? {}) as [ToolFamily, number][]).filter(([, n]) => n > 0).sort((p, q) => q[1] - p[1])[0]?.[0]

export const doorWord = (name: string, room = raceCar.length - raceCar.roleRoom) =>
  fitLabel(name, room, raceCar.roleSize, raceCar.roleWeight)

function leadMark(tool: Held, lettering: ReturnType<typeof raceLettering>): NonNullable<FleetCar['leadMark']> {
  const [id, toolCenter, foot] = w.raisedTools[tool]
  const { markScale: scale, markGap, numberRise } = w.ticketReplay
  const center = lettering.idX - textAdvance(lettering.tag, 'git', 400, lettering.size) / 2
  const y = lettering.idY - numberRise - markGap - foot * scale
  return { id, x: center - toolCenter * scale, y, scale }
}

export function ticketBoardLeft(lanes: readonly { name: string }[]): number {
  const gutter = Math.max(...lanes.map(l => Math.ceil(textAdvance(l.name,'words',600,12.5))+48))
  return Math.max(108,Math.min(182,gutter))
}

/** The same boxes feed painting, mouse targets, accessibility titles and playlist motion. */
export function neonTicketGrid(yard: Yard, width: number, now = yard.at, selected?: string, room?: number, folded = false, reflow = false, stageWidth?: number, fixed = false): TicketScene | string[] {
  if (width < TICKET_GRID_MIN || !yard.tickets?.isOn) return ticketLines(yard)
  // Compact B counts the entire stage, including older Live tickets in the same lane.
  const all = folded ? yard.tickets.list.filter(t => t.state !== 'dropped') : shownTickets(yard)
  if (!all.length) return ticketLines(yard)
  const known = new Set(yard.lanes.map(l => l.id))
  const rows = [...yard.lanes.map((l,index) => ({ id:l.id, name:l.name, index })),
    { id:NO_LANE, name:w.ticketTab.noLane, index:yard.lanes.length }]
  const active = rows.filter(l => all.some(t => laneOf(t, known) === l.id))
  const { workOf, waitOf } = ticketAttention(yard)
  const attention = new Map(all.map(t => [t.id, waitOf(t)]))
  const priority = new Map(all.map(t => [t.id, waitPriority(attention.get(t.id)!, now)]))
  const stageCells = TICKET_STAGES.map(stage => all.filter(t => t.stage === stage))
  // Compact seats cars across each whole stage in its own order.
  if (folded) for (const cell of stageCells) cell.sort((a,b) => riderPriority(b) - riderPriority(a) ||
    b.addedAt-a.addedAt || b.stageSince-a.stageSince || a.id.localeCompare(b.id))
  const shown = folded ? new Set(stageCells.flatMap(cell => cell.slice(0,ticketsPerCell).map(t => t.id))) : fullCarsShown(yard, all, priority)
  const decision = new Map(yard.decisions.map(d => [d.id,d]))
  const fullBoard = !folded && stageWidth === undefined
  const released = fullBoard ? Map.groupBy(yard.tickets.list.filter(t => t.stage === 'live' && t.state !== 'dropped'), t => laneOf(t,known)) : undefined
  const fixedBoard = fixed && fullBoard
  const gutterRows = fixedBoard ? (active.some(l => l.id === NO_LANE) ? rows : yard.lanes) : active
  const left = folded ? Math.min(108,width-TICKET_GRID_MIN+12) : ticketBoardLeft(gutterRows)
  // T96: the side pane asks for stages of one fixed width, with no borrowing between them.
  const pitch = stageWidth ?? (width-left-12)/TICKET_STAGES.length
  // T114: a stage with no car shrinks to its sign; the freed width goes first to stages that hide cars, then to the rest, for longer titles.
  const widths = TICKET_STAGES.map(() => pitch)
  if (!fixedBoard) {
    const live = TICKET_STAGES.map((_,col) => stageCells[col].some(t => shown.has(t.id)))
    const crowded = TICKET_STAGES.map((_,col) => live[col] && (folded ? stageCells[col].length > 1
      : active.some(row => stageCells[col].filter(t => laneOf(t,known) === row.id).length > ticketsPerCell)))
    const empty = live.filter(on => !on).length, rest = live.filter(Boolean).length
    const needy = crowded.filter(Boolean).length
    if (stageWidth === undefined && (needy > 0 || reflow) && empty > 0 && rest > 0 && pitch > raceCar.stageSign) {
      let freed = empty*(pitch-raceCar.stageSign)
      const extra = needy ? Math.min(freed/needy,Math.max(0,raceCar.stageWant-pitch)) : 0
      freed -= extra*needy
      const share = freed/rest
      TICKET_STAGES.forEach((_,col) => { widths[col] = !live[col] ? raceCar.stageSign : pitch+(crowded[col] ? extra : 0)+share })
    }
  }
  const starts = widths.map((_,col) => fixedBoard ? left+col*pitch : left+widths.slice(0,col).reduce((n,v) => n+v,0))
  const columns = widths.map((w,col) => ({ x:starts[col], w }))
  const S = w.ticketSiding
  // T400: a picked folded ticket keeps its place; it no longer borrows a full seat.
  const poseYard = { ...yard, tickets:{ ...yard.tickets,list:all.filter(t => shown.has(t.id)) } }
  const native = ticketGrid(poseYard,width,now,selected,room) as Scene
  const parts: Part[] = [], lanes: FleetLane[] = []
  const byTicket = new Map(all.map(ticket => [ticket.id, ticket]))
  const marks = new Map(all.map(ticket => {
    const lead = ticket.workers?.lead ?? ticketLead(yard, ticket)
    const named = lead ?? ticket.owner
    const held = lead?.look === 'plain' ? (lead.role ? heldOf(lead) : undefined) : lead?.look ?? (named && heldOf(named))
    const tool = lead?.role && (held === undefined || !Object.hasOwn(w.raisedTools, held)) ? 'lead' : held
    return [ticket.id, { tool, lastSeen: leadLastSeen(lead, now) }] as const
  }))
  const signals = new Set<string>()
  let top = folded ? w.ticketFold.laneTop : w.ticketLane.top
  const rail = folded ? w.ticketFold.rail : raceCar.rail
  const smallPair = 2*S.width+S.gap
  for (const row of folded ? [{id:'',name:'',index:0}] : active) {
    const cells = folded ? stageCells : stageCells.map(cell => cell.filter(t => laneOf(t,known) === row.id))
    const lane: FleetLane = { ...row, name:fit(row.name,left-48,12.5,600), top, height:folded ? 96 : raceCar.laneHeight, cars:[], counts:cells.map(cell => cell.length), chips:[] }
    for (const [col,cell] of cells.entries()) {
      const wanted = cell.filter(t => shown.has(t.id))
      if (!wanted.length) continue
      const chipWidth = (n: number) => Math.ceil(textAdvance(w.overflowCount(n),'words',400,raceCar.chipSize))+raceCar.chipGap
      const column = starts[col], cellW = widths[col]
      const R = raceCar, fitWidth = cellW-2*R.inset
      const hiddenRoom = cell.length > wanted.length ? chipWidth(cell.length-wanted.length) : 0
      const pairInsets = R.inset+Math.max(hiddenRoom,R.inset)
      const minPairWidth = R.length*(folded ? R.foldPairScale : R.minScale)
      const siding = fullBoard && hiddenRoom > 0 && cellW >= S.cellMin
      // Compact has one rail. If two cars cannot fit, the second joins the count chip.
      const tickets = folded && cellW-pairInsets < 2*minPairWidth ? wanted.slice(0,1) : wanted
      const paired = tickets.length > 1
      // The even pitch and original count chip decide the rail count before the siding is laid out.
      const stacked = !folded && paired && pitch-pairInsets < 2*minPairWidth
      if (stacked) lane.height = R.laneHeight+R.stackStep
      const sideBySide = paired && !stacked
      const oneSmall = sideBySide && cellW-R.inset-R.chipGap-smallPair < 2*minPairWidth
      const sidingWidth = oneSmall ? S.width : smallPair
      const minWidth = folded ? R.foldMin : R.length*R.minScale
      // Test the full trackside reservation against the cell's car room with the chip below.
      // A side-by-side pair always needs the nose, while each stacked row fits like a lone car.
      const reserve = !sideBySide && fitWidth >= minWidth+R.signalReserve ? R.signalReserve : 0
      const signalOnNose = reserve === 0
      const hidden = cell.filter(t => !tickets.includes(t))
      const sidingTickets = siding ? hidden.slice().sort((a,b) => riderPriority(b) - riderPriority(a) ||
        b.stageSince-a.stageSince || Number(a.id.slice(1)) - Number(b.id.slice(1))).slice(0,stacked ? 4 : oneSmall ? 1 : 2) : []
      const counted = hidden.filter(t => !sidingTickets.includes(t))
      const chipRoom = counted.length ? chipWidth(counted.length) : 0
      // Keep the count off the car row when its room would leave the cars too narrow.
      const chipFit = sideBySide ? 2*minPairWidth : (folded ? minWidth : R.length)+reserve
      const chipBelow = !siding && chipRoom > 0 && cellW-R.inset-Math.max(chipRoom,R.inset) < chipFit
      const chipX = column+cellW-R.chipGap, chipY = top+rail+(chipBelow ? R.chipDrop : -(siding ? S.chipLift : R.chipLift))
      const edge = siding ? sidingWidth+R.chipGap : chipBelow ? R.inset : Math.max(chipRoom,R.inset)
      const cellRoom = cellW-R.inset-edge
      const slotW = sideBySide ? Math.max(minPairWidth,Math.floor(cellRoom/2)) : cellRoom
      // The 223 px threshold rounds the smallest full car to whole pixels.
      const carRoom = siding ? Math.max(minWidth,slotW-reserve) : slotW-reserve
      // T216: try borrowing width from empty stages before falling back to the list.
      if (!sideBySide && carRoom < minWidth) return reflow || fixedBoard ? ticketLines(yard) : neonTicketGrid(yard,width,now,selected,room,folded,true,stageWidth)
      const scale = Math.min(1,carRoom/R.length), wCar = R.length*scale
      const spare = slotW-reserve-wCar
      const oldEdge = cellW-R.inset-Math.max(hiddenRoom,R.inset) < chipFit ? R.inset : Math.max(hiddenRoom,R.inset)
      const oldCellRoom = cellW-R.inset-oldEdge
      const oldSlotW = sideBySide ? Math.floor(oldCellRoom/2) : oldCellRoom
      const roofInk = tickets.map(t => !!onRoof(t) || marks.get(t.id)?.tool !== undefined)
      const parent = folded ? undefined : ticketLanePartId(row.id)
      for (const [i,t] of sidingTickets.entries()) {
        const x = chipX-sidingWidth+(i%2)*(S.width+S.gap), y = top+rail+Math.floor(i/2)*R.stackStep
        parts.push({ id:`fold-car:${partId(t.id)}`, parent, kind:'label', state:waitColor(priority.get(t.id)!),
          box:{ x, y:y-S.height, w:S.width, h:S.height }, data:{ ticket:t.id } })
      }
      for (const [i,t] of tickets.entries()) {
        const slotX = column+R.inset+(sideBySide ? i*slotW : 0)
        // Shift the old seat left as far as the new slot allows.
        const oldInset = (oldSlotW-reserve-Math.min(R.length,oldSlotW-reserve))/2
        const carShift = oldInset+(sideBySide ? i*(oldSlotW-slotW) : 0)-S.carShift
        const x = slotX+(siding ? Math.max(0,Math.min(spare,carShift)) : spare/2)
        const y = top+rail+(stacked ? i*R.stackStep : 0)
        const id = partId(t.id), carId = 'car:'+id
        const worker = onRoof(t)
        const mark = marks.get(t.id)
        const { wait, stopAt } = attention.get(t.id)!
        const answered = wait === undefined && t.state === 'open' && t.stage !== 'live' ? (t.given ? [decision.get(t.given.decision)] : yard.decisions)
          .find(d => d?.answer && d.settledAt === undefined && !['later','no','deny'].includes(d.answer.is) && decisionForTicket(d,t.id,workOf(t))) : undefined
        const lamp = wait ?? answered
        const signal = lamp && !signals.has(lamp.id) ? lamp : undefined
        if (signal) signals.add(signal.id)
        const carLane = folded ? rows[ticketLaneIndex(yard, t)]! : row
        const feetX = x+raceFeet(scale)
        const raised = (stacked ? [roofInk[i]] : roofInk).some(Boolean)
        const facts = carFacts(t,now,wait)
        const signalTitle = signal && (wait ? w.press.signal(signal.title) : signal.title)
        const tooltip = (text: string | undefined) => text && text.length > w.ticketHover.signalTitle ? w.clip(text,w.ticketHover.signalTitle) : text
        const car: FleetCar = { id:t.id, title:t.title, stage:t.stage, titleWidth:textAdvance(t.title,'words',600,R.titleSize),
          reserveSignal:!signalOnNose, signalOnNose, lane:carLane.index, narrow:false, x, y, w:wCar, partId:carId,
          ...(folded ? {laneName:carLane.name} : {}), hullWidth:R.length,
          work:workOf(t), branch:t.branch,
          feetX, titleX:slotX-x,
          state:wait !== undefined ? w.waitIsRed(now,stopAt) ? 'stop' : 'wait' : neonState(t.stage,worker ? 'working' : 'idle'),
          trailWorking:worker !== undefined,
          stopAt, lastSeen:mark?.lastSeen,
          titleText:w.ticketTab.carTitle({ ...facts, waits:tooltip(facts.waits) }), selected:selected === t.id,
          signalId:signal && 'signal:'+partId(signal.id), signalTitle:tooltip(signalTitle),
          answered:signal !== undefined && signal === answered, held:!!t.held, unsure:t.isUnsure ? UNSURE_MARK : '' }
        const box = { x, y:y-33, w:wCar, h:28 }
        const peers = t.stage === 'live' && released?.get(row.id)?.filter(other => other !== t && other.stageSince === t.stageSince)
        const data = { tag:'g', lane:ticketLanePartId(carLane.id), stage:col, paired, since:t.stageSince, home:left+8, trail:car.state === 'work' && car.trailWorking,
          ...(peers && peers.length ? { releasePeers:peers.map(other => 'car:'+partId(other.id)).join(' ') } : {}) }
        parts.push({ id:carId, kind:'train', box, state:car.state, title:car.titleText, data },
          { id:'nameplate:'+carId, parent:carId, kind:'nameplate', box, data:{ tag:'rect', ...(siding ? {siding} : {}) } })
        if (car.signalId) {
          const box = raceSignalBox(x,y,scale,signalOnNose)
          parts.push({ id:car.signalId, parent:carId, kind:'signal', box, title:signalTitle, state:car.answered ? 'answered' : car.state, data })
        }
        if (worker) {
          const id = 'critter:'+carId
          const box = { x:feetX-R.riderWidth*scale/2, y:y+(R.deckY-m.critter.gridHeight*m.critter.agentScale)*scale,
            w:R.riderWidth*scale, h:m.critter.gridHeight*m.critter.agentScale*scale }
          const askSince = worker.actor.kind === 'agent' || !worker.actor.look || worker.actor.look === 'plain'
            ? undefined : riderAskSince(wait, worker.actor)
          car.rider = { id, worker, replay:t.workers?.replay, ...(askSince === undefined ? {} : {askSince}),
            ...(isOrchestrator(yard, worker.actor) ? {director:true} : {}) }
          parts.push({ id, kind:'critter', box, state:'working', title:worker.actor.name, data:{ tag:'g', actor:worker.actor.id } })
        }
        const family = worker && worker.actor.codexPose === undefined ? toolOf(worker.actor) : undefined
        const titleY = folded ? undefined : raised ? R.titleRaised : R.titleBase
        car.race = { scale, titleX:slotX-x, titleY,
          ...(worker === undefined || scale < R.roleMinScale ? {} : { doorWord:worker.actor.id.startsWith('codex:') ? w.noDrift.codexHelper : fitCastName(worker.actor, doorWord) }),
          ...(family === undefined || scale < R.tileMinScale ? {} : { tool:{ family, running:worker?.actor.doing !== undefined } }) }
        const nose = signalOnNose ? raceSignalPose(true) : undefined
        const titleLimit = nose ? x-slotX+(nose.x-nose.headReach)*scale-w.ticketSignal.titleClearance : Infinity
        const chipLimit = chipRoom > 0 && titleY !== undefined && Math.abs(y+titleY-chipY) < R.chipSize
          ? chipX-chipRoom-slotX : Infinity
        car.lettering = raceLettering(w.shortTicketTitle(t.title),t.id,slotW,Math.min(titleLimit,chipLimit))
        if (mark?.tool !== undefined && Object.hasOwn(w.raisedTools, mark.tool)) car.leadMark = leadMark(mark.tool,car.lettering)
        lane.cars.push(car)
      }
      if (counted.length) {
        const waiting = counted.reduce((first, ticket) => priority.get(ticket.id)! < priority.get(first.id)! ? ticket : first)
        const state = waitColor(priority.get(waiting.id)!)
        const chip = { x:chipX, y:chipY, w:chipRoom-R.chipGap, text:w.overflowCount(counted.length), ...(state ? { state } : {}) }
        lane.chips.push(chip)
        parts.push({ id:folded ? `more:${col}` : `more:${partId(row.id)}:${col}`, parent, kind:'label',
          box:{ x:chip.x-chipRoom+R.chipGap, y:chip.y-R.chipHitRise, w:chipRoom-R.chipGap, h:R.chipHitHeight },
          title:w.ticketTab.moreTitle(counted.map(t => w.ticketName(t))),
          data:state ? { ticket:waiting.id, ...(siding ? { siding, chip:lane.chips.length-1 } : {}) } : undefined })
      }
    }
    for (const car of lane.cars) {
      const workers = byTicket.get(car.id)?.workers
      const waiting = (workers?.waiting.length ?? 0) + (workers?.omitted ?? 0)
      if (!waiting || !car.rider) continue
      const text = w.ticketReplay.next(waiting)
      const right = Math.min(width-grid.pad,
        ...lane.cars.filter(other => other.y === car.y && other.x > car.x).map(other => other.x),
        ...parts.filter(part => part.parent === ticketLanePartId(row.id) && part.id.startsWith('fold-car:') &&
          part.box.y+S.height === car.y && part.box.x > car.x).map(part => part.box.x),
        ...lane.chips.filter(chip => chip.y === car.y-raceCar.chipLift && chip.x > car.x)
          .map(chip => chip.x-textAdvance(chip.text,'words',400,raceCar.chipSize)))
      const x = car.x+car.w+w.ticketReplay.nextGap+(car.reserveSignal ? raceCar.signalReserve : 0)
      const size = textAdvance(text,'words',400,raceCar.chipSize)
      car.next = x+size+w.ticketReplay.nextGap <= right ? { text, x, y:car.y-raceCar.chipLift }
        : { text, x:car.x+car.w-size, y:car.y+w.ticketReplay.nextBelow }
    }
    lanes.push(lane)
    if (!folded) parts.push({ id:ticketLanePartId(row.id), kind:'lane', box:{ x:0, y:top, w:width, h:lane.height } })
    top += lane.height+(folded ? 6 : raceCar.laneGap)
  }
  let legendX = 20
  const legend = folded ? active.map(lane => {
    const room = (width-24)/active.length-24
    const name = fit(lane.name,room,12,600)
    const entry = { index:lane.index, name, x:legendX }
    legendX += textAdvance(name,'words',600,12)+24
    return entry
  }).filter(entry => entry.x <= width-12) : undefined
  const board = folded ? w.ticketFold.height : top-2
  const noFoot = !folded && !w.captionFits(Math.ceil(board/w.paneRowPx)*w.paneRowPx, w.ticketPaneRoom(room))
  const geometry = { width, left, pitch, columns, lanes }
  return { ...geometry, height:noFoot ? Math.ceil(board/w.paneRowPx)*w.paneRowPx : seatFoot(board), native, at:now, parts, headers:ticketHeaders(geometry),
    ...(folded ? { folded,legend } : {}), ...(noFoot ? { noFoot } : {}), clashes:pairClashes(yard) }
}

/**
 * T96: the board for a tall, narrow pane, turned a quarter. Every cell of the wide board (one lane in one stage) becomes one row of its
 * stage's station, with its cars, signals, riders and count moved as one piece: both forms seat the same cars. A lane is its cars' colour.
 */
export function sideTicketGrid(yard: Yard, width: number, now = yard.at, selected?: string, room?: number): TicketScene | string[] {
  const full = sideStations(yard,width,now,selected,room,false), pane = w.ticketPaneRoom(room)
  if (Array.isArray(full) || pane === undefined || full.height <= pane) return full
  // As on the wide board, keep the folded picture at its full height so extra rows can scroll.
  return sideStations(yard,width,now,selected,room,true)
}

function sideStations(yard: Yard, width: number, now: number, selected: string | undefined, room: number | undefined, small: boolean): TicketScene | string[] {
  const S = w.ticketSide, R = raceCar, inset = w.ticketLane.insetPx, cell = width-2*inset
  if (width < S.min) return ticketLines(yard)
  const wide = neonTicketGrid(yard,TICKET_GRID_MIN+TICKET_STAGES.length*cell,now,selected,room,small,false,cell)
  if (Array.isArray(wide)) return wide
  const half = Math.floor((cell-2*R.inset)/2), railOf = small ? w.ticketFold.rail : R.rail
  // The width a lone car takes, with the signal that stands beside it.
  const need = (car: FleetCar) => car.w+(car.signalId && car.reserveSignal ? R.signalReserve : 0)
  const names = new Map([...yard.lanes.map((lane,index) => [index,lane.name] as const), [yard.lanes.length,w.ticketTab.noLane] as const])
  const lanes: FleetLane[] = [], headers: TicketHeader[] = [], parts: Part[] = []
  const moved = new Map<string,{ dx: number; dy: number; station: string }>()
  let top = w.ticketLane.top
  for (const [col,stage] of TICKET_STAGES.entries()) {
    const column = wide.columns![col], dx = inset-column.x
    const count = wide.lanes.reduce((sum,lane) => sum+lane.counts[col],0)
    headers.push({ stage, label:w.ticketTab.stages[stage], total:stage === 'live' || count === 0 ? '' : String(count), x:inset+w.ticketStage.inset, y:top })
    top += S.sign
    const rows = wide.lanes.map(lane => ({ lane, cars:lane.cars.filter(car => car.stage === stage),
      chips:lane.chips.filter(chip => chip.x >= column.x && chip.x <= column.x+column.w) })).filter(row => row.cars.length)
    // An empty stage is its sign alone.
    if (!rows.length) continue
    const id = 'stage:'+stage
    const station: FleetLane = { id, name:'', index:col, top, height:0, cars:[], counts:TICKET_STAGES.map((_,i) => i === col ? count : 0), chips:[] }
    // Lone cars of two lanes share a row, each in one of its two places: a station of single cars (Live) is half as tall.
    const shares = (row: typeof rows[number]) => !small && row.cars.length === 1 && !row.chips.length && need(row.cars[0]) <= half
    const lines: (typeof rows)[] = []
    for (const row of rows) {
      const last = lines.at(-1)
      if (last?.length === 1 && shares(last[0]) && shares(row)) last.push(row)
      else lines.push([row])
    }
    let rail = top+w.ticketFold.rail
    for (const line of lines) {
      const shared = line.length > 1
      // As in a pair of one lane, both titles rise when either car carries something on its roof.
      const titleY = Math.min(...line.map(row => row.cars[0].race?.titleY ?? Infinity))
      for (const [k,row] of line.entries()) {
        // The wide board centres a car that is alone in its cell. Here it stands in a place of its row, so a station's cars line up; its title starts at the place's left.
        const [lone] = row.cars, place = inset+R.inset+k*half
        const shift = row.cars.length > 1 ? 0 : shared ? place+(half-need(lone))/2-(lone.x+dx) : Math.min(0,place+(half-lone.w)/2-(lone.x+dx))
        const from = row.lane.top+railOf, dy = rail-from, to = { dx:dx+shift, dy, station:id }
        for (const car of row.cars) {
          const titleX = car.titleX-shift+k*half
          const seat: FleetCar = { ...car, x:car.x+to.dx, y:car.y+dy, feetX:car.feetX+to.dx, titleX, laneName:names.get(car.lane),
            ...(car.race ? { race:{ ...car.race, titleX, ...(shared && isFinite(titleY) ? { titleY } : {}) } } : {}),
            ...(shared ? { lettering:raceLettering(w.shortTicketTitle(car.title),car.id,half) } : {}) }
          if (car.next) {
            // The wide board lets this label run into the next stage; here it ends at the car's place, or the station's edge.
            const size = textAdvance(car.next.text,'words',400,R.chipSize), x = car.next.x+to.dx
            seat.next = x+size <= (shared ? place+half : width-inset) ? { ...car.next, x, y:car.next.y+dy }
              : { text:car.next.text, x:seat.x+seat.w-size, y:seat.y+w.ticketReplay.nextBelow }
          }
          station.cars.push(seat)
          for (const part of [car.partId,'nameplate:'+car.partId,car.signalId,car.rider?.id]) if (part) moved.set(part,to)
        }
        for (const chip of row.chips) station.chips.push({ ...chip, x:chip.x+dx, y:chip.y+dy })
        moved.set(small ? `more:${col}` : `more:${partId(row.lane.id)}:${col}`,{ ...to, dx })
      }
      // A pair too wide for one rail stands on two, as on the wide board.
      rail += (1+Math.round(Math.max(...line.flatMap(row => row.cars.map(car => car.y-row.lane.top-railOf)))/R.stackStep))*R.stackStep
    }
    station.height = rail-R.stackStep-top+S.foot
    lanes.push(station)
    parts.push({ id:ticketLanePartId(id), kind:'lane', box:{ x:0, y:top, w:width, h:station.height } })
    top += station.height+S.gap
  }
  for (const part of wide.parts) {
    const to = moved.get(part.id)
    if (!to) continue
    const box = { ...part.box, x:part.box.x+to.dx, y:part.box.y+to.dy }, lane = ticketLanePartId(to.station)
    // A car's station is its lane for the motion: `side` makes a change of station a nose-first move, since the next stage is below, not ahead.
    parts.push(part.data?.stage !== undefined ? { ...part, box, data:{ ...part.data, lane, home:inset+R.inset, side:true } }
      // The count stands free, as on the Small board: as a station's child it would become the anchor the station's own move is measured from.
      : part.kind === 'label' ? { ...part, box, parent:undefined } : { ...part, box })
  }
  let legendX = 20
  // Folded, the wide board has one row for every lane and names its lanes in its own legend.
  const shown = wide.legend ?? wide.lanes
  const legend = shown.map(lane => {
    const name = fit(names.get(lane.index) ?? '',(width-24)/shown.length-24,12,600)
    const entry = { index:lane.index, name, x:legendX }
    legendX += textAdvance(name,'words',600,12)+24
    return entry
  }).filter(entry => entry.x <= width-12)
  return { width, height:seatFoot(top), native:wide.native, at:now, parts, lanes, left:inset+12, pitch:cell,
    columns:TICKET_STAGES.map(() => ({ x:inset, w:cell })), headers, legend, folded:true, side:true, clashes:wide.clashes }
}

/** Reserve at least the shared project height, rounding Tickets content up to engine rows. */
export function projectPaneHeight(yard: Yard, width: number): number {
  const layout = neonTicketGrid(yard,width)
  const contentRows = Array.isArray(layout) ? layout.length : Math.ceil((layout.height-w.captionLimits.height) / w.paneRowPx)
  // T129: the caption strip is added after this, so the empty board still totals the bar's 16 rows.
  return Math.max(w.projectPaneMinHeight - w.captionLimits.height, contentRows * w.paneRowPx)
}

/** Hit targets for one independently mounted lane picture, in its own coordinates. */
export function ticketLaneScene(scene: TicketScene, index: number, inset = 0): Scene & { band: Pick<FleetLane, 'top' | 'height'> } {
  const lane = scene.lanes.find(l => l.index === index)!
  if (scene.folded) return { ...scene, band: { top:lane.top, height:lane.height } }
  const { offset, height } = ticketSlice(scene,index), shift = offset-inset
  const ids = new Set([ticketLanePartId(lane.id), ...lane.cars.flatMap(c => [c.partId,c.signalId,c.rider?.id])])
  const parts = scene.parts.filter(p => ids.has(p.id) || (p.parent !== undefined && ids.has(p.parent)))
    .map(p => ({ ...p, box:{ ...p.box,y:p.box.y-shift } }))
  return { width:scene.width,height:height+inset,
    parts, band: { top:lane.top-shift, height:lane.height } }
}
