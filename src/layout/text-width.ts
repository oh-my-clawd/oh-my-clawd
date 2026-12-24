// Copied from tools/fonts/width.mjs; Quality retains the original and its metrics.
import { fontMetrics } from './font-metrics.ts'
import { macFontMetrics } from './font-metrics-mac.ts'
import { ellipsis, neonLimits, raceCar } from '../words.ts'

type MeasuredFont = { advances: Readonly<Record<string, number>>; widest?: number; kerning: Readonly<Record<string, number>>; left?: Readonly<Record<string, number>>; right?: Readonly<Record<string, number>> }
type FontTable = {
  size: number
  faces: Readonly<Record<string, Readonly<Record<string, MeasuredFont>>>>
  /** Per-glyph tracking by size, in the table's units, against the size the table was measured at (the Mac table only). */
  tracking?: Readonly<Record<string, { sizes: readonly number[]; values: readonly number[] }>>
}
type FontSet = { name: 'windows' | 'mac'; table: FontTable; faces: Readonly<Record<string, string>> }

// Logical text categories select a measured table, not an SVG font family.
// T537: the drawings' font lists fall to Segoe UI and Consolas on Windows, to San Francisco (system-ui) and Menlo on a Mac.
const windowsFonts: FontSet = { name: 'windows', table: fontMetrics as unknown as FontTable, faces: { git: 'Consolas', words: 'Segoe UI' } }
let macTable: FontTable | undefined
const macFonts: FontSet = { name: 'mac', get table() { return macTable ??= expandTable(macFontMetrics) }, faces: { 'Segoe UI': 'words', Consolas: 'git' } }

type CompactFont = { advances: readonly number[]; left: readonly number[]; right: readonly number[]; kerning: Readonly<Record<string, string>> }
type CompactTable = { size: number; characters: string; faces: Readonly<Record<string, Readonly<Record<string, CompactFont>>>>; tracking: FontTable['tracking'] }

/** The Mac table is stored compactly (tools/fonts/measure-mac-fonts.mjs); this gives it the Windows table's shape, once. */
export function expandTable(compact: CompactTable): FontTable {
  const characters = [...compact.characters]
  const byCharacter = (values: readonly number[]) => Object.fromEntries(characters.map((c, i) => [c, values[i]!]))
  const faces: Record<string, Record<string, MeasuredFont>> = {}
  for (const [face, weights] of Object.entries(compact.faces)) {
    faces[face] = {}
    for (const [weight, font] of Object.entries(weights)) {
      const kerning: Record<string, number> = {}
      for (const [value, pairs] of Object.entries(font.kerning)) for (let i = 0; i < pairs.length; i += 2) kerning[pairs.slice(i, i + 2)] = Number(value)
      faces[face][weight] = { advances: byCharacter(font.advances), widest: Math.max(...font.advances), kerning, left: byCharacter(font.left), right: byCharacter(font.right) }
    }
  }
  return { size: compact.size, faces, tracking: compact.tracking }
}
let fonts = windowsFonts

/**
 * T537: the wiring in hooks/ tells the platform once (layout never reads it itself: engine-loaded code has no `process`).
 * Node's `darwin` or the engine's `macos` picks the Mac table; anything else, and the default before anyone tells, the Windows table.
 */
export function tellTextPlatform(platform: string | undefined): void {
  fonts = platform === 'darwin' || platform === 'macos' ? macFonts : windowsFonts
}
/** Which measured table fits the words now. */
export const textPlatform = (): 'windows' | 'mac' => fonts.name

const measuredFace = (face: string) => fonts.faces[face] ?? face
const advances = new WeakMap<object, Map<string,number>>()

/** Per-glyph tracking at this size, in the table's units: 0 on Windows; on a Mac, interpolated between the measured sizes. */
function tracking(face: string, size: number): number {
  const track = fonts.table.tracking?.[measuredFace(face)]
  if (!track) return 0
  const { sizes, values } = track
  if (size <= sizes[0]!) return values[0]!
  for (let i = 1; i < sizes.length; i++) {
    if (size <= sizes[i]!) return values[i - 1]! + (values[i]! - values[i - 1]!) * (size - sizes[i - 1]!) / (sizes[i]! - sizes[i - 1]!)
  }
  return values.at(-1)!
}

/** T537: on a Mac the git face is Menlo, wider than Consolas: a width taken as a fixed share of the size a letter grows by this much (1 on Windows). */
export function monoScale(): number {
  if (fonts === windowsFonts) return 1
  return textAdvance('0', 'git', 400, 100) / windowsFonts.table.faces.Consolas![400]!.advances['0']!
}
const nonspacingMarks = /[\p{Mn}\p{Me}]/gu
const segmenter = new Intl.Segmenter()

/** T492: a text's visible characters, so a cut never splits a flag, a joined emoji or an accent from its letter. */
export const graphemes = (text: string): string[] => Array.from(segmenter.segment(text), part => part.segment)

/** Advance widths plus adjacent-pair kerning, scaled from the measured 100 px. */
export function textAdvance(text: string, face: string, weight: number, size: number) {
  if (typeof text !== 'string' || !Number.isFinite(size) || size < 0) throw new TypeError('Expected text and a nonnegative finite size')
  const metrics = fonts.table
  const font = metrics.faces[measuredFace(face)]?.[weight]
  if (!font) throw new RangeError(`Unmeasured font: ${face} ${weight}`)
  // T537: San Francisco moves every glyph by the same amount at each size (none on Windows).
  const track = tracking(face, size)
  const tracked = (width: number) => track === 0 ? width : width + track * [...text.replace(nonspacingMarks, '')].length
  let measured = advances.get(font)
  if (!measured) advances.set(font, measured = new Map())
  const cached = measured.get(text)
  if (cached !== undefined) return tracked(cached) * size / metrics.size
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
  return tracked(width) * size / metrics.size
}

/** SVG box width: advances and kerning plus the first/last glyph's overhang. */
export function textWidth(text: string, face: string, weight: number, size: number) {
  const advance = textAdvance(text, face, weight, size)
  const characters = [...text.replace(nonspacingMarks, '')]
  if (characters.length === 0) return advance
  const metrics = fonts.table
  const font = metrics.faces[measuredFace(face)]![weight]!
  const left = Object.hasOwn(font.advances, characters[0]) ? font.left?.[characters[0]] : 0
  const right = Object.hasOwn(font.advances, characters.at(-1)!) ? font.right?.[characters.at(-1)!] : 0
  if (!Number.isFinite(left) || !Number.isFinite(right)) {
    throw new Error('Missing glyph overhangs in tools/fonts/metrics.json; the Quality lead must re-run node tools/fonts/measure-fonts.mjs outside the sandbox')
  }
  // T537: the Mac table keeps the last glyph's overhang unclamped at its measured size; tracking moves the advance, not the ink.
  const track = tracking(face, size)
  return advance + (left! + (track === 0 ? right! : Math.max(0, right! - track))) * size / metrics.size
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

/** Preserve the car-width fit used while a train travels. A parked car's last resort cuts the same way, to its own squeeze. */
function rollingNeonTitle(title: string, natural: number, available: number, ratio: number = neonLimits.rollingTitleRatio) {
  const room = Math.floor(available * 100) / 100
  let text = title, width = natural
  if (width * ratio > room) {
    const chars = graphemes(title)
    const minimum = neonLimits.rollingTitleMinChars
    let word = '', prefix = ''
    for (let i = 0; i < chars.length - 1; i++) {
      prefix += chars[i]
      if (i + 1 < minimum || /\s/u.test(chars[i])) continue
      if (neonTitleAdvance(prefix + ellipsis) * ratio > room) break
      if (/[-/]/u.test(chars[i]) || /\s/u.test(chars[i + 1])) word = prefix
      text = prefix + ellipsis
    }
    if (word) text = word + ellipsis
    if (text === title && chars.length > minimum) text = chars.slice(0, minimum).join('') + ellipsis
    width = neonTitleAdvance(text)
  }
  return { text, length: width > room ? Math.max(0, room) : undefined }
}

/** T563: a parked car always shows some of its name: the whole-word cut, else the travelling car's plain cut, its ink inside the room. */
export function restingNeonTitle(title: string, natural: number, available: number): { text: string; length: number | undefined } {
  const parked = neonTitle(title, natural, available)
  if (parked.text) return parked
  const room = Math.floor(available * 100) / 100
  const { text } = rollingNeonTitle(title, natural, room, neonLimits.titleRatio)
  const advance = neonTitleAdvance(text)
  const ink = Math.max(advance, textWidth(text, 'words', neonLimits.titleWeight, neonLimits.titleSize))
  if (ink <= room) return { text, length: undefined }
  const length = Math.floor(room * advance / ink * 100) / 100
  // Even the shortest plain cut would be squeezed past a parked car's limit.
  return length >= advance * neonLimits.titleRatio ? { text, length } : parked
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
export function raceLettering(title: string, id: string, slot: number, titleLimit = Infinity): { text: string; idX: number; idY: number; tag: string; size: number; glyphRatio?: number } {
  const room = Math.min(slot - raceCar.titleRoom, titleLimit)
  // T537: on a Mac, the idea backing's share of the size a letter in Menlo (the drawing cannot measure); left out on Windows, so its scenes stay as they were.
  const mono = monoScale()
  return { text: fitLabel(title, room, raceCar.titleSize, raceCar.titleWeight), idX: raceCar.idRight, idY: raceCar.idBase, tag: id, size: raceNumberSize(id),
    ...(mono === 1 ? {} : { glyphRatio: raceCar.idBacking.glyphRatio * mono }) }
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
