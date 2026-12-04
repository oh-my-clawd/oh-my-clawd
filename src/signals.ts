import type { Actor, Decision } from '../types/yard.ts'
import { waitsStopAt } from './decisions.ts'
import { openWaits } from './tickets.ts'
import { words } from './words.ts'

/** A stopped asker's wait leads, then the oldest open question. */
export function orderedOpenWaits(decisions: readonly Decision[], actors: readonly Pick<Actor, 'id' | 'session' | 'status'>[]): Decision[] {
  return openWaits(decisions).map(wait => ({ wait, stopped: waitsStopAt([wait], actors) !== undefined }))
    .sort((a, b) => Number(b.stopped) - Number(a.stopped) || a.wait.since - b.wait.since || a.wait.id.localeCompare(b.wait.id))
    .map(({ wait }) => wait)
}

export const signalTitle = (waits: readonly Decision[]): string => waits.map(wait => wait.title).join(words.separator)
