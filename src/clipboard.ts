// What a press in the pane puts on the clipboard (backlog 13). Pure: the line is
// built from the Yard alone; hooks/ hands it to the engine's `$.ui.copy`.

import type { Clash, Yard } from '../types/yard.ts'
import { clashVerdict } from './words.ts'

/** The verdict a copied clash line ends with, from what the model says of the clash. */
export function clashVerdictOf(clash: Clash): string {
  const level = clash.level === 'conflict'
    ? clashVerdict.conflict
    : clash.level === 'unchecked'
      ? (clash.unchecked === 'cannot' ? clashVerdict.cannot : clashVerdict.queued)
      : clash.isUncommitted ? clashVerdict.uncommitted : clashVerdict.overlap
  return clash.isGenerated === true ? `${level} (${clashVerdict.generated})` : level
}

/**
 * One line that says what the X says, to paste into a chat: the repository,
 * both branches at their tips, the shared files, and the verdict.
 * `example-site: site/review-round-2 @ 1a2b3c4 × site/phone-story @ 5d6e7f8 · public/index.html · conflict`
 */
export function clashLine(yard: Yard, clash: Clash): string {
  const side = (one: { branch: string; tip: string } | undefined, work: string): string => (one === undefined ? work : `${one.branch} @ ${one.tip}`)
  const more = (clash.fileCount ?? clash.files.length) - clash.files.length
  const files = `${clash.files.join(', ')}${more > 0 ? ` +${more}` : ''}`
  return `${yard.repo.name}: ${side(clash.between?.a, clash.a)} × ${side(clash.between?.b, clash.b)} · ${files} · ${clashVerdictOf(clash)}`
}
