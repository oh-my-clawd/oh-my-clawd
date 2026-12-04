// T130: the Tickets fold. The person's press holds until the next press; the automatic fold only answers while they have not chosen.
// Nothing but `press` ever writes the choice, so a redraw, a poll, a new event or a repo change cannot undo it.
export function foldState() {
  let chosen: boolean | undefined
  return {
    /** Whether to draw folded: the person's choice if any, else the automatic rule (computed fresh each draw, never stored). */
    folded: (auto: boolean): boolean => chosen ?? auto,
    /** The pill press: flips what is shown now and holds it. */
    press: (shown: boolean): void => { chosen = !shown },
  }
}
