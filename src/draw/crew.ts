import type { Crew, CrewBar, CrewChat, CrewLabel, CrewLayout, Stop } from '../../types/crew.ts'
import { crewLimits, crewWords as cw, critterLife, leadHat, moveTimes, paneRowPx, poseSecondMs, words } from '../words.ts'
import { clipCastName } from '../names.ts'
import { moveBegin, roofMove, seekOneShots, settledRoof, windowInk } from './moves.ts'
import { cueSession, type Cue } from './playlist.ts'
import { crossfade, living, loopTiming, tweenMs } from './life.ts'
import { colors as k, fonts, neonInk } from './looks.ts'
import { escapeNeon as esc, neonWriter } from './neon.ts'
import { tilePlate } from './cast.ts'
import { playAsking, playDirectorAction } from './poses.ts'
import { helperPose } from './helper.ts'
import { helperFlight } from './helper-hop.ts'
import type { HelperHopFrame } from '../helper-hops.ts'

const use = (id: string, attrs = '') => `<use href="#${id}"${attrs}/>`
const text = (s: string, x: number, y: number, ink: string, size = 11.5, weight = 400, mono = false) =>
  s ? `<text xml:space="preserve" x="${x}" y="${y}" fill="${ink}" font-size="${size}" font-weight="${weight}" font-family="${mono ? fonts.git : fonts.words}">${esc(s)}</text>` : ''
const outline = 'M1 0H10V-0.9H9.7V-1.8H11.3V-0.9H11V2.5H10V8H9V6H8V8H7V6H4V8H3V6H2V8H1V4H0V2H1Z'
const tones = { name: k.text, muted: k.muted, faint: k.faint, here: k.copper, wait: neonInk.wait, stop: neonInk.stop }
const labels = (parts: CrewLabel[]) => parts.map(({ value, x, y, tone, size, weight, mono }) => text(value, x, y, tones[tone], size, weight, mono)).join('')
const caption = crewLimits.caption
function drawMeter(bar?: CrewBar): string {
  if (!bar) return ''
  const { x, y, width, share } = bar
  const rect = (w: number, ink: string) => `<rect x="${x}" y="${y}" width="${w}" height="${crewLimits.meter.height}" fill="${ink}"/>`
  return rect(width, k.rail) + rect(width * share, k.sky)
}

/** `places` and `rails`: where each stop stood and each row's rail ran in the drawing before (T112); `out` collects this drawing's. */
type CrewClock = { now: number; still?: true; cue?: Cue; cues?:readonly Cue[]; before?: ReadonlyMap<string, CrewChat>; elapsed?: number
  helperHop?: HelperHopFrame
  places?: ReadonlyMap<string, string>; rails?: ReadonlyMap<string, string>; out?: { places: Map<string, string>; rails: Map<string, string> } }
function crewPose(writer: ReturnType<typeof neonWriter>, c?: CrewChat, clock?: CrewClock) {
  // T116: a chat whose role holds something holds it, waiting or not; the raised arm stays for a role without a profile.
  const held = c?.held, [ax, ay] = crewLimits.heldAnchor
  const arm = c?.state === 'waiting' && held === undefined ? 'cl-arm-r-up' : 'cl-arm-r'
  const face = c?.state === 'waiting' ? (c.red ? 'f-grump' : 'f-ask') : c?.state === 'dormant' ? 'f-shut' : 'f-open'
  const loop = (body: string) => writer.rider(`<g><g display="none"/><g>${body}</g></g>`)
  const hat = c?.root ? leadHat(held) : undefined
  if (c?.moveSince !== undefined) return loop(helperPose({ ...c, look:held },clock?.now ?? c.moveSince,!!clock && !clock.still,true,hat))
  if (c?.directorAction) return loop(clock && !clock.still
    ? playDirectorAction(true, dur => ' ' + loopTiming(clock.now, 0, dur * poseSecondMs), held).body
    : playDirectorAction(false, undefined, held).body)
  if (held && c?.state === 'waiting' && c.askSince !== undefined)
    return loop(playAsking(held, c.askSince, clock?.now ?? c.askSince, c.root, face, !!clock && !clock.still).body)
  const beret = hat ? use(hat) : ''
  const nightcap = c?.state === 'dormant' && c.nightcap && !beret ? use('h-night') : ''
  return writer.rider(`<g>${use('cl-body')}${beret}${use('cl-arm-l')}${use(arm)}${use(face)}${nightcap}${held ? use('p-' + held, ` transform="translate(${ax} ${ay}) scale(${crewLimits.heldScale}) translate(${-ax} ${-ay})"`) : ''}</g>`)
}
function critter(writer: ReturnType<typeof neonWriter>, x: number, feet: number, scale: number, id: string, c?: CrewChat, clock?: CrewClock) {
  const at = `transform="translate(${x} ${feet - 8 * scale}) scale(${scale})"`
  const vacant = `<path ${at} d="${outline}" fill="none" stroke="${k.muted}" stroke-width="${1 / scale}" stroke-dasharray="${4 / scale} ${3 / scale}"/>`
  let pose = c?.away ? '' : crewPose(writer,c,clock)
  if (clock && !clock.still && c?.moveSince === undefined && !c?.away && !c?.directorAction && !(c?.state === 'waiting' && c.askSince !== undefined && c.held)) {
    const old = clock.before?.get(id)
    const changed = c && old && !old.away && (old.state !== c.state || old.red !== c.red || old.tool !== c.tool)
    pose = living(pose, {id,now:clock.now,ref:writer.ref,large:scale >= critterLife.helperScale,sleep:c?.state === 'dormant',
      before:changed ? crewPose(writer,old) : undefined,elapsed:clock.elapsed})
  }
  const still = c?.away ? vacant : `<g ${at} shape-rendering="crispEdges">${pose}</g>`
  // T154: the chat whose question leaves (or whose answer returns) in this cue takes the same trip as on Tickets and the Yard, on its own roof.
  const cue = c && (clock?.cues?.find(cue => cueSession(cue) === c.session) ?? clock?.cue)
  if (!cue || !clock || cue.reduced || cue.move !== 'leap' && cue.move !== 'landing' || c.session === undefined || c.session !== cueSession(cue)) return still
  const feetX = x + 5.5 * scale, { tripLeft, tripSpan, tripClear } = crewLimits
  const roof = { x: feetX - tripLeft, w: tripSpan, feetX, y: feet + 33 * scale / 2, px: scale }
  const trip = roofMove(cue, clock.now, roof, roof.x - tripClear, undefined, writer.ref)
  // Away from its seat the chat leaves the dashed outline; a landing's is there from the start, a leap's from the moment it is gone.
  const hang = windowInk(cue, clock.now, cue.move === 'leap' ? trip.away : 0, trip.contact, vacant)
  return settledRoof(cue, clock.now, hang + trip.art + trip.feet + trip.settled, still)
}

/** Only the stop's occupant (or empty seat). No travel cues or transitions in the words list. */
export function crewFigure(chat: CrewChat, cell: number, now?: number) {
  const { figureColumns, figureRows, x, footInset, scale } = crewLimits.list
  const width = Math.floor(figureColumns * cell), height = figureRows * paneRowPx
  const writer = neonWriter('full')
  const seat = chat.state === 'waiting' ? { ...chat, away: true } : chat
  const art = critter(writer, x, height - footInset, scale, chat.id, seat, now === undefined ? undefined : { now })
  const source = writer.finish(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs/>${art}</svg>`)
  return { source, width, height }
}

function toolTile(x: number, y: number, size: number, tool: string, running: boolean): string {
  return tilePlate(x, y, size, size >= 16 ? 4 : 3) + `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size >= 16 ? 4 : 3}" fill="${running ? k.toolRunning : k.toolRest}" stroke="${running ? k.sky : k.line}" stroke-width="1.2"/>`
    + use(`i-${tool}`, ` x="${x + 2}" y="${y + 2}" width="${size - 4}" height="${size - 4}" stroke="${running ? k.sky : k.usedIcon}"`)
}

const signal = (x: number, feet: number, red: boolean) => use('sig-head', ` x="${x}" y="${feet}"`)
  + `<circle cx="${x}" cy="${feet - 14.5}" r="2.6" fill="${red ? neonInk.stop : k.line}"/><circle cx="${x}" cy="${feet - 6}" r="2.6" fill="${red ? k.line : neonInk.wait}"/>`

function helperSeats({scale,hand,tile}: CrewLayout, stop: Stop) {
  const size = scale - 1
  const first = stop.x + 8 + 11 * scale + hand + tile + (stop.chat.state === 'waiting' ? 16 : 0) + 7
  return Array.from({ length:stop.helpers }, (_, i) => {
    const actor = stop.chat.helperActors?.[i]
    return { actor, index:i, x:first + i * (11 * size + 2), size, name:actor && clipCastName(actor,crewLimits.helperTitleChars) }
  })
}

function group(writer: ReturnType<typeof neonWriter>, layout: CrewLayout, stop: Stop, clock?: CrewClock): string {
  const { chat: c, moreHelpers } = stop, { scale, tile, hand } = layout
  const x = stop.x + 8, feet = stop.y - 1
  const body = 11 * scale, height = 8 * scale
  const ty = feet - height + Math.round((height - tile) / 2) + 2
  let right = x + body + hand + tile
  const held = (chat: CrewChat) => toolTile(x + body + hand, ty, tile, chat.tool, chat.state === 'working' && !chat.strays.length)
  let art = held(c)
  const old = clock?.before?.get(c.id)
  if (old && (old.tool !== c.tool || old.state !== c.state) && clock?.elapsed !== undefined) art = crossfade(art,held(old),clock.elapsed)
  if (c.platform) {
    const left = x - 5, end = x + 46, top = feet - 12
    art = `<path d="M${left + 4} ${feet}V${top}H${end - 4}V${feet}M${left} ${top}H${end}" fill="none" stroke="${k.rail}" stroke-width="1.5"/>`
      + critter(writer, x, top, scale, c.id, c, clock) + art
  } else art = critter(writer, x, feet, scale, c.id, c, clock) + art
  if (c.state === 'dormant') art += use('zed', ` x="${right - tile / 2 - 2}" y="${ty - 7}"`)
  if (c.state === 'waiting') {
    if (c.wait !== undefined || !c.strays.length) art += signal(right + 10.5, feet, c.red)
    right += 16
  }
  for (const seat of helperSeats(layout,stop)) {
    const {actor,index,size,x,name} = seat
    right = x + 11 * size
    if (actor && clock?.helperHop?.onBar.has(actor.id)) continue
    const helper = actor?.moveSince === undefined ? critter(writer, x, feet, size, actor?.id ?? c.id + ':' + index, undefined, clock)
      : `<g transform="translate(${x} ${feet - 8 * size}) scale(${size})" shape-rendering="crispEdges">${writer.rider(
        '<g><g display="none"/><g>' + helperPose(actor,clock?.now ?? actor.moveSince,!!clock && !clock.still,true) + '</g></g>')}</g>`
    art += name === undefined ? helper : `<g><title>${esc(name)}</title>${helper}</g>`
  }
  if (moreHelpers) art += text(moreHelpers, right + 3, feet - 2, k.muted, 10.5)
  return art
}

const ring = (x: number, y: number, ink: string = k.rail, dash = false) =>
  `<circle cx="${x}" cy="${y}" r="3.2" fill="${k.canvas}" stroke="${ink}" stroke-width="1.5"${dash ? ' stroke-dasharray="2 2"' : ''}/>`
const buffer = (x: number, y: number, ink: string = k.rail) => `<rect x="${x}" y="${y - 7}" width="4" height="14" rx="1" fill="${ink}"/>`
const dashed = (d: string, from?: string, elapsed?: number) => path(d, `fill="none" stroke="${k.siding}" stroke-width="1.5" stroke-dasharray="3 3"`, from, elapsed)
const travelDuration = `dur="${moveTimes.crewTravel / poseSecondMs}s"`
const travelEase = 'fill="freeze" calcMode="spline" keyTimes="0;1" keySplines=".42 0 .58 1"'
const travelTiming = (elapsed: number) => `${travelDuration} begin="${moveBegin(elapsed)}" ${travelEase}`

/** Seek cached rail and stop travel from its original start. */
export function seekCrewTravel(source: string, elapsed: number): string {
  return source.replace(/<animate(?:Transform)?\b[^>]*\/>/g, tag => {
    if (!tag.includes(travelDuration) || !tag.endsWith(`${travelEase}/>`)) return tag
    return elapsed < moveTimes.crewTravel ? tag.replace(/ begin="[^"]+"/, ` begin="${moveBegin(elapsed)}"`) : ''
  })
}

export function seekCrewFades(source: string, elapsed: number): string {
  return seekOneShots(source, elapsed, attrs => attrs.dur === `${tweenMs / poseSecondMs}s` && attrs.fill === 'freeze' &&
    (attrs.attributeName === 'opacity' && attrs.from !== undefined ||
      attrs.type === 'scale' && Number(attrs.values?.split(';')[1]?.split(' ')[1]) === critterLife.squash))
}

/** A path that drew another way before reshapes there in one Crew travel (T112), when both have the same commands. */
const reshaped = (d: string, from: string | undefined, elapsed = 0) =>
  from === undefined || from === d || from.replace(/[-\d.]+/g, '') !== d.replace(/[-\d.]+/g, '') ? ''
    : `<animate attributeName="d" values="${from};${d}" ${travelTiming(elapsed)}/>`
const path = (d: string, attrs: string, from?: string, elapsed?: number) => {
  const move = reshaped(d, from, elapsed)
  return move ? `<path d="${d}" ${attrs}>${move}</path>` : `<path d="${d}" ${attrs}/>`
}
type Rail = { d: string; from?: string }
const tracks = (paths: Rail[], elapsed?: number) => paths.map(r => path(r.d, `fill="none" stroke="${k.sleepers}" stroke-width="10" stroke-dasharray="2 8"`, r.from, elapsed)).join('')
  + paths.map(r => path(r.d, `fill="none" stroke="${k.bed}" stroke-width="5" stroke-linecap="round"`, r.from, elapsed)).join('')
  + paths.map(r => path(r.d, `fill="none" stroke="${k.rail}" stroke-width="1.5" stroke-linecap="round"`, r.from, elapsed)).join('')

export function drawCrew(crew: Crew, layout: CrewLayout, clock?: CrewClock): string {
  const { width, height, joint, start, middle, root, lines } = layout
  const writer = neonWriter('full')
  // Finish changing height outside the stop boxes, then enter on the row's rail.
  const approach = start - 12
  const origin = { x:joint, y:middle }
  const fan = (from: typeof origin, y: number, end: number, entry = approach) => {
    const bend = (from.x+entry)/2
    return `M${from.x} ${from.y}C${bend} ${from.y} ${bend} ${y} ${entry} ${y}H${end}`
  }
  const elapsed = clock?.elapsed
  // T112 (M4): what stood elsewhere in the drawing before travels here; the keys are the stop's chat and the row's first stop (or branch).
  const rail = (key: string, d: string): Rail => {
    clock?.out?.rails.set(key, d)
    return { d, from: clock?.rails?.get(key) }
  }
  const travel = (key: string, x: number, y: number) => {
    clock?.out?.places.set(key, `${x} ${y}`)
    const was = clock?.places?.get(key)?.split(' ').map(Number)
    return !was || was[0] === x && was[1] === y ? '' : `<animateTransform attributeName="transform" type="translate" values="${was[0] - x} ${was[1] - y};0 0" ${travelTiming(elapsed ?? 0)}/>`
  }
  const rails = root === undefined ? [] : [rail('root', `M20 ${middle}H${joint}`)]
  let notes = 0
  let buffers = '', stops = ''
  let crossing = ''

  function stop(at: Stop, isSiding = false): string {
    const { chat: c, x, y, textX, groupWidth, chip } = at
    const flight = clock?.helperHop
    if (flight?.active) {
      const seat = helperSeats(layout, at).find(s => s.actor?.id === flight.active?.actor.id)
      if (seat) crossing = helperFlight(flight, 'crew', { x: seat.x + 5.5 * seat.size, y: y - 1, scale: seat.size },
        { width, height, caption: layout.captionBounds }, clock.now, writer.ref)
    }
    const tools = at.slim ? '' : c.tools.map(([tool, n], i) => `<g><title>${esc(cw.used(tool, n))}</title>${toolTile(textX + i * 16, y + 3, 13, tool, false)}</g>`).join('')
    const underline = c.root && !isSiding ? `<line x1="${x + 4}" y1="${y}" x2="${x + 8 + groupWidth + 4}" y2="${y}" stroke="${k.copper}" stroke-width="3"/>` : ''
    const ticket = chip === undefined ? '' : `<rect x="${chip.x}" y="${chip.y - 9.5}" width="${chip.width}" height="12" rx="3" fill="${k.band}" stroke="${k.line}"/>`
      + text(chip.id, chip.x + 4, chip.y, k.muted, 10.5, 400, true)
    return `<g data-chat="${esc(c.id)}">${travel(c.id, x, y)}<title>${esc(at.hover)}</title>${tools}${underline}`
      + ring(x, y, isSiding ? k.siding : c.shared ? neonInk.wait : k.rail, isSiding)
      + group(writer, layout, at, clock ?? (crew.at === undefined ? undefined : { now:crew.at, still:true })) + ticket + drawMeter(at.bar) + labels(at.labels) + '</g>'
  }

  if (root) stops += stop(root)
  for (const line of lines) {
    const { y, end } = line
    if (line.kind === 'note') {
      const key = 'note:' + notes++, r = rail(key, fan(line.from, y, end, line.from.entry)), move = travel(key + ':end', end, y)
      buffers += dashed(r.d, r.from, elapsed) + (move ? `<g>${move}${buffer(end, y, k.siding)}</g>` : buffer(end, y, k.siding))
      stops += `<g>${travel(key, line.x, y)}<title>${esc(line.hover)}</title>` + ring(line.x, y, k.siding, true) + labels(line.labels) + '</g>'
      continue
    }
    // CR6: a row started by a chat that is not the root leaves that chat's row.
    const leaves = line.kind === 'unmanned' || line.from === undefined ? undefined : fan(line.from, y, end, line.from.entry)
    const key = 'row:' + (line.kind === 'unmanned' ? line.branch.branch : line.stops[0]?.chat.id)
    // T122: a line that goes on to its children has no buffer at its end.
    const ends = (ink?: string) => { if (line.kind !== 'unmanned' && line.onward) return ''; const move = travel(key, end, y); return move ? `<g>${move}${buffer(end, y, ink)}</g>` : buffer(end, y, ink) }
    if (line.kind === 'family') {
      rails.push(rail(key, leaves ?? fan(origin, y, end)))
      buffers += ends()
      for (const at of line.stops) stops += stop(at, at.chat.strays.length > 0)
    } else if (line.kind === 'stray') {
      // CR2: a chat not started from here still hangs from the root, by a dashed neutral line.
      const r = rail(key, leaves ?? (root ? fan(origin, y, end) : `M${approach} ${y}H${end}`))
      buffers += dashed(r.d, r.from, elapsed) + ends(k.siding)
      for (const at of line.stops) stops += stop(at, true)
    } else {
      const r = rail(key, root ? fan(origin, y, end) : `M${start} ${y}H${end}`)
      buffers += dashed(r.d, r.from, elapsed) + ends(k.siding)
      stops += `<g data-chat="${esc(key)}">${travel(key + ':stop', start, y)}<title>${esc(line.hover)}</title>` + ring(start, y, k.siding, true) + labels(line.labels) + '</g>'
    }
  }
  const footer = height - 14
  // T111 F1: a zero is never said: no "0 gone quiet", and no stub when the footer has nothing to count.
  // T492: crewFooter (src/layout/crew.ts) says where these words stand, for the press on "+N more".
  const totals = [crew.gone > 0 && cw.gone(crew.gone), crew.staleBranches && cw.unmanned(crew.staleBranches),
    layout.more && notes === 0 && cw.moreRows(layout.more)].filter(Boolean).join(words.separator)
  if (totals) {
    buffers += buffer(20, footer, k.siding) + dashed(`M24 ${footer}H62`)
    stops += (crew.gone > 0 ? use('zed', ` x="70" y="${footer - 3}"`) : '') + text(totals, 82, footer + 4, k.faint)
  }
  return writer.finish(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs/><rect width="${width}" height="${height}" fill="${k.canvas}"/><rect width="${width}" height="${height}" fill="url(#dots)"/>`
    + tracks(rails, elapsed) + buffers + stops + text(cw.header, caption.x, caption.baseline, k.faint, caption.font, caption.weight)
    + (crew.chats.length || crew.unmanned.length ? '' : text(cw.empty, 20, middle, k.muted)) + crossing + '</svg>')
}

/** The host plays SMIL on a plain picture. Only this transparent companion receives pointer events. */
export function crewHover(layout: CrewLayout, onBar?: ReadonlySet<string>): string {
  const { width,height,root,lines } = layout
  const hit = (x: number, y: number, w: number, h: number, label: string) =>
    `<rect x="${x}" y="${y}" width="${Math.max(0,Math.min(w,width-x))}" height="${h}" fill="none" pointer-events="all"><title>${esc(label)}</title></rect>`
  const stop = (s: Stop) => {
    const top = Math.min(s.y - layout.scale*8,s.labels[0].y-12) - (s.chat.platform ? 12 : 0)
    return hit(s.x-4,top,s.textX+s.room-s.x+4,s.y+16-top,s.hover)
      + (s.slim ? [] : s.chat.tools).map(([tool,n],i) => hit(s.textX+i*16,s.y+3,13,13,cw.used(tool,n))).join('')
      + helperSeats(layout,s).map(({actor,x,size,name}) => name && (!actor || !onBar?.has(actor.id)) ? hit(x,s.y-1-8*size,11*size,8*size,name) : '').join('')
  }
  const body = (root ? stop(root) : '') + lines.map(l => l.kind === 'note' ? hit(l.x-4,l.y-28,l.end-l.x+4,32,l.hover) : l.kind === 'unmanned' ?
    hit(layout.start-4,l.y-28,l.end-layout.start+4,32,l.hover) : l.stops.map(stop).join('')).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`
}
