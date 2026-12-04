import { tabEntry as e } from '../words.ts'
import { colors } from './looks.ts'
import { escapeNeon } from './neon.ts'

/** A car (or Crew stop) whose lights come on: the value of its group's marking attribute, and where it stands. */
export type Lamp = { key: string; x: number; y: number }

/**
 * E1 "Lights on" (T112): the picture of a tab just switched to, with its entry added. The rails and signs come up from under a canvas
 * veil first; then each marked group's hull catches, dips once and holds, row by row, leading from the side of the tab that was open.
 * Unfinished tracks begin `elapsed` ms into the entry so redraws land in step.
 */
export function lightsOn(source: string, attr: string, lamps: readonly Lamp[], width: number, height: number, elapsed: number, fromLeft: boolean): string {
  if (elapsed < 0 || elapsed >= e.ms) return source
  const begin = `-${Math.max(.000001, elapsed / 1000)}s`, dur = `${e.ms / 1000}s`
  // Cars within `rowBand` px of a row's first car share its row; the last rows start together.
  const ys = [...new Set(lamps.map(l => l.y))].sort((a, b) => a - b)
  const rowOf = new Map<number, number>()
  let row = -1, top = -Infinity
  for (const y of ys) {
    if (y - top > e.rowBand) { row++; top = y }
    rowOf.set(y, Math.min(row, e.rows))
  }
  const starts = new Map(lamps.map(l => {
    const share = Math.min(1, Math.max(0, l.x / width))
    return [escapeNeon(l.key), e.firstMs + rowOf.get(l.y)! * e.rowMs + Math.round(e.leadMs * (fromLeft ? share : 1 - share))]
  }))
  const marked = new RegExp(`<g\\b[^>]*\\s${attr}(?:-title)?="([^"]*)"[^>]*>`, 'g')
  const keyed = source.replace(marked, (tag, key: string) => {
    const start = starts.get(key)
    if (start === undefined) return tag
    const base = Number(/\sopacity="([\d.]+)"/.exec(tag)?.[1] ?? 1)
    const times = [0, start, ...e.steps.map(s => start + s), e.ms].map(t => +(t / e.ms).toFixed(4))
    return tag + `<animate attributeName="opacity" values="${e.values.map(v => +(v * base).toFixed(3)).join(';')}" keyTimes="${times.join(';')}" dur="${dur}" begin="${begin}" fill="freeze"/>`
  })
  // P60: a one-shot redrawn past its duration can show its start value. The finished veil is transparent.
  if (elapsed >= e.powerMs) return keyed
  const veil = `<rect width="${width}" height="${height}" fill="${colors.canvas}" opacity="0" pointer-events="none">`
    + `<animate attributeName="opacity" values="${+(1 - e.power).toFixed(3)};0" dur="${e.powerMs / 1000}s" begin="${begin}" fill="freeze"/></rect>`
  const end = keyed.lastIndexOf('</svg>')
  return end < 0 ? source : keyed.slice(0, end) + veil + keyed.slice(end)
}

/** The picture without its entry: what a tab shows once the lights are on (tests compare stills with it). */
export const unlit = (source: string) => source
  .replace(new RegExp(`<animate attributeName="opacity" values="[^"]*" keyTimes="[^"]*" dur="${e.ms / 1000}s" begin="[^"]*" fill="freeze"/>`, 'g'), '')
  .replace(new RegExp(`<rect [^>]*pointer-events="none"><animate attributeName="opacity" values="[^"]*" dur="${e.powerMs / 1000}s" [^>]*/></rect>`, 'g'), '')
