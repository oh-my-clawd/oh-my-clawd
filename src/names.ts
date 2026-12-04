// A chat's or sub-agent's title read as the cast names itself (CLAUDE.md, backlog 19):
// "<Role> <Middle name> Clawd: what it does". Pure.

import { clip, ROLES } from './words.ts'
import { extraProfile } from './profile.ts'

export type NameParts = { role: string; nickname?: string; rest?: string }

const escape = (word: string): string => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const WORD = "[A-Z][\\w'’-]*"

/**
 * The role, middle name and the rest of a title: "Designer Example Clawd: review
 * triage" reads role Designer, nickname Example, rest "review triage". A title
 * whose role is not in the list, or with no "Clawd", has no parts: it stays the plain title.
 */
export function nameParser(roles?: readonly string[]) {
  const role = roles === undefined ? WORD : roles.map(escape).join('|')
  const shape = new RegExp(`^(${role})(?:\\s+(${WORD}(?:\\s+${WORD})?))?\\s+Clawd\\b(.*)$`)
  return (title: string): NameParts | undefined => {
    const m = shape.exec(title.trim())
    if (m === null) return undefined
    const rest = (m[3] ?? '').replace(/^[\s:–—-]+/, '').trim()
    return { role: m[1]!, ...(m[2] === undefined ? {} : { nickname: m[2] }), ...(rest === '' ? {} : { rest }) }
  }
}
export const nameParts = nameParser(ROLES)

/** Each pane supplies its own room. Keep a complete name whenever it fits. */
export function fitCastName({ name, shortName }: { name: string; shortName?: string }, fit: (value: string) => string): string {
  const full = fit(name)
  return shortName === undefined || full === name ? full : fit(shortName)
}

export function clipCastName({ name, shortName }: { name: string; shortName?: string }, room: number): string {
  return fitCastName({ name: clip(name, Infinity), shortName }, value => clip(value, room))
}

/** A bare host id is a placeholder. A descriptive title may contain a commit hash. */
export function readableChatName(name?: string): string | undefined {
  const value = name?.trim()
  if (value && !/^(?:local_[\w-]+|[0-9a-f]{8,}(?:-[0-9a-f]+)*)$/i.test(value)) return value
  return undefined
}

/** T116 (rule B8): the held thing of each role profile, by the words a role is known by. Every place a chat is drawn reads this one table. */
export type Held = 'director' | 'conductor' | 'lead' | 'developer' | 'designer' | 'review' | 'explore' | 'janitor' | 'foreman' | 'scribe'
const HELD: readonly [Held, readonly string[]][] = [
  ['director', ['director', 'chief', 'nexus']],
  // T237: the Conductor holds the baton; steering, it wears the Conductor's dress (`leadHat` in words.ts).
  ['conductor', ['conductor', 'maestro']],
  ['lead', ['lead', 'app', 'platform', 'website']],
  ['developer', ['data', 'developer', 'coder', 'codex', 'build', 'engineer']],
  ['designer', ['half-pixel', 'designer', 'picture', 'artist', 'writer']],
  ['review', ['review', 'audit', 'quality', 'checker', 'spikes', 'tester']],
  ['explore', ['explore', 'research', 'scout', 'plan']],
  ['janitor', ['janitor', 'release', 'ops', 'tidy']],
  // T329: the Foreman holds the stamp and a small parcel that turns; the Scribe holds the quill.
  ['foreman', ['foreman']],
  ['scribe', ['scribe']],
]
/** The role's held thing for a chat or helper, read from its role, or from its name as the cast names itself; undefined for a role with no profile. */
export function heldOf(a: { role?: string; name?: string; description?: string }): Held | undefined {
  const word = (a.role ?? nameParts(a.description ?? a.name ?? '')?.role ?? (a.name ?? '').split(' ')[0] ?? '').toLowerCase()
  if (extraProfile?.owns(word)) return extraProfile.id as Held
  return HELD.find(([, words]) => words.includes(word))?.[0]
}
/** The Director's mark: only the chat that steers the repository (the orchestrator) wears the cap. */
type Appointment = { orchestrator?: { session: string } }
export const isOrchestrator = (yard: { tickets?: Appointment; roster?: Appointment }, a: { session?: string }): boolean => {
  const session = (yard.roster ?? yard.tickets)?.orchestrator?.session
  return !!session && a.session === session
}
