import { colors } from './looks.ts'
import { POSE_ACTIONS, ROLE_ACTIONS } from '../../types/scene.ts'
import { roleArt, type DrawingHold } from './role-art.ts'
import { askingArt } from './asking-art.ts'
import { allInk, inkString, readInk } from './cast.ts'
import { extraProfile, profileMove } from '../profile.ts'
import type { PoseAction } from '../../types/scene.ts'
import type { Held } from '../names.ts'
import { conductorMotion as cm, directorMotion as dm, heldStanding, isLeadHat, leadHat, poseBeat, poseSecondMs, raisedTools, revisedLoopKeyPlaces } from '../words.ts'

export type { PoseAction } from '../../types/scene.ts'

/**
 * Actions drawn pose by pose, starting with the mock-up
 * docs/design/review/poses/poses.mjs (which now draws from here). Every drawing
 * is in the Clawd's own grid (11 wide, 8 tall, feet at y 8). Every change of
 * drawing is an opacity animation that steps without blending (calcMode discrete).
 */
export const BEAT = poseBeat

export const ACTIONS = [...POSE_ACTIONS,...ROLE_ACTIONS] as const

export type PoseOptions = {
  /** A hat from the cast, drawn on the head in every drawing. */
  hat?: string | null
  /** T116: the role's held thing from the cast, drawn inside whatever moves the body unless the pose supplies it. */
  held?: string | null
  /** false leaves out what stands on the floor beside the Clawd: laptop, stack, rig, cabinet, crate and their lamps and parcels. */
  ground?: boolean
  /** false leaves out the small second Clawd in sending. */
  helper?: boolean
  /** true turns the whole action to face what stands on the Clawd's right; the hat keeps its brim as drawn. */
  turned?: boolean
  /** The animation's timing attributes for a round of `dur` seconds, with a leading space. */
  timing?: (dur: number) => string
  /** Seconds the last drawing is held after each round, so two riders are never in step; every beat keeps its length. */
  rest?: number
}
export type Played = { dur: number; count: number; body: string }
type Script = readonly (readonly [string, number])[]
type Extra = [string, (beat: number) => boolean, ('ground' | 'helper')?]

const B = colors.body, SH = colors.bodyShade, DK = colors.hand, HI = colors.bodyLight, INK = colors.canvas, SKY = colors.sky
export const n = (v: number) => String(Math.round(v * 100) / 100)
export const r = (x: number, y: number, w: number, h: number, fill: string, more = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"${more}/>`
export const use = (id: string) => `<use href="#${id}"/>`
export const fromFeet = (sx: number, sy: number, inner: string) => `<g transform="translate(5.5 8) scale(${sx} ${sy}) translate(-5.5 -8)">${inner}</g>`
export const streak = (x: number, y: number, w: number, o: number) => r(x, y, w, 0.7, HI, ` opacity="${o}"`)
export const times = (count: number, ...pair: [string, number][]) => Array.from({ length: count }, () => pair).flat()

// ---- pieces that do not change with the options -----------------------------------------------------------------
export const eyes: Record<string, string> = {
  open: r(1.8, 1.6, 1, 1.4, INK) + r(5.6, 1.6, 1, 1.4, INK),
  wide: r(1.8, 1.2, 1, 2.2, INK) + r(5.6, 1.2, 1, 2.2, INK),
  left: r(1.4, 2.1, 1.3, 0.7, INK) + r(5.2, 2.1, 1.3, 0.7, INK),
  right: r(2, 2.1, 1.3, 0.7, INK) + r(5.8, 2.1, 1.3, 0.7, INK),
  shut: r(1.5, 2.4, 1.6, 0.5, INK) + r(5.3, 2.4, 1.6, 0.5, INK),
  leftLow: r(1.4, 2.8, 1.3, 0.7, INK) + r(5.2, 2.8, 1.3, 0.7, INK),
  leftUp: r(1.4, 1.3, 1.3, 0.7, INK) + r(5.2, 1.3, 1.3, 0.7, INK),
  rightLow: r(2, 2.8, 1.3, 0.7, INK) + r(5.8, 2.8, 1.3, 0.7, INK),
}
export const near: Record<string, string> = {
  up: r(-1.4, 2.6, 2.6, 1, B) + r(-1.4, 2.6, 0.7, 1, HI),
  down: r(-1.4, 3.9, 2.6, 1, B) + r(-1.4, 3.9, 0.7, 1, HI),
  high: r(-0.2, -2, 1, 4.4, B) + r(-0.5, -2.8, 1.6, 0.9, HI),
  rest: r(0, 2.6, 1, 2, B),
  hold: r(-1.4, 3.2, 2.6, 1, B) + r(-1.4, 3.2, 0.7, 1, HI),
  brow: r(-0.2, 0.8, 1, 2.4, B) + r(0.3, 0.3, 1.8, 0.9, HI),
  holdHi: r(-1.4, 1.6, 2.6, 1, B) + r(-1.4, 1.6, 0.7, 1, HI),
  holdLo: r(-1.4, 4.6, 2.6, 1, B) + r(-1.4, 4.6, 0.7, 1, HI),
  point: r(-2.8, 2.6, 4, 1, B) + r(-2.8, 2.6, 0.7, 1, HI),
}
export const far: Record<string, string> = { up: r(-1, 2.4, 2, 1, DK), down: r(-1, 4.1, 2, 1, DK), none: '' }
// the four legs seen from three quarters: standing, or the two drawings of a trot
export const legs: Record<string, string> = {
  stand: r(1, 6, 1, 2, B) + r(5.5, 6, 1, 2, B) + r(3, 6, 1, 2, DK) + r(8.8, 6, 1, 2, DK),
  A: r(1, 6, 1, 2, B) + r(5.5, 6, 1, 1, B) + r(3, 6, 1, 1, DK) + r(8.8, 6, 1, 2, DK),
  B: r(1, 6, 1, 1, B) + r(5.5, 6, 1, 2, B) + r(3, 6, 1, 2, DK) + r(8.8, 6, 1, 1, DK),
}
const quarterBody = r(1, 0, 7.5, 6, B) + r(8.5, 0, 1.5, 6, SH) + r(1, 5.2, 7.5, 0.8, SH) + r(8.5, 5.2, 1.5, 0.8, DK)
// the laptop is the developer's held thing; it stands on a crate beside the Clawd
export const laptop = r(-5.2, 5.4, 4.2, 2.6, colors.handcar) + r(-5.2, 5.4, 4.2, 0.4, colors.rail) + r(-3.4, 6.4, 0.6, 1.6, colors.bed)
  + r(-4.8, 4.9, 3.5, 0.5, colors.muted) + r(-5, 2.3, 0.6, 2.6, colors.muted) + r(-4.4, 2.6, 0.4, 2, SKY)
export const crate = r(-5.2, 5.4, 4.2, 2.6, colors.handcar) + r(-5.2, 5.4, 4.2, 0.4, colors.rail) + r(-3.4, 6.4, 0.6, 1.6, colors.bed)
export const stack = crate + r(-4.8, 4.6, 3.2, 0.8, colors.text) + r(-4.8, 4.95, 3.2, 0.15, colors.faint)
export const page = r(-3.9, 0.8, 2.5, 3.4, colors.text) + [1.4, 2.2, 3].map(y => r(-3.5, y, 1.7, 0.3, colors.faint)).join('')
// the lamps of the test rig light one by one in the working blue; red and green are never used here
const lampY = [5.6, 3.8, 2]
export const rig = r(-4.9, 1.2, 2, 6.8, colors.panel, ` stroke="${colors.line}" stroke-width="0.3"`) + lampY.map(y => r(-4.4, y, 1, 1, colors.line)).join('')
export const lit = (i: number) => r(-4.4, lampY[i], 1, 1, SKY)
// front view built from pieces, so that arms, legs and eyes can change one at a time
export const torso = r(1, 0, 9, 6, B) + r(1, 5.2, 9, 0.8, SH)
export const mirror = (inner: string) => `<g transform="translate(11 0) scale(-1 1)">${inner}</g>`
export const legF: Record<string, string> = {
  stand: r(1, 6, 1, 2, B) + r(3, 6, 1, 2, DK) + r(7, 6, 1, 2, DK) + r(9, 6, 1, 2, B),
  tapUp: r(1, 6, 1, 2, B) + r(3, 6, 1, 2, DK) + r(7, 6, 1, 2, DK) + r(9, 6, 1, 1.2, B) + r(9, 6.6, 2.1, 0.6, B),
  tapDown: r(1, 6, 1, 2, B) + r(3, 6, 1, 2, DK) + r(7, 6, 1, 2, DK) + r(9, 6, 1, 2, B) + r(9, 7.4, 2.1, 0.6, B),
}
// an arm as seen on the left; the right arm is the same drawing mirrored
export const armF: Record<string, string> = {
  down: r(0, 2, 1, 2, B),
  lift: r(0, 0, 1, 2, B),
  up: r(0, -1, 1, 3.5, B) + r(-0.3, -1.8, 1.6, 0.9, HI),
  out: r(0, 0.4, 1, 2.1, B) + r(-0.7, -0.5, 1, 1.3, B) + r(-1.7, -1.3, 1.6, 0.9, HI),
  hip: r(-0.8, 2.4, 1.8, 0.9, B) + r(-0.8, 2.4, 0.9, 3, B) + r(-0.8, 4.5, 1.8, 0.9, B),
  wrist: r(0, 2, 1, 2.7, B) + r(1, 3.8, 2.4, 0.9, SH) + r(3.2, 3.6, 0.9, 1.3, colors.text),
  chin: r(0, 2.6, 1, 2.7, B) + r(1, 4.4, 3.2, 0.9, SH) + r(3.8, 4.1, 1.2, 1.2, HI),
  chin2: r(0, 2.6, 1, 2.7, B) + r(1, 4.4, 2.8, 0.9, SH) + r(3.4, 4.5, 1.2, 1.2, HI),
}
export const fe = (dx = 0, dy = 0, h = 1.4, w = 1) => r(2.2 + dx, 1.6 + dy, w, h, INK) + r(7.8 + dx, 1.6 + dy, w, h, INK)
export const shutF = r(1.9, 2.4, 1.6, 0.5, INK) + r(7.5, 2.4, 1.6, 0.5, INK)
export const askF = fe(0, -0.4, 2.2) + r(5, 4, 1, 1, INK)
export const brows = (d: string) => `<path d="${d}" fill="none" stroke="${INK}" stroke-width="0.5" stroke-linecap="square"/>`
export const frown = brows('M1.6 1l2.1.8M9.4 1l-2.1.8'), sadMouth = r(4.6, 4.2, 1.8, 0.5, INK) + r(4.1, 4.7, 0.5, 0.5, INK) + r(6.4, 4.7, 0.5, 0.5, INK)
export const puff = r(11.6, 3.4, 0.9, 0.5, colors.faint) + r(12.9, 3, 0.6, 0.4, colors.faint)
export const aside = fe(0.5, 0.6, 0.8, 1.2)
export const dust = r(-1.4, 7.3, 0.7, 0.7, colors.faint) + r(11.7, 7.3, 0.7, 0.7, colors.faint) + r(-2.4, 6.4, 0.5, 0.5, colors.faint) + r(12.9, 6.4, 0.5, 0.5, colors.faint)
export const zed = (x: number, y: number, s: number) => `<use href="#zed" transform="translate(${x} ${y}) scale(${s})"/>`
const breath = (i: number) => i < 40 ? i % 20 : -1
export const shades = r(1.4, 1.5, 8.2, 0.7, INK) + r(1.8, 1.5, 2.8, 1.8, INK) + r(6.4, 1.5, 2.8, 1.8, INK)
export const lens = (x: number, y: number) => r(x, y, 2.4, 2.4, colors.text) + r(x + 0.4, y + 0.4, 1.6, 1.6, INK) + r(x + 0.4, y + 0.4, 1.6, 1.6, SKY, ' opacity="0.3"') + r(x + 2.4, y + 1.5, 0.9, 0.6, colors.muted)
export const cabinet = r(-9.4, 1, 3.8, 7, colors.panel, ` stroke="${colors.line}" stroke-width="0.3"`) + [3.25, 5.5].map(y => r(-9.4, y, 3.8, 0.25, colors.line)).join('')
  + [2, 4.25, 6.5].map(y => r(-7.9, y, 0.8, 0.4, colors.muted)).join('')
export const drawerLit = r(-9.4, 3.5, 3.8, 2, colors.toolRunning, ` stroke="${SKY}" stroke-width="0.3"`) + r(-7.9, 4.25, 0.8, 0.4, SKY)
const small = (inner: string) => `<g transform="translate(-10.6 3.2) scale(0.6)">${inner}</g>`
export const dash = streak(-13.6, 4.4, 2.4, 0.5) + streak(-13, 6.2, 1.8, 0.4)
const sheetOver = r(2.5, -4.8, 6, 2.8, colors.text) + r(3.3, -4, 4.4, 0.4, colors.faint) + r(3.3, -3, 4.4, 0.4, colors.faint)
const within = (i: number, ...spans: [number, number][]) => spans.some(([a, b]) => i >= a && i <= b)
export const parcel = (x: number, y: number) => r(x, y, 4, 3, colors.panel, ` stroke="${SKY}" stroke-width="0.3"`) + r(x + 1.7, y, 0.6, 3, SKY)
export const falling = (y: number) => parcel(3.5, y) + r(5.2, y - 2.6, 0.5, 2, SKY, ' opacity="0.4"')
export const opened = r(-5.1, 2.4, 4, 3, colors.panel, ` stroke="${SKY}" stroke-width="0.3"`) + r(-6.3, 2, 1.4, 0.5, SKY) + r(-1.3, 2, 1.4, 0.5, SKY)
  + r(-3.6, 1.2, 0.5, 0.5, SKY) + r(-2.6, 0.3, 0.5, 0.5, SKY)

// the helper in sending is another Clawd: it never wears this one's hat
const plainFront = (face: string, arms = 'down', beret = '') => use('cl-body') + beret
  + (arms === 'up' ? use('cl-arm-l-up') + use('cl-arm-r-up') : use('cl-arm-l') + use('cl-arm-r')) + use(face)
export const helper = {
  stand: small(plainFront('f-open')), salute: small(use('cl-body') + use('cl-arm-l') + use('cl-arm-r-up') + use('f-open')),
  crouch: small(fromFeet(1.1, 0.8, plainFront('f-shut'))),
  land: small(fromFeet(1.12, 0.8, plainFront('f-open', 'up') + sheetOver)), bring: small(plainFront('f-open', 'up') + sheetOver),
}

const defaultTiming = (dur: number) => ` dur="${dur}s" repeatCount="indefinite"`
export const readyTiming = (dur: number) => defaultTiming(dur) + ' begin="0s"'

/**
 * T116 stage 2: a chat asks holding its role's tool. Four drawings (ready, dip, lift, show) from the cast's parts, no raised arm, no hat but the Director's beret;
 * the loop is 12 beats of 0.1 s with a hold on show, and with motion off the first drawing, ready, stays.
 */
const ASK_LIFT: Record<string, number> = { director: -3, lead: -2, developer: -3.5, designer: -2, review: -2.5, explore: -3, foreman: -2, scribe: -2 }
const raised = (role: keyof typeof raisedTools) => use(raisedTools[role][0])
// T237: the Conductor's raised baton takes the Director's asking placement; only the part changes.
const placedAs = (held: string) => held === 'conductor' ? 'director' : held
const asConductor = (art: string) => art.replace(raised('director'), raised('conductor'))
const ASK_SHOW: Record<string, string> = {
  director: `<g transform="translate(-0.15 -2.8) scale(1.5)">${raised('director')}</g>`,
  lead: `<g transform="translate(0.5 -2.4) scale(1.5)">${raised('lead')}</g>`,
  developer: `<g transform="translate(1.5 -4.15) scale(1.5)">${raised('developer')}</g>`,
  designer: `<g transform="translate(0.3 -2.4) scale(1.5)">${raised('designer')}</g>`,
  review: raised('review'),
  explore: `<g transform="translate(0 -2.8) scale(1.5)">${raised('explore')}</g>`,
  janitor: `<g transform="translate(0 0) scale(1.25) rotate(-14 -0.8 2.9)">${raised('janitor')}</g>`,
}
ASK_SHOW.conductor = asConductor(ASK_SHOW.director)
// T329: the Foreman raises the stamped parcel where a lead raises the flag; the Scribe raises the quill where a designer raises the brush.
ASK_SHOW.foreman = `<g transform="translate(0.5 -2.4) scale(1.5)">${raised('foreman')}</g>`
ASK_SHOW.scribe = `<g transform="translate(0.3 -2.4) scale(1.5)">${raised('scribe')}</g>`
export function askingDrawings(held: string, cap = false, face = 'f-ask'): Record<'ready' | 'dip' | 'lift' | 'show', string> {
  const base = askBody(cap && leadHat(held), face), tool = `<use href="#p-${held}"`
  return {
    ready: base + tool + '/>',
    dip: fromFeet(1.1, 0.84, base + tool + ' y="0.5"/>'),
    lift: fromFeet(0.93, 1.14, base + (held === 'janitor' ? raised('janitor') : tool + ` y="${ASK_LIFT[placedAs(held)]}"/>`)),
    show: base + ASK_SHOW[held],
  }
}
export const ASKING_SCRIPT: Script = [['ready', 3], ['dip', 1], ['lift', 1], ['show', 3], ['lift', 1], ['show', 3]]

// The steering chat's dress (the beret or the Conductor's) sits behind the arms and the face.
const askBody = (hat: string | false, face: string, armL = 'cl-arm-l') =>
  use('cl-body') + (hat ? use(hat) : '') + use(armL) + use('cl-arm-r') + use(face)
const heldAt = (id: string, y: number) => `<use href="#${id}" y="${y}"/>`
const bob = (dy: number, inner: string) => fromFeet(dm.neutral + dy * dm.bobWidth, dm.neutral - dy * dm.bobHeight, inner)

export function calmAskingDrawings(held: Held, cap = false, face = 'f-ask') {
  const body = askBody(cap && leadHat(held), face), id = `p-${held}`
  const ready = body + use(id)
  const placement = dm.show[placedAs(held) as keyof typeof dm.show]
  const show = body + (placement ? `<g transform="${placement}">${raised(held)}</g>` : ASK_SHOW[held])
  const [dipX, dipY, dipHeld] = dm.dip, [liftX, liftY, liftHeld] = dm.lift
  return {
    ready, rise: bob(dm.rise, ready), up: bob(dm.up, ready),
    dip: fromFeet(dipX, dipY, body + heldAt(id, dipHeld)),
    lift: fromFeet(liftX, liftY, body + heldAt(id, liftHeld)),
    show, showUp: bob(dm.up, show), showRise: bob(dm.rise, show),
  }
}

export const CALM_ASKING_SCRIPT: Script = dm.calm
export const DIRECTOR_ACTION_SCRIPT: Script = dm.action

export function directorActionDrawings() {
  const raisedBody = askBody('h-beret', 'f-open', 'cl-arm-l-up')
  const up = heldAt('p-director', dm.upY)
  const [sx, sy, y] = dm.raise
  return {
    low: askBody('h-beret', 'f-open') + heldAt('p-director', dm.lowY),
    raise: fromFeet(sx, sy, raisedBody + heldAt('p-director', y)),
    up: raisedBody + up,
    open: raisedBody + heldAt(raisedTools.director[0], dm.upY),
    clap: askBody('h-beret', 'f-happy', 'cl-arm-l-up') + up + dm.sparks.map(([x, y]) => r(x, y, dm.sparkSize, dm.sparkSize, dm.chalk)).join(''),
    after: raisedBody + up,
  }
}

export const CONDUCTOR_ACTION_SCRIPT: Script = cm.action
// build9.mjs `note()`: unrounded, so each drawing is byte for byte the source's.
const note = (x: number, y: number, fill: string) =>
  cm.note.map(([dx, dy, w, h]) => `<rect x="${x + dx}" y="${y + dy}" width="${w}" height="${h}" fill="${fill}"/>`).join('')
/** T237: the Conductor's drawings for "conducts a bar": the dress, the baton turned about the hand, the rising notes. */
export function conductorActionDrawings(): Record<keyof typeof cm.drawings, string> {
  const drawing = ([angle, face, rising, squash]: (typeof cm.drawings)[keyof typeof cm.drawings]) => {
    const notes = rising ? note(cm.notes[rising[0]][0], cm.notes[rising[0]][1] - rising[1], cm.notes[rising[0]][2]) : ''
    const art = askBody('h-conductor', face) + `<use transform="rotate(${angle} ${cm.hand})" href="#p-conductor"/>` + notes
    return squash ? fromFeet(squash[0], squash[1], art) : art
  }
  return Object.fromEntries(Object.entries(cm.drawings).map(([name, d]) => [name, drawing(d)])) as Record<keyof typeof cm.drawings, string>
}

/** The same asking round plays from the ask's own clock wherever it is shown. */
export function playAsking(held: Held, since: number | undefined, now: number, cap = false, face = 'f-ask', animated = true): Played {
  const timing = since === undefined ? readyTiming : (dur: number) => {
    const period = Math.round(dur * poseSecondMs)
    const phase = Math.max(0, now - since) % period || period
    return defaultTiming(dur) + ` begin="-${phase / poseSecondMs}s"`
  }
  const mine = profileMove(held, 'asking')
  if (mine) return animated ? playFrames(mine, { timing }) : { dur: 0, count: 1, body: mine[0][0] }
  return playAskingLoop(held, cap, timing, face, animated)
}

// T237: the raised baton stands where the open clapperboard stands; only the part changes (build9.mjs `dressed`).
const OWN_RAISED: Partial<Record<Held, string>> = {
  conductor: asConductor(askingArt.raised.director),
  // T329: the board's own placements of the flag and the brush, with the stamp and the quill in their place.
  foreman: `<g transform="translate(0.583 -0.9)">${raised('foreman')}</g>`,
  scribe: `<g transform="translate(0.383 -0.9)">${raised('scribe')}</g>`,
}
const raisedArt = (held: Held): string => OWN_RAISED[held] ?? askingArt.raised[held as keyof typeof askingArt.raised]
export function askingPhrases(held: Held, cap: boolean, face = 'f-ask'): DrawingHold[][] {
  const drawings = askingArt.drawings.map(drawing => drawing
    .replaceAll('{{raised}}', raisedArt(held))
    .replaceAll('{{held}}', held)
    .replaceAll('{{cap}}', cap ? use(leadHat(held)) : '')
    .replaceAll('{{face}}', face))
  return askingArt.phrases.map(phrase => phrase.map(([drawing, beats]) => [drawings[drawing], beats]))
}

export function playAskingLoop(held: Held, cap: boolean, timing: PoseOptions['timing'], face = 'f-ask', animated = true): Played {
  const phrases = askingPhrases(held, cap, face)
  return animated ? playFrames(phrases.flat(), { timing }) : { dur: 0, count: 1, body: phrases[0][0][0] }
}

/** The steering chat: the film Director in the beret, or the Conductor in its dress. */
const isDirector = (o: PoseOptions) => isLeadHat(o.hat)

/** The steering chat's typing: the film Director claps; a Conductor (`held` conductor) conducts a bar in the same slot. */
export function playDirectorAction(animated = true, timing?: PoseOptions['timing'], held?: string): Played {
  if (held === 'conductor') {
    const frames = conductorActionDrawings()
    return animated ? playDrawings({ timing })('', frames, CONDUCTOR_ACTION_SCRIPT, [], cm.keyPlaces)
      : { dur: 0, count: 1, body: frames[CONDUCTOR_ACTION_SCRIPT[0][0] as keyof typeof frames] }
  }
  const frames = directorActionDrawings()
  return animated ? playDrawings({ timing })('', frames, DIRECTOR_ACTION_SCRIPT, [], dm.keyPlaces)
    : { dur: 0, count: 1, body: frames.low }
}

function playDrawings(o: PoseOptions) {
  const ground = o.ground ?? true, withHelper = o.helper ?? true, timing = o.timing ?? defaultTiming, rest = o.rest ?? 0
  // one thing that comes and goes, beat by beat, without blending
  function steps(on: boolean[], dur: number, inner: string, keyPlaces?: number) {
    const values = [on[0] ? 1 : 0], keys = [0], whole = Math.round((dur + rest) * 100) / 100
    for (let i = 1; i < on.length; i++) if (on[i] !== on[i - 1]) { values.push(on[i] ? 1 : 0); keys.push(keyPlaces === undefined ? Math.round(i / on.length * dur / whole * 10000) / 10000 : +(i / on.length * dur / whole).toFixed(keyPlaces)) }
    if (values.length === 1) return values[0] ? inner : ''
    return `<g opacity="${values[0]}"><animate attributeName="opacity" calcMode="discrete" values="${values.join(';')}" keyTimes="${keys.join(';')}"${timing(whole)}/>${inner}</g>`
  }
  // prop: what stands beside the Clawd. extras: [markup, beat => shown, what it belongs to], things that come and go on the same clock.
  return function play(prop: string, set: Record<string, string>, script: Script, extras: Extra[] = [], keyPlaces?: number): Played {
    const beats = script.flatMap(([key, count]) => Array<string>(count).fill(key)), dur = Math.round(beats.length * BEAT * 100) / 100
    const used = [...new Set(beats)]
    const shown = extras.filter(([, , of]) => of === 'ground' ? ground : of === 'helper' ? withHelper : true)
    return { dur, count: used.length, body: (ground ? prop : '') + shown.map(([m, when]) => steps(beats.map((_, i) => when(i)), dur, m)).join('')
      + used.map(key => steps(beats.map(b => b === key), dur, set[key], keyPlaces)).join('') }
  }
}

function playFrames(frames: readonly DrawingHold[], options: PoseOptions) {
  const drawings = Object.fromEntries(frames.map(([art]) => [art, art]))
  return playDrawings(options)('', drawings, frames, [], revisedLoopKeyPlaces)
}

/** The drawings and actions for one Clawd, with its hat, its props and its clock. */
export function poses(o: PoseOptions = {}) {
  const prop = (id?: string | null) => id ? o.turned ? mirror(use(id)) : use(id) : ''
  const beret = isLeadHat(o.hat) ? prop(o.hat) : ''
  const held = prop(o.held)
  const brim = beret ? '' : prop(o.hat)
  const hat = brim + held
  const withoutHeld = (id: string, drawing: string) => o.held === id ? drawing.replace(held, '') : drawing
  const play = playDrawings(o)

  // ---- the Clawd's own drawings: the hat rides the head, inside whatever moves the body ---------------------------
  const front = (face: string, arms = 'down') => plainFront(face, arms, beret) + hat
  // three-quarter view, facing what it works at on its left: a front face and a darker side
  const quarter = (e: string, a: string, f = 'none', l = 'stand') => far[f]
    + quarterBody + legs[l] + eyes[e] + beret + near[a] + hat
  const frontC = (eyesM: string, left = 'down', right = 'down', leg = 'stand') => torso + legF[leg] + beret + armF[left] + mirror(armF[right]) + eyesM + hat
  const seat = (eyesM: string, hand = 7.4) => `<g transform="translate(0 2)">${torso}</g>` + r(0, 4, 1, 2.4, B) + r(10, 4, 1, 2.6, B)
    + (beret ? `<g transform="translate(0 2)">${beret}</g>` : '')
    + r(10.6, hand, 1.6, 0.6, HI) + r(1.8, 6.8, 1.6, 1.2, DK) + r(7.6, 6.8, 1.6, 1.2, DK) + `<g transform="translate(0 2)">${eyesM}${hat}</g>`

  // ---- typing -------------------------------------------------------------------------------------------------------
  const drawings: Record<string, string> = {
    stand: front('f-open'),
    squint: front('f-shut'),
    sleeves: front('f-open', 'up'),
    turn: `<g transform="translate(-2.2 0) scale(1.25 1)">${front('f-shut')}</g>` + streak(10.6, 1, 1.8, 0.55) + streak(10.4, 3.4, 2.4, 0.4),
    typeA: quarter('open', 'up', 'down') + r(-2.2, 3.5, 0.5, 0.5, SKY),
    typeB: quarter('open', 'down', 'up') + r(-3.1, 4, 0.5, 0.5, SKY),
    readL: quarter('left', 'rest'),
    readR: quarter('right', 'rest'),
    wind: `<g transform="translate(0.5 0)">${quarter('wide', 'high', 'down')}</g>`,
    hit: fromFeet(1.1, 0.82, quarter('shut', 'down'))
      + r(-2.4, 3.1, 0.6, 0.6, colors.text) + r(-3.5, 3.5, 0.5, 0.5, SKY) + r(-1.5, 2.6, 0.5, 0.5, SKY) + r(-3, 2.4, 0.4, 0.4, SKY),
    pop: fromFeet(0.93, 1.14, quarter('wide', 'rest')),
    look: quarter('open', 'rest'),
    back: `<g transform="translate(-0.5 0) scale(1.25 1)">${front('f-shut')}</g>` + streak(-1.9, 1, 1.8, 0.55) + streak(-2.3, 3.4, 2.4, 0.4),
    settle: `<g transform="translate(0.6 0)">${front('f-open')}</g>`,
  }
  const typingScript: Script = [
    ['stand', 4], ['squint', 3], ['sleeves', 3], ['turn', 1],
    ['typeA', 1], ['typeB', 1], ['typeA', 1], ['typeB', 1], ['typeA', 1], ['typeB', 1], ['typeA', 1], ['typeB', 1],
    ['readL', 3], ['readR', 3],
    ['typeA', 1], ['typeB', 1], ['typeA', 1], ['typeB', 1], ['typeA', 1], ['typeB', 1],
    ['wind', 2], ['hit', 1], ['pop', 1], ['look', 3], ['back', 1], ['settle', 1],
    ['stand', 5], ['squint', 1], ['stand', 8],
  ]

  // ---- reading and running tests --------------------------------------------------------------------------------------
  const { stand, squint, turn, back, settle, pop } = drawings
  const readSet: Record<string, string> = {
    stand, squint, turn, back, settle,
    rdL: quarter('left', 'hold') + page, rdR: quarter('right', 'hold') + page,
    rdL2: quarter('leftLow', 'hold') + page, rdR2: quarter('rightLow', 'hold') + page,
    lean: `<g transform="translate(-0.7 0)">${quarter('shut', 'hold')}</g>` + page,
    flip: quarter('open', 'hold') + r(-2.95, 0.8, 0.5, 3.4, colors.text) + streak(-2.4, 1.4, 1.6, 0.5),
    found: fromFeet(0.95, 1.1, quarter('wide', 'hold') + page),
  }
  const testSet: Record<string, string> = {
    stand, squint, turn, back, settle, pop,
    ready: fromFeet(1.08, 0.86, front('f-shut')),
    trotA: `<g transform="translate(0 -0.5)">${quarter('open', 'up', 'down', 'A')}</g>` + r(10.7, 7.2, 0.6, 0.6, colors.faint),
    trotB: quarter('open', 'down', 'up', 'B') + r(11.5, 6.5, 0.5, 0.5, colors.faint),
    wipe: quarter('shut', 'brow') + r(9.4, -1.1, 0.5, 0.9, SKY),
    look: quarter('wide', 'rest'),
  }
  const trot = (count: number): Script => Array.from({ length: count }, (_, i) => [i % 2 ? 'trotB' : 'trotA', 1])

  // ---- waiting, resting and arriving --------------------------------------------------------------------------------
  // asking: stopped until you answer. It waves, and once stands on tiptoe to be seen.
  const waveSet: Record<string, string> = {
    squint: frontC(shutF), ask: frontC(askF), waveA: frontC(askF, 'down', 'up'), waveB: frontC(askF, 'down', 'out'),
    tiptoe: fromFeet(0.94, 1.12, frontC(askF, 'down', 'up')),
  }
  // after 5 minutes: hands on hips, a foot taps, it looks at its wrist and sighs
  const tapSet: Record<string, string> = {
    out: frontC(askF, 'hip', 'hip'), blink: frontC(shutF, 'hip', 'hip'),
    tapUp: frontC(aside, 'hip', 'hip', 'tapUp'), tapDown: frontC(aside, 'hip', 'hip', 'tapDown') + r(11.7, 7.4, 0.5, 0.5, colors.faint),
    wrist: frontC(fe(-0.5, 0.8, 0.9, 1.1), 'wrist', 'hip'),
    sigh: fromFeet(1.05, 0.93, frontC(shutF)) + puff,
  }
  // after 30 minutes: it sits and frowns, drums its fingers, sighs, gets up to look for you, and sits down again
  const sitSet: Record<string, string> = {
    sit: seat(use('f-grump')), drum: seat(use('f-grump'), 6.7),
    sitSigh: fromFeet(1.05, 0.93, seat(shutF + frown + sadMouth)) + `<g transform="translate(0 2)">${puff}</g>`,
    sitUp: seat(fe(0, -0.6, 2.2) + r(5, 4.1, 1, 0.9, INK)),
    rise: fromFeet(0.94, 1.12, frontC(askF)),
    lookL: frontC(fe(-0.6, -0.4, 2.2)), lookR: frontC(fe(0.6, -0.4, 2.2)),
    slump: fromFeet(1.04, 0.95, frontC(shutF + sadMouth)),
    plop: fromFeet(1.12, 0.84, seat(shutF + frown + sadMouth)) + dust,
  }
  // asleep: two drawings of breathing on a slow beat, Zs that step upwards, a mumble and one peek
  const sleepSet: Record<string, string> = {
    low: frontC(shutF), high: fromFeet(0.97, 1.05, frontC(shutF)),
    mumble: frontC(shutF + r(5, 4, 1, 0.8, INK)),
    peek: frontC(r(2.2, 1.6, 1, 1.4, INK) + r(7.5, 2.4, 1.6, 0.5, INK)),
  }
  // arriving at Live: sunglasses drop on, two hops drawn pose by pose, arms up, one glint
  const liveSet: Record<string, string> = {
    stand, squint,
    drop: front('f-open') + `<g transform="translate(0 -3.6)" stroke="${colors.muted}" stroke-width="0.3">${shades}</g>`,
    cool: front('f-shades'), crouch: fromFeet(1.1, 0.8, front('f-shades')),
    up: `<g transform="translate(0 -1.4)">${fromFeet(0.92, 1.14, front('f-shades', 'up'))}</g>`,
    top: `<g transform="translate(0 -2.8)">${front('f-shades', 'up')}</g>`,
    land: fromFeet(1.12, 0.78, front('f-shades')), cheer: front('f-shades', 'up'),
    glint: front('f-shades') + r(2.2, 1.8, 0.7, 0.7, colors.text) + r(6.8, 1.8, 0.7, 0.7, colors.text),
  }
  const hop: Script = [['crouch', 1], ['up', 1], ['top', 1], ['up', 1], ['land', 1]]

  // ---- four more kinds of work ----------------------------------------------------------------------------------------
  // searching: a magnifying glass goes down a cabinet drawer by drawer, then up to the eye
  const searcher = (eye: string, arm: string) => withoutHeld('p-review', quarter(eye, arm))
  const eyeGlass = (pupil: string) => searcher('open', 'rest') + r(0.6, 0.7, 2.6, 2.6, colors.text) + r(1, 1.1, 1.8, 1.8, HI) + pupil + r(0.2, 3.3, 0.6, 1, colors.muted)
  const searchSet: Record<string, string> = {
    stand, squint, turn, back, settle,
    gHi: searcher('left', 'holdHi') + lens(-4.7, 0.5), gMid: searcher('left', 'hold') + lens(-4.7, 2.1), gLo: searcher('leftLow', 'holdLo') + lens(-4.7, 3.5),
    peer: eyeGlass(r(1.4, 1.3, 1.1, 1.5, INK)), peerBlink: eyeGlass(r(1.2, 2, 1.5, 0.4, INK)),
    found: fromFeet(0.93, 1.14, searcher('wide', 'hold') + lens(-4.7, 2.1)),
  }
  // thinking: eyes up, a hand taps the chin, three dots rise, then one spark
  const thinkSet: Record<string, string> = {
    stand, squint,
    upL: frontC(fe(-0.5, -0.6)), upR: frontC(fe(0.5, -0.6)),
    chinA: frontC(fe(-0.5, -0.6), 'down', 'chin'), chinB: frontC(fe(0.5, -0.6), 'down', 'chin2'),
    idea: fromFeet(0.93, 1.14, frontC(fe(0, -0.4, 2.2), 'up', 'up')), got: frontC(fe(0, -0.3, 1.9)),
  }
  // sending a helper: it points, a small Clawd salutes and runs off, comes back with a page and hands it over
  const sendSet: Record<string, string> = {
    stand, squint, turn, back, settle,
    point: quarter('open', 'point'), watch: quarter('left', 'rest'), rdL: readSet.rdL, rdR: readSet.rdR, lean: readSet.lean,
  }
  // fetching: a parcel drops in, it catches it (one squashed drawing), sets it on the crate and opens it
  const fetchSet: Record<string, string> = {
    stand, squint, turn, back, settle, pop,
    upLook: frontC(fe(0, -0.7)), reach: frontC(fe(0, -0.7), 'up', 'up'),
    catch: fromFeet(1.1, 0.82, frontC(shutF, 'up', 'up')) + parcel(3.5, -3.4),
    carry: frontC(fe(), 'up', 'up') + parcel(3.5, -4.9),
    eye: quarter('open', 'rest'), open: quarter('open', 'up', 'down'),
    peek: `<g transform="translate(-0.7 0)">${quarter('wide', 'hold')}</g>`, wow: quarter('wide', 'rest'),
  }

  // T404–T406: the A drawings. Each action supplies its own implements.
  const workTurns = () => Object.fromEntries(Object.entries({ stand, squint, turn, back, settle })
    .map(([name, drawing]) => [name, held ? drawing.replace(held, '') : drawing]))
  const workQuarter = (eye: string, nearArm: string, farArm = '', implement = '') =>
    farArm + quarterBody + legs.stand + eyes[eye] + beret + implement + nearArm + brim
  const nearAt = (x: number, y: number) => r(x, y, 1.2 - x, 1, B) + r(x, y, 0.7, 1, HI)

  const actions = {
    typing: () => {
      if (isDirector(o)) return playDirectorAction(true, o.timing, o.hat === 'h-conductor' ? 'conductor' : undefined)
      const set = o.ground !== false && o.held === 'p-developer'
        ? Object.fromEntries(Object.entries(drawings).map(([name, drawing]) => [name, withoutHeld('p-developer', drawing)]))
        : drawings
      return play(laptop, set, typingScript)
    },
    reading: () => play(stack, readSet, [
      ['stand', 4], ['squint', 1], ['stand', 2], ['turn', 1], ['rdL', 3], ['rdR', 3], ['rdL2', 3], ['rdR2', 3], ['lean', 4], ['flip', 1],
      ['rdL', 3], ['rdR', 3], ['rdL2', 3], ['found', 1], ['rdR2', 4], ['back', 1], ['settle', 1], ['stand', 6], ['squint', 1], ['stand', 7],
    ]),
    testing: () => play(rig, testSet, [
      ['stand', 3], ['squint', 2], ['ready', 2], ['turn', 1], ...trot(10), ['wipe', 4], ...trot(8),
      ['look', 2], ['pop', 1], ['look', 3], ['back', 1], ['settle', 1], ['stand', 6], ['squint', 1], ['stand', 8],
    ], [[lit(0), i => i >= 12 && i < 36, 'ground'], [lit(1), i => i >= 16 && i < 36, 'ground'], [lit(2), i => i >= 28 && i < 36, 'ground']]),
    waving: () => play('', waveSet, [['ask', 4], ...times(3, ['waveA', 2], ['waveB', 2]), ['tiptoe', 1], ...times(2, ['waveA', 2], ['waveB', 2]),
      ['ask', 6], ['squint', 1], ['ask', 10]]),
    tapping: () => play('', tapSet, [['out', 4], ...times(4, ['tapUp', 1], ['tapDown', 2]), ['wrist', 5], ...times(3, ['tapUp', 1], ['tapDown', 2]),
      ['sigh', 3], ['out', 8], ['blink', 1], ['out', 6]]),
    sitting: () => play('', sitSet, [['sit', 8], ...times(3, ['drum', 1], ['sit', 1]), ['sit', 4], ['sitSigh', 4], ['sit', 6], ['sitUp', 4],
      ['rise', 1], ['lookL', 4], ['lookR', 4], ['slump', 4], ['plop', 1], ['sit', 10]]),
    sleeping: () => play('', sleepSet, [['low', 10], ['high', 10], ['low', 10], ['high', 10], ['mumble', 2], ['low', 6], ['peek', 3], ['low', 9]],
      [[zed(11.4, -1.6, 0.3), i => breath(i) >= 1 && breath(i) < 10], [zed(12.4, -3.6, 0.45), i => breath(i) >= 4 && breath(i) < 10],
        [zed(13.6, -6.2, 0.65), i => breath(i) >= 7 && breath(i) < 10]]),
    arriving: () => play('', liveSet, [['stand', 4], ['drop', 1], ['cool', 3], ...hop, ['cool', 1], ...hop, ['cheer', 5], ['cool', 4], ['glint', 1], ['cool', 10],
      ['drop', 1], ['stand', 4], ['squint', 1], ['stand', 5]]),
    searching: () => play(cabinet, searchSet, [['stand', 4], ['squint', 1], ['stand', 2], ['turn', 1], ['gHi', 4], ['gMid', 4], ['gLo', 4], ['gMid', 2],
      ['peer', 5], ['peerBlink', 1], ['peer', 3], ['found', 1], ['gMid', 4], ['back', 1], ['settle', 1], ['stand', 6], ['squint', 1], ['stand', 11]],
      [[drawerLit, i => i >= 31 && i < 37, 'ground']]),
    thinking: () => play('', thinkSet, [['stand', 4], ['upL', 5], ['upR', 5], ...times(3, ['chinA', 2], ['chinB', 2]), ['chinA', 5], ['idea', 1], ['got', 6], ['squint', 1], ['stand', 10]],
      [[r(11.4, -0.9, 0.7, 0.7, colors.muted), i => i >= 9 && i < 31], [r(12.5, -2.4, 1, 1, colors.muted), i => i >= 14 && i < 31],
        [r(13.8, -4.6, 1.5, 1.5, colors.muted), i => i >= 20 && i < 31], [r(5, -5.4, 1, 3, SKY) + r(4, -4.4, 3, 1, SKY), i => i >= 31 && i < 38]]),
    sending: () => play('', sendSet, [['stand', 3], ['squint', 1], ['turn', 1], ['point', 5], ['watch', 6], ['back', 1], ['settle', 1], ['stand', 4], ['squint', 1], ['stand', 3],
      ['turn', 1], ['rdL', 3], ['rdR', 3], ['lean', 3], ['watch', 3], ['back', 1], ['settle', 1], ['stand', 6], ['squint', 1], ['stand', 9]],
      [[dash, i => [3, 11, 24, 39].includes(i), 'helper'], [helper.crouch, i => [4, 10, 38].includes(i), 'helper'], [helper.stand, i => within(i, [5, 6], [27, 35]), 'helper'],
        [helper.salute, i => within(i, [7, 9], [36, 37]), 'helper'], [helper.land, i => i === 25, 'helper'], [helper.bring, i => i === 26, 'helper']]),
    fetching: () => play(crate, fetchSet, [['stand', 3], ['upLook', 4], ['reach', 3], ['catch', 1], ['carry', 4], ['turn', 1], ['eye', 3], ['open', 2], ['peek', 5],
      ['pop', 1], ['wow', 3], ['back', 1], ['settle', 1], ['stand', 6], ['squint', 1], ['stand', 12]],
      [[falling(-13), i => i === 7], [falling(-10), i => i === 8], [falling(-7), i => i === 9], [parcel(-5.1, 2.4), i => i >= 15 && i < 19, 'ground'], [opened, i => i >= 19 && i < 32, 'ground']]),
    points: () => {
      const shaft = r(-2.9, 1.5, 0.6, 6.2, colors.muted) + r(-3.1, 2.2, 1, 1.9, colors.text)
        + `<path d="M-2.6 1.5V0.9M-2.6 0.9L-3.4 0M-2.6 0.9L-1.8 0" fill="none" stroke="${colors.faint}" stroke-width="0.5"/>`
      const arm = (dx: number) => `<path d="M-2.6 0.9L${n(-2.6 + dx)} 0" fill="none" stroke="${SKY}" stroke-width="0.7"/>` + r(-3.05 + dx, -0.55, 0.9, 0.9, colors.text)
      const left = arm(-0.8), right = arm(0.8)
      const foot = r(-3.6, 7, 2, 1, colors.rail) + r(-3.6, 7, 2, 0.5, colors.muted)
      const lever = (angle: number, indicator: string) => `<g transform="rotate(${angle} -2.6 7.4)">${shaft}${indicator}</g>` + foot
      const set = {
        ...workTurns(),
        grip: lever(-4, left) + workQuarter('left', nearAt(-3.3, 2.6)),
        wind: lever(-4, left) + `<g transform="translate(-0.5 0)">${workQuarter('shut', nearAt(-2.8, 2.6))}</g>`,
        mid: lever(5, left) + workQuarter('open', nearAt(-2.6, 2.6)),
        hit: lever(14, right) + fromFeet(1.1, 0.82, workQuarter('shut', nearAt(-1.9, 2.6))),
        pop: lever(14, right) + fromFeet(0.93, 1.14, workQuarter('wide', nearAt(-1.9, 2.6))),
        look: lever(14, right) + workQuarter('leftUp', nearAt(-1.9, 2.6)),
        release: lever(14, right) + workQuarter('open', near.rest),
      }
      return play('', set, [['stand', 4], ['squint', 1], ['stand', 2], ['turn', 1], ['grip', 5], ['wind', 2], ['mid', 1], ['hit', 1], ['pop', 1],
        ['look', 6], ['release', 3], ['back', 1], ['settle', 1], ['stand', 6], ['squint', 1], ['stand', 9]])
    },
    spanner: () => {
      const gadget = r(-4.4, 2, 3, 2.8, colors.handcar) + r(-4.4, 2, 3, 0.5, colors.rail) + r(-4.1, 1.2, 0.7, 0.8, colors.rail) + r(-4.3, 0.7, 1.1, 0.5, colors.rail)
      const spanner = r(-0.5, -0.5, 1, 1, SKY) + r(-1, -1.1, 2, 0.6, colors.text) + r(-1, 0.5, 2, 0.6, colors.text)
        + r(0.5, -1.1, 0.6, 2.2, colors.text) + r(1.1, -0.35, 2.2, 0.7, colors.text)
      const cx = -2.9, cy = 3.5, carry = nearAt(-2.2, 4.6)
      // The spanner turns about the nut; the far hand stays on its handle.
      const at = (angle: number, eye: string) => {
        const radians = angle * Math.PI / 180
        const handX = cx + 2.7 * Math.cos(radians) - 0.4, handY = cy - 2.7 * Math.sin(radians) - 0.5
        const tool = `<g transform="translate(${cx} ${cy}) rotate(${-angle})">${spanner}</g>`
        return workQuarter(eye, carry, r(handX, handY, 1 - handX, 1, DK), gadget + tool + r(handX, handY, 0.8, 1, DK))
      }
      const set = {
        ...workTurns(),
        s60: at(65, 'left'), s35: at(35, 'left'), s10: at(5, 'leftLow'),
        hit: fromFeet(1.08, 0.86, at(0, 'shut')), pop: fromFeet(0.93, 1.14, at(5, 'wide')), look: at(5, 'open'),
      }
      return play('', set, [['stand', 5], ['squint', 1], ['stand', 2], ['turn', 1], ['s60', 4], ['s35', 1], ['s10', 2], ['s35', 1], ['s60', 2], ['s35', 1], ['s10', 1],
        ['hit', 1], ['pop', 1], ['look', 4], ['back', 1], ['settle', 1], ['stand', 6], ['squint', 1], ['stand', 9]])
    },
    clipboard: () => {
      const board = r(-4.2, 0.6, 3, 4, colors.handcar) + r(-3.4, 0.3, 1.4, 0.7, colors.muted)
      const page = r(-3.9, 1.2, 2.4, 3.1, colors.text)
      const mark = (d: string) => `<path d="${d}" fill="none" stroke="${colors.green}" stroke-width="0.6"/>`
      const tick = mark('M-3.5 3L-2.9 3.7L-2 2.4')
      const pencilUp = r(-0.75, 0.8, 0.5, 1.8, colors.copper) + r(-0.75, 0.8, 0.5, 0.5, colors.text)
      const pencil = (tx: number, ty: number, ex: number, ey: number) =>
        `<path d="M${tx} ${ty}L${ex} ${ey}" fill="none" stroke="${colors.copper}" stroke-width="0.6"/>`
      const plain = (eye: string, extra = '') => workQuarter(eye, near.hold, far.up, board + page + extra + pencilUp)
      const write = (eye: string, extra: string, x: number, y: number, line: string) =>
        workQuarter(eye, near.hold, '', board + page + extra + r(x, y, 1 - x, 1, DK) + line)
      const set = {
        open: plain('open'), left: plain('left'), low: plain('leftLow'), blink: plain('shut'),
        aim: write('leftLow', '', -2, 1, pencil(-3.3, 2.7, -1.7, 1.5)),
        strokeA: write('leftLow', mark('M-3.5 3L-2.9 3.7'), -2.2, 1.3, pencil(-2.9, 3.7, -1.9, 1.8)),
        strokeB: write('leftLow', tick, -1.6, 0.7, pencil(-2, 2.4, -1.2, 1.2)),
        tickLow: plain('leftLow', tick), tickLeft: plain('left', tick), tickOpen: plain('open', tick),
        flip: workQuarter('open', near.hold, far.up, board + r(-3.9, 1.2, 2.4, 0.6, colors.text) + streak(-3.7, 2.2, 1.8, 0.5) + pencilUp),
      }
      return play('', set, [['open', 4], ['left', 3], ['low', 2], ['aim', 2], ['strokeA', 1], ['strokeB', 1], ['tickLow', 3], ['tickLeft', 3], ['tickOpen', 4], ['flip', 1],
        ['left', 3], ['open', 6], ['blink', 1], ['open', 11]])
    },
  }

  return { front, quarter, frontC, seat, play, drawings, readSet, testSet, waveSet, tapSet, sitSet, sleepSet, liveSet, searchSet, thinkSet, sendSet, fetchSet, actions }
}

/** One move of the optional role profile by its own name (the replay walk lists them all, including any no state plays). */
export const playProfile = (name: string, o: PoseOptions = {}): Played | undefined => {
  const frames = extraProfile?.frames[name]
  return frames && playFrames(frames, o)
}

/** T329: a held thing that moves while its Clawd stands (the Foreman's parcel turns, the Scribe's quill bobs); undefined for a held thing that stays still. */
export function playStanding(o: PoseOptions = {}): Played | undefined {
  const frames = o.held ? heldStanding[o.held.slice(2) as keyof typeof heldStanding] : undefined
  if (!frames) return undefined
  const body = poses({ ...o, held: null }).front('f-open')
  const held = (part: string, lift: number) => { const art = lift ? heldAt(part, lift) : use(part); return o.turned ? mirror(art) : art }
  return playFrames(frames.map(([part, lift, beats]): DrawingHold => [body + held(part, lift), beats]), o)
}

/** The actions in which the Clawd turns to its work: drawn facing left, so they can be turned to face right. */
export const TURNS_TO_ITS_WORK: readonly PoseAction[] = ['typing', 'reading', 'testing', 'searching', 'sending', 'fetching', 'points', 'spanner', 'clipboard']

/** One action, drawn for one Clawd. */
export type DrawnAction = keyof ReturnType<typeof poses>['actions'] | keyof typeof roleArt
export function playAction(action: DrawnAction, o: PoseOptions = {}): Played {
  const mine = profileMove(o.held?.slice(2), action)
  if (mine) return playFrames(mine, o)
  if (Object.hasOwn(roleArt,action)) {
    const role = roleArt[action as keyof typeof roleArt]
    if ('frames' in role) {
      const frames = o.ground === false && action !== 'scribe' ? role.frames.map(([drawing, beats]): DrawingHold => {
        const nodes = readInk(drawing).children
        const critter = (role.clip ? nodes[0].children : nodes)
          .filter(node => allInk(node).some(ink => ink.attrs.href?.startsWith(`#role-${action}-d-`)))
        const art = role.clip ? inkString({ ...nodes[0], children: critter }) : critter.map(inkString).join('')
        return [art, beats]
      }) : role.frames
      // T407: while a role loop plays, its prop stands alone; the chat's held thing returns with the next pose.
      return playFrames(frames, o)
    }
    const dur = role.dur + (o.rest ?? 0)
    const timing = (o.timing ?? defaultTiming)(dur)
    const layers = role.layers.filter(l => o.ground !== false || l.id.includes('-d-'))
    const art = layers.map(l => {
      const keys = l.times.map(t => +(Math.round(t*role.dur/BEAT)*BEAT/dur).toFixed(6))
      return `<g opacity="${l.values[0]}"><animate attributeName="opacity" calcMode="discrete" values="${l.values.join(';')}" keyTimes="${keys.join(';')}"${timing}/><use href="#${l.id}"${l.attrs}/></g>`
    }).join('')
    const body = role.clip ? `<g clip-path="${role.clip}">${art}</g>` : art
    return { dur,count:role.layers.filter(l => l.id.includes('-d-')).length,
      body }
  }
  const actions = poses(o).actions
  const played = actions[action as keyof typeof actions]()
  return o.turned && !(action === 'typing' && isDirector(o)) ? { ...played, body: mirror(played.body) } : played
}
