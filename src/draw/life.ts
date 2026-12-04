import { critterLife as t, posePhasePlaces, poseSecondMs } from '../words.ts'
import { colors } from './looks.ts'

/** A phase follows the actor across slots, reordering and picture replacements. */
export function actorPhase(id: string): number {
  let hash = 2166136261
  for (const ch of id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619)
  return hash >>> 0
}

const sec = (ms: number) => +(ms / 1000).toFixed(6)
const ease = '.42 0 .58 1'
const aroundFeet = (feet: number, animation: string, art: string) =>
  `<g transform="translate(0 ${feet})"><g>${animation}<g transform="translate(0 ${-feet})">${art}</g></g></g>`
export const loopTiming = (now: number, phase: number, period: number) =>
  `dur="${sec(period)}s" begin="-${sec(((now + phase) % period + period) % period || period)}s" repeatCount="indefinite"`

const looping = 'repeatCount="indefinite"'

/** Advance the original paint's loop offsets when the host mounts its SVG again. */
export function advanceLoops(source: string, elapsed: number): string {
  if (elapsed === 0 || !source.includes(looping)) return source
  return source.replace(/<animate(?:Motion|Transform)?\b[^>]* repeatCount="indefinite"[^>]*>/g, tag => {
    const dur = / dur="([\d.]+)(ms|s)"/.exec(tag)
    const begin = / begin="-([\d.]+)s"/.exec(tag)
    if (!dur || !begin) return tag
    const period = Number(dur[1]) / (dur[2] === 'ms' ? poseSecondMs : 1)
    const phase = +((Number(begin[1]) + elapsed / poseSecondMs) % period).toFixed(posePhasePlaces)
    return tag.replace(begin[0], ` begin="-${phase || period}s"`)
  })
}

/** Seek each inherited role/tool loop on the same actor clock. Leave one-shots alone. */
function phaseLoops(art: string, now: number, phase: number, preserveBegin?: boolean) {
  return art.replace(/<animate\w*\b[^>]*\/>/g, tag => {
    if (!tag.includes(looping)) return tag
    if (preserveBegin && tag.includes(' begin=')) return tag
    const dur = / dur="([\d.]+)(ms|s)"/.exec(tag)
    if (!dur) return tag
    const period = Number(dur[1]) * (dur[2] === 'ms' ? 1 : 1000)
    return tag.replace(/ (?:dur|begin|repeatCount)="[^"]*"/g, '').replace('/>', ' ' + loopTiming(now, phase, period) + '/>')
  })
}

export const tweenMs = t.squashMs + t.recoverMs
export function crossfade(art: string, before: string, elapsed: number, keepNewOpaque = false) {
  if (elapsed < 0 || elapsed >= tweenMs) return art
  const once = `dur="${sec(tweenMs)}s" begin="-${sec(elapsed) || .000001}s" fill="freeze"`
  const fade = (from: number, to: number, pose: string) =>
    `<g opacity="${to}"><animate attributeName="opacity" from="${from}" to="${to}" ${once}/>${pose}</g>`
  return keepNewOpaque ? art + fade(1,0,before) : fade(1,0,before) + fade(0,1,art)
}
/** Both poses share one feet-fixed squash. Their hands and props dissolve with them. */
export function poseTween(art: string, before: string, feet: number, elapsed: number, keepNewOpaque = false) {
  if (elapsed < 0 || elapsed >= tweenMs) return art
  const once = `dur="${sec(tweenMs)}s" begin="-${sec(elapsed) || .000001}s" fill="freeze"`
  return aroundFeet(feet, `<animateTransform attributeName="transform" type="scale" values="1 1;1 ${t.squash};1 1" keyTimes="0;${+(t.squashMs/tweenMs).toFixed(6)};1" calcMode="spline" keySplines="${ease};${ease}" ${once}/>`, crossfade(art,before,elapsed,keepNewOpaque))
}

export type Life = {
  id: string; now: number; sleep?: boolean; large?: boolean; feet?: number
  phase?: number
  /** The native eyes can be positioned in pane coordinates; the band and Crew use the local grid. */
  eyes?: { x: number; y: number; scale: number }
  ref?: (art: string) => string
  before?: string; elapsed?: number
  keepNewOpaque?: boolean
  /** The native writer has already sought each layer of the action, including independent marks. */
  phased?: boolean
  /** Seek the inherited loops while keeping any authored clock on the actor. */
  preserveBegin?: boolean
}

// Only tools/board-compare.mjs sets this: the board's critters are still, so its Edge check draws without breath or blink.
let frozen = false
export const freezeLife = (on: boolean) => { frozen = on }
export const lifeFrozen = () => frozen
export function living(art: string, life: Life): string {
  if (frozen) return art
  const { id, now, sleep, large, feet = 8, eyes, before, elapsed } = life
  const phase = life.phase ?? actorPhase(id)
  if (!life.phased) art = phaseLoops(art,now,phase,life.preserveBegin)
  if (large && !sleep) {
    const shut = +(1 - t.blinkMs / t.blinkPeriodMs).toFixed(6)
    const at = eyes ? ` transform="translate(${eyes.x} ${eyes.y}) scale(${eyes.scale})"` : ''
    const lids = `<g><path fill="${colors.body}" d="M1.6 1.1h2.8v2.5H1.6zM7.2 1.1H10v2.5H7.2z"/><path d="M1.9 2.6h1.6m4 0h1.6" stroke="${colors.canvas}" stroke-width=".5"/></g>`
    const ink = life.ref ? `<use href="#${life.ref(lids)}"/>` : lids
    art += `<g${at} opacity="0"><animate attributeName="opacity" values="0;1" keyTimes="0;${shut}" calcMode="discrete" ${loopTiming(now,phase,t.blinkPeriodMs)}/>${ink}</g>`
  }
  const breath = `<animateTransform attributeName="transform" type="scale" values="1 1;1 ${t.stretch};1 1" keyTimes="0;.5;1" calcMode="spline" keySplines="${ease};${ease}" ${loopTiming(now,phase,sleep ? t.asleepMs : t.breathMs)}/>`
  art = aroundFeet(feet, breath, art)
  return before !== undefined && elapsed !== undefined ?
    poseTween(art,life.phased ? before : phaseLoops(before,now,phase,life.preserveBegin),feet,elapsed,life.keepNewOpaque) : art
}
