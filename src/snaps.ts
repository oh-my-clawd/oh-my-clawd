// Snap to Director (backlog 27): the person snaps what the pane shows; the snaps wait in one inbox
// outside every repository until the Director is told about them. Ported from Signalbox 2's
// `snapshot` (hooks/register.tsx), with its faults fixed on the way in: it wrote into the
// repository's own git folder (here: ~/.claude/oh-my-clawd/snaps, the same from every repository,
// so nothing is written in the repository); it made up a 60 x 50 pane when none had been drawn (here:
// null); and it saved only drawings at one width (here: the model too, so a snap redraws at any width).
// Plain TypeScript: the engine calls stay in hooks/live.ts.

import type { Yard } from '../types/yard.ts'

/** Where a snap came from: the camera press in the pane, the snap tool, or `/clawd snap`. */
export type SnapSource = 'camera' | 'tool' | 'command'

/** What the pane drew last, kept by the render hook for the next snap. */
export type Shown = {
  /** The SVG exactly as drawn, or the words lines of a narrow pane. */
  svg?: string
  lines?: readonly string[]
  bodyColumns: number
  rows: number | null
  width: number
  surface: string
  at: number
}

/** `snap.json`: what a reader needs to know about one snap without opening the picture. */
export type SnapMeta = {
  version: string | null
  repo: string | null
  session: string | null
  bodyColumns: number | null
  rows: number | null
  width: number | null
  surface: string | null
  at: number
  /** When the pane last drew what `shown.svg` holds; null when it had not drawn. */
  drawnAt: number | null
  source: SnapSource
  remark: string | null
  /** Which picture file the snap holds: shown.svg, shown.txt (a narrow pane's words) or none. */
  shown: 'svg' | 'words' | null
}

export type SnapFile = { name: string; text: string }

/** The inbox, under the user's .claude folder. */
export const inboxOf = (claudeDir: string): string => `${claudeDir.replace(/\\/g, '/').replace(/\/+$/, '')}/oh-my-clawd/snaps`
export const SEEN_FILE = 'seen.json'
/** Snaps closer together than this belong to one batch. */
export const BATCH_GAP_MS = 10 * 60_000
/** The longest remark kept. */
export const REMARK_MAX = 2000

const two = (n: number): string => String(n).padStart(2, '0')

/** A snap's folder: local time to the second, then a short id, so folders sort by time. */
export function snapFolderName(at: number, id: string): string {
  const d = new Date(at)
  return `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}-${id}`
}

/** Four letters and digits. */
export function shortId(random: () => number = Math.random): string {
  const letters = 'abcdefghijkmnpqrstuvwxyz23456789'
  let id = ''
  for (let i = 0; i < 4; i++) id += letters[Math.floor(random() * letters.length) % letters.length]
  return id
}

/** The remark from the snap tool's input or `/clawd snap <words>`: trimmed, capped, or null. */
export function remarkOf(input: unknown): string | null {
  const raw = typeof input === 'string' ? input : input !== null && typeof input === 'object' ? (input as { remark?: unknown }).remark : undefined
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return trimmed === '' ? null : trimmed.slice(0, REMARK_MAX)
}

/** The version in a plugin.json's text, or null. */
export function versionOf(pluginJson: string | undefined): string | null {
  try {
    const version = (JSON.parse(pluginJson ?? '') as { version?: unknown }).version
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

/** Whether a plugin.json's text is this mod's own: the chat is in the yard repository. */
export function isModRepo(pluginJson: string | undefined): boolean {
  try {
    return (JSON.parse(pluginJson ?? '') as { name?: unknown }).name === 'oh-my-clawd'
  } catch {
    return false
  }
}

/** Whether a chat's sidebar title names the Director, the one the inbox is told to. */
export function isDirectorChat(title: string | undefined): boolean {
  return title !== undefined && /^\s*Director\b/.test(title)
}

export type SnapInput = {
  at: number
  source: SnapSource
  remark: string | null
  version: string | null
  repo: string | null
  session: string | null
  shown: Shown | undefined
  yard: Yard | undefined
}

/** The files one snap holds: shown.svg (or shown.txt), yard.json, snap.json last. */
export function snapFiles(input: SnapInput): SnapFile[] {
  const { shown } = input
  const files: SnapFile[] = []
  const kind: SnapMeta['shown'] = shown?.svg !== undefined ? 'svg' : shown?.lines !== undefined ? 'words' : null
  if (kind === 'svg') files.push({ name: 'shown.svg', text: shown!.svg! })
  if (kind === 'words') files.push({ name: 'shown.txt', text: `${shown!.lines!.join('\n')}\n` })
  if (input.yard !== undefined) files.push({ name: 'yard.json', text: JSON.stringify(input.yard, null, 2) })
  const meta: SnapMeta = {
    version: input.version,
    repo: input.repo,
    session: input.session,
    bodyColumns: shown?.bodyColumns ?? null,
    rows: shown?.rows ?? null,
    width: shown?.width ?? null,
    surface: shown?.surface ?? null,
    at: input.at,
    drawnAt: shown?.at ?? null,
    source: input.source,
    remark: input.remark,
    shown: kind,
  }
  // Written last: a reader that finds snap.json finds the rest beside it.
  files.push({ name: 'snap.json', text: JSON.stringify(meta, null, 2) })
  return files
}

/** A snap.json's text read back, or undefined when it is not one. */
export function parseSnapMeta(text: string | undefined): SnapMeta | undefined {
  try {
    const meta = JSON.parse(text ?? '') as Partial<SnapMeta>
    if (typeof meta !== 'object' || meta === null || typeof meta.at !== 'number' || !Number.isFinite(meta.at)) return undefined
    const source: SnapSource = meta.source === 'tool' || meta.source === 'command' ? meta.source : 'camera'
    return {
      version: typeof meta.version === 'string' ? meta.version : null,
      repo: typeof meta.repo === 'string' ? meta.repo : null,
      session: typeof meta.session === 'string' ? meta.session : null,
      bodyColumns: typeof meta.bodyColumns === 'number' ? meta.bodyColumns : null,
      rows: typeof meta.rows === 'number' ? meta.rows : null,
      width: typeof meta.width === 'number' ? meta.width : null,
      surface: typeof meta.surface === 'string' ? meta.surface : null,
      at: meta.at,
      drawnAt: typeof meta.drawnAt === 'number' ? meta.drawnAt : null,
      source,
      remark: typeof meta.remark === 'string' && meta.remark.trim() !== '' ? meta.remark : null,
      shown: meta.shown === 'svg' || meta.shown === 'words' ? meta.shown : null,
    }
  } catch {
    return undefined
  }
}

/** `seen.json`: the snap folders already reported to the Director. */
export function parseSeen(text: string | undefined): string[] {
  try {
    const seen = (JSON.parse(text ?? '') as { seen?: unknown }).seen
    return Array.isArray(seen) ? seen.filter((name): name is string => typeof name === 'string') : []
  } catch {
    return []
  }
}

/** The new seen.json: the old names that still have a folder, and the newly reported ones. */
export function seenText(seen: readonly string[], reported: readonly string[], folders: readonly string[]): string {
  const there = new Set(folders)
  const names = [...new Set([...seen.filter(name => there.has(name)), ...reported])].sort()
  return `${JSON.stringify({ seen: names }, null, 2)}\n`
}

export type Snap = { folder: string; meta: SnapMeta }

/** The snaps not yet reported, oldest first. */
export function unseenSnaps(snaps: readonly Snap[], seen: readonly string[]): Snap[] {
  const was = new Set(seen)
  return snaps.filter(snap => !was.has(snap.folder)).sort((a, b) => a.meta.at - b.meta.at || a.folder.localeCompare(b.folder))
}

export type Batch = {
  snaps: Snap[]
  from: number
  to: number
  /** The repositories' folder names, in the order first snapped. */
  repos: string[]
  remarks: string[]
}

/** The last part of a path: a repository's folder name. */
export const baseName = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '').split('/').pop() ?? path

/** Snaps in a row, each within `gap` of the one before, are one batch: several snaps in a row may belong together. */
export function batchesOf(snaps: readonly Snap[], gap = BATCH_GAP_MS): Batch[] {
  const sorted = [...snaps].sort((a, b) => a.meta.at - b.meta.at || a.folder.localeCompare(b.folder))
  const batches: Batch[] = []
  for (const snap of sorted) {
    const last = batches.at(-1)
    const batch = last !== undefined && snap.meta.at - last.to <= gap ? last : undefined
    const into = batch ?? { snaps: [], from: snap.meta.at, to: snap.meta.at, repos: [], remarks: [] }
    if (batch === undefined) batches.push(into)
    into.snaps.push(snap)
    into.to = snap.meta.at
    const repo = snap.meta.repo === null ? undefined : baseName(snap.meta.repo)
    if (repo !== undefined && !into.repos.includes(repo)) into.repos.push(repo)
    if (snap.meta.remark !== null) into.remarks.push(snap.meta.remark)
  }
  return batches
}
