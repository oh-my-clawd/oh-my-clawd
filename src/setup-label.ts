import { buttonPx, textPx } from './bandfit.ts'
import { ellipsis, setupLaneEdgeChars, setupSuggestedLines, setupWords } from './words.ts'

const segmenter = new Intl.Segmenter()
const cut = (glyphs: string[], start: number, end: number) =>
  glyphs.slice(0, start).join('') + ellipsis + glyphs.slice(-end).join('')
const glyphsOf = (name: string) => Array.from(segmenter.segment(name), part => part.segment)

function minimumName(name: string, glyphs: string[], edge = setupLaneEdgeChars) {
  const end = edge + 1
  const label = cut(glyphs, edge, end)
  return glyphs.length > edge + end && textPx(label) < textPx(name) ? label : name
}

function middleName(glyphs: string[], room: number, used: ReadonlySet<string>, rivals: string[][],
  smallest = false, edge = setupLaneEdgeChars) {
  const candidates: { label: string; width: number; end: number }[] = []
  for (let start = edge; start * 2 + 1 < glyphs.length; start++) {
    for (let end = start + 1; start + end < glyphs.length; end++) {
      const label = cut(glyphs, start, end)
      const width = textPx(label)
      if (width > room) break
      if (!used.has(label) && rivals.every(rival => label !== cut(rival, start, end))) {
        candidates.push({ label, width, end })
      }
    }
  }
  candidates.sort((a, b) => (smallest ? a.width - b.width : b.width - a.width) || b.end - a.end)
  return candidates[0]?.label
}

/** Fit the names in one suggested-lanes pill, giving short names back their unused room. */
export function fitSetupLaneNames(names: readonly string[], room: number): readonly string[] {
  if (buttonPx(setupWords.suggested(names)) <= room) return names
  const widths = names.map(textPx)
  const emptyPill = buttonPx(setupWords.suggested(names.map(() => '')))
  const glyphs = names.map(glyphsOf)
  const minimums = names.map((name, i) => minimumName(name, glyphs[i]))
  const order = [...names.keys()].sort((a, b) => widths[a] - widths[b])
  const used = new Set(names)
  const labels = [...minimums]
  const rivals = names.map((): string[][] => [])
  const reserved = new Map<string, number[]>()
  // Reserve a cut that exposes the difference before any neighbor spends that width.
  for (const index of [...order].sort((a, b) => widths[b] - widths[a])) {
    const minimum = minimums[index]
    const prior = reserved.get(minimum) ?? []
    rivals[index] = prior.map(other => glyphs[other])
    if (minimum !== names[index] && (prior.length || used.has(minimum))) {
      // A minimum distinct cut can still take more than one line at very narrow widths.
      labels[index] = middleName(glyphs[index], widths[index], used, rivals[index], true) ?? names[index]
    }
    used.add(labels[index])
    reserved.set(minimum, [...prior, index])
  }
  // The separate measurements can round differently from the joined label.
  let spare = room - emptyPill - labels.reduce((total, label) => total + textPx(label), 0) + Number.EPSILON * room
  if (spare < 0) {
    // The pill must wrap. Keep the distinguishing part of every name in a collision.
    for (const group of reserved.values()) {
      if (group.length < 2) continue
      for (const index of group) {
        if (labels[index] !== names[index]) used.delete(labels[index])
        const others = group.filter(other => other !== index).map(other => glyphs[other])
        labels[index] = middleName(glyphs[index], widths[index], used, others, true) ?? names[index]
        used.add(labels[index])
      }
    }
    return labels
  }
  for (const index of order) {
    const extra = widths[index] - textPx(labels[index])
    if (extra > spare) continue
    if (labels[index] !== names[index]) used.delete(labels[index])
    labels[index] = names[index]
    spare -= extra
  }
  const shortened = order.filter(index => labels[index] !== names[index])
  if (shortened.length === 0) return labels
  const committed = shortened.reduce((total, index) => total + textPx(labels[index]), 0)
  const share = (spare + committed) / shortened.length
  for (const index of shortened) {
    const width = textPx(labels[index])
    const available = Math.max(width, Math.min(share, width + spare))
    used.delete(labels[index])
    labels[index] = middleName(glyphs[index], available, used, rivals[index]) ?? labels[index]
    used.add(labels[index])
    spare -= textPx(labels[index]) - width
  }
  return labels
}

export function wrapSetupLaneLabel(label: string, room: number): string[] {
  const lines: string[] = []
  for (const line of label.split('\n')) {
    let part = ''
    for (const glyph of glyphsOf(line)) {
      if (part && buttonPx(part + glyph) > room) {
        lines.push(part)
        part = ''
      }
      part += glyph
    }
    lines.push(part)
  }
  return lines
}

function wrapBetweenNames(labels: readonly string[], room: number): string[] | undefined {
  // A line break inside a folder name is T298's own line; lines between names would add another.
  if (labels.some(label => label.includes('\n'))) return undefined
  for (let index = labels.length - 1; index > 0; index--) {
    const first = setupWords.suggested([...labels.slice(0, index), ''])
    const last = setupWords.suggested(labels.slice(index))
    if (buttonPx(first) <= room && buttonPx(last) <= room) return [first, last]
  }
}

export type SetupLaneFit = { lines: string[]; betweenNames?: string[] }

/** Fit the full suggestion first, then share measured room between middle cuts. */
export function fitSetupLaneLines(names: readonly string[], room: number, relaxEdges = false): SetupLaneFit | undefined {
  const wrap = (labels: readonly string[]) => wrapSetupLaneLabel(setupWords.suggested(labels), room)
  const fits = (lines: string[]) => lines.length <= setupSuggestedLines && lines.every(line => buttonPx(line) <= room)
  const finish = (labels: readonly string[], lines: string[]): SetupLaneFit => {
    if (lines.length !== setupSuggestedLines) return { lines }
    // Rewrap the same names and cuts, leaving every visible character in place.
    return { lines, betweenNames: wrapBetweenNames(labels, room) }
  }
  let lines = wrap(names)
  if (fits(lines)) return finish(names, lines)

  const glyphs = names.map(glyphsOf)
  const compact = fitSetupLaneNames(names, room)
  const oneLine = setupWords.suggested(compact)
  if (!oneLine.includes('\n') && buttonPx(oneLine) <= room) {
    const cuts = compact.filter((label, i) => label !== names[i]).map(textPx)
    const glyphWidth = Math.max(...glyphs.flat().map(textPx))
    // A second line gives the cuts an even share when distinct minimums crowd one line.
    if (Math.max(...compact.map(textPx)) - Math.min(...cuts) <= glyphWidth) return { lines: [oneLine] }
  }

  let edge = setupLaneEdgeChars
  let minimums = names.map((name, i) => minimumName(name, glyphs[i], edge))
  lines = wrap(minimums)
  // Keep both ends, relaxing their minimum only when it would exceed the line cap.
  while (relaxEdges && !fits(lines) && edge > 1) {
    edge--
    minimums = names.map((name, i) => minimumName(name, glyphs[i], edge))
    lines = wrap(minimums)
  }
  if (!fits(lines)) return undefined

  const labels = [...minimums]
  const rivals = minimums.map((minimum, index) =>
    glyphs.filter((_, other) => other !== index && minimums[other] === minimum))
  const used = new Set<string>(names)
  // Keep a differing part when its shortest distinct cut leaves room for the other names.
  for (const [index, minimum] of minimums.entries()) {
    if (rivals[index].length === 0 || minimum === names[index]) continue
    const distinct = middleName(glyphs[index], setupSuggestedLines * room, used, rivals[index], true, edge)
    if (!distinct) continue
    labels[index] = distinct
    const candidate = wrap(labels)
    if (fits(candidate)) {
      used.add(distinct)
      lines = candidate
    } else labels[index] = minimum
  }

  // Share the remaining text width evenly, and check each share against the real wraps.
  const pad = buttonPx('')
  const separators = textPx(setupWords.suggested(names.map(() => '')))
  const noUsedLabels = new Set<string>()
  let fitted = labels
  let low = 0
  let high = Math.floor(setupSuggestedLines * (room - pad) - separators)
  while (low <= high) {
    const share = Math.floor((low + high) / 2)
    const candidate = labels.map((label, i) => {
      if (textPx(names[i]) <= share) return names[i]
      if (textPx(label) >= share) return label
      if (rivals[i].length) {
        const distinct = middleName(glyphs[i], share, used, rivals[i], false, edge)
        if (distinct && textPx(distinct) > textPx(label)) return distinct
        if (label !== minimums[i]) return label
      }
      return middleName(glyphs[i], share, noUsedLabels, [], false, edge) ?? label
    })
    const wrapped = wrap(candidate)
    if (fits(wrapped)) {
      fitted = candidate
      lines = wrapped
      low = share + 1
    } else high = share - 1
  }
  return finish(fitted, lines)
}

/** At widths too small for three middle cuts, ellipsize the last drawable line. */
export function cutSetupLaneLabel(label: string, room: number): string[] {
  if (buttonPx(ellipsis) > room) return ['']
  const lines = wrapSetupLaneLabel(label, room).slice(0, setupSuggestedLines)
  const tail = glyphsOf(lines.pop() ?? '')
  while (buttonPx(tail.join('') + ellipsis) > room) tail.pop()
  return [...lines.filter(line => buttonPx(line) <= room), tail.join('') + ellipsis]
}

// Visible graphemes each name keeps in drawn lines; a name the lines drop keeps none.
function keptPerName(lines: readonly string[], count: number) {
  const shown = lines.join('').replaceAll('\n', '').split(setupWords.suggested(['', '']))
  return Array.from({ length: count }, (_, i) => glyphsOf(shown[i] ?? '').filter(glyph => glyph !== ellipsis).length)
}

/** T320: T298's cut label, unless short cuts packed between names cost no name a character. */
export function cutSetupLaneFit(names: readonly string[], room: number): SetupLaneFit {
  const t298 = cutSetupLaneLabel(setupWords.suggested(names), room)
  const glyphs = names.map(glyphsOf)
  const wrap = (labels: readonly string[]) => wrapSetupLaneLabel(setupWords.suggested(labels), room)
  const fits = (lines: string[]) => lines.length <= setupSuggestedLines && lines.every(line => buttonPx(line) <= room)
  // Keep a prefix of each name, or a suffix if its first grapheme is too wide.
  const suffix = glyphs.map(name => buttonPx(name.slice(0, 1).join('') + ellipsis) > room)
  let packed: string[] | undefined
  const longest = Math.max(...glyphs.map(name => name.length))
  for (let keep = 1; keep < longest; keep++) {
    const labels = glyphs.map((name, index) => name.length <= keep ? names[index]
      : suffix[index] ? ellipsis + name.slice(-keep).join('') : name.slice(0, keep).join('') + ellipsis)
    const wrapped = wrap(labels)
    const candidate = wrapped.length === 1 ? wrapped : wrapBetweenNames(labels, room) ?? wrapped
    if (!fits(candidate)) break
    packed = candidate
  }
  const before = keptPerName(t298, names.length)
  const costsNothing = !!packed && keptPerName(packed, names.length).every((kept, i) => kept >= before[i])
  return { lines: costsNothing ? packed! : t298 }
}
