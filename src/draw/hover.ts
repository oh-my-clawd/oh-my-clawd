import type { Scene } from '../../types/scene.ts'
import { colors } from './looks.ts'
import { clip, pictureLimit, ticketHover } from '../words.ts'

/** Room round a part's box, so a thin rail or a small lamp is easy to rest the pointer on. */
const PAD = 3
const RADIUS = 4
const OUTLINE = 1

/** Mount a hover layer only if it has a hit target or a ticket sheet. */
export function hasHoverShapes(source: string): boolean {
  return /<(?:rect|path)\b/.test(source)
}

function escape(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}

/**
 * The hover layer (DESIGN.md section 6, rule 5): see-through, the picture's size, laid over it.
 * One unseen shape per part that has hover text, with an optional pointer outline.
 * Tickets uses tooltips alone because a covered hit target can miss mouseout.
 * Smaller shapes come later, so a critter's text wins over the train it rides.
 * It depends only on the scene's boxes and titles, so it changes only when a part moves.
 */
export function drawHover(scene: Scene, outline = true, tickets = false): string {
  const start = `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">\n`
  const end = '</svg>\n'
  // Overflow names cannot consume a signal's allowance, even on a board with hundreds of hidden tickets.
  let signals = tickets ? ticketHover.signalBudget : Infinity
  let other = tickets ? pictureLimit.characters - start.length - end.length - signals - 1 : Infinity
  const shapes = scene.parts
    .filter(p => p.title && p.box.w + p.box.h > 0 && (!tickets || p.kind !== 'train'))
    .map((p, order) => ({ p, order, area: p.kind === 'line' ? Infinity : (p.box.w + 2 * PAD) * (p.box.h + 2 * PAD) }))
    .sort((a, b) => b.area - a.area || a.order - b.order)
    .map(({ p }) => {
      // A line's box is mostly empty: its text is on a band along the line itself, with no outline.
      const wire = p.kind === 'line' ? scene.parts.find(c => c.parent === p.id && c.data?.d) : undefined
      if (wire) return { signal:false, ink:`<path d="${escape(String(wire.data!.d))}" fill="none" stroke="none" stroke-width="${2 * PAD + 2}" pointer-events="stroke"><title>${escape(p.title!)}</title></path>` }
      const x =Math.max(0, p.box.x - PAD), y = Math.max(0, p.box.y - PAD)
      const w = Math.min(scene.width, p.box.x + p.box.w + PAD) - x, h = Math.min(scene.height, p.box.y + p.box.h + PAD) - y
      const r = (v: number) => Math.round(v * 10) / 10
      const signal = p.kind === 'signal'
      const limit = !tickets ? Infinity : signal ? ticketHover.signalTitle : p.id.startsWith('more:') ? ticketHover.overflowTitle : Infinity
      const title = p.title!.length > limit ? clip(p.title, limit) : p.title!
      const ink = tickets && (w <= 0 || h <= 0) ? '' : `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" rx="${RADIUS}" fill="none" stroke="none" stroke-width="${OUTLINE}" pointer-events="all">`
        + `<title>${escape(title)}</title>${outline ? `<set attributeName="stroke" to="${colors.muted}" begin="mouseover" end="mouseout"/>` : ''}</rect>`
      return { signal, ink }
    })
  const kept: string[] = []
  for (const { signal, ink } of shapes) {
    const cost = ink.length + 1
    if (!ink || cost > (signal ? signals : other)) continue
    if (signal) signals -= cost
    else other -= cost
    kept.push(ink)
  }
  return start + kept.join('\n') + '\n' + end
}
