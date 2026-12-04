// The Janitor's log: a Janitor Clawd chat tidies the repository (archives chats,
// sweeps merged branches) and writes one line per cleanup to
// <home>/.claude/oh-my-clawd/janitor-log.md, in the form
//   - <date time> Janitor: <what> (<branch, commit>)
// The mod only reads it. This module is pure: the hook reads the file.

import type { Janitor, JanitorEntry } from '../types/yard.ts'

/** The log's file name, in the mod's folder under the user's .claude folder. */
export const JANITOR_LOG = 'janitor-log.md'

/** At most this many entries are kept for one day. */
const MOST = 50

// "- 2026-11-15 14:32 Janitor: swept 6 branches (main, 5fe1ccfb)"; seconds, a T, and * for the bullet also read.
const LINE = /^\s*[-*]\s+(\d{4})-(\d{2})-(\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s+([^:]{1,40}?):\s+(.+?)\s*$/
const COMMIT = /^[0-9a-f]{7,40}$/i

/** One line of the log as an entry, or nothing for a line that is not one. The date and time are local. */
export function parseJanitorLine(line: string): JanitorEntry | undefined {
  const m = LINE.exec(line)
  if (m === null) return undefined
  const [, y, mo, d, h, mi, s, , rest] = m
  const at = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s ?? 0)).getTime()
  if (!Number.isFinite(at)) return undefined
  let what = rest!
  let branch: string | undefined
  let commit: string | undefined
  // A last bracket is the branch and commit when it reads as them: "(main, 5fe1ccfb)", "(5fe1ccfb)", "(data/x)".
  const tail = /^(.*?)\s*\(([^()]*)\)$/.exec(what)
  if (tail !== null && tail[1]!.trim() !== '') {
    const parts = tail[2]!.split(',').map(one => one.trim()).filter(one => one !== '')
    const isRef = parts.length > 0 && parts.length <= 2 && parts.every(one => !/\s/.test(one)) && (parts.length === 2 || COMMIT.test(parts[0]!) || /[/._-]/.test(parts[0]!))
    if (isRef) {
      what = tail[1]!.trim()
      // Two parts are the branch, then the commit, as the form writes them; one alone is a commit when it reads as one.
      if (parts.length === 2) {
        branch = parts[0]
        if (COMMIT.test(parts[1]!)) commit = parts[1]
      } else if (COMMIT.test(parts[0]!)) commit = parts[0]
      else branch = parts[0]
    }
  }
  return { at, what: what.slice(0, 160), ...(branch === undefined ? {} : { branch: branch.slice(0, 120) }), ...(commit === undefined ? {} : { commit }) }
}

/** The start of the local day that holds `now`. */
export function dayStart(now: number): number {
  const day = new Date(now)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
}

/** Today's cleanups from the log's text, newest first; no text (no file) is an empty list. */
export function janitorOf(text: string | undefined, now: number): Janitor {
  if (text === undefined) return { entries: [] }
  const from = dayStart(now)
  const entries = text
    .split(/\r?\n/)
    .flatMap(line => {
      const entry = parseJanitorLine(line)
      return entry === undefined || entry.at < from || entry.at > now + 60_000 ? [] : [entry]
    })
    // Newest first; lines with the same minute keep the log's own order, last written first.
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => b.entry.at - a.entry.at || b.index - a.index)
    .map(({ entry }) => entry)
  return { entries: entries.slice(0, MOST) }
}
