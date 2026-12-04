import type { MapCar, MapLabel, MapSiding, MapSignal, SideRow, YardMap } from '../layout/yardmap.ts'
import { crossesBox, mergeCasings, mergeMark, mergeSignalBox, type MapTrack, type Point } from '../yard-track.ts'
import { waitKey } from '../decisions.ts'
import { openWaits } from '../tickets.ts'
import { captionLimits, clashFile, conflictTitle, logWords, moveTimes, pictureLimit, ticketTab, waitIsRed, yardMapLimits as g, yardMapWords as w, yardSide as S } from '../words.ts'
import { drawCaption, emptyCaption, glassPill, type CaptionLine } from '../caption.ts'
import { pillColumns } from '../answering.ts'
import { colors, fonts, neonInk, signalLooks, toolLooks, yardLooks as Y } from './looks.ts'
import { inkString, readInk, tilePlate } from './cast.ts'
import { escapeNeon as esc, neonWriter, vacant, type Glow } from './neon.ts'
import { moveBegin, roofMove, settledRoof, shortenMove, timedSwap, windowInk } from './moves.ts'
import { motion as sceneMotion, type Clock } from './motion.ts'
import { living } from './life.ts'
import { pairClashes } from '../yard-branches.ts'
import { crowdedYardMoves, onYardRoof, yardMapMoves, type DrawnTransfer, type Transfer } from './yard-moves.ts'
import type { draw } from './index.ts'

export { yardMapMoveLength, yardMapBurst } from './yard-moves.ts'

/** `late`: the same Yard laid just after `at`, where a waiting rider's look turns during the move (lookTurn). */
type MapClock = Clock & { seconds: number; until?:number; before?: YardMap; late?: { at: number; map: YardMap };
  transfers?:readonly DrawnTransfer[]; cues?:readonly Cue[]; cueOrigins?:ReadonlyMap<Cue,YardMap> }
const coord = (n: number) => +n.toFixed(2)
const xy = ({x, y}: Point) => `${coord(x)} ${coord(y)}`
const title = (text: string) => `<title>${esc(text)}</title>`
const laneInk = (lane: number, noLane: number) => lane === noLane ? neonInk.cool : neonInk.lanes[lane % neonInk.lanes.length]
const mainX = g.mainStart

function label(l: MapLabel, ink: string, mono = false) {
  return `<text x="${coord(l.x)}" y="${l.y}" fill="${ink}" font-size="${l.size}" font-weight="${l.weight}"${mono ? ` font-family="${fonts.git}"` : ''}>${esc(l.text)}</text>`
}

export const yardCaptionX = 22

/** T96: main on the side form: down the left edge, round the bend, then along the bottom to the release. */
function sideMain({mid, width}: Pick<YardMap, 'mid' | 'width'>) {
  const x = S.trunkX, bend = mid - S.rise
  return `M${x} ${S.trunkTop}V${bend}C${x} ${coord(mid - S.rise / 4)} ${coord(x + S.bend / 3)} ${mid} ${x + S.bend} ${mid}H${width - g.mainEnd}`
}

/** T96: the words beside a side row's car. The question stands in amber while it is open; answered, the row says who is on it again. */
function sideWords(row: SideRow, {verdict, signal}: MapSiding) {
  const asks = signal?.decision && !signal.decision.answer ? row.asks : undefined, who = asks ?? row.who
  const ink = verdict === 'clean' ? colors.green : verdict === 'clash' ? Y.clash : verdict === 'behind' ? Y.behind : colors.muted
  const {facts} = row
  return label(row.title, colors.text)
    + `<text x="${coord(facts.x)}" y="${facts.y}" fill="${colors.muted}" font-size="${facts.size}" font-family="${fonts.git}">${esc(facts.text)}<tspan fill="${ink}">${esc(facts.word)}</tspan></text>`
    + (who ? label(who, asks ? colors.amber : Y.key) : '')
}

function trackPaths(track: MapTrack) {
  const start = track.start ?? track.fork, entry = track.start ? [start, start, start] : track.entry
  const lead = `M${xy(start)}C${entry.map(xy).join(' ')}H${coord(track.end.x)}`
  const returnCurve = `C${track.back.map(xy).join(' ')}`
  const complete = lead + returnCurve
  const hill = complete + `V${track.start ? track.fork.y : track.back[2].y}L${start.x} ${track.fork.y}Z`
  return { lead, back: `M${xy(track.end)}${returnCurve}`, complete, hill }
}

// Keep each phase in the original source, even when it starts late (M1).
function tween(attr: string, values: (number | string)[], times: number[], elapsed: number, type?: string, linear = false) {
  const end = times.at(-1)!
  const element = type ? 'animateTransform' : 'animate'
  const keys = times.map(t => +(t/end).toFixed(7)).join(';')
  const easing = linear ? 'calcMode="linear"' : `calcMode="spline" keySplines="${times.slice(1).map(() => '.42 0 .58 1').join(';')}"`
  return `<${element} attributeName="${attr}"${type ? ` type="${type}"` : ''} values="${values.join(';')}" keyTimes="${keys}" ${easing} dur="${end/1000}s" begin="${moveBegin(elapsed)}" fill="freeze"/>`
}

function ramp(attr: string, from: number, to: number, start: number, end: number, elapsed: number) {
  return tween(attr, start ? [from,from,to] : [from,to], start ? [0,start,end] : [0,end], elapsed)
}

function fade(art: string, from: number, to: number, start: number, end: number, elapsed: number) {
  return art && `<g>${ramp('opacity',from,to,start,end,elapsed)}${art}</g>`
}

function fadeAway(art: string, start: number, end: number, elapsed: number) {
  return timedSwap(end,elapsed,fade(art,1,0,start,end,elapsed),'')
}

function travel(move: Transfer, car: MapCar, elapsed: number) {
  const { from, to, duration, kind } = move
  if (from.x === to.x && from.y === to.y) return ''
  const offset = (p: Point) => xy({x:p.x-car.x, y:p.y-car.y})
  const start = offset(from), end = offset(to)
  if (kind === 'arrival') return tween('transform',[start,start,end],[0,g.arrivalRollAt,g.arrivalRollEnd],elapsed,'translate')
  if (kind === 'merge') {
    const at = g.throwShare * duration, track = move.siding!.track, tip = track.back[2]
    // T96: a track that does not return to main (a side row) has no way to drive there: the car leaves forwards and comes in nose first.
    if (Math.abs(to.y - tip.y) > g.pointsGap) return noseFirst(start, offset({x:to.x - moveTimes.noseRun, y:to.y}), end, duration, elapsed, car.dim ? .55 : 1)
    const nose = from.w + g.signalGap, onMain = offset({x:tip.x-nose,y:to.y})
    if (from.y === tip.y) return tween('transform',[start,start,onMain,end],[0,at,at+g.signalMs,duration],elapsed,'translate')
    const values = [start,start], times = [0,at], [a,b,c,d] = [track.end,...track.back]
    // Follow the painted cubic with the nose, then join main at the points.
    for (let step = 1; step <= g.curveChecks; step++) {
      const t = step / g.curveChecks, u = 1 - t
      const sample = (axis: keyof Point) => u**3*a[axis] + 3*u*u*t*b[axis] + 3*u*t*t*c[axis] + t**3*d[axis]
      values.push(offset({x:sample('x')-nose, y:sample('y')}))
      times.push(at + t * (g.signalMs - g.mergeJoinMs))
    }
    return tween('transform',[...values,onMain,end],[...times,at+g.signalMs,duration],elapsed,'translate',true)
  }
  if (['commit','approach','reflow','release'].includes(kind)) {
    const dur = kind === 'release' ? g.queueRollMs : duration
    if (from.x - to.x >= moveTimes.noseFirstAt) return noseFirst(start, offset({x:to.x - moveTimes.noseRun, y:to.y}), end, dur, elapsed, car.dim ? .55 : 1)
    return tween('transform',[start,end],[0,dur],elapsed,'translate')
  }
  return ''
}

/** T112 (M4): a car going left never drives backwards. It pulls out forwards as it fades, and comes in nose first behind its new place. */
function noseFirst(start: string, behind: string, end: string, duration: number, elapsed: number, opacity: number) {
  const [sx, sy] = start.split(' ').map(Number)
  const out = `${coord(sx + moveTimes.noseRun)} ${coord(sy)}`, at = [0, moveTimes.noseOut, moveTimes.noseIn, 1].map(k => k * duration)
  const linear = (attr: string, values: (string | number)[], type?: string) =>
    `<${type ? 'animateTransform' : 'animate'} attributeName="${attr}"${type ? ` type="${type}"` : ''} values="${values.join(';')}" keyTimes="${at.map(t => +(t/duration).toFixed(7)).join(';')}" dur="${duration/1000}s" begin="${moveBegin(elapsed)}" fill="freeze"/>`
  return linear('transform',[start,out,behind,end],'translate') + linear('opacity',[opacity,0,0,opacity])
}

function stroke(d: string, ink: string, width: number, dashed = '', animate = '') {
  const open = `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${width}" stroke-linecap="round"${dashed ? ` stroke-dasharray="${dashed}"` : ''}`
  return animate ? open + '>' + animate + '</path>' : open + '/>'
}

function lever(x: number, y: number, sign: number, lit: boolean, swing = '') {
  const cy = 2 - 9 * sign
  return `<g transform="translate(${coord(x)} ${y})"><path d="M-6 3h12" stroke="${Y.leverBase}" stroke-width="3"/><g>${swing}`
    + `<path d="M0 2l5 ${-9 * sign}" stroke="${lit ? Y.leverLit : colors.rail}" stroke-width="2.6"/>`
    + (lit ? `<circle cx="5" cy="${cy}" r="8" fill="${Y.leverGlow}" opacity=".13"/>` : '')
    + `<circle cx="5" cy="${cy}" r="3" fill="${lit ? Y.leverKnob : colors.siding}"/></g></g>`
}

function buffer(x: number, y: number) {
  return `<g transform="translate(${coord(x)} ${y})"><path d="M-8 0L0 -11V2" fill="none" stroke="${Y.bufferFrame}" stroke-width="3"/><path d="M0 -13v11" stroke="${Y.clash}" stroke-width="5"/></g>`
}

const trackBefore = (move?: Transfer) =>
  move?.kind === 'commit' || move?.kind === 'reflow' ? move.siding : undefined
const trackDuration = (move?: Transfer) => move?.kind === 'reflow' ? g.resortMs : g.growMs
const trackExit = (move?: Transfer) => move?.kind === 'merge' || move?.kind === 'departure' ? move.duration : undefined
const maskBounds = (width: number, height: number) => `maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"`
const pointTravel = (from: Point | undefined, to: Point, duration: number, elapsed: number) =>
  from && (from.x !== to.x || from.y !== to.y)
    ? tween('transform',[xy({x:from.x-to.x,y:from.y-to.y}),'0 0'],[0,duration],elapsed,'translate') : ''

type SignalSpot = { at: Point; from?: Point; duration?: number; until?: number; run?:DrawnTransfer }

function movingClearance(track: MapTrack, old: MapTrack | undefined, spot: SignalSpot) {
  const box = mergeSignalBox(spot.at), from = mergeSignalBox(spot.from ?? spot.at)
  const sweep = {x:Math.min(box.x,from.x), y:Math.min(box.y,from.y),
    w:box.w+Math.abs(box.x-from.x), h:box.h+Math.abs(box.y-from.y)}
  if (!old) return crossesBox(track, sweep)
  // Every interpolated curve stays within the bounds of its two control polygons.
  const lead = ({start, fork, entry, end}: MapTrack) => start ? [start,end] : [fork,...entry,end]
  const back = ({end, back}: MapTrack) => [end,...back]
  return [[...lead(track),...lead(old)], [...back(track),...back(old)]].some(points =>
    Math.min(...points.map(p => p.x)) - g.lineClearance < sweep.x + sweep.w &&
    Math.max(...points.map(p => p.x)) + g.lineClearance > sweep.x &&
    Math.min(...points.map(p => p.y)) - g.lineClearance < sweep.y + sweep.h &&
    Math.max(...points.map(p => p.y)) + g.lineClearance > sweep.y)
}

function paintSiding(writer: Writer, s: MapSiding, id: string, casing: string,
  {elapsed, noLane, width, height, side}: {elapsed: number; noLane: number; width: number; height: number; side: boolean}, move?: Transfer) {
  const { car, track, verdict } = s, tip = track.back[2]
  const paths = trackPaths(track)
  const sign = Math.sign(track.fork.y - track.end.y)
  const warm = verdict === 'behind', clean = verdict === 'clean'
  const plainReturn = verdict === 'unchecked' || verdict === 'clash'
  const old = trackBefore(move), duration = trackDuration(move)
  const oldPaths = old && trackPaths(old.track)
  const growth = (part: keyof typeof paths) => oldPaths && oldPaths[part] !== paths[part]
    ? tween('d', [oldPaths[part], paths[part]], [0,duration],elapsed) : ''
  const end = mergeMark(s), movingPoints = pointTravel(old && mergeMark(old), end, duration, elapsed)
  const {shadow, bed, line} = g.railWidth
  const rail = (part: 'lead' | 'back', col: string, base: string, dashed = '') => {
    const anim = growth(part)
    return stroke(paths[part], Y.railShadow, shadow, '', anim) + stroke(paths[part], base, bed, '', anim) + stroke(paths[part], col, line, dashed, anim)
  }
  const col = laneInk(car.lane, noLane)
  const lit = clean || move?.kind === 'merge'
  const swing = move?.kind === 'merge' ? tween('transform',['0 0 2',`${-sign*58} 0 2`],[0,move.duration*g.throwShare],elapsed,'rotate') : ''
  const base = car.dim ? .55 : 1
  const ink = (art: string) => `<g opacity="${base}">${art}</g>`
  // D1 (T104): the siding's bed, the ground inside its loop, stands one step lighter than the canvas.
  const hillMotion = growth('hill')
  let hill = ink(`<path d="${paths.hill}" fill="${colors.panel}"${hillMotion ? '>' + hillMotion + '</path>' : '/>'}`)
  let points = verdict === 'clash' && !lit ? buffer(end.x, end.y) : lever(tip.x, tip.y, sign, lit, swing)
  points = ink(`<g pointer-events="none">${movingPoints}${points}</g>`)
  let lead = ink(rail('lead', warm ? Y.behind : col, warm ? Y.behindBed : Y.railBed, warm ? g.behindDash : ''))
  // One hit path keeps the tooltip on both parts of the rail.
  const hitMotion = growth('complete')
  let hit = `<path d="${paths.complete}" fill="none" stroke="transparent" stroke-width="${shadow}" stroke-linecap="round"`
    + (hitMotion ? `>${hitMotion}</path>` : '/>')
  let back = casing + ink(rail('back', plainReturn ? Y.returnRail : warm ? Y.behind : col,
    plainReturn ? Y.returnBed : warm ? Y.behindBed : Y.railBed, warm ? g.behindDash : ''))
  if (side) {
    // T96: a side row is a stub off main, with no loop, return or lever; the dot at its end carries the verdict.
    const dot = clean ? colors.green : verdict === 'clash' ? Y.clash : warm ? Y.behind : Y.returnRail
    hill = back = ''
    points = ink(`<g pointer-events="none">${movingPoints}<circle cx="${coord(track.end.x)}" cy="${coord(track.end.y)}" r="${S.dot}" fill="${dot}"/></g>`)
  }
  let defs = ''
  if (track.start) {
    const x = track.start.x
    const gradient = `${id}-fade`, mask = `${id}-lead`
    // M4: the hill and the line feather together at the shortened lead.
    defs = `<linearGradient id="${gradient}" gradientUnits="userSpaceOnUse" x1="${x}" x2="${coord(x + g.cutFade)}">`
      + '<stop stop-color="white" stop-opacity="0"/><stop offset="1" stop-color="white"/></linearGradient>'
      + `<mask id="${mask}" ${maskBounds(width,height)}><rect width="${width}" height="${height}" fill="url(#${gradient})"/></mask>`
    hill = `<g mask="url(#${mask})">${hill}</g>`
    lead = `<g mask="url(#${mask})">${lead}</g>`
  }
  if (move?.kind === 'arrival' || move?.kind === 'departure') {
    // One pen reveals the lead and return in their own paint layers.
    const enter = move.kind === 'arrival'
    const drawing = enter ? ramp('stroke-dashoffset',1,0,0,g.drawInMs,elapsed)
      : ramp('stroke-dashoffset',0,1,g.leaveMs-g.retractMs,g.leaveMs,elapsed)
    defs += `<mask id="${id}" ${maskBounds(width,height)}><path d="${paths.complete}" fill="none" stroke="white" stroke-width="${shadow + 2 * g.mergeCasing}" stroke-linecap="round" pathLength="1" stroke-dasharray="1 2">${drawing}</path></mask>`
    if (enter && track.start)
      defs += `<clipPath id="${id}-car"><rect x="${track.start.x}" width="${coord(width-track.start.x)}" height="${height}"/></clipPath>`
    const reveal = (art: string) => {
      const strokes = enter ? `<use href="#${writer.ref('<g>'+art+'</g>')}"/>` : art
      const masked = `<g mask="url(#${id})">${strokes}</g>`
      return enter ? timedSwap(g.drawInMs,elapsed,masked,strokes) : timedSwap(move.duration,elapsed,masked,'')
    }
    lead = reveal(lead)
    back = reveal(back)
    hit = reveal(hit)
    points = enter ? fade(points,0,1,g.arrivalRollEnd,g.arrivalMs,elapsed) : fadeAway(points,0,g.carFadeMs,elapsed)
    // A transparent hill still contributes to the bounds of the shared mask group.
    hill = enter ? fade(hill,0,1,g.arrivalRollEnd,g.arrivalMs,elapsed) : fadeAway(hill,0,g.carFadeMs,elapsed)
  }
  if (move?.kind === 'merge') {
    const closeAt = move.duration * (1 - g.mergeFadeShare)
    hill = fadeAway(hill,closeAt,move.duration,elapsed)
    lead = fade(lead,1,0,closeAt,move.duration,elapsed)
    points = fade(points,1,0,closeAt,move.duration,elapsed)
    // M3: the return stays at the branch's brightness until the move is over.
    back = timedSwap(move.duration,elapsed,back,'')
    hit = timedSwap(move.duration,elapsed,hit,'')
  }
  return {defs, hill, lead, back, points, hit}
}

function signalInk(signal: MapSignal, now: number, held?: string, rings?: ReadonlyMap<string, string>, animate = false, until=now):string {
  const {at: {x, y}, decision} = signal
  if (animate && !decision?.answer && signal.stopAt !== undefined && !waitIsRed(now,signal.stopAt) && waitIsRed(until,signal.stopAt)) {
    return timedSwap(signal.stopAt-now,0,signalInk(signal,now,held,rings,true),signalInk(signal,signal.stopAt,held,rings,true))
  }
  const state = decision?.answer ? 'answered' : waitIsRed(now,signal.stopAt) ? 'stopped' : 'waiting'
  const look = signalLooks[state]
  const ring = decision && rings?.get('signal:' + decision.id.replaceAll('%', '%25').replaceAll(':', '%3A') + ':upper')
  const phase = decision ? (Math.max(0, now - decision.since) % g.signalBreathMs) + g.signalBreathMs : 0
  const breath = animate && decision && state === 'waiting'
    ? `<g transform="translate(${coord(x)} ${y - 6})"><circle r="3.4" fill="${look.lower}" opacity=".23"><animateTransform attributeName="transform" type="scale" values="1;1.25;1.5;1.25" dur="${g.signalBreathMs / 1000}s" begin="${moveBegin(phase)}" calcMode="discrete" repeatCount="indefinite"/></circle></g>`
    : ''
  return `<g>${title(signal.title)}<use href="#sig-head" x="${coord(x)}" y="${y}"/>${ring ?? ''}<circle cx="${coord(x)}" cy="${y - 14.5}" r="2.6" fill="${look.upper}"/>`
    + breath + `<circle cx="${coord(x)}" cy="${y - 6}" r="2.6" fill="${look.lower}"/>`
    + (held !== undefined && held === decision?.id ? `<rect x="${coord(x - 9)}" y="${y - 24}" width="18" height="27" rx="5" fill="none" stroke="${colors.sky}" stroke-width="1.5"/>` : '')
    + '</g>'
}

function riders(map: YardMap, paint: typeof draw, clock?: MapClock, all = false, now = clock?.now ?? map.yard.at) {
  const sample = clock ? { now, riderSource:true } : map.native.parts.some(part => part.data?.moveSince !== undefined)
    ? { now, riderSource:true, stillHelpers:true as const } : undefined
  const source = paint(map.native, {mode:'shipped', clock:sample, allRiders:all || sample?.stillHelpers === true})
  const groups = readInk(source).children[0].children
  return new Map(groups.flatMap(group => {
    const key = group.children[0]?.tag === 'title' ? group.children.shift()!.text : undefined
    return key ? [[key, inkString(group)] as const] : []
  }))
}

function toolChip(rider: NonNullable<MapCar['rider']>) {
  if (!rider.tool) return ''
  const { x, y } = rider.feet, left = x + g.tileLeft, top = y - 16
  const ink = toolLooks[rider.running ? 'running' : 'used']
  return tilePlate(left, top, 16, 4) + `<rect x="${left}" y="${top}" width="16" height="16" rx="4" fill="${ink.fill}" stroke="${ink.stroke}" stroke-width="1.2"/>`
    + `<use href="#i-${rider.tool}" x="${left + 2}" y="${top + 2}" width="12" height="12" stroke="${ink.icon}"/>`
}

type Writer = ReturnType<typeof neonWriter>

function roofPool(feet: Point) {
  return `<ellipse cx="${feet.x}" cy="${feet.y+.5}" rx="16" ry="2.8" fill="${colors.body}" opacity=".22"/>`
}

function roofInk(writer: Writer, car: MapCar, source?: string, clock?: MapClock, before?: string, elapsed = 0,
  chip = car.rider ? toolChip(car.rider) : '') {
  const rider = car.rider, actor = car.actor
  if (!rider) return ''
  const {feet} = rider
  const outline = `<path transform="translate(${feet.x - 11} ${feet.y - 16}) scale(2)" d="${vacant}" fill="none" stroke="${colors.muted}" stroke-width=".5" stroke-dasharray="2 1.5"/>`
  const pose = source && writer.rider(source,2)
  if (!clock || !actor || rider.outlined || !pose) return chip + (rider.outlined ? outline : pose ?? '')
  if (rider.authored || rider.shared) return chip + pose
  const sleep = car.dim || actor.status === 'idle' || actor.status === 'failed'
  const z = sleep ? `<use href="#zed" x="${feet.x+10}" y="${feet.y-20}"/>` : ''
  return living(chip+pose+z,{id:actor.id,now:clock.now,feet:feet.y,ref:writer.ref,phased:true,large:true,sleep,
    eyes:{x:feet.x-11,y:feet.y-16,scale:2},before,elapsed})
}

function paintCar(writer: Writer, car: MapCar & { color: string; untitled?: boolean }, source: string | undefined,
  sample: {seconds: number; animate: boolean}, clock: MapClock | undefined, elapsed: number,
  changes: Transfer[] = [], oldSource?: string, late?: { at: number; source?: string }) {
  const cue = clock?.cue, actor = car.actor, rider = car.rider
  const move = changes.find(m => ['arrival','merge','approach','reflow','release'].includes(m.kind))
    ?? changes.find(m => m.kind === 'commit')
  const arrival = move?.kind === 'arrival'
  const departed = changes.some(m => m.kind === 'departure')
  const verdict = changes.find(m => m.kind === 'verdict'), version = changes.find(m => m.kind === 'version')
  const changedRider = changes.find(m => m.kind === 'rider'), poseChange = changes.find(m => m.kind === 'pose')
  const old = changedRider?.from ?? poseChange?.from
  const replaced = changedRider && (old?.actor?.id !== actor?.id || old?.rider?.outlined !== rider?.outlined)
  const lateRoof = arrival || !!replaced
  const oldRoof = cue?.move === 'hop' ? clock?.before?.sidings.find(s => s.car.id === cue.from)?.car : undefined
  const project = cue && clock && onYardRoof(cue,car) && !cue.reduced && (cue.move !== 'hop' || oldRoof)
    ? roofMove(cue, clock.now, car, mainX, oldRoof, writer.ref) : undefined
  const separateId = car.dim && !!car.id
  const hull = separateId ? {...car, lettering:{...car.lettering,tag:''}} : car
  const delay = arrival ? g.arrivalRollAt : move?.kind === 'merge' ? g.throwShare * move.duration : 0
  const clamped = move?.kind === 'commit' && move.from.x === move.to.x && move.from.y === move.to.y
  const railOnly = move?.kind === 'reflow' && move.from.x === move.to.x && move.from.y === move.to.y
  const rollEnd = arrival ? g.arrivalRollEnd : move?.kind === 'release' ? g.queueRollMs : clamped ? g.growMs : railOnly ? undefined : move?.duration
  const travelTime = rollEnd === undefined ? undefined : {elapsed,delay,duration:rollEnd-delay}
  const travels = move && (move.from.x !== move.to.x || move.from.y !== move.to.y)
  const titleSwap = travels && rollEnd !== undefined ? (rolling: string, parked: string) =>
    move.kind === 'merge' || move.kind === 'release' ? rolling : timedSwap(rollEnd, elapsed, rolling, parked) : undefined
  const versionLamp = version ? `<circle cx="${car.w-42}" cy="-39" r="6" fill="${neonInk.live}" opacity="0">`
    + tween('opacity',[0,1,0],[0,g.versionMs,g.releaseMs],elapsed) + '</circle>' : undefined
  const separateTitle = car.stage === 'siding' || car.stage === 'points'
  const options = {state:car.state, clock:sample, travel:travelTime, trail:false, signal:false,
    titleHalo:g.titleInk.haloStroke, separateTitle, versionLamp,
    // Y11: the new version waits for the roll; a queue car's lettering is gone in the first 150 ms, so old and new never cross.
    lettering:version ? ramp('opacity',0,1,g.queueRollMs,g.releaseMs,elapsed)
      : move?.kind === 'release' ? ramp('opacity',1,0,0,g.versionOutMs,elapsed) : undefined,
    idAnimation:arrival ? ramp('opacity',0,1,g.arrivalRollEnd,g.arrivalMs,elapsed) : undefined,
    titleSwap,
    feet:rider && !rider.outlined && !project && !lateRoof ? rider.feet : false as const}
  // T96: a side row's title stands in the words beside its car, not over it.
  const titleInk = (state: MapCar['state']) => separateTitle && !car.untitled ? writer.title(car,state,options) : ''
  let art = writer.car(hull, options), words = titleInk(car.state)
  if (verdict && verdict.from.state !== car.state) {
    art = fade(writer.car(hull,{...options,state:verdict.from.state}),1,0,0,g.verdictMs,elapsed)
      + fade(art,0,1,0,g.verdictMs,elapsed)
    if (words) words = fade(titleInk(verdict.from.state),1,0,0,g.verdictMs,elapsed) + fade(words,0,1,0,g.verdictMs,elapsed)
  }
  if (version) {
    const label = writer.words(version.from,car.state,car.color,{titleHalo:options.titleHalo})
    art += `<g transform="translate(${car.x} ${car.y})">${fade(label,1,0,0,g.versionOutMs,elapsed)}</g>`
  }

  const priorAtRoof = (ink: string) => old?.rider && rider
    ? `<g transform="translate(${rider.feet.x-old.rider.feet.x} ${rider.feet.y-old.rider.feet.y})">${ink}</g>` : ink
  let chip = rider ? toolChip(rider) : ''
  if (changedRider && !replaced && old?.rider) {
    chip = fade(priorAtRoof(toolChip(old.rider)),1,0,0,g.riderMs,elapsed) + fade(chip,0,1,0,g.riderMs,elapsed)
  }
  const priorPose = poseChange && oldSource ? priorAtRoof(writer.rider(oldSource,2)) : undefined
  const roofClock = sample.animate ? clock : undefined
  let pose = roofInk(writer,car,source,roofClock,priorPose,elapsed,chip)
  // F3/F8: a rider whose look turns during the move (tapping, then grumpy) swaps there, so the move ends on the still.
  if (late?.source !== undefined && late.source !== source && roofClock)
    pose = timedSwap(late.at-roofClock.now,0,pose,roofInk(writer,car,late.source,roofClock,undefined,elapsed,chip))
  if (project && rider) {
    const outline = roofInk(writer,{...car,rider:{...rider,outlined:true}},undefined,undefined,undefined,elapsed,'')
    const waiting = cue!.move === 'landing' || cue!.move === 'leap' ? windowInk(cue!, clock!.now, project.away, project.contact, outline) : ''
    const ordinary = (rider.outlined ? '' : roofPool(rider.feet)) + pose
    const live = toolChip(rider) + project.art + project.feet + project.settled + waiting
    // T367: a Live move waits for its roll; until paneAt the rider stands as it does when settled.
    pose = settledRoof(cue!, clock!.now,
      cue!.event.kind === 'live' ? timedSwap(cue!.paneAt-cue!.at, clock!.now-cue!.at, ordinary, live) : live, ordinary)
  } else if (lateRoof && rider && !rider.outlined) pose = roofPool(rider.feet) + pose
  if (arrival) pose = fade(pose,0,1,g.arrivalRollEnd,g.arrivalMs,elapsed)
  if (replaced && old) {
    const before = (old.rider && !old.rider.outlined ? roofPool(old.rider.feet) : '') + roofInk(writer,old,oldSource,roofClock)
    pose = fade(priorAtRoof(before),1,0,0,g.riderMs,elapsed) + fade(pose,0,1,0,g.riderMs,elapsed)
  }
  art += pose
  if (separateId) {
    const tag = `<g transform="translate(${car.x} ${car.y})">${writer.id(car, car.state, car.color)}</g>`
    if (car.dim) art = `<g opacity=".55">${art}</g>`
    art += arrival ? fade(tag,0,1,g.arrivalRollEnd,g.arrivalMs,elapsed) : tag
  }
  const motion = (ink: string) => {
    if (arrival) ink = fade(ink,0,1,g.arrivalRollAt,g.arrivalRollAt+g.carFadeMs,elapsed)
    if (departed) ink = fade(ink,1,0,0,g.carFadeMs,elapsed)
    if (move?.kind === 'release') ink = fade(ink,1,0,0,g.queueRollMs,elapsed)
    if (move?.overflow) ink = fade(ink,1,0,move.duration-g.carFadeMs,move.duration,elapsed)
    return ink
  }
  const id = car.id ? ` data-ticket="${esc(car.id)}"` : ''
  const key = esc(car.key), hover = title(car.hover), roll = move ? travel(move,car,elapsed) : ''
  return {
    hull: `<g data-branch="${key}"${id} opacity="${car.dim && !separateId ? .55 : 1}">${hover}${roll}${motion(art)}</g>`,
    words: words && `<g data-branch-title="${key}" opacity="${car.dim ? .55 : 1}">${roll}${motion(`<g transform="translate(${car.x} ${car.y})">${words}</g>`)}</g>`,
  }
}

export function yardMapWriter(map: YardMap, paint: typeof draw, clock?: MapClock, held?: string,
  caption: CaptionLine | null = emptyCaption, fadeCaption: boolean | number = false, top = map.topLine) {
  const cell = top?.cell
  const logWidth = cell === undefined ? captionLimits.pillWidth : pillColumns(logWords.tab, cell) * cell
  const log = {x: (top?.right ?? map.width - captionLimits.right) - logWidth, y: map.height - captionLimits.pillHeight,
    w: logWidth, label: logWords.tab}
  const drawPill = ({x, y, w, label}: typeof log, stroke?: string) => glassPill(x, y, w, cell === undefined ? label : undefined, stroke)
  const logPill = drawPill(log)
  const topPills = (top?.snap ? drawPill(top.snap) : '') +
    (top?.questions.map(pill => drawPill(pill, signalLooks.waiting.lower)).join('') ?? '')
  const links = pairClashes(map.yard).flatMap(clash => {
    const [a, b] = [clash.a, clash.b].map(name => map.sidings.find(s => s.car.key === name)?.car)
    return a && b ? [{clash, a, b}] : []
  })
  const transfersToDraw = !clock?.transfers && clock?.before && !clock.reduced ? yardMapMoves(map,clock.before) : []
  if (crowdedYardMoves(transfersToDraw,map,clock?.before)) clock = undefined
  const elapsed = clock ? clock.now - (clock.changedAt ?? clock.now) : 0
  const animate = !!clock && !clock.reduced && !clock.cue?.reduced
  const moves = animate ? clock.transfers?.filter(t => t.elapsed < t.duration) ?? (clock.before && elapsed >= 0 ? transfersToDraw.filter(t => elapsed < t.duration)
    .map(t => ({...t,elapsed,ratio:1,before:clock.before!})) : []) : []
  // Released queue entries and folded merges have no destination car in this
  // drawing. Their outgoing copies paint separately, even if a branch of the
  // same name already has a new train on a siding.
  const changesFor = (car: MapCar) => moves.filter(m => m.to === car && !m.overflow)
  const rings = animate && clock.before ? sceneMotion(map, clock).before : new Map<string,string>()
  if (animate && clock.transfers) {
    const sources = Map.groupBy(moves.filter(m => m.kind === 'signal' || m.kind === 'approach'), m => m.before)
    for (const [before, runs] of sources) {
      const phase = runs[0].elapsed
      for (const [id, ink] of sceneMotion(map,{...clock,before,changedAt:clock.now-phase}).before) rings.set(id,ink)
    }
  }
  const still = riders(map, paint, undefined, false, clock?.now)
  const moving = animate ? riders(map, paint, clock, true) : still
  const prior = new Map<YardMap,Map<string,string>>(), priorStill = new Map<YardMap,Map<string,string>>()
  const previousRider = (move:DrawnTransfer|undefined, key:string, poses:boolean) => {
    if (!move) return
    const cache = poses ? prior : priorStill
    if (!cache.has(move.before)) cache.set(move.before,riders(move.before,paint,poses ? clock : undefined,poses))
    return cache.get(move.before)?.get(key)
  }
  const open = new Set(openWaits(map.yard.decisions).map(waitKey))
  const turn = animate ? clock?.late : undefined
  const late = turn && {at:turn.at, still:riders(turn.map,paint), moving:riders(turn.map,paint,clock,true)}
  function render(glow: Glow, motion: boolean, poses: boolean, hold = false) {
    const writer = neonWriter(glow), sample = {seconds:clock?.seconds ?? 0, animate:animate && poses}
    const {width, height, mid} = map, side = !!map.side
    const right = width - g.mainEnd, main = side ? sideMain(map) : `M${mainX} ${mid}H${right}`
    // T96: when a side row comes or goes, main's last stretch and all that stands on it travel to the new bottom together.
    const shift = side && motion ? moves.find(m => m.before.side && m.before.mid !== mid) : undefined
    const mainMove = shift ? tween('d',[sideMain(shift.before),main],[0,g.resortMs],shift.elapsed) : ''
    const settle = (art: string) => shift && art
      ? shortenMove(`<g>${pointTravel({x:0,y:shift.before.mid},{x:0,y:mid},g.resortMs,shift.elapsed)}${art}</g>`,shift.ratio) : art
    const tint = (car: MapCar, color: string) => ({...car, color, untitled:side && (car.stage === 'siding' || car.stage === 'points')})
    const topPillSlot = '<!--top-pills-->', logPillSlot = '<!--log-pill-->'
    let body = `<defs/><rect width="${width}" height="${height}" fill="${colors.canvas}"/><rect width="${width}" height="${height}" fill="url(#dots)"/>`
    const noLane = map.yard.lanes.length
    const {areas, legend, overflow} = top ?? map
    if (areas) body += label(areas, colors.muted)
    body += legend.map(l => (l.lane === undefined ? '' : `<circle cx="${coord(l.x - g.legend.dotGap)}" cy="${l.y - 4}" r="4" fill="${laneInk(l.lane, noLane)}"/>`) + label(l, Y.legend)).join('')
    if (overflow) body += label(overflow, colors.text)
    if (top?.menu) body += label(top.menu, colors.muted)
    if (!side) body += topPillSlot
    body += `<svg y="${g.legendTop}" width="${width}" height="${height - g.legendTop - g.legendBottom}" viewBox="0 ${g.legendTop} ${width} ${height - g.legendTop - g.legendBottom}" overflow="hidden">`
    const outgoing = motion ? moves.filter(m => m.kind === 'merge' || m.kind === 'departure') : []
    const tracks = [...map.sidings.entries()].sort(([,a], [,b]) => Number(!!a.car.rider) - Number(!!b.car.rider))
    const layersIn = [...tracks.map(([index,siding]) => {
      const changes = motion ? changesFor(siding.car) : []
      return {id:'rail-in-'+index, siding, move:changes.find(m => ['arrival','reflow','commit'].includes(m.kind)), changes}
    }), ...outgoing.map((move,index) => ({id:'rail-out-'+index, siding:move.siding!, move, changes:[]}))]
    const phased = moves.some(move => move.elapsed !== elapsed || move.ratio !== 1) || clock?.transfers !== undefined
    const remaining = (duration:number,move?:DrawnTransfer) => phased && move ? Math.max(0,(duration-move.elapsed)*move.ratio) : duration
    const shaping = layersIn.map(({siding,move}) => {
      const prior = trackBefore(move)
      return prior && trackPaths(prior.track).complete !== trackPaths(siding.track).complete ? remaining(trackDuration(move),move) : 0
    })
    const casingFor = (siding: MapSiding, index: number, id: string) => {
      const neighbors = layersIn.flatMap(({siding:other,move}, i) => other.car.key === siding.car.key ? [] :
        [{track:other.track, includeReturn:i < index, moving:shaping[i], until:move && trackExit(move) !== undefined ? remaining(trackExit(move)!,move) : undefined}])
      const weight = g.railWidth.shadow + g.mergeCasing
      const paint = (crossings: ReturnType<typeof mergeCasings>, suffix = '') => {
        if (!crossings.length) return ''
        const d = crossings.map(([a,...rest]) => `M${xy(a)}C${rest.map(xy).join(' ')}`).join('')
        const stroke = `<path d="${d}" fill="none" stroke="${colors.canvas}" stroke-width="${weight}"/>`
        const x = siding.track.end.x
        if (crossings.every(([a]) => a.x - weight/2 >= x)) return stroke
        const clip = id + '-casing' + suffix
        return `<clipPath id="${clip}"><rect x="${x}" width="${coord(width-x)}" height="${height}"/></clipPath>`
          + `<g clip-path="url(#${clip})">${stroke}</g>`
      }
      const settling = Math.max(shaping[index], ...neighbors.map(other => other.moving))
      // Let the top stroke show the crossing while rails change shape. A casing
      // at either endpoint would punch a hole in the wrong rail during the tween.
      // A crossing also stops needing a casing when its other rail disappears.
      const times = [...new Set([0,settling,...neighbors.map(other => other.until ?? 0)])].sort((a,b) => a-b)
      const phases = times.map(at => {
        const crossings = at < settling && shaping[index] ? [] : mergeCasings(siding.track, neighbors.filter(other =>
          (other.until === undefined || at < other.until) && (at >= settling || !other.moving)))
        return {at, crossings, art:paint(crossings)}
      }).filter((phase,i,all) => i === 0 || phase.art !== all[i-1].art)
      let art = phases.at(-1)!.art
      for (let i = phases.length - 2; i >= 0; i--) {
        const at = phases[i+1].at
        art = timedSwap(at,phased ? 0 : elapsed,paint(phases[i].crossings,'-'+at),art)
      }
      return art
    }
    const spots = layersIn.map(({siding, move, changes}): SignalSpot[] => {
      const prior = trackBefore(move)
      const at = mergeMark(siding), from = prior && mergeMark(prior)
      const mark: SignalSpot = from && (from.x !== at.x || from.y !== at.y) ? {at,from,duration:trackDuration(move)} : {at}
      mark.run = move
      mark.until = move?.kind === 'departure' ? g.carFadeMs : trackExit(move)
      const marks = [mark]
      const verdict = changes.find(m => m.kind === 'verdict')
      const previous = verdict?.siding && mergeMark(verdict.siding)
      if (previous && (previous.x !== at.x || previous.y !== at.y)) marks.push({at:previous,until:g.verdictMs,run:verdict})
      const swap = changes.find(m => m.kind === 'signal' || m.kind === 'approach')
      const reflow = changes.find(m => m.kind === 'reflow')
      if (swap?.siding?.signal) marks.push({at:swap.siding.signal.at, until:g.signalMs,run:swap})
      if (siding.signal) {
        if (move?.kind === 'merge' || move?.kind === 'departure') marks.push({at:siding.signal.at,until:g.signalMs,run:move})
        else if (!swap && reflow?.siding?.signal) marks.push({at:siding.signal.at,from:reflow.siding.signal.at,duration:g.resortMs,run:reflow})
        else marks.push({at:siding.signal.at})
      }
      return marks
    })
    const spotMask = (id: string, exclusions: SignalSpot[]) => `<mask id="${id}" ${maskBounds(width,height)}>`
      + `<rect width="${width}" height="${height}" fill="white"/>` + exclusions.map(({at,from,duration,until,run}) => {
        const phase = run?.elapsed ?? elapsed
        const {x, y, w, h} = mergeSignalBox(at)
        const animation = duration && pointTravel(from,at,duration,phase)
        const box = `<rect x="${coord(x)}" y="${coord(y)}" width="${w}" height="${h}" fill="black"`
          + (animation ? '>' + animation + '</rect>' : '/>')
        return shortenMove(until === undefined ? box : timedSwap(until,phase,box,''),run?.ratio)
      }).join('') + '</mask>'
    const masked = (id: string, art: string) => `<g mask="url(#${id})">${art}</g>`
    const layers = layersIn.map(({id,siding,move,changes}, index) => {
      const verdict = changes.find(m => m.kind === 'verdict')
      const trackPaint = {elapsed:move?.elapsed ?? elapsed, noLane, width, height, side}
      const casing = side ? '' : casingFor(siding,index,id)
      const ink = paintSiding(writer,siding,id,casing,trackPaint,move)
      for (const part of ['defs','hill','lead','back','points','hit'] as const) ink[part] = shortenMove(ink[part],move?.ratio)
      if (verdict?.siding) {
        const old = paintSiding(writer,verdict.siding,id + '-old',side ? '' : casingFor(verdict.siding,index,id + '-old'),trackPaint)
        ink.defs += old.defs
        for (const part of ['hill','lead','points'] as const)
          ink[part] = fade(old[part],1,0,0,g.verdictMs,verdict.elapsed) + fade(ink[part],0,1,0,g.verdictMs,verdict.elapsed)
        ink.back = timedSwap(g.verdictMs,verdict.elapsed,old.back,ink.back)
        ink.hit = timedSwap(g.verdictMs,verdict.elapsed,`<g>${title(verdict.siding.car.hover)}${old.hit}</g>`,ink.hit)
      }
      if (motion) {
        const old = trackBefore(move)?.track ?? verdict?.siding?.track
        const exclusions = spots.flatMap((row,i) => i === index ? [] : row.filter(spot =>
          (old || spot.from || spot.until) && movingClearance(siding.track,old,spot)))
        if (exclusions.length) {
          const mask = id + '-spots'
          ink.defs += spotMask(mask,exclusions)
          ink.lead = masked(mask,ink.lead)
          ink.back = masked(mask,ink.back)
          ink.hit = masked(mask,ink.hit)
        }
      }
      return ink
    })
    const railDefs = layers.map(ink => ink.defs).join('')
    if (railDefs) body += `<defs>${railDefs}</defs>`
    // M6: even the ground and the pair-clash links leave the signal spots clear.
    const allSpots = spots.flat()
    const clearSpots = (art: string) => allSpots.length ? masked('rail-signal-spots',art) : art
    if (allSpots.length) body += spotMask('rail-signal-spots',allSpots)
    // M1: the whole Yard shares one back-to-front paint order, including moving sidings.
    body += clearSpots(layers.map(ink => ink.hill).join('')) + layers.map(ink => ink.lead).join('')
    body += settle(writer.rail(side ? S.trunkX + S.bend : mainX, right, mid))
    const mainStroke = (ink: string, weight: number) => shortenMove(stroke(main,ink,weight,'',mainMove),shift?.ratio)
    body += mainStroke(Y.mainShadow,8) + mainStroke(Y.mainBed,4) + mainStroke(Y.mainRail,2)
    body += label(map.trunk, Y.mainLabel, true)
    if (map.invite && (map.yard.repo.isUnborn || !outgoing.length)) body += settle(label(map.invite, colors.muted))
    const now = clock?.now ?? map.yard.at
    const paintSignal = (s?: MapSignal) => s ? signalInk(s,now,held,motion ? rings : undefined,sample.animate,clock?.until) : ''
    // The signal head can fade out, but a settled question's light is already out.
    const previousSignal = (s?: MapSignal) => s?.decision && !open.has(waitKey(s.decision))
      ? `<use href="#sig-head" x="${coord(s.at.x)}" y="${s.at.y}"/>` : paintSignal(s)
    let signals = ''
    for (const siding of map.sidings) {
      const changes = motion ? changesFor(siding.car) : []
      const signal = changes.find(m => m.kind === 'signal' || m.kind === 'approach' || m.kind === 'arrival')
      let ink = paintSignal(siding.signal)
      if (signal) {
        const previous = signal.kind === 'arrival' ? undefined : signal.siding?.signal
        const start = signal.duration - g.signalMs
        ink = shortenMove(fade(previousSignal(previous),1,0,0,g.signalMs,signal.elapsed) +
          fade(ink,0,1,start,signal.duration,signal.elapsed),signal.ratio)
      } else {
        const reflow = changes.find(m => m.kind === 'reflow')
        if (ink && reflow?.siding?.signal && siding.signal) {
          ink = `<g>${shortenMove(pointTravel(reflow.siding.signal.at,siding.signal.at,g.resortMs,reflow.elapsed),reflow.ratio)}${ink}</g>`
        }
      }
      signals += ink
    }
    for (const move of outgoing) signals += shortenMove(fade(previousSignal(move.siding?.signal),1,0,0,g.signalMs,move.elapsed),move.ratio)
    // T92/T91: the pair-clash link, tip to tip, in the Yard's clash red; its hover names the files. A pair with a siding off the picture is skipped.
    for (const {clash, a, b} of links) {
      const d = `M${coord(a.feetX)} ${coord(a.y)}L${coord(b.feetX)} ${coord(b.y)}`
      body += clearSpots(`<g data-clash="${esc(clash.a)}">${title(conflictTitle(clash.a, clash.b, clash.files.map(clashFile).join(', ')))}`
        + `<path d="${d}" fill="none" stroke="${Y.clash}" stroke-opacity="0" stroke-width="9"/><path d="${d}" fill="none" stroke="${Y.clash}"/></g>`)
    }
    body += layers.map(ink => ink.back).join('')
    const points = layers.map(ink => ink.points).join('')
    signals += settle(paintSignal(map.queueSignal))
    if (map.queueOverflow) body += settle(label(map.queueOverflow, colors.muted))
    // T111 F2: the Release car stands only once there is a commit.
    const cars = [...map.sidings.map(s => s.car), ...map.queue, ...(map.noRelease ? [] : [map.release])]
    const cast = poses ? moving : still
    const carTitles = new Map<MapCar,string>()
    const addCar = (car: MapCar, ink: ReturnType<typeof paintCar>, wrap: (part: string) => string, ratio?: number) => {
      body += shortenMove(wrap(ink.hull),ratio)
      if (ink.words) carTitles.set(car,shortenMove(wrap(ink.words),ratio))
    }
    for (const c of cars) {
      const changes = motion && !(c === map.release && map.yard.lanes.length > 1) ? changesFor(c) : []
      const merge = changes.find(m => m.kind === 'merge')
      const phase = changes[0]?.elapsed ?? elapsed
      const ratio = changes[0]?.ratio
      const cue = clock?.cues?.find(cue => onYardRoof(cue,c)) ?? clock?.cue
      const carClock = clock && (cue === clock.cue ? clock : {...clock,cue,before:cue && clock.cueOrigins?.get(cue)})
      const priorInk = previousRider(merge ?? changes.find(m => m.kind === 'rider' || m.kind === 'pose'),c.key,poses)
      const color = c.stage === 'release' ? neonInk.live : laneInk(c.lane, noLane)
      const car = merge?.from ?? c
      // S1: near the size limit, a rider with no part in the move holds still.
      const quiet = hold && !changes.length && !(cue && onYardRoof(cue, c))
      const ink = paintCar(writer,tint(car,color),merge ? priorInk : (quiet ? still : cast).get(car.key),
        quiet ? {...sample, animate:false} : sample,animate && !quiet ? carClock : undefined,phase,changes,priorInk,
        late && !merge ? {at:late.at, source:(quiet || !poses ? late.still : late.moving).get(car.key)} : undefined)
      if (merge) {
        const parked = paintCar(writer,tint(c,color),undefined,sample,undefined,phase)
        body += shortenMove(timedSwap(merge.duration,phase,ink.hull,parked.hull),ratio)
        carTitles.set(car,shortenMove(timedSwap(merge.duration,phase,ink.words,parked.words),ratio))
      } else {
        const cutIn = layersIn.find(layer => layer.siding.car === c && layer.move?.kind === 'arrival' && layer.siding.track.start)
        // T96: the release has no move of its own when the bottom shifts, so it rides the stretch it stands on.
        const rides = c === map.release && !changes.some(m => m.from.y !== m.to.y)
        addCar(car, ink, part => cutIn ? `<g clip-path="url(#${cutIn.id}-car)">${part}</g>` : rides ? settle(part) : part,ratio)
      }
    }
    // Each car released by its lane rolls into the release car; the pills carry the per-lane versions.
    if (motion) for (const move of moves) {
      if (move.kind !== 'release' && move.kind !== 'departure' && !move.overflow) continue
      const ink = paintCar(writer,tint(move.from,laneInk(move.from.lane,noLane)),previousRider(move,move.from.key,poses),sample,
        animate ? clock : undefined,move.elapsed,[move])
      addCar(move.from, ink, part => move.kind === 'departure' ? timedSwap(g.carFadeMs,move.elapsed,part,'') : part,move.ratio)
    }
    // The rail hit path and the lettering share one tooltip above the merge points.
    const sidingWords = layersIn.map(({siding: {car}, move}, index) => {
      const ink = `<g>${title(car.hover)}${layers[index].hit}${carTitles.get(car) ?? ''}</g>`
      const exit = trackExit(move)
      return move && exit !== undefined ? shortenMove(timedSwap(exit,move.elapsed,ink,''),move.ratio) : ink
    }).join('')
    // T96: a side row's words come with its car, travel with its row and go when it goes.
    let rowWords = ''
    const rowOf = (of: YardMap, key: string) => of.side?.rows.find(row => row.key === key)
    for (const siding of side ? map.sidings : []) {
      const row = rowOf(map,siding.car.key), changes = motion ? changesFor(siding.car) : []
      if (!row) continue
      const arrival = changes.find(m => m.kind === 'arrival'), reflow = changes.find(m => m.kind === 'reflow')
      const ink = sideWords(row,siding)
      rowWords += arrival ? shortenMove(fade(ink,0,1,g.arrivalRollEnd,g.arrivalMs,arrival.elapsed),arrival.ratio)
        : reflow?.siding ? `<g>${shortenMove(pointTravel(reflow.siding.track.end,siding.track.end,g.resortMs,reflow.elapsed),reflow.ratio)}${ink}</g>` : ink
    }
    for (const move of side ? outgoing : []) {
      const row = rowOf(move.before,move.from.key)
      if (row && move.siding) rowWords += shortenMove(fadeAway(sideWords(row,move.siding),0,g.carFadeMs,move.elapsed),move.ratio)
    }
    body += points + sidingWords + rowWords + signals + '</svg>'
    const captionRight = (map.foot?.x ?? (map.key[0] ? map.key[0].x - g.keyRoom : width - captionLimits.right - captionLimits.pillWidth)) - captionLimits.gap
    body += side ? logPill : logPillSlot
    if (caption) body += drawCaption(caption, side ? 14 : yardCaptionX, height - (side ? S.footUp : g.footInset), captionRight, animate ? fadeCaption : false)
    const foot = map.foot ? label(map.foot,colors.muted) : ''
    const departure = outgoing.find(m => m.kind === 'departure')
    const previousFoot = departure?.before.foot
    body += departure && previousFoot?.text !== map.foot?.text
      ? timedSwap(g.leaveMs,departure.elapsed,previousFoot ? label(previousFoot,colors.muted) : '',foot) : foot
    for (const l of map.key) {
      const x = l.x - 14, ly = l.y
      const symbol = l.verdict === 'clean' ? lever(x, ly - 4, 1, true)
        : l.verdict === 'clash' ? buffer(x, ly - 1)
          : stroke(`M${coord(x - 8)} ${ly - 4}h17`, l.verdict === 'behind' ? Y.behind : Y.keyRail, 2.2, l.verdict === 'behind' ? '3 4' : '')
      const ink = symbol + label(l, Y.key)
      body += l.text === w.key[l.verdict] ? ink : '<g>' + title(w.key[l.verdict]) + ink + '</g>'
    }
    const source = writer.finish(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${fonts.words}">${body}</svg>`)
    // Insert the wide pills after packing to keep their markup and leave nested roof SVGs inside the track viewport.
    return side ? source : source.replace(topPillSlot, () => topPills).replace(logPillSlot, () => logPill)
  }
  function pictures() {
    const {characters, leanFraction} = pictureLimit
    let source = render('full', true, true)
    if (source.length > characters * leanFraction) source = render('lean', true, true)
    // S1 (as on Tickets): during a move, past holdRidersAt, riders outside the move hold still before any motion is dropped.
    if (moves.length && source.length > ticketTab.holdRidersAt) source = render('lean', true, true, true)
    // T126: shed riders' poses and loops first (all riders stand), and the rails' and cars' moves only last.
    if (source.length > characters) source = render('lean', true, false, true)
    if (source.length > characters) source = render('lean', false, false)
    return source.length <= characters ? [{source, lane:undefined}] : []
  }
  const copies = top && links.map(({clash, a, b}) => ({clash, x: (a.feetX + b.feetX) / 2, y: (a.y + b.y) / 2}))
  return { render, pictures, pills: top && {questions: top.questions, snap: top.snap, log}, copies }
}
