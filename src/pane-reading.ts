export type PaneReading = { bodyColumns: number; scroll?: { offset?: number; bodyRows?: number } }
export type PaneReadingState = { trusted: PaneReading }

// The size the host passes before it has measured the pane (T375 probe log).
const hostDefault = { columns: 180, rows: 65 }

const isHostDefault = (reading: PaneReading) =>
  reading.bodyColumns === hostDefault.columns && reading.scroll?.bodyRows === hostDefault.rows

export function paneReading(state: PaneReadingState | undefined, reading: PaneReading): PaneReadingState {
  // shortcut: a 180x65 reading holds the last trusted size and scroll only when that
  // reading was narrower than 180 columns and had a known row count other than 65.
  const trustedRows = state?.trusted.scroll?.bodyRows
  if (state !== undefined && isHostDefault(reading) && trustedRows !== undefined && trustedRows !== hostDefault.rows
    && state.trusted.bodyColumns < hostDefault.columns)
    return state

  return { trusted: reading }
}
