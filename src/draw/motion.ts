import type { Part, Scene } from '../../types/scene.ts'
import type { TicketScene } from '../layout/tickets.ts'
import type { Actor } from '../../types/yard.ts'
import { colors } from './looks.ts'
import { metrics as m } from '../layout/metrics.ts'
import { ACTIONS, TURNS_TO_ITS_WORK, playAction, playAsking } from './poses.ts'
import type { PoseAction } from './poses.ts'
import type { Held } from '../names.ts'
import { actorPhase, lifeFrozen, tweenMs } from './life.ts'
import { moveBegin } from './moves.ts'
import { helperPose } from './helper.ts'
import { critterLife, isLeadHat, motionTimes, moveTimes, ticketSide } from '../words.ts'
import type { CodexAction } from '../words.ts'
import { codexPet } from './codex-pet.ts'

type MotionScene = Scene & Partial<Pick<TicketScene, 'headers' | 'folded' | 'side'>>

/**
 * DESIGN.md section 6, rule 4: one clock. Every loop begins at a negative
 * offset from the shared start (time zero), and every one-off move begins at
 * minus the time since its change and holds at its end. A redraw at any
 * moment then lands mid-motion in the right place.
 */
export type Clock = {
  /** Sample roster poses while leaving the rest of the scene still. */
  stillHelpers?: true
  /** Wall time of this drawing, in ms. */
  now: number
  cue?: import('./playlist.ts').Cue
  /** The scene shown before the last change, and when that change came. */
  before?: MotionScene
  changedAt?: number
  /** No loops and no moves. */
  reduced?: boolean
  /** The neon writer paints the rider's breath after interning its pose and shadow. */
  riderSource?: boolean
}

export type Motion = {
  /** Markup placed before, inside (last) and after the part with that id. */
  before: Map<string, string>
  inside: Map<string, string>
  after: Map<string, string>
  /** Parts of the scene before that are gone now, with their fade. */
  ghosts: { id: string; fade: string }[]
  /** Characters of drawn-pose actions in this motion; draw trims them when the picture outgrows the pane. */
  actionSize: number
  /** Parts on the roll: drawn last, so a moving plate covers what it passes instead of showing through. */
  front: Set<string>
  travel: Map<string, {delay:number; duration:number; elapsed:number}>
  lettering: Map<string,string>
  /** Car body and attached details share one resize beat, with separate transforms. */
  carWidths: Map<string, { hull: string; shift: (dx: number, dy?: number) => string }>
  laneShifts: Map<string, string>
  laneHeights: Map<string, string>
  releasingPair?: boolean
  /** T538: a count whose cell went fades out where it stood. */
  countFade?: string
}

export { motionTimes }

/** How far short of its ring a car going live stops (0.9.8). */
const RIDE_GAP = 3
const EASE = '.42 0 .58 1', OUT = '0 0 .58 1', TRAVEL = '.65 0 .35 1'
const f = (v: number) => String(Math.round(v * 1000) / 1000)

function el(tag: string, attrs: Record<string, string | number | undefined>, body = ''): string {
  const a = Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${v}"`).join('')
  return body ? `<${tag}${a}>${body}</${tag}>` : `<${tag}${a}/>`
}

/** The board's stationary fade for a car coming or going. */
export function plainFade(elapsed: number, from: number, to: number) {
  return el('animate', { attributeName:'opacity', from, to, dur:`${f(motionTimes.fade / 1000)}s`, begin:moveBegin(elapsed), fill:'freeze' })
}

function eased(count: number, spline?: string, keyTimes?: string) {
  if (!spline) return keyTimes ? { keyTimes } : {}
  return {
    calcMode: 'spline',
    keyTimes: keyTimes ?? Array.from({ length: count }, (_, i) => f(i / (count - 1))).join(';'),
    keySplines: Array(count - 1).fill(spline).join(';'),
  }
}

const movers = (p: Part) => p.data?.tag === 'g' && (['train', 'critter', 'signal', 'clash'].includes(p.kind) || p.id.startsWith('caption:') || p.id.startsWith('idea:'))

function index(scene: Scene) {
  const byId = new Map<string, Part>(), kids = new Map<string, Part[]>()
  for (const p of scene.parts) {
    byId.set(p.id, p)
    if (p.parent !== undefined) kids.set(p.parent, [...(kids.get(p.parent) ?? []), p])
  }
  return { byId, kids }
}

/** Where a moving part stands: a child that keeps its place when the part's look changes. */
function anchor(part: Part, kids: Map<string, Part[]>) {
  if (part.kind === 'lane') return part.box
  const children = kids.get(part.id) ?? []
  const child = part.kind === 'train' ? children.find(c => c.kind === 'nameplate')
    : part.kind === 'signal' ? children.find(c => c.data?.href === '#sig-head') : undefined
  const box = (child ?? children[0] ?? part).box
  return { x: box.x, y: box.y }
}

export function motion(scene: MotionScene, clock: Clock, actionAllowance = Infinity, poseLimit: number = motionTimes.moving): Motion {
  if (clock.riderSource && lifeFrozen()) clock = { ...clock, stillHelpers:true }
  const out: Motion = { before: new Map(), inside: new Map(), after: new Map(), ghosts: [], actionSize: 0, front: new Set(), carWidths: new Map(), travel:new Map(), lettering:new Map(), laneShifts:new Map(), laneHeights:new Map() }
  if (clock.reduced) return out
  const t = motionTimes, now = clock.now
  const put = (map: Map<string, string>, id: string, markup: string) => map.set(id, (map.get(id) ?? '') + markup)
  const loop = (dur: number, phase = 0) => ({ dur: `${f(dur / 1000)}s`, begin: `-${f(((((now - phase) % dur) + dur) % dur || dur) / 1000)}s`, repeatCount: 'indefinite' })
  const { byId, kids } = index(scene)
  const attributes = (a: Record<string, string>) => Object.entries(a).map(([k, v]) => ` ${k}="${v}"`).join('')
  /** The critter's drawn-pose action, looping from the shared clock or played once from its start; none once that is over. */
  const act = (part: Part, children: Part[], phase: number) => {
    const name = part.data?.action
    if (typeof part.data?.codexSince === 'number') {
      return codexPet({ action: part.data.codexAction as CodexAction, since: part.data.codexSince }, now, !clock.stillHelpers)
    }
    const hat = children.map(c => String(c.data?.href ?? '')).find(href => href.startsWith('#h-'))?.slice(1)
    if (typeof part.data?.moveSince === 'number') {
      const held = children.map(c => String(c.data?.href ?? '')).find(href => href.startsWith('#p-'))?.slice(3) as Held | undefined
      return helperPose({ look:held, move:name as Actor['move'], moveSince:part.data.moveSince },now,!clock.stillHelpers,!part.data.roof,isLeadHat(hat) ? hat : undefined)
    }
    if (clock.stillHelpers) return ''
    if (typeof part.data?.askSince === 'number' && part.data.askHeld) {
      const face = children.some(c => c.data?.href === '#f-grump') ? 'f-grump' : 'f-ask'
      return playAsking(part.data.askHeld as Held, part.data.askSince, now, isLeadHat(hat), face).body
    }
    if (!ACTIONS.includes(name as PoseAction)) return ''
    const options = { hat, ground:false, helper:false, turned: part.data?.faces === 'right' && TURNS_TO_ITS_WORK.includes(name as PoseAction) }
    if (part.data?.actionStart === undefined) return playAction(name as PoseAction, { ...options, timing: dur => attributes(loop(dur * 1000, phase)) }).body
    const elapsed = Math.max(0, now - Number(part.data.actionStart))
    const once = playAction(name as PoseAction, { ...options, timing: dur => attributes({ dur: `${f(dur)}s`, begin: `-${f(elapsed / 1000)}s`, fill: 'freeze' }) })
    return elapsed < once.dur * 1000 ? once.body : ''
  }

  // Assign actions while the allowance lasts: this chat's own critter first,
  // then the stopped, then the rest in scene order. Each actor keeps its phase.
  const poseOf = (children: Part[]) => {
    const body = children.filter(c => /^#(cl-|f-|h-)/.test(String(c.data?.href ?? '')))
    return { body, pose: /translate\(([-\d.]+) ([-\d.]+)\) scale\(([-\d.]+)\)/.exec(String(body[0]?.data?.transform ?? '')) }
  }
  const riders = scene.parts.filter(p => p.kind === 'critter' && p.data?.tag === 'g' && poseOf(kids.get(p.id) ?? []).pose)
  const rank = (p: Part) => p.data?.faces === 'right' ? 0 : p.state === 'stopped' ? 1 : p.state === 'idle' ? 3 : 2 // asleep plays last (0.9.8)
  const acts = new Map<string, string>()
  const phaseOf = (part: Part) => -actorPhase(String(part.data?.actor ?? part.id))
  for (const part of [...riders].sort((a, b) => rank(a) - rank(b))) {
    const codex = part.data?.codexSince !== undefined
    if (!codex && acts.size >= poseLimit) continue
    // The sleeping loop in living() supplies the slower breath once, beneath the Z.
    const played = clock.riderSource && part.data?.moveSince === undefined && part.data?.action === 'sleeping' ? '' : act(part, kids.get(part.id) ?? [], phaseOf(part))
    if (!played || !codex && out.actionSize + played.length > actionAllowance) continue
    acts.set(part.id, played)
    out.actionSize += played.length
  }

  // Loops. Beyond the riders that play, a working critter keeps the slow breath in place of its bob.
  let moving = acts.size
  const active = scene.parts.find(p => p.kind === 'lever' && p.data?.tag === 'g' && p.state !== 'answered')?.id.slice('lever:'.length)
  for (const part of scene.parts) {
    const children = kids.get(part.id) ?? []
    const role = part.data?.role, href = String(part.data?.href ?? '')

    if (part.kind === 'critter' && part.data?.tag === 'g') {
      const { body, pose } = poseOf(children)
      if (!pose) continue
      const y = Number(pose[2]), scale = Number(pose[3]), phase = phaseOf(part)
      // A drawn-pose action plays in place of the still, its hand and its loops; the tool tile stays.
      const played = acts.get(part.id)
      if (played) {
        const playsHeld = part.data?.moveSince !== undefined || part.data?.askSince !== undefined || part.data?.action === 'typing' && body.some(e => isLeadHat(String(e.data?.href).slice(1)))
        const still = children.filter(c => body.includes(c) || c.data?.href === '#zed'
          || playsHeld && String(c.data?.href).startsWith('#p-') || c.data?.role === 'grumble' || c.data?.role === 'hand')
        put(out.before, still[0].id, '<g display="none">')
        put(out.after, still.at(-1)!.id, `</g><g transform="translate(${pose[1]} ${pose[2]}) scale(${pose[3]})">${played}</g>`)
        continue
      }
      if (clock.stillHelpers) continue
      const feet = y + m.critter.gridHeight * scale
      const move = clock.riderSource ? '' : part.state === 'working' && moving++ < t.moving
        ? el('animateTransform', { attributeName: 'transform', type: 'translate', values: `0 0;0 ${f(-t.bobLift * scale)};0 0`, ...eased(3, EASE), ...loop(t.bob, phase) })
        : (() => {
          const timing = { ...eased(3, EASE), ...loop(part.state === 'idle' ? t.sleep : t.breathe, phase) }
          return el('animateTransform', { attributeName: 'transform', type: 'translate', values: `0 0;0 ${f(-feet * t.breatheStretch)};0 0`, ...timing })
            + el('animateTransform', { attributeName: 'transform', type: 'scale', values: `1 1;1 ${1 + t.breatheStretch};1 1`, additive: 'sum', ...timing })
        })()
      put(out.before, body[0].id, `<g>${move}`)
      put(out.after, body.at(-1)!.id, '</g>')
      for (const c of children) {
        const art = String(c.data?.href ?? '')
        const pivot = art === '#cl-arm-r-up' ? t.waveRight : art === '#cl-arm-l-up' ? t.waveLeft : undefined
        if (pivot) {
          const [a, b] = t.waveAngles, at = `${pivot[0]} ${pivot[1]}`
          put(out.inside, c.id, el('animateTransform', { attributeName: 'transform', type: 'rotate', values: `${a} ${at};${b} ${at};${a} ${at}`, additive: 'sum', ...eased(3, EASE), ...loop(t.wave, phase) }))
        }
        if (c.data?.role === 'grumble') put(out.inside, c.id, el('animateTransform', { attributeName: 'transform', type: 'translate', values: '0 0;1 -1', additive: 'sum', calcMode: 'discrete', keyTimes: '0;.5', ...loop(t.grumble) }))
      }
      children.filter(c => c.data?.href === '#zed').forEach((z, i) => {
        const timing = loop(t.zed, phase + i * t.zed / 2)
        put(out.inside, z.id, el('animateTransform', { attributeName: 'transform', type: 'translate', from: t.zedFrom.join(' '), to: t.zedTo.join(' '), ...eased(2, OUT), ...timing })
          + el('animate', { attributeName: 'opacity', values: '0;1;0', keyTimes: '0;.3;1', ...(clock.riderSource ? {calcMode:'spline',keySplines:`${OUT};${OUT}`} : {}), ...timing }))
      })
    }

    if (part.kind === 'tool' && part.state === 'running' && part.data?.tag === 'rect' && !part.data.large) {
      const { x, y, width, height, rx } = part.data as Record<string, number>
      const cx = x + width / 2, cy = y + height / 2, grow = 1 - t.ringGrow, timing = { ...eased(2, OUT), ...loop(t.ring) }
      put(out.before, part.id, el('rect', { x, y, width, height, rx, fill: 'none', stroke: colors.sky, 'stroke-width': t.ringStroke, opacity: 0 },
        el('animateTransform', { attributeName: 'transform', type: 'translate', from: '0 0', to: `${f(cx * grow)} ${f(cy * grow)}`, ...timing })
        + el('animateTransform', { attributeName: 'transform', type: 'scale', from: 1, to: t.ringGrow, additive: 'sum', ...timing })
        + el('animate', { attributeName: 'opacity', from: 0.7, to: 0, ...timing })))
    }

    if (part.kind === 'line' && part.data?.tag === 'g') {
      const wire = children.find(c => c.data?.role === 'wire')
      if (!wire) continue
      const agent = Boolean(wire.data?.agent)
      put(out.inside, wire.id, el('animate', { attributeName: 'stroke-dashoffset', from: 0, to: t.dashRun, ...loop(agent ? t.agentDash : t.dash) }))
      put(out.inside, part.id, el('circle', { r: agent ? t.agentDotRadius : t.dotRadius, fill: colors.text },
        el('animateMotion', { path: String(wire.data?.d), keyPoints: '0;1;1', keyTimes: '0;0.6;1', calcMode: 'linear', ...loop(agent ? t.agentDot : t.dot) })))
    }

    if (part.kind === 'train' && part.state === 'working' && part.id.startsWith('train:')) {
      const nose = children.find(c => c.data?.role === 'train-nose')
      if (nose) {
        const cx = nose.box.x + t.steamAt[0], cy = nose.box.y + t.steamAt[1]
        put(out.inside, part.id, [0, 1, 2].map(i => {
          const timing = loop(t.steam, i * t.steamGap)
          return el('g', {}, el('animateTransform', { attributeName: 'transform', type: 'translate', from: '0 0', to: t.steamDrift.join(' '), ...timing })
            + el('circle', { cx, cy, r: t.steamRadius[0], fill: colors.text, opacity: 0 },
              el('animate', { attributeName: 'r', from: t.steamRadius[0], to: t.steamRadius[1], ...timing })
              + el('animate', { attributeName: 'opacity', from: 0.4, to: 0, ...timing })))
        }).join(''))
      }
    }

    if (role === 'handcar-lever' && byId.get(part.parent ?? '')?.state === 'working') {
      const { x1, y1, x2, y2 } = part.data as Record<string, number>
      if (y1 === y2) {
        const at = `${f((x1 + x2) / 2)} ${y1}`
        put(out.inside, part.id, el('animateTransform', { attributeName: 'transform', type: 'rotate', values: `${-t.sawAngle} ${at};${t.sawAngle} ${at};${-t.sawAngle} ${at}`, ...eased(3, EASE), ...loop(t.saw) }))
      }
    }

    // The decision that most needs an answer: its lit lamp has a halo and its lever's knob pulses.
    if (active !== undefined && part.kind === 'signal' && part.data?.tag === 'g' && part.state !== 'answered'
      && (part.id === `signal:${active}` || part.id === `signal:panel:${active}` && !byId.has(`signal:${active}`))) {
      const lit = children.find(c => c.data?.role === (part.state === 'stopped' ? 'signal-upper' : 'signal-lower'))
      const first = children.find(c => c.data?.role === 'signal-upper')
      if (lit && first) {
        const timing = { ...eased(2, OUT), ...loop(t.halo) }
        put(out.before, first.id, el('circle', { cx: lit.data!.cx as number, cy: lit.data!.cy as number, r: t.haloRadius[0], fill: 'none', stroke: part.state === 'stopped' ? colors.red : colors.amber, 'stroke-width': t.haloStroke, opacity: 0 },
          el('animate', { attributeName: 'r', from: t.haloRadius[0], to: t.haloRadius[1], ...timing })
          + el('animate', { attributeName: 'opacity', from: 0.7, to: 0, ...timing })))
      }
    }
    if (active !== undefined && role === 'lever-knob' && part.parent === `lever:${active}:arm`) {
      put(out.inside, part.id, el('animate', { attributeName: 'opacity', values: '1;.35;1', ...eased(3, EASE), ...loop(t.halo) }))
    }
  }

  // One-off moves since the last change, beat by beat. Every one begins at the change's stored start (a negative
  // `begin`) and holds its first value until its beat, so one drawing carries the whole sequence and a redraw lands
  // in the right beat. A move that is over is not drawn: the still is its end state (engine test 7).
  const elapsed = now - (clock.changedAt ?? now)
  if (!clock.before || elapsed < 0 || elapsed >= t.answer + t.roll + t.linger + t.fade + t.tidy + t.pop + t.hold) return out
  const c = changeOf(scene, clock.before)
  if (elapsed >= c.length) return out
  out.releasingPair = c.departures.size > 0
  const under = (at: number, dur: number) => elapsed < at + dur
  const once = (at: number, dur: number, values: (string | number)[], spline?: string | string[], keys?: number[]) => {
    const timing = { dur: `${f((at + dur) / 1000)}s`, begin: moveBegin(elapsed), fill: 'freeze' }
    if (at === 0 && values.length === 2) return { from: values[0], to: values[1], ...eased(2, spline as string | undefined), ...timing }
    const own = keys ?? values.map((_, i) => i / (values.length - 1)), splines = spline === undefined ? undefined : Array.isArray(spline) ? spline : Array<string>(values.length - 1).fill(spline)
    const held = at > 0
    return {
      values: (held ? [values[0], ...values] : values).join(';'),
      ...(splines ? { calcMode: 'spline' } : {}),
      keyTimes: (held ? [0, ...own.map(k => (at + k * dur) / (at + dur))] : own).map(f).join(';'),
      ...(splines ? { keySplines: (held ? ['0 0 1 1', ...splines] : splines).join(';') } : {}),
      ...timing,
    }
  }
  const slide = (at: number, from: string, to: string) => el('animateTransform', { attributeName: 'transform', type: 'translate', ...once(at, t.roll, [from, to], TRAVEL) })
  const tidy = (at: number, from: string, extra: Record<string, string> = {}) => el('animateTransform', { attributeName: 'transform', type: 'translate', ...extra, ...once(at, t.tidy, [from, '0 0'], EASE) })
  const fade = (at: number, dur: number, from: number, to: number) => at === 0 && dur === t.fade
    ? plainFade(elapsed, from, to) : el('animate', { attributeName: 'opacity', ...once(at, dur, [from, to]) })
  const xy = (dx: number, dy: number) => `${f(dx)} ${f(dy)}`
  if ((c.departures.size || c.headShifts.length) && under(0,t.fade)) out.countFade = fade(0,t.fade,1,0)
  if (under(c.rollAt,c.headDuration)) for (const { stage, dx } of c.headShifts) {
    put(out.inside,'stage:'+stage,c.headDuration === t.roll ? slide(c.rollAt,xy(dx,0),'0 0') : tidy(c.rollAt,xy(dx,0)))
  }
  // T112 (M4): a car whose new place is to its left never drives backwards. It pulls out forwards as it fades and comes in nose first behind it.
  const noseFirst = (at: number, dur: number, dx: number, dy: number) => {
    const run = moveTimes.noseRun, keys = [0, moveTimes.noseOut, moveTimes.noseIn, 1]
    return el('animateTransform', { attributeName: 'transform', type: 'translate', ...once(at, dur, [xy(dx, dy), xy(dx + run, dy), xy(-run, 0), '0 0'], undefined, keys) })
      + el('animate', { attributeName: 'opacity', ...once(at, dur, [1, 0, 0, 1], undefined, keys) })
  }
  const wheels = (part:Part,delay:number,duration:number) => {
    if (part.kind === 'train') out.travel.set(part.id,{delay,duration,elapsed})
  }

  // The answer: a green ring from the lamp of a signal that was just answered, and the lever's swing.
  if (under(0, t.answer)) for (const part of c.answered) {
    const children = kids.get(part.id) ?? [], lit = children.find(k => k.data?.role === 'signal-lower'), first = children.find(k => k.data?.role === 'signal-upper')
    if (lit && first) put(out.before, first.id, el('circle', { cx: lit.data!.cx as number, cy: lit.data!.cy as number, r: t.haloRadius[0], fill: 'none', stroke: colors.green, 'stroke-width': t.haloStroke, opacity: 0 },
      el('animate', { attributeName: 'r', ...once(0, t.answer, [...t.haloRadius], OUT) }) + fade(0, t.answer, 0.7, 0)))
  }
  if (under(0, t.swing)) for (const { part, a, b, at } of c.swings) {
    put(out.inside, part.id, el('animateTransform', { attributeName: 'transform', type: 'rotate', ...once(0, t.swing, [`${a} ${at}`, `${f(b + (b - a) * t.swingOver)} ${at}`, `${b} ${at}`], [OUT, EASE], [0, 0.65, 1]) }))
  }
  // What leaves fades where it stood; a car that went live rides to its lane's ring first.
  if (under(0, t.fade)) for (const old of c.gone) out.ghosts.push({ id: old.id, fade: fade(0, t.fade, 1, 0) })
  // Both Review seats pull forward together. Switch the survivor to its Live drawing
  // at the handoff so the wider Live title never paints across its departing neighbour.
  const handoff = (from:number,to:number) => el('animate', { attributeName:'opacity', values:`${from};${to}`, keyTimes:'0;1',
    calcMode:'discrete', dur:`${t.fade/1000}s`, begin:moveBegin(elapsed), fill:'freeze' })
  if (under(0,t.fade)) for (const [id, departure] of c.departures) {
    const drive = el('animateTransform', { attributeName:'transform', type:'translate', ...once(0,t.fade,['0 0',xy(departure.dx,0)],EASE) })
    out.ghosts.push({ id, fade:drive + (departure.to ? handoff(1,0) : fade(0,t.fade,1,0)) })
    if (departure.to) put(out.inside,departure.to,handoff(0,1))
    wheels(c.had.get(id)!,0,t.fade)
  }
  // It rides across the cell, stays at the ring for `linger`, then fades into it.
  if (under(c.rollAt, t.roll + t.linger + t.fade)) {
    // The ride is one animation that lasts as long as the ghost does: the roll, then the same place held. A `freeze` that has already
    // run out when the picture is drawn is not kept by the pane (the car went back to its old column for the linger, seen 19 November).
    const lasts = t.roll + t.linger + t.fade
    const ride = (dx: number, dy: number) => el('animateTransform', { attributeName: 'transform', type: 'translate', ...once(c.rollAt, lasts, ['0 0', xy(dx, dy), xy(dx, dy)], [TRAVEL, '0 0 1 1'], [0, t.roll / lasts, 1]) })
    for (const { part, dx, dy } of c.rides) {
      wheels(part,c.rollAt,t.roll)
      out.ghosts.push({ id: part.id, fade: ride(dx, dy) + fade(c.rollAt + t.roll + t.linger, t.fade, 1, 0) })
    }
  }
  if (under(c.rollAt, t.roll)) {
    // The roll, for a change of stage: relative to its lane, which keeps its place until the cars have stopped. A new car comes in from
    // the left edge of the first column, solid after 0.4 s. Whatever rolls is drawn last, so it covers what it passes.
    for (const { part, dx, dy, isNew, release } of c.rolls) {
      const start = release ? 0 : c.rollAt
      wheels(part,start,c.rollAt+t.roll-start)
      // T96: in the side pane the next stage is below, so a car changing station also pulls out forwards and comes in nose first.
      const turns = part.data?.side === true && Math.abs(dy) >= ticketSide.rollThreshold
      put(out.inside, part.id, !isNew && (dx >= moveTimes.noseFirstAt || turns) ? noseFirst(c.rollAt, t.roll, dx, dy)
        : slide(c.rollAt, xy(dx, dy), '0 0') + (isNew ? fade(c.rollAt, t.fade, 0, 1) : ''))
      // These cars have their own clear lane once the Review pair has pulled away.
      if (!release) out.front.add(part.id)
    }
  }
  // A neighbour rolls or fades out as the remaining car slides between its two widths.
  for (const { part, old, mate, at, dur, shift } of c.reflows) if (under(at, dur)) {
    if (old.box.x !== part.box.x || old.box.y - shift !== part.box.y) wheels(part,at,dur)
    const animate = (type: string, from: string, to: string) => el('animateTransform', {
      attributeName: 'transform', type, ...once(at, dur, [from, to], dur === t.roll ? TRAVEL : EASE),
    })
    put(out.inside, part.id, animate('translate', xy(old.box.x-part.box.x, old.box.y-part.box.y-shift), '0 0'))
    out.carWidths.set(part.id, {
      hull: old.box.w === part.box.w ? '' : animate('scale', `${(old.box.w/part.box.w).toFixed(6)} 1`, '1 1'),
      shift: (dx, dy = 0) => dx || dy ? animate('translate', xy(dx,dy), '0 0') : '',
    })
    if (!c.had.has(mate.id) && mate.box.y === part.box.y) {
      const left = part.box.x < mate.box.x
      const overlap = left ? old.box.x+old.box.w-mate.box.x : mate.box.x+mate.box.w-old.box.x
      if (overlap > 0) {
        const distance = left ? old.box.x+old.box.w-part.box.x-part.box.w : part.box.x-old.box.x
        // Past halfway, the eased slide is at least as far along as a linear
        // slide. Reveal the arriving label as soon as its slot is safely clear.
        const clear = Math.max(.5,overlap/distance)
        out.lettering.set(mate.id,el('animate',{attributeName:'opacity',...once(at,dur,[0,0,1],undefined,[0,clear,1])}))
      }
    }
  }
  // The quick beat after it: gaps close, and the lanes take their new heights, name, band and cars together.
  // (A change that makes the grid taller does it as the roll starts, so a car never stands outside its lane.)
  // The cars left behind close up once the car that left has rolled out (`closeAt`), under nothing; the lane's own settle is its own beat.
  if (under(c.closeAt, t.tidy)) for (const { part, dx, dy } of c.tidies) if (Math.abs(dx) + Math.abs(dy) >= 0.5) {
    wheels(part,c.closeAt,t.tidy)
    put(out.inside, part.id, dx >= moveTimes.noseFirstAt ? noseFirst(c.closeAt, t.tidy, dx, dy) : tidy(c.closeAt, xy(dx, dy)))
  }
  if (under(c.settleAt, t.tidy)) {
    for (const { part, shift } of [...c.tidies, ...c.rolls, ...c.reflows]) if (Math.abs(shift) >= 0.5) {
      const translate = tidy(c.settleAt, xy(0, shift), { additive: 'sum' })
      put(out.inside, part.id, translate)
      if (part.kind === 'lane') out.laneShifts.set(part.id, translate)
    }
    for (const { part, from, to } of c.heights) {
      const height = el('animate', { attributeName:'height', ...once(c.settleAt,t.tidy,[from,to],EASE) })
      put(out.inside,part.id,height)
      out.laneHeights.set(part.id,height)
    }
    for (const { part, from, to } of c.rules) put(out.inside, part.id, el('animate', { attributeName: 'y2', ...once(c.settleAt, t.tidy, [from, to], EASE) }))
  }
  // What arrives fades in where it stands, and a Live ring's count changes once its car is there.
  for (const part of c.fresh) {
    const dur = part.kind === 'line' ? t.lineFade : t.fade
    const at = typeof part.data?.paired === 'boolean' ? 0 : c.arriveAt
    if (under(at, dur)) put(out.inside, part.id, fade(at, dur, 0, 1))
  }
  for (const part of c.counts) {
    if (c.had.has(part.id)) {
      if (c.arriveAt > 0 && under(c.arriveAt, t.pop)) {
        put(out.inside, part.id, fade(c.arriveAt, t.pop, 0, 1))
        out.ghosts.push({ id: part.id, fade: fade(c.arriveAt, t.pop, 1, 0) })
      }
      continue
    }
    // A ring that was not there (an empty one is not drawn) comes in under the arriving car; its count waits until the car has faded into it.
    const count = (kids.get(part.id) ?? []).find(k => k.data?.tag === 'text')
    if (c.rides.length === 0 || c.arriveAt === 0) { if (c.arriveAt > 0 && under(c.arriveAt, t.pop)) put(out.inside, part.id, fade(c.arriveAt, t.pop, 0, 1)); continue }
    if (under(c.rollAt + t.roll, t.fade)) put(out.inside, part.id, fade(c.rollAt + t.roll, t.fade, 0, 1))
    if (count !== undefined && under(c.arriveAt, t.pop)) put(out.inside, count.id, fade(c.arriveAt, t.pop, 0, 1))
  }
  return out
}

/** What changed between two scenes, sorted into beats: cause before effect, one thing at a time (round 3, section 2). */
function changeOf(scene: MotionScene, before: MotionScene) {
  const t = motionTimes, is = index(scene), was = index(before)
  const answered: Part[] = [], gone: Part[] = [], fresh: Part[] = [], counts: Part[] = []
  const swings: { part: Part; a: number; b: number; at: string }[] = []
  // `rolls` change stage (or arrive) and take the long roll; `shift` is how far its lane still stands from its new place.
  const lifts = new Map<string, { part: Part; shift: number }>()
  const rolls: { part: Part; dx: number; dy: number; shift: number; isNew: boolean; release?: boolean }[] = [], rides: { part: Part; dx: number; dy: number }[] = []
  const departures = new Map<string,{ dx:number; to?:string }>()
  // `tidies` only change row (or follow their lane); heights and rules follow the lane's new size.
  const tidies: { part: Part; dx: number; dy: number; shift: number }[] = [], heights: { part: Part; from: number; to: number }[] = [], rules: { part: Part; from: number; to: number }[] = []
  const resizing: { part: Part; old: Part; mate: Part; shift:number }[] = []
  const sameCell = (a: Part, b: Part) => a.data?.stage === b.data?.stage && a.data?.lane === b.data?.lane
  /** How far a part's lane still stands from its new top while the lanes keep their old heights. */
  const shiftOf = (part: Part) => {
    const id = part.kind === 'lane' ? part.id : part.data?.lane
    const now = typeof id === 'string' ? is.byId.get(id) : undefined, then = typeof id === 'string' ? was.byId.get(id) : undefined
    return now && then && Math.abs(then.box.y - now.box.y) >= 0.5 ? then.box.y - now.box.y : 0
  }
  for (const part of scene.parts) {
    const old = was.byId.get(part.id)
    if (part.kind === 'train' && typeof part.data?.releasePeers === 'string' && (!old || !sameCell(old,part))) {
      const peers = part.data.releasePeers.split(' ').map(id => was.byId.get(id))
        .filter((p): p is Part => !!p && p.data?.lane === part.data?.lane && !sameCell(p,part) && !is.byId.has(p.id))
      // Older readings may lack Review times. A visible member can still carry the
      // release to its destination if the chosen ticket has no old car of its own.
      const origin = old ?? peers[0]
      if (origin && peers.length) {
        const dx = origin.box.x-part.box.x, shift = shiftOf(part)
        const lead = dx < 0 ? Math.min(-dx,moveTimes.noseRun) : moveTimes.noseRun
        for (const peer of peers) departures.set(peer.id,{ dx:lead })
        departures.set(origin.id,{ dx:lead, to:part.id })
        rolls.push({ part, dx:dx+lead, dy:origin.box.y-part.box.y-shift, shift, isNew:false, release:true })
        continue
      }
    }
    if (movers(part) && old) {
      const from = anchor(old, was.kids), to = anchor(part, is.kids), dx = from.x - to.x, dy = from.y - to.y, shift = shiftOf(part)
      // A change of stage (column) is the long roll; a car that only changes its place in the same cell (a pair closing up) is a tidy.
      const isTicket = typeof part.data?.paired === 'boolean' && part.kind === 'train'
      const pairChanged = isTicket && sameCell(part, old) && part.data?.paired !== old.data?.paired
      const mate = pairChanged ? (part.data?.paired ? scene : before).parts.find(p => p.id !== part.id && p.kind === 'train' && sameCell(p, part)) : undefined
      if (mate) resizing.push({ part, old, mate, shift })
      else if (isTicket && !sameCell(part, old) || Math.abs(dx) >= 0.5 && (part.data?.stage === undefined || part.data.stage !== old.data?.stage)) rolls.push({ part, dx, dy: dy - shift, shift, isNew: false })
      else if (Math.abs(dx) + Math.abs(dy - shift) >= 0.5 || Math.abs(shift) >= 0.5) tidies.push({ part, dx, dy: dy - shift, shift })
      if (part.kind === 'signal' && part.state === 'answered' && old.state !== 'answered') answered.push(part)
    } else if (movers(part) && !old && typeof part.data?.paired === 'boolean') {
      fresh.push(part)
    } else if (movers(part) && !old && part.data?.home !== undefined && Math.abs(Number(part.data.home) - anchor(part, is.kids).x) >= 0.5) {
      rolls.push({ part, dx: Number(part.data.home) - anchor(part, is.kids).x, dy: 0, shift: shiftOf(part), isNew: true })
    } else if ((movers(part) || part.kind === 'line' && part.data?.tag === 'g') && !old) {
      fresh.push(part)
      if (shiftOf(part) !== 0) tidies.push({ part, dx: 0, dy: 0, shift: shiftOf(part) })
    } else if (old && (part.kind === 'lane' || part.data?.lane !== undefined || part.id.startsWith('more:') && part.data?.tiny === old.data?.tiny)) {
      // A lane's band, its name, its Live ring and its "+k more" move together with the lane (the band changes height too).
      const from = anchor(old, was.kids), to = anchor(part, is.kids), dy = from.y - to.y
      if (Math.abs(dy) >= 0.5) tidies.push({ part, dx: 0, dy: 0, shift: dy })
      if (part.kind === 'lane' && Math.abs(old.box.h - part.box.h) >= 0.5) heights.push({ part, from: old.box.h, to: part.box.h })
    } else if (old && part.data?.role === 'panel-rule' && Number(old.data?.y2) !== Number(part.data?.y2)) rules.push({ part, from: Number(old.data!.y2), to: Number(part.data!.y2) })
    if (part.kind === 'station' && part.data?.live !== undefined && part.data.live !== old?.data?.live) counts.push(part)
    const turn = /^rotate\(([-\d.]+) (.+)\)$/.exec(String(part.data?.transform ?? ''))
    const turned = /^rotate\(([-\d.]+) /.exec(String(old?.data?.transform ?? ''))
    if (turn && turned && turn[1] !== turned[1] && (part.data?.role === 'lever-arm' || part.data?.role === 'lever-knob')) swings.push({ part, a: Number(turned[1]), b: Number(turn[1]), at: turn[2] })
  }
  for (const old of before.parts) {
    if (!movers(old) || is.byId.has(old.id) || departures.has(old.id)) continue
    // A car (and its rider) whose ticket is now in a lane's Live ring rides there; anything else just leaves.
    const ticket = /^(?:critter:)?car:(.+)$/.exec(old.id)?.[1]
    const ring = ticket === undefined ? undefined : scene.parts.find(p => p.kind === 'station' && String(p.data?.live ?? '').split(' ').includes(ticket))
    if (!ring) { gone.push(old); continue }
    // The car stops with its nose (its right end) at the ring, level with it, and fades there; it never runs across the Live column (0.9.5).
    const from = anchor(was.byId.get(`car:${ticket}`) ?? old, was.kids), to = anchor(ring, is.kids)
    // Its nose stops RIDE_GAP short of the ring. The car keeps its level (dy 0): the ring comes to the middle of the car's height for the
    // hold (`lifts`), and goes to its own place in the lane's settle, after the fade (0.9.8: the car no longer sits 13 px off its Review level).
    const plate = was.byId.get(`nameplate:car:${ticket}`)?.box, ringBox = (is.kids.get(ring.id)?.[0] ?? ring).box
    rides.push({ part: old, dx: to.x - from.x - (plate?.w ?? 0) - RIDE_GAP, dy: 0 })
    if (!lifts.has(ring.id)) lifts.set(ring.id, { part: ring, shift: from.y + (plate?.h ?? 0) / 2 - (to.y + ringBox.h / 2) })
  }
  // The ring stands at the car's level until the lane settles; a ring that was already there swaps its tidy for this one, a new ring gets one.
  for (const { part, shift } of lifts.values()) {
    const own = tidies.find(x => x.part.id === part.id)
    if (own) own.shift = shift
    else tidies.push({ part, dx: 0, dy: 0, shift })
  }
  const rollAt = Math.max(answered.length + swings.length > 0 ? t.answer : 0, gone.length || departures.size ? t.fade : 0)
  const rolling = new Set([...rolls, ...rides].map(move => move.part.id))
  const reflows = resizing.map(move => rolling.has(move.mate.id)
    ? { ...move, at:rollAt, dur:t.roll } : { ...move, at:0, dur:t.fade })
  const isLong = rolls.length + rides.length > 0
  const headDuration = isLong ? t.roll : t.tidy
  const headShifts = scene.folded || scene.side || before.folded || before.side ? [] : (scene.headers ?? []).flatMap(head => {
    const old = before.headers?.find(h => h.stage === head.stage)
    return old && old.x !== head.x ? [{ stage:head.stage, dx:old.x-head.x }] : []
  })
  const rollEnd = rollAt + (isLong ? t.roll : 0)
  // The lanes settle once the cars have stopped, whatever the change of height, spacing included (0.9.5): one 0.4 s beat for every lane.
  // Where something arrives, or a lane needs more room, they settle as the roll starts instead, so the newcomer has a place to come to.
  const adds = scene.height > before.height || rolls.some(r => r.isNew) || fresh.some(p => p.kind === 'train') || heights.some(h => h.to > h.from)
  // Nothing else moves while a car lingers at its ring: the lane settles and the others close up only after the fade (0.9.8).
  const heldTo = rides.length > 0 ? rollEnd + t.linger + t.fade : 0
  const settleAt = Math.max(adds ? rollAt : rollEnd, heldTo)
  const closeAt = Math.max(rollEnd, heldTo)
  const closes = tidies.some(x => Math.abs(x.dx) + Math.abs(x.dy) >= 0.5)
  const settles = tidies.some(x => Math.abs(x.shift) >= 0.5) || heights.length + rules.length + rolls.filter(r => Math.abs(r.shift) >= 0.5).length > 0
  // A car that rides to the Live ring lingers there, then fades into it; the count ticks after.
  const arriveAt = Math.max(rollEnd + (rides.length > 0 ? t.linger + t.fade : 0), settles ? settleAt + t.tidy : 0, closes ? closeAt + t.tidy : 0,
    ...reflows.map(move => move.at + move.dur))
  const later = fresh.filter(p => typeof p.data?.paired !== 'boolean')
  const arrive = later.some(p => p.kind !== 'line') ? t.fade : later.length > 0 ? t.lineFade : counts.length > 0 && arriveAt > 0 ? t.pop : 0
  const length = Math.max(headShifts.length ? rollAt+headDuration : 0, fresh.length > later.length ? t.fade : 0, arriveAt + arrive + (isLong ? t.hold : 0))
  return { answered, swings, gone, rides, rolls, reflows, tidies, heights, rules, fresh, counts, departures, had:was.byId, rollAt, settleAt, closeAt, arriveAt, headShifts, headDuration, length }
}

/** How long the change from `before` to `scene` plays, in ms, its hold included: the next change waits this long. */
export function stepLength(scene: Scene, before: Scene): number {
  let length = changeOf(scene,before).length
  const old = new Map(before.parts.map(p => [p.id,p]))
  for (const part of scene.parts) {
    const prior = old.get(part.id)
    if (!prior) continue
    if (part.kind === 'critter' && part.data?.actor && part.data.actor === prior.data?.actor &&
        (part.state !== prior.state || part.data.action !== prior.data.action)) length = Math.max(length,tweenMs)
    if (part.kind === 'train' && part.data?.trail !== prior.data?.trail) length = Math.max(length,critterLife.trailFadeMs)
  }
  return length
}
