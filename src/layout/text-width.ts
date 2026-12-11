// Copied from tools/fonts/width.mjs; Quality retains the original and its metrics.
import { fontMetrics as metrics } from './font-metrics.ts'
import { ellipsis, neonLimits, raceCar } from '../words.ts'

// Logical text categories select a measured table, not an SVG font family.
const measuredFace = (face: string) => face === 'git' ? 'Consolas' : face === 'words' ? 'Segoe UI' : face
const advances = new WeakMap<object, Map<string,number>>()
const nonspacingMarks = /[\p{Mn}\p{Me}]/gu
const segmenter = new Intl.Segmenter()

/** T492: a text's visible characters, so a cut never splits a flag, a joined emoji or an accent from its letter. */
export const graphemes = (text: string): string[] => Array.from(segmenter.segment(text), part => part.segment)

/** Advance widths plus adjacent-pair kerning, scaled from the measured 100 px. */
export function textAdvance(text: string, face: string, weight: number, size: number) {
  if (typeof text !== 'string' || !Number.isFinite(size) || size < 0) throw new TypeError('Expected text and a nonnegative finite size')
  const font = metrics.faces[measuredFace(face)]?.[weight]
  if (!font) throw new RangeError(`Unmeasured font: ${face} ${weight}`)
  let measured = advances.get(font)
  if (!measured) advances.set(font, measured = new Map())
  const cached = measured.get(text)
  if (cached !== undefined) return cached * size / metrics.size
  // LAYOUT.md section 15: use Quality's widest advance for unmeasured glyphs.
  const widest = font.widest ?? Math.max(...Object.values(font.advances))
  let width = 0, previous
  // A grapheme's nonspacing marks add no advance and leave its base in the kerning pair.
  for (const character of text.replace(nonspacingMarks, '')) {
    width += Object.hasOwn(font.advances, character) ? font.advances[character] : widest
    if (previous !== undefined) width += font.kerning[previous + character] ?? 0
    previous = character
  }
  // Label fitting tries the same prefixes at different widths and sizes.
  if (measured.size >= 4096) measured.clear()
  measured.set(text,width)
  return width * size / metrics.size
}

/** SVG box width: advances and kerning plus the first/last glyph's overhang. */
export function textWidth(text: string, face: string, weight: number, size: number) {
  const advance = textAdvance(text, face, weight, size)
  const characters = [...text.replace(nonspacingMarks, '')]
  if (characters.length === 0) return advance
  const font = metrics.faces[measuredFace(face)][weight]
  const left = Object.hasOwn(font.advances, characters[0]) ? font.left?.[characters[0]] : 0
  const right = Object.hasOwn(font.advances, characters.at(-1)!) ? font.right?.[characters.at(-1)!] : 0
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    throw new Error('Missing glyph overhangs in tools/fonts/metrics.json; the Quality lead must re-run node tools/fonts/measure-fonts.mjs outside the sandbox')
  }
  return advance + (left + right) * size / metrics.size
}

/** Fit a single line, keeping whole visible characters and the ellipsis inside the available width. */
export function fitLabel(value: string, room: number, size: number, weight: number) {
  const fits = (text: string) => textWidth(text, 'words', weight, size) <= room
  if (fits(value)) return value
  if (!fits(ellipsis)) return ''
  const chars = graphemes(value)
  let lo = 0, hi = chars.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (fits(chars.slice(0, mid).join('') + ellipsis)) lo = mid
    else hi = mid - 1
  }
  return chars.slice(0, lo).join('').trimEnd() + ellipsis
}

const neonTitleAdvance = (title: string) => textAdvance(title, 'words', neonLimits.titleWeight, neonLimits.titleSize)

/** A parked title uses only whole words and its tooltip keeps the full text. */
export function neonTitle(title: string, natural: number, available: number): { text: string; length: number | undefined } {
  const room = Math.floor(available * 100) / 100
  const fit = (text: string, advance: number) => {
    const ink = Math.max(advance, textWidth(text, 'words', neonLimits.titleWeight, neonLimits.titleSize))
    if (ink <= room) return { text, length: undefined }
    const length = Math.floor(room * advance / ink * 100) / 100
    if (length >= advance * neonLimits.titleRatio) return { text, length }
  }
  const whole = fit(title, natural)
  if (whole) return whole
  const chars = graphemes(title)
  for (let end = chars.length - 1; end >= neonLimits.titleMinChars; end--) {
    if (/\s/u.test(chars[end - 1]) || !(/\s/u.test(chars[end]) || /[-/]/u.test(chars[end - 1]))) continue
    const text = chars.slice(0, end).join('') + ellipsis
    const fitted = fit(text, neonTitleAdvance(text))
    if (fitted) return fitted
  }
  // When even a legal cut cannot fit, the hover still carries the title.
  return { text: '', length: undefined }
}

/** Preserve the car-width fit used while a train travels. */
function rollingNeonTitle(title: string, natural: number, available: number) {
  const room = Math.floor(available * 100) / 100
  let text = title, width = natural
  if (width * neonLimits.rollingTitleRatio > room) {
    const chars = graphemes(title)
    const minimum = neonLimits.rollingTitleMinChars
    let word = '', prefix = ''
    for (let i = 0; i < chars.length - 1; i++) {
      prefix += chars[i]
      if (i + 1 < minimum || /\s/u.test(chars[i])) continue
      if (neonTitleAdvance(prefix + ellipsis) * neonLimits.rollingTitleRatio > room) break
      if (/[-/]/u.test(chars[i]) || /\s/u.test(chars[i + 1])) word = prefix
      text = prefix + ellipsis
    }
    if (word) text = word + ellipsis
    if (text === title && chars.length > minimum) text = chars.slice(0, minimum).join('') + ellipsis
    width = neonTitleAdvance(text)
  }
  return { text, length: width > room ? Math.max(0, room) : undefined }
}

/** The left edge of the rider and its shadow leave this much room for a roof tag. */
export const roofTagWidth = (id: string) => textAdvance(id, 'git', 400, neonLimits.roofTagSize)

export function neonFeet(width: number, narrow: boolean, id: string) {
  const tagClearance = narrow && id ? roofTagWidth(id) + 16 : 0
  return Math.min(width - 38, Math.max(narrow ? 44 : 23, width - 73, tagClearance))
}

/** T105: the rider's centre on the race car's deck, in a car drawn at this scale. */
export const raceFeet = (scale: number) => (raceCar.riderLeft + raceCar.riderWidth / 2) * scale

/** T105: the number rests on the wing, right edge `idRight`, `idClear` or more left of the rider; a long number shrinks to fit the wing. */
export function raceNumberSize(id: string) {
  // T119: the number is anchored at its right end and grows to the left, up to `idOverhang` past the tail.
  const room = raceCar.idRight + raceCar.idOverhang
  const natural = textAdvance(id, 'git', 400, raceCar.idSize)
  return natural <= room ? raceCar.idSize : Math.floor(raceCar.idSize * room / natural * 100) / 100
}

/** T105: the lettering of a race car. The title is one line above the car, cut to its own slot with an ellipsis; the original is in the hover. */
export function raceLettering(title: string, id: string, slot: number, titleLimit = Infinity): { text: string; idX: number; idY: number; tag: string; size: number } {
  const room = Math.min(slot - raceCar.titleRoom, titleLimit)
  return { text: fitLabel(title, room, raceCar.titleSize, raceCar.titleWeight), idX: raceCar.idRight, idY: raceCar.idBase, tag: id, size: raceNumberSize(id) }
}

export function neonLettering(car: { title: string; titleWidth: number; titleX: number; id: string; narrow: boolean; reserveSignal: boolean },
  width: number, riderFoot = Infinity, titleRight = 15): { text: string; length?: number; idX: number; idY?: number; tag: string } {
  const { title, titleWidth, titleX, id, narrow, reserveSignal } = car
  const tagRoom = riderFoot - 16
  const idX = narrow ? Math.max(0, Math.min(14, Math.floor(tagRoom - roofTagWidth(id)))) : reserveSignal ? 12 : 10
  let tag = id
  if (narrow && roofTagWidth(id) > tagRoom) {
    const chars = graphemes(id)
    do { chars.pop() } while (chars.length && roofTagWidth(chars.join('') + ellipsis) > tagRoom)
    tag = roofTagWidth(ellipsis) <= tagRoom ? chars.join('') + ellipsis : ''
  }
  return {
    ...rollingNeonTitle(title, titleWidth, width - titleX - titleRight),
    idX, tag,
  }
}
