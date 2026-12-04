import type { BoxProps, ElementConstructor, TextProps } from 'claude-code'
import { ticketFactsRuns, type TicketDetails } from '../src/ticket-facts.ts'
export * from '../src/ticket-facts.ts'

/** The same native text row goes on the board and at the top of the answer sheet. */
export function ticketFactsLine(facts: TicketDetails, lane: number, layout: Pick<BoxProps, 'key'>,
  Box: ElementConstructor<BoxProps>, Text: ElementConstructor<TextProps>, { columns, cell }: { columns: number; cell: number }) {
  const runs = ticketFactsRuns(facts, lane, columns, cell)
  return Box({
    ...layout, flexDirection: 'row', flexShrink: 0, width: runs.width,
    children: runs.parts.map(({ key, color, bold, gap, width, text }) => Box({
      key, flexShrink: 0, marginLeft: gap, width,
      children: Text({ color, bold, wrap: 'truncate-end', children: text }),
    })),
  })
}

export function nativeTicketFacts(runs: ReturnType<typeof ticketFactsRuns>, layout: Pick<BoxProps, 'key'>,
  Box: ElementConstructor<BoxProps>, Text: ElementConstructor<TextProps>) {
  return Box({
    ...layout, flexShrink: 0, width: runs.width,
    children: Text({ wrap: 'truncate-end', children: runs.parts.map(({ color, bold, gap, text }) =>
      Text({ color, bold, children: gap ? ' ' + text : text })) }),
  })
}
