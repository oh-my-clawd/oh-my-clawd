import type { CrewChat } from '../../types/crew.ts'
import { NBSP, UNSEEN } from '../answering.ts'
import { textColumns } from '../ticket-facts.ts'
import { crewLimits, crewWords, ellipsis, noDrift, words } from '../words.ts'
import { crewStopText } from './crew.ts'
import { graphemes } from './text-width.ts'

const list = crewLimits.list
const fits = (value: string, columns: number, cell: number, bold = false) =>
  graphemes(value).length <= columns && textColumns(value, cell, bold) <= columns

// A single name or unspaced token can be wider than the whole column.
function shorten(value: string, columns: number, cell: number, bold = false) {
  const kept = graphemes(value).slice(0, columns)
  while (kept.length && !fits(kept.join('') + ellipsis, columns, cell, bold)) kept.pop()
  return kept.join('') + ellipsis
}

/** A break replaces the separator or space. Keep source offsets so a wrapped question keeps its ink. */
export function wrapCrewLine(line: string, columns: number, cell: number, limit = Infinity) {
  const tokens = [...line.matchAll(/\S+/g)].filter(m => m[0] !== words.separator.trim())
  function pack(preferParts: boolean) {
    const rows: { start: number; text: string }[] = []
    let first = 0
    while (first < tokens.length && rows.length < limit) {
      const start = tokens[first]!.index
      const through = (i: number) => line.slice(start, tokens[i]!.index + tokens[i]![0].length)
      let end = first, part = first
      while (end < tokens.length && fits(through(end), columns, cell)) {
        end++
        if (line.startsWith(words.separator, start + through(end - 1).length)) part = end
      }
      if (end === first) {
        rows.push({ start, text: shorten(through(first), columns, cell) })
        first++
        continue
      }
      if (end < tokens.length && preferParts && part > first) end = part
      let text = through(end - 1)
      if (end < tokens.length && rows.length + 1 === limit) {
        while (end > first + 1 && !fits(text + ellipsis, columns, cell)) text = through(--end - 1)
        text = shorten(text, columns, cell)
      }
      rows.push({ start, text })
      first = end
    }
    return { rows, complete: first === tokens.length }
  }
  const whole = pack(true)
  // Spend a space break before losing words to the row cap.
  return whole.complete ? whole.rows : pack(false).rows
}

export function crewBlock(chat: CrewChat, columns: number, cell: number) {
  const label = crewStopText(chat)
  const room = Math.max(1, columns - list.textColumn)
  const name = fits(chat.name, room, cell, true) ? chat.name : shorten(chat.name, room, cell, true)
  const rest = label.slice(chat.name.length + words.separator.length)
  const wait = chat.state === 'waiting' ? crewWords.waits(chat.wait ?? noDrift.question).length : 0
  const rows = wrapCrewLine(rest, room, cell, list.restRows).map(({ start, text }) => {
    const normal = Math.max(0, wait - start)
    return { question: text.slice(0, normal), detail: text.slice(normal) }
  })
  const height = Math.max(list.figureRows, 1 + rows.length)
  const spaces = Math.max(1, Math.ceil((columns * cell - UNSEEN.base) / UNSEEN.perSpace))
  const blank = Array(height).fill(NBSP.repeat(spaces)).join('\n')
  return { name, label, rows, height, room, blank }
}
