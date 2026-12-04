import { CELL, pillColumns, pixelPillColumns } from '../answering.ts'
import { glassPill } from '../caption.ts'
import type { ChatContext } from '../events.ts'
import { metrics } from '../layout/metrics.ts'
import { bandGauge as size, compactLine, crewWords, idleWarning, ticketBand } from '../words.ts'
import { colors, fonts, neonInk } from './looks.ts'
import { escapeNeon } from './neon.ts'

export type CompactState = 'ready' | 'resting' | 'held'

export function gaugeReading(context: ChatContext | undefined) {
  if (context?.percent === undefined || !Number.isFinite(context.percent)) return
  const { tokens, window, percent } = context
  const hot = (tokens ?? 0) >= compactLine ||
    (window !== undefined && window > 0 && window <= compactLine && percent >= 100 * size.fullShare)
  return { percent: Math.max(0, Math.min(100, Math.round(percent))), hot }
}

const fontSize = metrics.panel.doingSize
const contextText = (percent: number) => crewWords.context(crewWords.percent(percent))

export function bandGaugePicture(reading: ReturnType<typeof gaugeReading>, window: number | undefined, state: CompactState, wordsWidth: number,
  cell?: number, native = cell !== undefined, warningWidth = 0) {
  const { height, barWidth, barHeight, restOpacity, minFill } = size
  const label = state === 'held' ? ticketBand.undo : size.compact
  const columnsFor = native ? pillColumns : pixelPillColumns
  const control = reading && state !== 'resting' ? {label, columns: columnsFor(label, cell)} : undefined
  const pillWidth = (control?.columns ?? columnsFor(size.compact, cell)) * (cell ?? CELL.width)
  const wordsEnd = (warningWidth ? warningWidth + size.wordsGap : 0) + wordsWidth
  const barX = wordsEnd > 0 ? wordsEnd + size.wordsGap : 0
  const pillX = barX + barWidth + size.barGap
  const width = pillX + pillWidth
  const barY = (height - barHeight) / 2
  const radius = barHeight / 2
  const tick = barWidth * compactLine / (window && window > 0 ? window : 1_000_000)
  const fill = reading && reading.percent > 0 ? Math.max(minFill, Math.round(barWidth * reading.percent / 100)) : 0
  const hot = reading?.hot === true
  const pill = glassPill(pillX, 0, pillWidth, control ? undefined : size.compact,
    hot || control?.label === ticketBand.undo ? colors.amber : neonInk.cool)
  const context = reading ? contextText(reading.percent) : crewWords.context('').trimEnd()
  const alt = warningWidth ? `${idleWarning} ${context}` : context
  const bar = (w: number, ink: string) => `<rect y="${barY}" width="${w}" height="${barHeight}" rx="${radius}" fill="${ink}"/>`
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
    + (warningWidth ? `<text x="0" y="${size.baseline}" font-family="${fonts.words}" font-size="${fontSize}" fill="${colors.amber}">${escapeNeon(idleWarning)}</text>` : '')
    + (reading && wordsWidth > 0 ? `<text x="${wordsEnd}" y="${size.baseline}" text-anchor="end" font-family="${fonts.words}" font-size="${fontSize}" fill="${hot ? colors.amber : colors.muted}">${escapeNeon(context)}</text>` : '')
    + `<g transform="translate(${barX} 0)">${bar(barWidth, colors.line)}${fill ? bar(fill, hot ? colors.amber : neonInk.cool) : ''}`
    + (tick < barWidth ? `<rect x="${tick}" y="4" width="1" height="12" fill="${colors.text}" opacity=".5"/>` : '') + '</g>'
    + (control ? pill : `<g opacity="${restOpacity}">${pill}</g>`) + '</svg>'
  return { source, width, height, alt, control }
}
