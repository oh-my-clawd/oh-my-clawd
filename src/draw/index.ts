import type { Box, Part, Scene } from '../../types/scene.ts'
import { carSpotBox, CELL, sidingCountSpot, type Cell } from '../answering.ts'
import { cast, codexCastUsed } from './cast.ts'
import { codexPet } from './codex-pet.ts'
import type { CodexAction } from '../words.ts'
import { roleArt } from './role-art.ts'
import { colors, fonts, neonInk, neonLaneColor, partLook, textLook } from './looks.ts'
import { neonWriter, escapeNeon, type Glow, type TicketDrawing } from './neon.ts'
import { TICKET_STAGES } from '../../types/tickets.ts'
import { captionLimits, critterLife, logWords, paneRowPx, raceCar, tallCard, ticketCard, ticketFacts, ticketFold, ticketLane, ticketSiding, ticketStage, ticketTab, ticketWelcome, pictureLimit, waitIsRed } from '../words.ts'
import { drawTicketFoot, emptyCaption, glassPill, type CaptionLine } from '../caption.ts'
import { raceSignalShift, ticketLanePartId, ticketSlice } from '../ticket-geometry.ts'
import { lifeFrozen } from './life.ts'
import { metrics } from '../layout/metrics.ts'
import { motion, plainFade } from './motion.ts'
import type { Clock, Motion } from './motion.ts'
import { roofHandoff, roofMove, settledRoof, timedSwap, bump, liveRing, moveBegin } from './moves.ts'
import { visitsRoof, type Cue } from './playlist.ts'
import { ticketRiderArt } from './ticket-rider.ts'
import { helperFlight } from './helper-hop.ts'
import type { HelperHopFrame } from '../helper-hops.ts'
import type { TicketWelcomeCopy } from '../layout/tickets.ts'

export type { Clock } from './motion.ts'

function escape(value: unknown): string {
  return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&apos;')
}

/** Resolve presentation here, preserving the board's attribute order. */
function drawingAttributes(part: Part) {
  const data = part.data ?? {}
  const {tag,role,mono,plain,identity,laneIndex,uncommitted,yours,large,agent,transform,...geometry} = data
  if (tag === 'g') return {}
  if (tag === 'text' || tag === 'tspan') {
    const {x,y,'font-size':size,'font-weight':weight,'text-anchor':anchor,...rest} = geometry
    return {...(tag==='text'?{x,y}:{}),fill:textLook(part.state ?? 'detail'),'font-size':size,'font-weight':weight,
      ...(tag==='text'?{'font-family':mono?fonts.git:fonts.words,'text-anchor':anchor}:mono?{'font-family':fonts.git}:{}),...rest}
  }
  const look = partLook(String(role),part.state,data)
  const pose = transform === undefined ? {} : {transform}
  if (tag === 'path') return {d:geometry.d,fill:'none',...pose,...look}
  if (tag === 'circle' && role === 'lever-knob') {
    const {fill,...outline}=look
    return {...geometry,fill,...pose,...outline}
  }
  return {...geometry,...look,...pose}
}

/** One part and all it holds, or every part of the scene, as SVG elements. */
function partsWriter(scene: Scene, mode: 'shipped' | undefined, moves?: Motion) {
  const children = new Map<string | undefined, typeof scene.parts>()
  const ids = new Map<string, Part>()
  for (const part of scene.parts) {
    if (ids.has(part.id)) throw new Error(`Duplicate scene id: ${part.id}`)
    ids.set(part.id,part)
    const list = children.get(part.parent) ?? []
    list.push(part); children.set(part.parent,list)
  }
  function one(part: Part): string {
    if(part.data?.plain)return escape(part.words?.join('')??'')
    const tag = part.data?.tag
    const attrs = drawingAttributes(part)
    if (!['g','rect','circle','line','path','use','text','tspan'].includes(String(tag))) throw new Error(`Unsupported scene primitive: ${tag}`)
    const attributes = Object.entries(attrs).map(([k,v]) => ` ${k}="${escape(v)}"`).join('')
    const title = part.title ? `<title>${escape(part.title)}</title>` : ''
    const isText = tag === 'text' || tag === 'tspan'
    const content = moves === undefined && typeof part.data?.codexSince === 'number'
      ? `<g transform="${children.get(part.id)![0].data!.transform}">${codexPet({ action:part.data.codexAction as CodexAction, since:part.data.codexSince },part.data.codexSince,false)}</g>`
      : isText && !children.has(part.id) ? escape(part.words?.join('') ?? '') : render(part.id,isText ? '' : '\n')
    // Preserve run boundaries: SVG otherwise strips the spaces measured by layout.
    const space = isText ? ' xml:space="preserve"' : ''
    const identity = mode === 'shipped' ? '' : ` data-part="${escape(part.id)}"`
    const node = `<${tag}${identity}${space}${attributes}>${tag === 'g' ? title : ''}${content}${moves?.inside.get(part.id) ?? ''}</${tag}>`
    return (moves?.before.get(part.id) ?? '') + (title && tag !== 'g' ? `<g>${title}${node}</g>` : node) + (moves?.after.get(part.id) ?? '')
  }
  function render(parent?: string, separator = '\n'): string {
    const list = children.get(parent) ?? []
    // What rolls is drawn last among its fellows (0.9.4), so a moving plate covers what it passes.
    const front = moves?.front
    const ordered = parent === undefined && front?.size ? [...list.filter(p => !front.has(p.id)), ...list.filter(p => front.has(p.id))] : list
    return ordered.map(one).join(separator)
  }
  return (only?: string) => only === undefined ? render() : one(ids.get(only)!)
}

/**
 * A scene is already laid out. Drawing never consults fixtures or the engine.
 * With a clock the picture moves (DESIGN.md section 6); without one it is the still.
 */
export function draw(scene: Scene | string[], options: { mode?: 'shipped'; clock?: Clock; allRiders?:boolean } = {}): string {
  if (Array.isArray(scene)) return '' // LAYOUT §13: native pane text, no SVG.
  const picture = (moves?: Motion) => {
    const before = moves?.ghosts.length ? partsWriter(options.clock!.before!,options.mode) : undefined
    const ghosts = (moves?.ghosts ?? []).map(ghost => `\n<g opacity="0">${ghost.fade}${before!(ghost.id)}</g>`).join('')
    const body = partsWriter(scene, options.mode, moves)()+ghosts
    const roles = Object.entries(roleArt).filter(([name]) => body.includes('href="#role-'+name+'-')).map(([,role]) => role.defs).join('') + codexCastUsed(body)
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}" font-family="${escape(fonts.words)}" font-size="${metrics.detail.defaultSize}" fill="${colors.muted}" text-anchor="start">\n${cast}${roles ? '<defs>'+roles+'</defs>' : ''}\n${body}\n</svg>\n`
  }
  if (!options.clock) return picture()
  // The neon writer takes the riders from this intermediate drawing, shares
  // their geometry, then measures the actual pane and each lane on its ladder.
  if (options.allRiders) return picture(motion(scene,options.clock,Infinity,Infinity))
  let moves = motion(scene, options.clock), svg = picture(moves)
  // A busy yard must still fit the pane: drawn-pose actions go first, and a critter without one keeps its bob.
  for (let pass = 0; pass < 3 && svg.length > sourceBudget && moves.actionSize > 0; pass++) {
    moves = motion(scene, options.clock, Math.max(0, moves.actionSize - (svg.length - sourceBudget) - 1024))
    svg = picture(moves)
  }
  return svg
}

/** The pane takes at most this many characters of SVG (hooks/picture.ts refuses more). */
export const sourceBudget = pictureLimit.characters
const LEAN_AT = Math.floor(sourceBudget * pictureLimit.leanFraction)
type PictureEvent = { id: string; lane: number; size: number; live: boolean; roofCue?: boolean }
type LaneShot = { lane?: number; source: string; still?: boolean }
type RenderTicket = (lane: number | undefined, glow: Glow, omitted: ReadonlySet<string>, poses: boolean, hold?: boolean, riderLimit?: number) => string

/** Measure serialized candidates, never estimates. A split resets the ladder
 * for each lane. A go-live event survives while any other event can be dropped.
 * S1: past ticketTab.holdRidersAt, riders outside the move hold still. */
export function fitTicketPictures(lanes: number[], events: PictureEvent[], render: RenderTicket, moving = true,
  riderCount?: (lane: number | undefined) => number, renderStill?: RenderTicket): LaneShot[] {
  function fit(lane: number | undefined, paint = render, candidates = events): LaneShot | undefined {
    const omitted = new Set<string>()
    let source = paint(lane,'full',omitted,true)
    if (source.length <= LEAN_AT) return { lane, source }
    source = paint(lane,'lean',omitted,true)
    const ranked = candidates.filter(e => lane === undefined || e.lane === lane)
      .sort((a,b) => Number(a.live)-Number(b.live) || b.size-a.size)
    if (ranked.length && source.length >= sourceBudget) {
      // Shared geometry makes a loop's isolated length a poor estimate of what
      // removing it saves. Try single omissions, retaining the shortest result.
      const eligible=ranked.filter(e=>e.live===ranked[0].live)
      let best: {id:string;source:string}|undefined
      for (const e of eligible) {
        const candidate=paint(lane,'lean',new Set([e.id]),true)
        if (!best || candidate.length<best.source.length) best={id:e.id,source:candidate}
      }
      omitted.add(best!.id)
      source=best!.source
    }
    if (moving && riderCount !== undefined && source.length > ticketTab.holdRidersAt) {
      // R7: measure the serialized picture with still riders first. Keep as
      // many moving riders as can play below the hold threshold.
      let best = paint(lane,'lean',omitted,true,true,0)
      if (best.length < sourceBudget) {
        let low = 0, high = riderCount(lane)
        while (low < high) {
          const middle = Math.ceil((low+high)/2)
          const candidate = paint(lane,'lean',omitted,true,true,middle)
          if (candidate.length <= ticketTab.holdRidersAt) { low = middle; best = candidate }
          else high = middle-1
        }
        return { lane, source:best }
      }
    }
    let poses = true
    if (lane !== undefined && source.length >= sourceBudget) source = paint(lane,'lean',omitted,poses = false)
    if (source.length >= sourceBudget) return undefined
    // S1: near the limit, hold riders outside the move, including ordinary rolls.
    if (moving && source.length > ticketTab.holdRidersAt) source = paint(lane,'lean',omitted,poses,true)
    return source.length < sourceBudget ? { lane, source } : undefined
  }
  if (renderStill) {
    // Only the destination without transition art decides whether to split.
    const still = fit(undefined,renderStill,[])
    if (still) {
      const whole = fit(undefined,render,events.filter(e => e.id === 'fold-leaving' || e.roofCue))
      if (whole) return [whole]
      const held = renderStill(undefined,'lean',new Set(),true,true,0)
      return [{ source:held.length < sourceBudget ? held : still.source, still:true }]
    }
  } else {
    const whole = fit(undefined)
    if (whole) return [whole]
  }
  const shots: LaneShot[] = []
  for (const lane of lanes) {
    const shot = fit(lane)
    const still = !shot && renderStill && fit(lane,renderStill,[])
    if (shot) shots.push(shot)
    else if (still) shots.push({ ...still, still:true })
    else return []
  }
  return shots
}

export type TicketRailSlide = { at: number; from: number; to: number }
export type TicketSeatFade = { before: TicketDrawing; at: number }
export type TicketClock = { now: number; seconds: number; until?:number; viewportHeight?:number; before?: TicketDrawing; changedAt?: number; cue?: Clock['cue']; poseLimit?: number; helperHop?: HelperHopFrame;
  cues?:readonly Cue[]; cueOrigins?:ReadonlyMap<Cue,TicketDrawing>;
  transitions?:readonly { before:TicketDrawing; at:number }[];
  railSlides?: ReadonlyMap<number, TicketRailSlide>
  seatFade?: TicketSeatFade
}

// For a cue the working mark can change later, at roof contact. Its envelope
// is sought from the same source start as the car, even before contact.
function trailTransition(worked: boolean, working: boolean, elapsed: number, start = 0) {
  if (lifeFrozen() || worked === working || elapsed < 0 || elapsed >= start + critterLife.trailFadeMs) return
  const duration = start + critterLife.trailFadeMs
  const values = start ? `values="${+worked};${+worked};${+working}" keyTimes="0;${+(start/duration).toFixed(7)};1"` : `from="${+worked}" to="${+working}"`
  return {to:+working,animation:`<animate attributeName="opacity" ${values} dur="${duration/1000}s" begin="${moveBegin(elapsed)}" fill="freeze"/>`}
}

/** Paint the cover on the hover layer, leaving the board's drawing and motion clock alone. */
export function drawTicketSheet(hover: string, width: number, band: { top: number; bottom: number; lane: number }, footPx = Infinity): string {
  const { insetPx, radiusPx } = ticketLane
  const ink = neonInk.lanes[band.lane % neonInk.lanes.length]
  const bottom = Math.min(band.bottom, footPx - ticketFacts.edgePx / 2)
  if (bottom <= band.top) return hover
  const cover = `<rect data-ticket-sheet="true" x="${insetPx}" y="${band.top}" width="${width-2*insetPx}" height="${bottom-band.top}" rx="${radiusPx}" fill="${colors.canvas}" stroke="${ink}" stroke-opacity="${ticketFacts.edgeOpacity}" stroke-width="${ticketFacts.edgePx}"/>`
  if (hover.length + cover.length >= sourceBudget) return hover
  return hover.replace(/<\/svg>\s*$/, cover + '</svg>')
}

export function ticketCardArt(frame: Box & { pointer?: { x: number; h: number } }, lane: number,
  buttons: readonly { column: number; columns: number; y: number; label: string }[], cell: number) {
  const { x, y, w, h, pointer } = frame
  const right = x + w, bottom = y + h, radius = Math.min(ticketLane.radiusPx, w / 2, h / 2)
  const n = (px: number) => +px.toFixed(3)
  const pair = (x: number, y: number) => `${n(x)} ${n(y)}`
  const corner = (x: number, y: number) => `A${n(radius)} ${n(radius)} 0 0 1 ${pair(x,y)}`
  const base = pointer && Math.min(right - radius, Math.max(x + radius + ticketCard.pointer, pointer.x + ticketCard.pointer / 2))
  const hook = pointer && base !== undefined ? `H${n(base)}L${pair(pointer.x,bottom + pointer.h)}L${pair(base - ticketCard.pointer,bottom)}` : ''
  const d = `M${pair(x + radius,y)}H${n(right - radius)}${corner(right,y + radius)}V${n(bottom - radius)}${corner(right - radius,bottom)}`
    + `${hook}H${n(x + radius)}${corner(x,bottom - radius)}V${n(y + radius)}${corner(x + radius,y)}Z`
  return `<path data-ticket-card="true" d="${d}" fill="${colors.canvas}" stroke="${neonLaneColor(lane)}" stroke-opacity="${ticketFacts.edgeOpacity}" stroke-width="${ticketFacts.edgePx}" stroke-linejoin="round"/>`
    + ticketCardPills(buttons, cell)
}

/** T469: the tall card and the "+N more" list, in pane pixels: the frame as the one-line card's, a soft box per answer or listed
 *  ticket (`held` gets the amber pill edge), the pill row and the pointer to the picked car. Pills whose word is native pass label ''. */
export function overlayCardArt({ frame, lane, soft, held, pills = [], cell = CELL.width, pointer }: { frame: Box; lane: number
  soft: readonly { key: string; y: number; h: number }[]; held?: string; pills?: readonly { column: number; columns: number; y: number; label: string }[]
  cell?: number; pointer?: { x1: number; y1: number; x2: number; y2: number } }) {
  const n = (px: number) => +px.toFixed(3)
  const ink = neonLaneColor(lane), edge = `stroke="${ink}" stroke-opacity="${ticketFacts.edgeOpacity}"`
  const { answerInset: inset, answerTrim: trim, answerRadius: rx } = tallCard
  const defs = soft.length ? `<defs><linearGradient id="card-soft" x2="0" y2="1"><stop stop-color="#fff" stop-opacity="${tallCard.answerTop}"/>`
    + `<stop offset="1" stop-color="#fff" stop-opacity="${tallCard.answerBottom}"/></linearGradient></defs>` : ''
  const line = pointer ? `<line x1="${n(pointer.x1)}" y1="${n(pointer.y1)}" x2="${n(pointer.x2)}" y2="${n(pointer.y2)}" ${edge} stroke-width="${tallCard.pointerPx}"/>`
    + `<circle cx="${n(pointer.x2)}" cy="${n(pointer.y2)}" r="${tallCard.dotRadius}" fill="${ink}"/>` : ''
  const card = `<rect data-ticket-card="true" x="${n(frame.x)}" y="${n(frame.y)}" width="${n(frame.w)}" height="${n(frame.h)}" rx="${Math.min(ticketLane.radiusPx, frame.w / 2, frame.h / 2)}"`
    + ` fill="${colors.canvas}" ${edge} stroke-width="${ticketFacts.edgePx}"/>`
  const boxes = soft.map(({ key, y, h }) => `<rect data-soft-row="${escapeNeon(key)}" x="${n(frame.x + inset)}" y="${n(y + trim / 2)}" width="${n(frame.w - 2 * inset)}"`
    + ` height="${n(h - trim)}" rx="${rx}" fill="url(#card-soft)" stroke="${key === held ? neonInk.wait : neonInk.cool}" stroke-opacity="${key === held ? tallCard.heldEdgeOpacity : tallCard.answerEdgeOpacity}" stroke-width="1"/>`).join('')
  return defs + line + card + boxes + ticketCardPills(pills, cell)
}

export function ticketCardPills(buttons: readonly { column: number; columns: number; y: number; label: string }[], cell: number) {
  const px = (value: number) => +value.toFixed(3)
  return buttons.map(button => glassPill(px(button.column * cell), px(button.y), px(button.columns * cell), button.label)).join('')
}

function welcomeWords(copy: TicketWelcomeCopy, x: number, center: number) {
  const { font, bold, lineHeight } = ticketWelcome
  const lines = copy.title.map(ink => ({ ink:escapeNeon(ink), fill:colors.text, weight:Number(bold) }))
  if (copy.command) {
    const { prefix, value, ownLine } = copy.command
    const code = `<tspan font-family="${fonts.git}" fill="${colors.text}">${escapeNeon(value)}</tspan>`
    const instruction = ownLine ? [escapeNeon(prefix.trimEnd()), code] : [escapeNeon(prefix) + code]
    lines.push(...instruction.map(ink => ({ ink, fill:colors.text, weight:400 })))
  }
  lines.push(...copy.detail.map(ink => ({ ink:escapeNeon(ink), fill:colors.muted, weight:400 })))
  return lines.map(({ ink, fill, weight }, i) => `<text xml:space="preserve" x="${x}" y="${center+(i-(lines.length-1)/2)*lineHeight}" dominant-baseline="central" fill="${fill}" font-size="${font}" font-weight="${weight}">${ink}</text>`).join('')
}

export function drawTicketsOff(width: number, height: number, caption: CaptionLine, copy: TicketWelcomeCopy) {
  const center = ticketLane.top + ticketWelcome.laneHeight / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${fonts.words}">`
    + `<rect width="${width}" height="${height}" fill="${colors.canvas}"/>${welcomeWords(copy,ticketLane.insetPx,center)}${drawTicketFoot(caption,width,height)}</svg>`
}

export function ticketWriter(scene: TicketDrawing, clock?: TicketClock, heldId?: string, caption:CaptionLine = emptyCaption,
  fadeCaption: boolean | number = false, alignRows = false, cardLane?: number, cell: Cell = CELL) {
  const events: PictureEvent[] = []
  const sidingCounts = scene.parts.filter(part => part.id.startsWith('more:') && part.data?.siding === true)
  // Blink seeks in float seconds, then truncates to microseconds. Keep a roof
  // loop on the new pose when that seek falls just short of a discrete beat.
  const deadline = clock?.until === undefined ? 0 : clock.until-clock.now
  const seekUs = Math.trunc(Math.fround(deadline/1000)*1e6)
  const seekLeadMs = deadline > 0 && seekUs < deadline*1000 ? 0.001 + (deadline*1000-seekUs)/1000 : 0
  const columnAt = (i: number) => scene.columns?.[i] ?? { x: scene.left+i*scene.pitch, w: scene.pitch }
  const headerY = scene.folded ? ticketLane.top : ticketStage.top
  const elapsed = clock && clock.changedAt !== undefined ? clock.now-clock.changedAt : Infinity
  const foldChanged = clock?.before && !!clock.before.folded !== !!scene.folded
  const isFolding = foldChanged && !clock?.cue?.reduced && elapsed >= 0 && elapsed < ticketFold.durationMs
  const foldTime = `dur="${ticketFold.durationMs/1000}s" begin="${moveBegin(elapsed)}" fill="freeze"`
  const foldShift = (dx:number,dy:number) => dx || dy
    ? `<animateTransform attributeName="transform" type="translate" from="${dx} ${dy}" to="0 0" ${foldTime}/>` : ''
  const foldFade = (from:number,to:number) => `<animate attributeName="opacity" from="${from}" to="${to}" ${foldTime}/>`
  const slideRail = (lane: number, ink: string, still: boolean) => {
    if (!clock || still || !ink) return ink
    const slide = clock.railSlides?.get(lane)
    if (!slide) return ink
    const elapsed = clock.now - slide.at
    if (elapsed >= ticketCard.railSlideMs) return ink
    return `<g><animateTransform attributeName="transform" type="translate" from="0 ${slide.from - slide.to}" to="0 0" dur="${ticketCard.railSlideMs / 1000}s" begin="${moveBegin(elapsed)}" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="${ticketCard.railEaseOut}"/>${ink}</g>`
  }
  const motionInk = clock?.before && !foldChanged && !clock.cue?.reduced ? motion(scene,clock) : undefined
  let departingStacks = motionInk?.stackFade ? clock?.before : undefined
  const merge = <T,>(target:Map<string,T>, source:Map<string,T>) => {
    for (const [id,ink] of source) target.set(id,ink)
  }
  if (motionInk && clock?.transitions) for (const {before,at} of clock.transitions.slice(1)) {
    const other = motion(scene,{...clock,before,changedAt:at})
    merge(motionInk.inside,other.inside)
    merge(motionInk.travel,other.travel)
    merge(motionInk.lettering,other.lettering)
    merge(motionInk.carWidths,other.carWidths)
    merge(motionInk.laneShifts,other.laneShifts)
    merge(motionInk.laneHeights,other.laneHeights)
    if (other.releasingPair) motionInk.releasingPair = true
    if (other.stackFade) { motionInk.stackFade = other.stackFade; departingStacks = before }
    for (const id of other.front) motionInk.front.add(id)
    for (const ghost of other.ghosts) if (!motionInk.ghosts.some(g => g.id === ghost.id)) motionInk.ghosts.push(ghost)
  }
  const before = clock?.before
  const cues=clock?.cues ?? (clock?.cue ? [clock.cue] : [])
  const activeCue=clock?.cue ?? cues[0]
  const cars=scene.lanes.flatMap(l => l.cars)
  const seatFade = clock?.seatFade
  const seatElapsed = seatFade ? clock!.now - seatFade.at : 0
  const oldSeats = seatFade?.before.lanes.flatMap(lane => lane.cars) ?? []
  const arriving = seatFade ? new Set(cars.filter(car => !oldSeats.some(old => old.partId === car.partId)).map(car => car.partId)) : undefined
  const leaving = oldSeats.filter(car => !cars.some(next => next.partId === car.partId))
  const smallCars = scene.parts.filter(part => part.id.startsWith('fold-car:'))
  const oldSmallCars = (seatFade?.before ?? departingStacks)?.parts.filter(part => part.id.startsWith('fold-car:')) ?? []
  const seatArrives = seatFade ? plainFade(seatElapsed, 0, 1) : ''
  const seatLeaves = seatFade ? plainFade(seatElapsed, 1, 0) : ''
  const visits = new Map<TicketDrawing['lanes'][number]['cars'][number],{cue:Cue; oldHost?:typeof cars[number]; dispatch:boolean; cueEvent:PictureEvent}>()
  for (const cue of cues) {
    if (!visitsRoof(cue)) continue
    const host = cars.find(c => c.id===cue.ticket) ?? (cue.event.kind==='live' ?
      scene.folded ? cars.find(c => c.stage==='live' && c.laneName===cue.event.name)
        : scene.lanes.find(l => l.name===cue.event.name)?.cars.find(c => c.stage==='live') : undefined)
    const origin = clock?.cueOrigins?.get(cue) ?? before
    const oldHost = cue.from === undefined ? undefined : origin?.lanes.flatMap(l => l.cars).find(c => c.id === cue.from)
    const dispatch = cue.event.kind === 'newcomer'
    if (!host || !(cue.move === 'hop' ? oldHost && (host.rider || oldHost.rider) : host.rider || cue.event.kind === 'live' || dispatch)) continue
    const cueEvent = {id:cue.event.id,lane:host.lane,size:0,live:cue.event.kind==='live',roofCue:true}
    visits.set(host,{cue,oldHost,dispatch,cueEvent})
    events.push(cueEvent)
  }
  const fading = new Map(motionInk?.ghosts.map(g => [g.id,g.fade]))
  const previousCars = new Map(before?.lanes.flatMap(l => l.cars.map(c => [c.partId,c] as const)))
  for (const transition of clock?.transitions?.slice(1) ?? []) for (const lane of transition.before.lanes)
    for (const car of lane.cars) if (fading.has(car.partId)) previousCars.set(car.partId,car)
  if (isFolding) {
    const kept = new Set(cars.map(c => c.partId))
    for (const [id] of previousCars) if (!kept.has(id)) fading.set(id,foldFade(1,0))
  }
  const ghosts = [...previousCars.values()].filter(c => fading.has(c.partId))
  const ghostEvents = new Map<string,PictureEvent>()
  for (const car of ghosts) {
    const id = car.partId
    const event = { id, lane:car.lane, live:car.state === 'live', size:0 }
    ghostEvents.set(id,event)
    if (!isFolding) events.push(event)
  }
  // A very large full board may have been mounted as separate pictures. The
  // retiring layer can yield its space while the picked cars still travel.
  if (isFolding && ghosts.length) events.push({id:'fold-leaving', lane:0, size:0, live:false})
  for (const lane of scene.lanes) for (const car of lane.cars) {
    const move = motionInk?.inside.get(car.partId)
    if (move) events.push({ id:car.partId, lane:lane.index, size:move.length, live:car.state === 'live' })
  }
  const dimensions = (laneIndex?:number) => {
    const slice = laneIndex === undefined || scene.folded ? undefined : ticketSlice(scene,laneIndex)
    const { offset, height, first, last } = slice ?? { offset:0, height:scene.height, first:true, last:true }
    const movingHeight = !scene.folded && motionInk?.laneHeights.size && before ? Math.max(before.height,scene.height) : scene.height
    const viewport = height + (last ? (clock?.viewportHeight ?? movingHeight)-scene.height : 0)
    // Pad the mount to host rows while the visible slices meet at their original pixel boundaries.
    const inset = alignRows ? offset % paneRowPx : 0
    const pictureHeight = alignRows ? Math.ceil((viewport+inset)/paneRowPx)*paneRowPx : viewport
    // Keep the opaque caption below the moving lanes until the mount shrinks.
    const footHeight = motionInk?.releasingPair ? viewport : height
    return { offset, height, first, last, viewport, inset, pictureHeight, footHeight }
  }
  const render = (laneIndex: number | undefined, glow: Glow, omitted: ReadonlySet<string>, showPoses: boolean, hold=false, riderLimit?:number, still=false) => {
    const moves = still ? undefined : motionInk
    const folding = !still && isFolding
    const cue = still ? undefined : cues.find(c => c.move === 'bump')
    const writer = neonWriter(glow,true)
    const lanes = scene.lanes.filter(l => laneIndex === undefined || laneIndex === l.index)
    const whole = laneIndex === undefined || !!scene.folded
    const { offset, height, first, last: lastSlice, viewport: viewportHeight, inset, pictureHeight, footHeight } = dimensions(laneIndex)
    const hasFoot = lastSlice && !scene.noFoot, width = scene.width
    const boardHeight = height-(hasFoot ? captionLimits.height : 0)
    const glass = (h:number) => `<rect x="0" y="0" width="${width}" height="${h}" rx="0" fill="${colors.canvas}"/><rect width="${width}" height="${h}" fill="url(#dots)"/>`
    const dividers = (h:number) => scene.welcome || scene.side ? '' : TICKET_STAGES.slice(1).map((_,i) =>
      `<path d="M${columnAt(i+1).x-2} ${headerY-offset}V${h-(lastSlice ? 6 : 0)}" stroke="${neonInk.cool}" stroke-opacity=".2" stroke-width="1" stroke-dasharray="2 5"/>`).join('')
    let body = '<defs/>'
    // The outgoing car keeps all of its old drawing space. Only the extra
    // ground fades beneath it; the destination glass and frame are already in place.
    if (!still && viewportHeight > height && clock?.until !== undefined && clock.changedAt !== undefined && clock.now < clock.until) {
      const duration = (clock.until-clock.changedAt)/1000
      body += `<g opacity="0"><animate attributeName="opacity" from="1" to="0" dur="${duration}s" begin="${moveBegin(elapsed)}" fill="freeze"/>${glass(viewportHeight)}${dividers(viewportHeight)}</g>`
    }
    body += glass(still && viewportHeight > height ? viewportHeight : boardHeight)
    if (scene.legend) {
      body += '<g>' + (folding ? foldFade(0,1) : '') + scene.legend.filter(l => l.name.trim()).map(l =>
        `<circle cx="${l.x}" cy="13" r="4" fill="${neonInk.lanes[l.index % neonInk.lanes.length]}"/><text x="${l.x+12}" y="17" fill="${colors.text}" font-size="12" font-weight="600">${escapeNeon(l.name)}</text>`).join('') + '</g>'
    }
    for (const lane of lanes) {
      const top = lane.top-offset, ink = neonInk.lanes[lane.index % neonInk.lanes.length]
      const shift = folding ? foldShift(0,clock!.before!.lanes[0].top-lane.top) : moves?.laneShifts.get(ticketLanePartId(lane.id))
      if (shift) body += '<g>'+shift
      // T96: a station's sign stands above it and moves with it.
      const sign = scene.side ? scene.headers.find(head => 'stage:'+head.stage === lane.id) : undefined
      if (sign) body += writer.stage(sign,sign.y!-offset)
      const heightMove = !scene.folded && moves?.laneHeights.get(ticketLanePartId(lane.id))
      body += `<rect x="${ticketLane.insetPx}" y="${top}" width="${width-2*ticketLane.insetPx}" height="${lane.height}" rx="${ticketLane.radiusPx}" fill="${colors.panel}" stroke="${colors.bandStroke}"` + (heightMove ? '>'+heightMove+'</rect>' : '/>')
      if (!scene.folded && lane.name.trim()) {
        const label = cardLane === undefined ? '' : `data-card-label="lane:${lane.index}" `
        body += `<rect ${label}x="18" y="${top+41}" width="14" height="14" rx="3" fill="${ink}" opacity=".14"/><rect ${label}x="21" y="${top+44}" width="8" height="8" rx="2" fill="${ink}"/>`
          + `<text ${label}xml:space="preserve" x="${ticketLane.nameX}" y="${top+ticketLane.nameY}" fill="${colors.text}" font-size="${ticketLane.nameSize}" font-weight="600" font-family="${fonts.words}">${escapeNeon(lane.name)}</text>`
      }
      const rail = (scene.folded ? ticketFold.rail : raceCar.rail) + (lane.railOffset ?? 0)
      let rails = ''
      for (let y = top+rail; y < top+lane.height; y += raceCar.stackStep) rails += writer.rail(scene.left-12,width-22,y)
      body += slideRail(lane.index, rails, still)
      if (shift) body += '</g>'
    }
    body += dividers(boardHeight)
    if (scene.welcome && first) {
      const { carX, carScale, textX, copy } = scene.welcome
      const y = ticketLane.top + raceCar.rail - offset
      body += '<g data-ticket-welcome-car="idea">' + writer.car({ id:'', title:'', stage:'idea', reserveSignal:false,
        lane:0, x:carX, y, w:raceCar.length, titleWidth:0, titleX:0, narrow:false, race:{scale:carScale,titleX:0} },
      { state:'idea', clock:{ seconds:0, animate:false } }) + '</g>'
      body += welcomeWords(copy,textX,ticketLane.top - offset + ticketWelcome.laneHeight / 2)
    }
    if (first) for (const head of scene.headers) {
      if (scene.side && scene.lanes.some(lane => lane.id === 'stage:'+head.stage)) continue
      const header = writer.stage(head,head.y ?? headerY)
      const shift = folding ? foldShift(0,scene.folded ? -23 : 23) : moves?.inside.get('stage:'+head.stage)
      body += shift ? '<g>'+shift+header+'</g>' : header
    }
    // The glass behind the native Full/Compact label; hooks/register.tsx puts its Button on the same row (1 when folded).
    const fullPill = first && !scene.side ? width-captionLimits.right-ticketFold.pillWidth : undefined
    if (fullPill !== undefined) body += glassPill(fullPill,scene.folded ? 20 : 0,ticketFold.pillWidth,scene.folded ? ticketFold.full : ticketFold.compact)
    const sample = { animate:!!clock && !activeCue?.reduced, seconds:clock?.seconds ?? 0 }
    const flight = clock?.helperHop
    let rolling='', foreground='', movingRiders = 0
    function paintCar(car: TicketDrawing['lanes'][number]['cars'][number], ghost = false) {
      const r = car.rider
      const riderId = r?.worker.actor.id
      const hidden = riderId !== undefined && flight?.barHidden.has(riderId)
      const ready = riderId !== undefined && flight?.barStill.has(riderId)
      const job = { ...car,y:car.y-offset, cardLabels:cardLane !== undefined }
      const movesRider = !!r && !hidden && !ghost && sample.animate && showPoses && !lifeFrozen() &&
        movingRiders++ < Math.min(clock?.poseLimit ?? Infinity,riderLimit ?? (hold ? 0 : Infinity))
      const rider = hidden ? '' : ticketRiderArt(ready ? { ...car, rider:{ ...r!, replay:undefined } } : car,
        job.y,clock?.now ?? scene.at,movesRider,writer.ticketRider,seekLeadMs)
      const state = car.state === 'wait' && clock && waitIsRed(clock.now,car.stopAt) ? 'stop' : car.state
      const signalTitle = car.signalTitle ? '<title>'+escapeNeon(car.signalTitle)+'</title>' : ''
      const visit = !still && !ghost ? visits.get(car) : undefined
      const {cue: roofCue, oldHost, dispatch, cueEvent} = visit ?? {}
      const acting=roofCue && cueEvent && !omitted.has(cueEvent.id)
      const hosting=[...Array(TICKET_STAGES.length).keys()].findLast(i => columnAt(i).x <= car.x+1e-6) ?? 0
      const column=columnAt(hosting).x
      const projection = acting
        ? roofMove(roofCue,clock!.now,{ ...job, px:metrics.critter.agentScale * (car.race?.scale ?? 1) },column,
          oldHost && { ...oldHost, y:oldHost.y-offset, px:metrics.critter.agentScale * (oldHost.race?.scale ?? 1) },writer.ref,dispatch)
        : undefined
      let revealRider: ((ink: string) => string) | undefined, contact = ''
      if (projection && roofCue && clock && cueEvent) {
        // Seek the helper's existing job clock while the cue borrows its roof.
        // The signal, tile and lead's mark stay on the car throughout.
        const resume = roofCue.move === 'landing' ? roofCue.settle-roofCue.at : roofHandoff(roofCue)*(roofCue.ratio ?? 1)
        revealRider = ink => timedSwap(resume,clock.now-roofCue.at,'',ink)
        contact = settledRoof(roofCue,clock.now,projection.feet+projection.settled,'')
        foreground += settledRoof(roofCue,clock.now,projection.art,'')
        cueEvent.size = projection.art.length+contact.length
      }
      const scale = !ghost && !omitted.has(car.partId) && moves?.carWidths.get(car.partId)
      const prev = scale && previousCars.get(car.partId)
      const signalShift = (old: typeof car) => raceSignalShift(!!old.signalOnNose,old.race?.scale ?? 1,!!car.signalOnNose,car.race?.scale ?? 1)
      let resize = prev && scale ? { hull:scale.hull,
        rider:r ? scale.shift((prev.feetX-prev.x)-(car.feetX-car.x)) : '',
        signal:car.signalId ? scale.shift(...signalShift(prev)) : '' } : undefined
      const previous = still ? undefined : previousCars.get(car.partId)
      if (folding && !ghost && previous && (previous.w !== car.w || previous.signalOnNose !== car.signalOnNose)) resize = {
        hull:previous.w === car.w ? '' : `<animateTransform attributeName="transform" type="scale" from="${previous.w/car.w} 1" to="1 1" ${foldTime}/>`,
        rider:foldShift((previous.feetX-previous.x)-(car.feetX-car.x),0),
        signal:car.signalId ? foldShift(...signalShift(previous)) : '',
      }
      if (resize && !resize.hull && !resize.rider && !resize.signal) resize = undefined
      const worked = previous?.state === 'work' && previous.trailWorking !== false
      const working = state === 'work' && car.trailWorking !== false
      const trailFade = r && sample.animate && previous ? trailTransition(worked,working,elapsed) : undefined
      const feet = r && !hidden ? {x:car.feetX,y:job.y+raceCar.deckY,wrap:revealRider} : false
      // A trail fits behind the car inside its own slot, even if the adjacent
      // column gains a train or a signal. A right-hand car owns half a cell.
      // A paired race car's slot can start left of the half-cell line: never left of its own slot.
      const half = column+columnAt(hosting).w/2
      const slotLeft = car.x >= half ? Math.max(half, car.x+(car.titleX ?? 0)) : column
      const options={state,clock:sample,room:Math.max(0,car.x-slotLeft),trail:working || !!trailFade,trailFade,feet,resize,
        travel:!omitted.has(car.partId) ? moves?.travel.get(car.partId) : undefined,
        lettering:!omitted.has(car.partId) ? moves?.lettering.get(car.partId) : undefined,
        rider:revealRider?.(rider) ?? rider,framed:heldId!==undefined && car.signalId===heldId,answered:car.answered,signal:car.signalId!==undefined,signalTitle}
      let ink = writer.car(job,options)
      if (!still && state==='wait' && clock && car.stopAt!==undefined && waitIsRed(clock.until ?? clock.now,car.stopAt)) {
        ink = timedSwap(car.stopAt-clock.now,0,ink,writer.car(job,{ ...options, state:'stop' }))
      }
      let group = `<g data-ticket="${escapeNeon(car.id)}" data-state="${state}"><title>${escapeNeon(car.titleText)}</title>`+ink+contact
      if (car.next) {
        const label = job.cardLabels ? `data-card-label="${escapeNeon(car.id)}:next" ` : ''
        group += `<text ${label}x="${car.next.x}" y="${car.next.y-offset}" font-size="${raceCar.chipSize}" fill="${colors.muted}">${car.next.text}</text>`
      }
      const member=cue?.move==='bump' ? cue.event.name?.split('|').indexOf(car.work ?? '') : undefined
      if (member!==undefined && member>=0) {
        const other=cars.find(c => c.work===cue!.event.name!.split('|')[1-member])
        if (other) group+=bump(cue!,clock!.now,car,other)
      }
      if (acting && roofCue.event.kind==='live') group+=liveRing(roofCue,clock!.now,job)
      if (car.selected) group += `<rect x="${car.x-ticketCard.selectedOutset}" y="${job.y-ticketCard.selectedRise}" width="${car.w+2*ticketCard.selectedOutset}" height="${ticketCard.selectedRise+ticketCard.selectedDrop}" rx="5" fill="none" stroke="${colors.text}"/>`
      if (car.unsure) group += `<text x="${car.x+2}" y="${job.y-29}" fill="${colors.muted}">${escapeNeon(car.unsure)}</text>`
      if (car.held) group += `<circle cx="${car.x+car.w-8}" cy="${job.y-12}" r="3.5" fill="${neonInk.wait}"/>`
      if (!ghost && !omitted.has(car.partId)) group += moves?.inside.get(car.partId) ?? ''
      if (folding && !ghost) {
        group += foldShift(previous ? previous.x-car.x : 0,(previous?.y ?? ticketFold.laneTop+ticketFold.rail)-car.y)
        if (!previous) group += foldFade(0,1)
      }
      return group+'</g>'
    }
    for (const clash of scene.clashes ?? []) {
      // T92: a link joins the two tickets whose own branches clash, not the tickets sharing a stack.
      const [a,b]=[clash.a,clash.b].map(name => cars.find(c => c.branch===name))
      if (!a || !b || laneIndex!==undefined && (a.lane!==laneIndex || b.lane!==laneIndex)) continue
      const spansLanes = a.lane !== b.lane
      const linkY = (car: typeof a) => car.y - offset -
        (spansLanes ? scene.lanes.find(lane => lane.index === car.lane)?.railOffset ?? 0 : 0)
      const link=`<path d="M${a.feetX} ${linkY(a)}L${b.feetX} ${linkY(b)}" fill="none" stroke="${neonInk.wait}"/>`
      const ink = cue?.move==='bump' && [a.work,b.work].sort().join('|')===cue.event.name
        ? settledRoof(cue,clock!.now,'',link) : link
      body += spansLanes ? ink : slideRail(a.lane, ink, still)
    }
    const fadingSeats = !still && seatFade
    const visibleSmallCars = fadingSeats || !still && departingStacks ? [...smallCars, ...oldSmallCars] : smallCars
    if (lanes.some(lane => visibleSmallCars.some(part => part.parent === ticketLanePartId(lane.id)))) {
      body += '<defs><g id="fold-car">'
        + '<path d="M4-14l18-5 8-14H86l14 10 18 5 7 3v3H110l-9-5-7 7H30l-9-7H6ZM0-25h22v3H0ZM109-9h17v3H109Z" fill="currentColor" fill-opacity=".85"/>'
        + `<circle cx="16" cy="-9.5" r="7.5" fill="${colors.canvas}" stroke="currentColor" stroke-width="3"/>`
        + `<circle cx="109" cy="-9.5" r="7.5" fill="${colors.canvas}" stroke="currentColor" stroke-width="3"/></g></defs>`
    }
    for (const lane of lanes) {
      let parked = ''
      let seatInk = ''
      for (const car of lane.cars) {
        const ink=paintCar(car)
        if (fadingSeats && arriving?.has(car.partId)) {
          seatInk += `<g opacity="0">${seatArrives}${ink}</g>`
          continue
        }
        const roll=moves?.front.has(car.partId) && !omitted.has(car.partId) && moves.travel.get(car.partId)
        if (roll) {
          // Cover the cars passed along the way, then restore the destination
          // lane's paint order as soon as the wheels stop, within this picture.
          const stop=roll.delay+roll.duration
          rolling+=slideRail(lane.index, timedSwap(stop,roll.elapsed,ink,''), still)
          parked+=timedSwap(stop,roll.elapsed,'',ink.replace('data-ticket=','data-parked-ticket='))
        } else parked+=ink
      }
      // F1: the chip takes the colour of the most urgent car it hides.
      const parent = ticketLanePartId(lane.id)
      const paintChip = (chip:typeof lane.chips[number], index:number, count?:Part) => {
        const label = cardLane === undefined ? '' : `data-card-label="chip:${lane.index}:${index}" `
        let x = chip.x, y = chip.y-offset
        if (count?.data?.siding && typeof count.data.ticket === 'string') {
          const box = { ...count.box, y: count.box.y - offset + inset }
          const hit = carSpotBox(sidingCountSpot(count.data.ticket, count.id, box, cell, width), cell)
          x = hit.x + hit.w
          y = Math.min(Math.max(y, hit.y - inset + raceCar.chipHitRise), hit.y + hit.h - inset + raceCar.chipHitRise - raceCar.chipHitHeight)
        }
        // T469: the count wears a glass pill, its edge amber only when a ticket it hides waits on the person.
        const textW = chip.w ?? 0, pad = raceCar.chipGap
        const pill = !textW ? '' : glassPill(+(x - textW - pad).toFixed(3), y - raceCar.chipHitRise - (captionLimits.pillHeight - raceCar.chipHitHeight) / 2,
          +(textW + 2 * pad).toFixed(3), undefined, chip.state ? neonInk.wait : neonInk.cool).replace('<rect ', `<rect ${label}`)
        return `${pill}<text ${label}x="${x}" y="${y}" text-anchor="end" font-size="${raceCar.chipSize}" fill="${chip.state ? neonInk[chip.state] : colors.muted}">${chip.text}</text>`
      }
      const chips = lane.chips.map((chip,i) => paintChip(chip,i,sidingCounts.find(p => p.parent === parent && p.data?.chip === i))).join('')
      const next = smallCars.filter(part => part.parent === parent)
      const paintSmallCar = ({box, state}: Part) => {
        const ink = state === 'stop' || state === 'wait' ? neonInk[state] : neonLaneColor(lane.index)
        return `<use href="#fold-car" transform="translate(${+box.x.toFixed(3)} ${box.y+box.h-offset}) scale(${ticketSiding.scale})" color="${ink}"/>`
      }
      let siding = ''
      if (moves?.stackFade && departingStacks) {
        const counts = departingStacks.parts.filter(p => p.parent === parent && p.id.startsWith('more:'))
        const old = departingStacks.lanes.find(l => l.id === lane.id)
        const gone = (part:Part) => !scene.parts.some(p => p.id === part.id)
        const stack = oldSmallCars.filter(p => p.parent === parent && gone(p)).map(paintSmallCar).join('') +
          counts.map((p,i) => old && gone(p) ? paintChip(old.chips[i],i,p) : '').join('')
        if (stack) seatInk += '<g opacity="0">'+moves.stackFade+stack+'</g>'
      }
      if (fadingSeats) {
        const oldLane = fadingSeats.before.lanes.find(row => row.id === lane.id)
        const railDelta = (lane.railOffset ?? 0) - (oldLane?.railOffset ?? 0)
        const old = oldSmallCars.filter(part => part.parent === parent)
        const sameSeat = (a: Part, b: Part) => a.id === b.id && a.box.x === b.box.x && a.box.y + railDelta === b.box.y
        for (const part of old) if (!next.some(car => sameSeat(part, car))) {
          seatInk += `<g opacity="0">${seatLeaves}${paintSmallCar(part)}</g>`
        }
        for (const part of next) {
          const ink = paintSmallCar(part)
          if (old.some(car => sameSeat(car, part))) siding += ink
          else seatInk += `<g opacity="0">${seatArrives}${ink}</g>`
        }
        for (const car of leaving) if (car.lane === lane.index) {
          seatInk += `<g opacity="0">${seatLeaves}${paintCar(car,true)}</g>`
        }
      } else siding = next.map(paintSmallCar).join('')
      const marks = siding + chips
      const shift = moves?.laneShifts.get(parent)
      body += slideRail(lane.index, parked + (marks && shift ? '<g>'+shift+marks+'</g>' : marks), still) + seatInk
    }
    if (!still) for (const car of ghosts) {
      if (omitted.has(car.partId) || folding && omitted.has('fold-leaving') || !whole && laneIndex !== car.lane) continue
      const group = `<g opacity="0">${fading.get(car.partId)}${paintCar(car,true)}</g>`
      ghostEvents.get(car.partId)!.size = group.length
      body += group
    }
    // T129: with no strip the Log pill's glass sits on the board's last row.
    const pill = hasFoot ? drawTicketFoot(caption,width,footHeight,!still && !!clock && !activeCue?.reduced && fadeCaption)
      : lastSlice ? glassPill(width-captionLimits.right-captionLimits.pillWidth,footHeight-captionLimits.pillHeight,captionLimits.pillWidth,logWords.tab) : ''
    const foot = !still && pill && viewportHeight > footHeight ? `<svg width="${width}" height="${footHeight}">${pill}</svg>` : pill
    const carOn = (id: string) => lanes.flatMap(lane => lane.cars).find(car => car.id === id)
    let heldRiders = '', crossing = ''
    if (flight && clock) {
      for (const held of flight.held) {
        const car = carOn(held.ticket)
        if (!car) continue
        const factor = car.race?.scale ?? 1, y = car.y - offset + raceCar.deckY
        const rider = { ...car, rider: { id:held.rider, worker:{ actor:held.actor } } }
        heldRiders += `<g transform="translate(${car.feetX} ${y + raceCar.deckY * (factor - 1)}) scale(${factor}) translate(${-car.feetX} ${-y})">${ticketRiderArt(rider,car.y-offset,clock.now,false,writer.ticketRider)}</g>`
      }
      const car = flight.active && carOn(flight.active.ticket)
      if (car) {
        const scale = car.race?.scale ?? 1
        crossing += helperFlight(flight, 'bar', { x:car.feetX, y:car.y-offset+raceCar.deckY*scale, scale:metrics.critter.agentScale*scale },
          { width, height:viewportHeight, pill:fullPill }, clock.now, writer.ref)
      }
    }
    let content = body+rolling+foreground+foot+heldRiders
    if (inset || pictureHeight !== viewportHeight) content = `<defs><clipPath id="ticket-slice"><rect width="${width}" height="${viewportHeight}"/></clipPath></defs><g clip-path="url(#ticket-slice)">${content}</g>`
    return writer.finish(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${pictureHeight}" viewBox="0 ${-inset} ${width} ${pictureHeight}" font-family="${fonts.words}" font-size="${ticketStage.fontSize}" fill="${colors.muted}">${content}${crossing}</svg>`)
  }
  return { render, pictures: () => {
    const transient = isFolding || activeCue || events.length || seatFade || motionInk?.laneShifts.size || clock?.railSlides?.size ||
      (clock && clock.now < (clock.until ?? 0)) || (before && elapsed < critterLife.trailFadeMs) || fadeCaption
    // T96: the side board is one picture or none; its stations are not lanes to mount apart.
    const pictures = fitTicketPictures(scene.side ? [] : scene.lanes.map(l => l.index),events,render,clock !== undefined && !clock.cue?.reduced,
      lane => scene.lanes.filter(l => lane === undefined || lane === l.index).reduce((count,l) => count+l.cars.filter(car => car.rider).length,0),
      transient ? (lane,glow,omitted,poses,hold,limit) => render(lane,glow,omitted,poses,hold,limit,true) : undefined)
    return pictures.map(({source,lane,still}) => {
      if (scene.folded) lane = undefined
      const { offset, inset, pictureHeight, footHeight, last } = dimensions(lane)
      return { source, lane, inset, height:pictureHeight, top:offset-inset, foot:last ? inset+footHeight-captionLimits.height : pictureHeight,
        folding:isFolding && !still, fadingSeats:!!seatFade && !still }
    })
  } }
}
