// The track file: a project's lanes. Ported from Signalbox 2 (hooks/tracks.ts,
// hooks/paths.ts), MIT, with the faults the review found fixed:
// every lane is read, not the first four; `uat: null` is a choice, not a gap;
// urls, colours and `parked` are kept (F7).

import { trackWarnings } from './words.ts'

/** Where a project may declare its lanes; the first one found wins. */
export const TRACK_FILES = ['tracks.json', 'signalbox.tracks.json'] as const

export type TrackSpec = {
  id: string
  name: string
  /** Branch-name patterns, `*` for any run of characters. */
  branches: string[]
  /** The lane's UAT (staging) branch, where it has one. */
  uatBranch?: string
  /** The project said `uat: null`: this lane has no UAT station. */
  hasNoUat?: boolean
  uatUrl?: string
  /** Release tags start with this; the newest by version is what is live. */
  tagPrefix?: string
  liveUrl?: string
  /** A live that is a GitHub Actions page with no tags: the lane deploys from the trunk on merge. */
  deploysBy?: 'actions'
  /** Path globs the lane owns, for placing a branch whose name does not say. */
  paths: string[]
  colour?: string
  isParked?: boolean
}

export type TrackFile = {
  specs: TrackSpec[]
  /** Path globs of files the project builds rather than writes (`generated` in the track file); a clash over only these is a rebuild after merge. */
  generated: string[]
  /** The project's review page (`review` in the track file, an https URL), where its decisions have rows (backlog 17). */
  review?: string
  problem?: string
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(one => one !== '') : [])
const idOf = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lane'

/**
 * Reads a track file's text, taking either spelling: a `branch` prefix with a
 * `uat` branch and a `tag` prefix, or `branches` with `staging` and `live`. The
 * file is the project's own, so every field is checked and anything
 * unexpected is left out rather than trusted.
 */
export function parseTrackFile(raw: string): TrackFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { specs: [], generated: [], problem: trackWarnings.invalidJson }
  }
  const held = (parsed ?? {}) as { tracks?: unknown; generated?: unknown; review?: unknown }
  const generated = Array.isArray(parsed) ? [] : list(held.generated)
  const reviewUrl = Array.isArray(parsed) ? '' : text(held.review)
  const review = /^https:\/\/[^\s#]+$/.test(reviewUrl) ? { review: reviewUrl } : {}
  const rows: unknown[] = Array.isArray(parsed) ? parsed : Array.isArray(held.tracks) ? held.tracks : []
  const specs: TrackSpec[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    if (row === null || typeof row !== 'object') continue
    const one = row as Record<string, unknown>
    const name = (text(one.name) || text(one.id)).slice(0, 24)
    if (name === '') continue
    let id = text(one.id) || idOf(name)
    while (seen.has(id)) id += '-'
    seen.add(id)
    const uatRaw = 'uat' in one ? one.uat : one.staging
    const uat = (uatRaw ?? {}) as Record<string, unknown>
    const live = (one.live ?? {}) as Record<string, unknown>
    const prefix = text(one.branch)
    const branches = list(one.branches)
    const uatBranch = text(uat.branch)
    const tagPrefix = text(live.tagPrefix) || text(one.tag)
    const uatUrl = text(uat.url)
    const liveUrl = text(live.url)
    const colour = text(one.colour) || text(one.color)
    specs.push({
      id,
      name,
      branches: branches.length > 0 ? branches : prefix === '' ? [] : [prefix.endsWith('*') ? prefix : `${prefix}*`],
      ...(uatBranch === '' ? {} : { uatBranch }),
      ...(uatRaw === null ? { hasNoUat: true } : {}),
      ...(/^https?:\/\//.test(uatUrl) ? { uatUrl } : {}),
      ...(tagPrefix === '' ? {} : { tagPrefix }),
      ...(/^https?:\/\//.test(liveUrl) ? { liveUrl } : {}),
      ...(/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\b/.test(liveUrl) && tagPrefix === '' ? { deploysBy: 'actions' as const } : {}),
      paths: list(one.paths),
      ...(/^#[0-9a-f]{3,8}$/i.test(colour) ? { colour } : {}),
      ...(one.parked === true || one.isParked === true ? { isParked: true } : {}),
    })
  }
  return { specs, generated, ...review, ...(specs.length === 0 ? { problem: trackWarnings.noLanes } : {}) }
}

const SPECIAL = /[.+?^${}()|[\]\\]/g

/** A path glob in the track file's spelling: `**` spans folders, `*` stays inside one. */
export function covers(pattern: string, path: string): boolean {
  const source = pattern
    .replace(SPECIAL, '\\$&')
    .split('**/')
    .join('\u0000S\u0000')
    .split('**')
    .join('\u0000A\u0000')
    .split('*')
    .join('[^/]*')
    .replace(/\u0000S\u0000/g, '(?:.*/)?')
    .replace(/\u0000A\u0000/g, '.*')
  try {
    return new RegExp(`^${source}$`).test(path)
  } catch {
    return false
  }
}

/**
 * The files `.gitattributes` marks `linguist-generated` (GitHub's own mark for
 * built files), as track-file globs. A pattern with no slash matches the name
 * in any folder, as in git. #36: `-linguist-generated` and `=false` give a
 * `!` glob, so a later line can make a file ordinary again.
 */
export function generatedOfAttributes(raw: string): string[] {
  const globs: string[] = []
  for (const line of raw.split(/\r?\n/)) {
    const [pattern, ...attributes] = line.trim().split(/\s+/)
    if (pattern === undefined || pattern === '' || pattern.startsWith('#') || pattern.startsWith('!')) continue
    const isOn = attributes.some(one => one === 'linguist-generated' || one === 'linguist-generated=true')
    const isOff = attributes.some(one => one === '-linguist-generated' || one === '!linguist-generated' || one === 'linguist-generated=false')
    if (!isOn && !isOff) continue
    const isFolder = pattern.endsWith('/')
    const bare = pattern.replace(/^\//, '').replace(/\/$/, '')
    const glob = isFolder ? `${bare}/**` : bare
    globs.push(`${isOn ? '' : '!'}${pattern.replace(/\/$/, '').includes('/') ? glob : `**/${glob}`}`)
  }
  return globs
}

/** A path the project builds rather than writes: the last glob that covers it decides, as in git, and a `!` glob says it is not. */
export function isGenerated(path: string, generated: readonly string[]): boolean {
  let is = false
  for (const glob of generated) if (covers(glob.replace(/^!/, ''), path)) is = !glob.startsWith('!')
  return is
}

/** A branch-name pattern, where `*` stands for any run of characters. */
export function matches(pattern: string, name: string): boolean {
  const source = pattern.replace(SPECIAL, '\\$&').split('*').join('.*')
  try {
    return new RegExp(`^${source}$`).test(name)
  } catch {
    return false
  }
}

export type Pick = { kind: 'lane'; index: number } | { kind: 'tied' } | { kind: 'none' }

/**
 * Which lane owns most of a branch's changed files. A tie at the top is no
 * answer: a guess shown as a lane should never be a coin flip.
 */
export function pickLane(files: readonly string[], lanePaths: readonly (readonly string[])[]): Pick | undefined {
  if (files.length === 0) return undefined
  let best = -1
  let most = 0
  let isTied = false
  for (let index = 0; index < lanePaths.length; index += 1) {
    const globs = lanePaths[index] ?? []
    if (globs.length === 0) continue
    const count = files.filter(file => globs.some(glob => covers(glob, file))).length
    if (count === 0) continue
    if (count > most) {
      most = count
      best = index
      isTied = false
    } else if (count === most) isTied = true
  }
  if (best < 0) return { kind: 'none' }
  return isTied ? { kind: 'tied' } : { kind: 'lane', index: best }
}

/** The lane a branch's name puts it in: the first lane with a pattern that matches, or -1. */
export function laneByName(specs: readonly TrackSpec[], branch: string): number {
  return specs.findIndex(spec => spec.branches.some(pattern => matches(pattern, branch)))
}

/** The lanes for a repository with no track file: one, named after it, that takes every branch. */
export function defaultSpecs(repoName: string): TrackSpec[] {
  return [{ id: 'work', name: repoName.slice(0, 24) || 'Work', branches: ['*'], paths: [], hasNoUat: true }]
}
