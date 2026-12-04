import { viewOf } from './answering.ts'

/** T129/P94: trim only sub-row overflow. Compare against the whole rows the pane can show, so a full extra row stays scrollable. */
export const fitRows = (rows: number, scroll?: { offset?: number; bodyRows?: number }): number => {
  const view = viewOf(scroll)
  const room = view === undefined ? undefined : Math.floor(view.rows)
  return room === undefined || rows - room >= 1 ? Math.ceil(rows) : Math.ceil(Math.min(rows, room))
}
