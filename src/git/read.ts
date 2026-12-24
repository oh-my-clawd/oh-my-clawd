// Reads a repository within PLAN 4.3's budget: a fingerprint first (one
// for-each-ref, one status), and everything else keyed by commit ids and kept
// in a Cache, run together rather than one after another. Ported from Signalbox
// 2 (hooks/git.ts, hooks/tracks.ts, hooks/clashes.ts), with
// the review's faults fixed: remote branches and the local-versus-remote trunk
// are read (F5), every open branch is tested against the trunk (F4), a worktree
// with uncommitted files is work whatever its branch, the trunk's checkout
// included (F3), a stack is no overlap (F17), an untested pair is unchecked (F9).

import type { Clash } from '../../types/yard.ts'
import { TRACK_FILES, defaultSpecs, generatedOfAttributes, isGenerated, laneByName, parseTrackFile, pickLane, type TrackSpec } from '../tracks.ts'
import { REF_FORMAT, foldPath, hashOf, isAgentBranch, linesOf, originUrl, parseAheadBehind, parseDirty, parseLeftRight, parseMergeTree, parseReflog, parseRefs, parseStatus, parseWorktrees, repoName, setsMergeDriver, type RefRow, type Status } from './parse.ts'
import { isReleaseTag, readWords, reflogMovedUpTo, reflogOwnWork, worktreesNotRead } from '../words.ts'
import { asks, gitFailure, inParallel, said, tryGit, type GitRun, type Io, type ReadFile } from './run.ts'
import type { TicketHistoryCache } from './ticket-history.ts'

/** How many git processes run at once. */
const WIDTH = 6
/** Open branches whose files and merge are read at most, newest first; the one checked out here always among them. */
const MOST_BRANCHES = 32
/** Other worktrees' status read per refresh at most, stalest first; the first read takes them all, up to MOST_WORKTREES. */
const MOST_STATUS = 8
const MOST_WORKTREES = 40
/** How long a worktree's uncommitted files are trusted. */
const STALE_MS = 20_000
/** Watched worktrees to poll per fingerprint, stalest first. */
const MOST_WATCHED = 6
const WATCH_MS = 10_000
/** A Codex run's worktree, as the codex plugin names it. Codex cannot commit from its sandbox, so its files are its only trace. */
export const isCodexTree = (path: string) => /[\\/]\.claude[\\/]worktrees[\\/]codex-[^\\/]*[\\/]?$/i.test(path)
const CODEX_STATS = 40
/** T80: the newest write among a Codex tree's files tells a running Codex from one that ended with files left for review. */
async function newestWrite(io: Io, path: string, files: readonly string[]): Promise<number | undefined> {
  if (!isCodexTree(path) || io.stat === undefined || files.length === 0) return undefined
  const stat = io.stat
  const times = await Promise.all(files.slice(0, CODEX_STATS).map(file => stat(`${path}/${file}`).catch(() => undefined)))
  const known = times.filter((at): at is number => typeof at === 'number')
  return known.length === 0 ? undefined : Math.max(...known)
}
/** Branch pairs put through merge-tree per refresh, beyond those already known. */
const MOST_PAIR_MERGES = 12
/** Deleted branches' tips tested against each new trunk commit. */
const MOST_GONE_TIPS = 8
/** Files named to the log that finds a squash merge's commit, within the command-line limit. */
const MOST_LANDED_FILES = 100
/** On a refresh the fingerprint set off, only pairs touching a branch that moved, and at most this many; the heartbeat does the rest. */
const MOST_PAIR_MERGES_QUICK = 2

export type BranchRead = {
  name: string
  /** The ref read: `refs/heads/x`, or `refs/remotes/origin/x` for a branch only on the remote. */
  ref: string
  sha: string
  at: number
  subject?: string
  ahead: number
  behind: number
  mergeBaseAt?: number
  isRemoteOnly?: boolean
  /** Files changed since it left the trunk; undefined where not read. */
  files?: string[]
  merge: 'clean' | 'conflict' | 'unchecked'
  conflicts?: string[]
  /** Index into the specs, and how it was found. */
  lane?: number
  laneBy?: 'name' | 'files'
  /** Its tip is on its lane's UAT branch. */
  isOnUat?: boolean
  /** A ready tag stands on its tip. */
  isReady?: boolean
}

export type TreeRead = {
  path: string
  branch?: string
  sha?: string
  /** Uncommitted files; undefined where not read yet. */
  files?: string[]
  /** T80: a Codex tree's newest file write; undefined where not read or not Codex's. */
  writtenAt?: number
  isHere: boolean
  isTrunk: boolean
}

export type LaneRead = {
  uat?: { name: string; ref: string; sha: string; at: number; subject?: string; aheadOfLive: number; checks: 'passed' | 'unknown' }
  live?: { tag: string; version: string; sha: string; at: number }
}

export type Stack = { top: string; base: string; isSame?: boolean }
type BranchTip = { name: string; sha: string; at: number; lane?: number }
/** `into`: the trunk commit that holds a squash or rebase merge's work, where the tip itself is not on the trunk. */
export type MergedTip = BranchTip & { wasOpen: boolean; into?: string }

export type GitRead = {
  ok: true
  fingerprint: string
  root: string
  /** The common git folder, the same from every worktree. */
  common: string
  name: string
  /** The trunk's short name, `main`. */
  trunk: string
  /** The ref everything is measured against: the remote's trunk where there is one. */
  trunkRef: string
  trunkSha: string
  /** The local trunk's commit where it holds unpushed work on top of the remote's: merged work is on it already. */
  localTrunkSha?: string
  here: { path: string; status: Status }
  refs: RefRow[]
  specs: TrackSpec[]
  /** The track file supplied usable lanes, so first-run set-up is unnecessary. */
  hasTrackFile: boolean
  /** Globs of the files the project builds: the track file's `generated` and `.gitattributes`' `linguist-generated`. */
  generated: string[]
  /** The project's review page from the track file, where it names one. */
  review?: string
  /** Every branch besides the trunk that is in flight or holds uncommitted work. */
  branches: BranchRead[]
  /** Branches merged into the trunk, counted. */
  mergedCount: number
  /** T180: local branches that hold nothing new: every commit on the trunk, its work there by a squash or rebase merge, or only merges of it. Not checked out anywhere. */
  spent?: string[]
  branchCount?: number
  unreleased?: MergedTip[]
  /** Branch tips a squash or rebase merge put on the trunk, each with the trunk commit that holds the work. */
  landed?: ReadonlyMap<string, string>
  worktrees: TreeRead[]
  stacks: Stack[]
  clashes: Clash[]
  lanes: LaneRead[]
  localBehindRemote: number
  /** Commits the local trunk has that the remote trunk lacks (never pushed). */
  localAheadOfRemote?: number
  /** The config names a remote. */
  hasRemote: boolean
  /** The repository's config names a merge driver, so no merge is tested. */
  isMergeDriven?: true
  fetchedAt?: number
  unknowns: string[]
  /** A cold read with optional data missing is retried even if no ref moves. */
  readProblem?: string
  /** Git processes this read ran, for the budget. */
  processes: number
}

export type ReadFailed = { ok: false; why: string; fingerprint: string; processes: number; noBranch?: true; empty?: true; outside?: true; gone?: true }

type Counts = Map<string, { ahead: number; behind: number }>
type Counted = { key: string; map: Counts }

/** What is kept between refreshes, keyed by commit ids. One per repository folder. */
export type Cache = {
  place?: { cwd: string; root: string; common: string }
  files: Map<string, string[]>
  merges: Map<string, string[]>
  dirt: Map<string, { at: number; files?: string[]; sha?: string; writtenAt?: number }>
  counts: Map<string, number>
  ancestors: Map<string, boolean>
  independent: Map<string, string[]>
  forkDates: Map<string, number>
  openTips: Map<string, BranchTip>
  releaseRefs: Map<string, Set<string>>
  ticketHistory?: TicketHistoryCache
  /** The open branches' commits at the last read, to tell which moved. */
  shas?: Set<string>
  aheadBehind?: Counted
  /** The same counts from the local trunk, read only while it is ahead of the remote's. */
  localAheadBehind?: Counted
  /** Squash and rebase merges found, by tip; the ticket log keeps them for the next chat. */
  landed: Map<string, string>
  /** Trunk and tip pairs of deleted branches already judged, with the landing commit found, if any. */
  judged: Map<string, string | undefined>
  /** git-3: what `followedTrunk` found, by branch, linked commit, tip and whether another ticket had it first; null where the branch did more, or git kept no record. */
  followed: Map<string, readonly string[] | null>
  /** Each trunk commit's tree. */
  trees: Map<string, Promise<string | undefined>>
  /** The landing commits last found on the trunk. */
  onTrunk?: { key: string; shas: Set<string> }
  /** T348: the local trunk's committed track file, by its commit; no `found` means the trunk has none. */
  trunkTracks?: { sha: string; found?: { raw: string; file: string } }
  /** T554: this git has no `merge-tree --write-tree`; not asked again. */
  noMergeTree?: true
  last?: { fingerprint: string; at: number; read: GitRead | ReadFailed }
}

export const newCache = (): Cache => ({ files: new Map(), merges: new Map(), dirt: new Map(), counts: new Map(), ancestors: new Map(), independent: new Map(), forkDates: new Map(), openTips: new Map(), releaseRefs: new Map(), landed: new Map(), judged: new Map(), followed: new Map(), trees: new Map() })

export const slash = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')
const samePath = (a: string, b: string): boolean => foldPath(slash(a)) === foldPath(slash(b))

/** #10: whether `path` is one of `roots` or lies under one, so the mod never writes into a repository it watches. */
export function isInsideAny(path: string, roots: readonly (string | undefined)[], platform?: string): boolean {
  const at = foldPath(slash(path), platform)
  return roots.some(root => {
    const top = root === undefined ? '' : foldPath(slash(root), platform)
    return top !== '' && (at === top || at.startsWith(`${top}/`))
  })
}

/** The closest enclosing checkout, including a worktree nested under the main checkout. */
export function treeContaining(trees: readonly TreeRead[], path: string): TreeRead | undefined {
  return trees.filter(tree => isInsideAny(path, [tree.path])).sort((a, b) => b.path.length - a.path.length)[0]
}

async function ancestor(io: Pick<Io, 'git'>, cwd: string, cache: Cache, tip: string, base: string) {
  if (tip === base) return true
  const key = `${tip}<${base}`
  if (!cache.ancestors.has(key)) {
    const found = await asks(io, ['merge-base', '--is-ancestor', tip, base], cwd)
    if (found !== undefined) cache.ancestors.set(key, found)
  }
  return cache.ancestors.get(key)
}

/** Reuse the exact commit pairs already checked for stacks and unreleased work. */
export async function ancestorsOf(io: Pick<Io, 'git'>, cwd: string, cache: Cache, tips: readonly string[], base: string): Promise<ReadonlyMap<string, boolean | undefined>> {
  return new Map(await inParallel([...new Set(tips)], WIDTH, async tip => [tip, await ancestor(io, cwd, cache, tip, base)] as const))
}

async function forkDates(io: Io, cwd: string, cache: Cache, baseOf: (branch: BranchRead) => { row: RefRow; behind: number }, branches: BranchRead[], refs: RefRow[]) {
  const dates = new Map(refs.filter(ref => ref.kind !== 'tag' && ref.at > 0).map(ref => [ref.sha, ref.at]))
  const missing = new Map<string, string>()
  const open = branches.filter(b => b.ahead > 0)
  await inParallel(open, WIDTH, async branch => {
    const { row: trunk, behind } = baseOf(branch)
    const key = `${trunk.sha}:${branch.sha}`
    if (behind === 0) {
      if (trunk.at > 0) branch.mergeBaseAt = trunk.at
      return
    }
    if (!cache.forkDates.has(key)) {
      const base = await said(io, ['merge-base', trunk.sha, branch.sha], cwd)
      if (/^[0-9a-f]{40,64}$/u.test(base)) missing.set(key, base)
    }
  })
  const hashes = [...new Set(missing.values())].filter(base => !dates.has(base)).sort()
  // Batch the second read inside the Windows command-line limit.
  for (let i = 0; i < hashes.length; i += MOST_BRANCHES) {
    const found = await said(io, ['show', '-s', '--format=%H%x09%ct', ...hashes.slice(i, i + MOST_BRANCHES)], cwd)
    for (const line of linesOf(found)) {
      const [sha, seconds] = line.split('\t'), at = Number(seconds) * 1000
      if (at > 0) dates.set(sha, at)
    }
  }
  for (const [key, base] of missing) {
    const at = dates.get(base)
    if (at !== undefined) cache.forkDates.set(key, at)
  }
  for (const branch of open) {
    const key = `${baseOf(branch).row.sha}:${branch.sha}`
    const at = cache.forkDates.get(key)
    if (at !== undefined) branch.mergeBaseAt = at
  }
}

type DeletedTipGit = (argv: readonly string[], cwd: string, forgetTip: () => void) => Promise<GitRun>

/** Retained refs are proven by ahead/behind, deleted refs by their last observed tip.
 * A release must contain the tip. A newer tag date alone says nothing about it. */
async function unreleasedTips(io: Io, cwd: string, cache: Cache, trunks: readonly string[], landed: ReadonlyMap<string, string>, branches: BranchRead[],
  candidates: { row: RefRow; name: string }[], abOf: (ref: string) => { ahead: number } | undefined,
  specs: TrackSpec[], lanes: LaneRead[], deletedTipGit: DeletedTipGit): Promise<MergedTip[]> {
  const names = new Set(candidates.map(one => one.name))
  const open = new Set(branches.filter(b => b.ahead > 0).map(b => b.name))
  for (const b of branches) if (open.has(b.name)) cache.openTips.set(b.name, b)
  const retained = candidates.flatMap(({row, name}) => {
    if (abOf(row.ref)?.ahead !== 0) return []
    const previous = cache.openTips.get(name)
    const index = laneByName(specs, name)
    const into = landed.get(row.sha)
    return [{ name, sha: row.sha, at: row.at, lane: previous?.lane ?? (index < 0 ? undefined : index), ref: row.ref, wasOpen: into !== undefined || previous?.sha === row.sha, into }]
  })
  const tagForLane = (lane: number | undefined) => lane === undefined ? undefined : lanes[lane]?.live
  const byTag = Map.groupBy(retained, branch => tagForLane(branch.lane)?.sha)
  const unshipped = await inParallel([...byTag], WIDTH, async ([tag, tips]) => {
    if (!tag) return tips
    const key = `${tag}:${hashOf(tips.map(b => b.ref + ':' + b.sha).join('\n'))}`
    if (!cache.releaseRefs.has(key)) {
      const ran = await tryGit(io, ['for-each-ref', `--no-merged=${tag}`, '--format=%(refname)', 'refs/heads', 'refs/remotes'], cwd)
      if (ran?.exitCode === 0) cache.releaseRefs.set(key, new Set(linesOf(ran.stdout)))
    }
    const refs = cache.releaseRefs.get(key)
    if (refs === undefined) return []
    const waiting = await inParallel(tips, WIDTH, async b => b.into === undefined ? refs.has(b.ref) : await ancestor(io, cwd, cache, b.into, tag) === false)
    return tips.filter((_, i) => waiting[i])
  })
  const deleted = await inParallel([...cache.openTips.values()].filter(b => !names.has(b.name)), WIDTH, async b => {
    const forgetTip = () => cache.openTips.delete(b.name)
    const savedTip: Pick<Io, 'git'> = { git: (argv, cwd) => deletedTipGit(argv, cwd, forgetTip) }
    const tag = tagForLane(b.lane)
    const into = landed.get(b.sha), sha = into ?? b.sha
    const released = tag ? await ancestor(savedTip, cwd, cache, sha, tag.sha) : false
    if (released === true) {
      forgetTip()
      return undefined
    }
    if (released !== false) return undefined
    let isMerged = false
    for (const trunk of trunks) isMerged ||= await ancestor(savedTip, cwd, cache, sha, trunk) === true
    return isMerged ? { name: b.name, sha: b.sha, at: b.at, lane: b.lane, wasOpen: true, into } : undefined
  })
  return [
    ...unshipped.flat(),
    ...deleted.filter(one => one !== undefined),
  ].map(({name, sha, at, lane, wasOpen, into}) => ({name, sha, at, lane, wasOpen, ...(into === undefined ? {} : { into })}))
}

const missingTrackFile = (ran: GitRun): boolean => ran.exitCode === 128 && ran.stderr.startsWith("fatal: path '")
const isTrackShow = (argv: readonly string[]): boolean => argv[0] === 'show' && argv.length === 2 && TRACK_FILES.some(file => argv[1]!.endsWith(`:${file}`))

/** Count subprocesses and remember failures even when an optional reader has no value to return. */
function counted(io: Io, here: string) {
  let n = 0
  const errors: { first?: string; count?: string; merge?: true; files?: true } = {}
  const git = async (argv: readonly string[], cwd: string, env?: Readonly<Record<string, string>>, forgetTip?: () => void) => {
    n++
    const ran = await tryGit(io, argv, cwd, env)
    // A sibling checkout can disappear between reads. Its status is optional.
    if (ran.exitCode === 0 || cwd !== here) return ran
    // T348: an unreadable trunk track file falls back to the checkout's, as before, and is no read problem.
    if (isTrackShow(argv)) return ran
    // A removed ref's remembered tip can be pruned. A missing comparison base still fails the read.
    if (forgetTip !== undefined && ran.exitCode === 128 && linesOf(ran.stderr).includes(`fatal: Not a valid commit name ${argv[2]}`)) {
      forgetTip()
      return ran
    }
    // Exit 1 means a conflict or no common ancestor/ancestry, both valid answers.
    if (ran.exitCode === 1 && (argv[0] === 'merge-tree' || argv[0] === 'merge-base' && argv[1] !== '--independent')) return ran
    // Disconnected histories leave this comparison unchecked. Other errors still fail the read.
    if (ran.exitCode === 128 && (
      argv[0] === 'diff' && argv[1] === '--name-only' && ran.stderr.trimEnd() === `fatal: ${argv.at(-1)}: no merge base` ||
      argv[0] === 'merge-tree' && ran.stderr.trimEnd() === 'fatal: refusing to merge unrelated histories'
    )) return ran
    // T554: a test merge that cannot run, or a file list whose contents a partial clone lacks, is noted and never fails the read.
    if (argv[0] === 'merge-tree') {
      errors.merge = true
      return ran
    }
    if (argv[0] === 'diff' && /lazy fetching disabled|promisor remote/.test(ran.stderr)) {
      errors.files = true
      return ran
    }
    const spread = argv[0] === 'for-each-ref' && argv[1]?.includes('%(ahead-behind:')
    if (spread && ran.exitCode === 128 && ran.stderr.includes('ahead-behind:')) return ran // Unsupported format atom on older Git.
    const why = gitFailure(ran)
    errors.first ??= why
    if (spread || argv[0] === 'rev-list') errors.count ??= why
    return ran
  }
  const deletedTipGit: DeletedTipGit = (argv, cwd, forgetTip) => git(argv, cwd, { LC_ALL: 'C' }, forgetTip)
  // For questions whose failure leaves something unjudged and is no read problem.
  const quiet: Pick<Io, 'git'> = { git: (argv, cwd, env) => { n++; return tryGit(io, argv, cwd, env) } }
  return { io: { ...io, git }, quiet, count: () => n, errors, deletedTipGit }
}

/**
 * merge-tree with its objects sent to the scratch folder, the repository's own
 * objects read as an alternate: a test merge writes nothing into the
 * repository. With no scratch folder, or a git too old for it, it does not run, and the merge stays unchecked.
 */
async function mergeTree(io: Pick<Io, 'git'>, cwd: string, objects: string | undefined, common: string, a: string, b: string, cache: Cache): Promise<{ files: string[]; tree?: string } | undefined> {
  if (objects === undefined || cache.noMergeTree) return undefined
  const ran = await tryGit(io, ['merge-tree', '--write-tree', '--name-only', '-z', '--no-messages', a, b], cwd, { LC_ALL: 'C', GIT_OBJECT_DIRECTORY: objects, GIT_ALTERNATE_OBJECT_DIRECTORIES: `${common}/objects`, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' })
  if (ran.exitCode === 129) cache.noMergeTree = true
  const files = parseMergeTree(ran.exitCode, ran.stdout)
  // #23: exit 1 is a conflict even where git lists no file (a folder rename), never a clean merge.
  if (files === undefined) return undefined
  if (ran.exitCode === 1) return { files: files.length === 0 ? [readWords.unlistedConflict] : files }
  return { files, tree: /^[0-9a-f]{40,64}/.exec(ran.stdout)?.[0] }
}

/**
 * git-2: a squash or rebase merge leaves the branch's own commits off the trunk. Its work is there when merging it again
 * would change nothing. Answers with the trunk commit that brought it: the newest that touched the branch's files.
 */
async function landedInto(io: Pick<Io, 'git'>, cwd: string, cache: Cache, base: string, tree: string | undefined, files: readonly string[] | undefined): Promise<string | undefined> {
  // Commits that cancel out (no file differs) merged nothing.
  if (tree === undefined || files === undefined || files.length === 0) return undefined
  let baseTree = cache.trees.get(base)
  if (baseTree === undefined) {
    baseTree = tryGit(io, ['rev-parse', '--verify', '--quiet', `${base}^{tree}`], cwd).then(ran => ran.exitCode === 0 ? ran.stdout.trim() : undefined)
    cache.trees.set(base, baseTree)
  }
  if (await baseTree !== tree) return undefined
  const ran = await tryGit(io, ['log', '--first-parent', '-1', '--format=%H', base, '--', ...files.slice(0, MOST_LANDED_FILES)], cwd, { GIT_LITERAL_PATHSPECS: '1' })
  return /^[0-9a-f]{40,64}$/.exec(ran.stdout.trim())?.[0] ?? base
}

/** The landing commits still on a trunk: a merge undone by a reset takes its verdict back. One process while all stand. */
async function stillOnTrunk(io: Pick<Io, 'git'>, cwd: string, cache: Cache, landings: readonly string[], trunks: readonly string[]): Promise<ReadonlySet<string>> {
  const asked = [...new Set(landings)].sort()
  if (asked.length === 0) return new Set()
  const key = `${trunks}<${asked}`
  if (cache.onTrunk?.key === key) return cache.onTrunk.shas
  const ran = await tryGit(io, ['merge-base', '--independent', ...new Set([...trunks, ...asked])], cwd)
  let shas = new Set(asked), isSure = true
  if (ran.exitCode !== 0 || linesOf(ran.stdout).some(sha => !trunks.includes(sha))) {
    const found = await inParallel(asked, WIDTH, async sha => {
      let on: boolean | undefined = false
      for (const trunk of trunks) if (on !== true) on = await ancestor(io, cwd, cache, sha, trunk)
      if (on === undefined) isSure = false
      return on === true
    })
    shas = new Set(asked.filter((_, i) => found[i]))
  }
  if (isSure) cache.onTrunk = { key, shas }
  return shas
}

/** The trunk commits merged work can stand on: the remote's, and the local one where it holds unpushed work. */
export const trunksOf = (read: Pick<GitRead, 'trunk' | 'trunkSha' | 'refs'>): string[] =>
  [...new Set([read.refs.find(row => row.ref === `refs/heads/${read.trunk}`)?.sha, read.trunkSha].filter((sha): sha is string => Boolean(sha)))]

/**
 * Tips of deleted branches with no landing on the trunk, judged as an open branch's is: once per trunk commit, and only the
 * first few given. A landing found before does not settle it: a pull --rebase or an amend replaces that commit.
 */
export async function landedTips(io: Pick<Io, 'git' | 'scratch'>, cwd: string, cache: Cache, read: GitRead, tips: readonly string[]): Promise<void> {
  const trunks = trunksOf(read)
  const asked = tips.slice(0, MOST_GONE_TIPS).flatMap(tip => trunks.map(trunk => ({ tip, trunk }))).filter(({ tip, trunk }) => {
    // The trunk can come back to a commit judged before: an amend undone.
    const into = cache.judged.get(`${trunk}:${tip}`)
    if (into !== undefined) cache.landed.set(tip, into)
    return /^[0-9a-f]{40,64}$/.test(tip) && !cache.judged.has(`${trunk}:${tip}`)
  })
  if (asked.length === 0 || read.isMergeDriven || io.scratch === undefined) return
  const ours = [read.root, read.common, ...read.worktrees.map(tree => tree.path)]
  const objects = await io.scratch(ours)
  if (objects === undefined || isInsideAny(objects, ours)) return
  await inParallel(asked, WIDTH, async ({ tip, trunk }) => {
    const merged = await mergeTree(io, cwd, objects, read.common, trunk, tip, cache)
    const diff = merged?.tree === undefined ? undefined : await tryGit(io, ['diff', '--name-only', '-z', `${trunk}...${tip}`], cwd, { LC_ALL: 'C' })
    const into = diff?.exitCode !== 0 ? undefined : await landedInto(io, cwd, cache, trunk, merged?.tree, nameList(diff.stdout))
    cache.judged.set(`${trunk}:${tip}`, into)
    if (into !== undefined) cache.landed.set(tip, into)
  })
}

/**
 * git-3: the trunk tips each branch moved through since it stood on `from`, where it did nothing but follow the trunk. A branch
 * that only took main in looks just like one whose work was merged; git's own log of the ref tells them apart, without a git process.
 * Its moves up to `from` count too, for a ticket filed after its work was merged, unless they were another ticket's (`isTaken`).
 * shortcut: a reset to a trunk commit that never was its tip here, or a repository with no ref logs, proves nothing.
 */
export async function followedTrunk(readFile: ReadFile, cache: Cache, read: GitRead, asked: readonly { branch: string; from: string; tip: string; isTaken: boolean }[]): Promise<(readonly string[] | null)[]> {
  const logOf = async (ref: string) => parseReflog(await readFile(`${read.common}/logs/${ref}`).catch(() => undefined) ?? '')
  let trunkLog: ReturnType<typeof logOf> | undefined
  return inParallel(asked, WIDTH, async ({ branch, from, tip, isTaken }) => {
    const key = `${branch}:${from}:${tip}:${isTaken}`
    const kept = cache.followed.get(key)
    if (kept !== undefined) return kept
    trunkLog ??= Promise.all([...new Set([`refs/heads/${read.trunk}`, read.trunkRef])].map(logOf)).then(logs => logs.flat())
    const [moves, trunk] = await Promise.all([logOf(`refs/heads/${branch}`), trunkLog])
    const start = moves.findIndex(move => move.to === from)
    const since = start < 0 || moves.at(-1)?.to !== tip ? [] : moves.slice(start + 1)
    // The trunk stood on the commit first: work merged by a fast-forward reached the branch first, if only within the same second.
    const isFollowing = since.length > 0 && (isTaken ? since : moves).every(move => !reflogOwnWork.test(move.by) &&
      (isTaken && move.to === from || trunk.some(one => one.to === move.to && one.at <= move.at && one.by !== reflogMovedUpTo(branch))))
    const found = isFollowing ? since.map(move => move.to) : null
    cache.followed.set(key, found)
    return found
  })
}

export type Fingerprint = { key: string; refs?: string; status?: string; why?: string; outside?: true; gone?: true }

async function folderGone(io: Io, cwd: string): Promise<boolean> {
  const path = cwd.replace(/\\/g, '/').replace(/\/+$/, '')
  const cut = path.lastIndexOf('/')
  const name = path.slice(cut + 1)
  if (cut < 0 || name === '') return false
  const parent = path.slice(0, cut) || '/'
  // shortcut: only the parent is checked; a removed parent reads as an ordinary failure, upgrade if that turns up.
  const names = await io.list?.(/^[a-z]:$/i.test(parent) ? `${parent}/` : parent)
  return names !== undefined && !names.some(n => n.toLowerCase() === name.toLowerCase())
}

/** The fingerprint: every ref with its commit, and this folder's status. Two processes. */
export async function fingerprintOf(io: Io, cwd: string): Promise<Fingerprint> {
  // Git has no distinct exit code for a folder outside a repository.
  const env = { LC_ALL: 'C' }
  const [refs, status] = await Promise.all([
    tryGit(io, ['for-each-ref', `--format=${REF_FORMAT}`, 'refs/heads', 'refs/remotes', 'refs/tags'], cwd, env),
    tryGit(io, ['status', '--porcelain=v2', '--branch', '--untracked-files=all', '-z'], cwd, env),
  ])
  if (status.exitCode !== 0 || refs.exitCode !== 0) {
    const why = gitFailure(status.exitCode !== 0 ? status : refs)
    const outside = /^not a git repository\b/i.test(why)
    // A successful command could still run in this folder; only check for removal if both failed.
    if (!outside && status.exitCode !== 0 && refs.exitCode !== 0 && await folderGone(io, cwd)) {
      return { key: `failed:${readWords.gone}`, why: readWords.gone, gone: true }
    }
    return { key: `failed:${why}`, why, ...(outside ? { outside: true } : {}) }
  }
  const refsText = refs.stdout
  return { key: hashOf(`${refsText}\n${status.stdout}`), refs: refsText, status: status.stdout }
}

/**
 * Try remote HEADs (origin first), then origin/main, origin/master, then local
 * main, master, trunk and develop, in that order. Fall back to the first local branch by name.
 */
export function trunkOf(refs: readonly RefRow[]): { name: string; ref: string; sha: string } | undefined {
  const by = new Map(refs.map(row => [row.ref, row]))
  const heads = refs.filter(row => /^refs\/remotes\/[^/]+\/HEAD$/.test(row.ref) && row.symref !== undefined)
    .sort((a, b) => Number(b.ref === 'refs/remotes/origin/HEAD') - Number(a.ref === 'refs/remotes/origin/HEAD')).map(row => row.symref!)
  const order = [...heads, 'refs/remotes/origin/main', 'refs/remotes/origin/master', ...['main', 'master', 'trunk', 'develop'].map(name => `refs/heads/${name}`)]
  for (const ref of order) {
    const row = by.get(ref)
    if (row !== undefined) return { name: row.kind === 'remote' ? row.name.replace(/^[^/]+\//, '') : row.name, ref: row.kind === 'remote' ? `refs/remotes/${row.name}` : row.ref, sha: row.sha }
  }
  const first = refs.find(row => row.kind === 'head')
  return first === undefined ? undefined : { name: first.name, ref: first.ref, sha: first.sha }
}

/** `-z` names, unquoted. Real -z output always holds a NUL; recorded fixtures from before it are newline lists. */
const nameList = (text: string): string[] => text.split(text.includes('\0') ? '\0' : '\n').filter(name => name !== '')

/** Compares version-like tag names the way `--sort=-v:refname` does, near enough: numbers as numbers. */
export function versionOrder(a: string, b: string): number {
  const pa = a.split(/(\d+)/)
  const pb = b.split(/(\d+)/)
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] ?? ''
    const y = pb[i] ?? ''
    if (x === y) continue
    // A hyphen after a version number sorts before the bare release.
    if (i > 0 && x.startsWith('-') !== y.startsWith('-')) return x.startsWith('-') ? -1 : 1
    const nx = Number(x)
    const ny = Number(y)
    if (i % 2 === 1 && Number.isFinite(nx) && Number.isFinite(ny)) return nx - ny
    return x < y ? -1 : 1
  }
  return 0
}

/**
 * Reads the repository the session is in. With `previous` given and the
 * fingerprint unchanged, nothing past the fingerprint runs and the previous
 * read is returned (2 processes).
 */
export async function readGit(host: Io, cwd: string, now: number, cache: Cache, options: {
  force?: boolean; readyTag?: string; first?: readonly string[]; onRepo?: (common: string) => void
  /** Squash and rebase merges other reads found, by tip. */
  landed?: (common: string) => Promise<ReadonlyMap<string, string>>
} = {}): Promise<GitRead | ReadFailed> {
  const { io, quiet, count, errors, deletedTipGit } = counted(host, cwd)
  const before = cache.last
  // T80, T512: all watched trees feed the fingerprint, even when it isn't their turn for a status call.
  const isWatched = (tree: { path: string; branch?: string }) => isCodexTree(tree.path) || tree.branch !== undefined && options.first?.includes(tree.branch) === true
  const watchedAll = before?.read.ok ? before.read.worktrees.filter(tree => !tree.isHere && isWatched(tree)) : []
  const lastAsked = (tree: TreeRead) => cache.dirt.get(tree.path)?.at ?? -Infinity
  const watched = watchedAll.filter(tree => now - lastAsked(tree) >= WATCH_MS)
    .sort((a, b) => lastAsked(a) - lastAsked(b)).slice(0, MOST_WATCHED)
  const readStatus = async (tree: { path: string; branch?: string; sha?: string }) => {
    const ran = await tryGit(io, ['status', '--porcelain', '-z', '--untracked-files=all'], tree.path)
    if (ran.exitCode !== 0) {
      // #20: files stay unknown. Remember the attempt for the watched tree's retry timer.
      if (isWatched(tree)) cache.dirt.set(tree.path, { at: now })
      else cache.dirt.delete(tree.path)
      return
    }
    const files = parseDirty(ran.stdout), writtenAt = await newestWrite(io, tree.path, files)
    cache.dirt.set(tree.path, { at: now, files, ...(tree.sha === undefined ? {} : { sha: tree.sha }), ...(writtenAt === undefined ? {} : { writtenAt }) })
  }
  const [bare] = await Promise.all([fingerprintOf(io, cwd), Promise.all(watched.map(readStatus))])
  const print = watchedAll.length === 0 ? bare : { ...bare, key: hashOf([bare.key, ...watchedAll.map(tree => {
    const kept = cache.dirt.get(tree.path)
    return kept?.files === undefined ? '?' : [...kept.files, String(kept.writtenAt ?? '')].join('\0')
  })].join('\n--\n')) }
  if (print.why !== undefined || print.status === undefined) {
    return { ok: false, why: print.why ?? readWords.gitExit(-1), fingerprint: print.key, processes: count(),
      ...(print.outside ? { outside: true } : {}), ...(print.gone ? { gone: true } : {}) }
  }
  if (!options.force && before?.read.ok && !before.read.readProblem && before.fingerprint === print.key) {
    options.onRepo?.(before.read.common)
    return { ...before.read, processes: count() }
  }

  const unknowns: string[] = []
  const status = parseStatus(print.status)
  const refs = parseRefs(print.refs ?? '')

  // The top folder and the common git folder, asked once per folder.
  if (cache.place === undefined || cache.place.cwd !== cwd) {
    const ran = await tryGit(io, ['rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir'], cwd)
    const [root, common] = linesOf(ran.stdout).map(slash)
    if (ran.exitCode !== 0 || !root || !common || !/^(?:[a-z]:)?\//i.test(common)) {
      const why = ran.exitCode !== 0 ? gitFailure(ran) : readWords.noPlace
      return { ok: false, why, fingerprint: `failed:${why}`, processes: count() }
    }
    cache.place = { cwd, root, common }
  }
  const { root, common } = cache.place

  // T111: a new repository with no commit yet reads as an empty yard on the branch it will start, so set-up and tickets work before the first commit.
  const noCommit = refs.length === 0 && /(?:^|\0)# branch\.oid \(initial\)\r?(?:\0|$)/m.test(print.status)
  const unborn = noCommit && !status.isDetached
  const trunk = trunkOf(refs) ?? (unborn ? { name: status.branch, ref: `refs/heads/${status.branch}`, sha: '' } : undefined)
  if (trunk === undefined) {
    return { ok: false, noBranch: true, ...(noCommit ? { empty: true as const } : {}),
      why: readWords.noBranch, fingerprint: print.key, processes: count() }
  }
  // The early ticket switch read can claim a store. Skip it for a checkout with no branch.
  options.onRepo?.(common)
  const landedBefore = options.landed?.(common).catch(() => undefined)

  // The track file, the remote's name, when it was fetched, and every worktree: none of them waits on another.
  const trunkRead = (async (): Promise<{ raw: string; file: string } | undefined> => {
    // T348: off the trunk, the lane rules come from the local trunk's committed track file, so every chat stages tickets alike.
    if (!unborn && (status.isDetached || status.branch !== trunk.name)) {
      const sha = refs.find(row => row.ref === `refs/heads/${trunk.name}`)?.sha ?? trunk.sha
      if (cache.trunkTracks?.sha !== sha) {
        let found: { raw: string; file: string } | undefined, failed = false
        for (const file of TRACK_FILES) {
          const ran = await tryGit(io, ['show', `${sha}:${file}`], cwd, { LC_ALL: 'C' })
          if (ran.exitCode === 0) { found = { raw: ran.stdout, file }; break }
          if (!missingTrackFile(ran)) { failed = true; break }
        }
        // shortcut: a failed show is not cached and is asked again next read; cache it by sha if that costs.
        if (!failed) cache.trunkTracks = { sha, ...(found === undefined ? {} : { found }) }
      }
      if (cache.trunkTracks?.sha === sha && cache.trunkTracks.found !== undefined) return cache.trunkTracks.found
    }
    return undefined
  })()
  // The checkout's own file still gives the review page and the generated marks, as on main.
  const ownRead = (async () => {
    for (const file of TRACK_FILES) {
      const raw = await io.readFile(`${root}/${file}`)
      if (raw !== undefined) return { raw, file }
    }
    return undefined
  })()
  const abKey = hashOf(`${trunk.ref}\n${print.refs}`)
  const abRead = unborn ? Promise.resolve(new Map<string, { ahead: number; behind: number }>()) : cache.aheadBehind?.key === abKey
    ? Promise.resolve(cache.aheadBehind.map)
    : tryGit(io, ['for-each-ref', `--format=%(refname)%09%(ahead-behind:${trunk.ref})`, 'refs/heads', 'refs/remotes'], cwd).then(ran => (ran?.exitCode === 0 ? parseAheadBehind(ran.stdout) : undefined))
  const [trunkTrack, ownTrack, attributes, config, fetched, trees, aheadBehind] = await Promise.all([
    trunkRead,
    ownRead,
    io.readFile(`${root}/.gitattributes`),
    io.readFile(`${common}/config`),
    io.stat === undefined ? Promise.resolve(undefined) : io.stat(`${common}/FETCH_HEAD`).catch(() => undefined),
    tryGit(io, ['worktree', 'list', '--porcelain'], cwd),
    abRead,
  ])
  if (trees.exitCode !== 0) {
    const why = gitFailure(trees)
    return { ok: false, why, fingerprint: `failed:${why}`, processes: count() }
  }
  if (errors.count !== undefined) {
    const why = errors.count
    return { ok: false, why, fingerprint: `failed:${why}`, processes: count() }
  }
  const name = repoName(config === undefined ? undefined : originUrl(config), root)
  const parsedTracks = ownTrack === undefined ? undefined : parseTrackFile(ownTrack.raw)
  const laneTracks = trunkTrack === undefined ? parsedTracks : parseTrackFile(trunkTrack.raw)
  for (const problem of new Set([laneTracks?.problem, parsedTracks?.problem])) if (problem !== undefined) unknowns.push(problem)
  const hasTrackFile = laneTracks !== undefined && laneTracks.specs.length > 0
  const specs = hasTrackFile ? laneTracks.specs : defaultSpecs(name)
  // #36: .gitattributes first, so the track file's own word comes last and wins; order matters, so duplicates stay.
  const generated = [...(attributes === undefined ? [] : generatedOfAttributes(attributes)), ...(parsedTracks?.generated ?? [])]

  // Ahead and behind of every branch in one call; where git is too old for it, one count per branch.
  let spread = aheadBehind
  if (spread !== undefined) cache.aheadBehind = { key: abKey, map: spread }
  const shaOf = new Map(refs.map(row => [row.ref, row.sha]))
  const heads = refs.filter(row => row.kind === 'head')
  const remotes = refs.filter(row => row.kind === 'remote' && !row.name.endsWith('/HEAD') && row.symref === undefined)
  const short = (row: RefRow): string => row.name.replace(/^[^/]+\//, '')
  const seenShort = new Set(heads.map(row => row.name))
  const remoteOnly = [...remotes]
    .sort((a, b) => Number(!a.name.startsWith('origin/')) - Number(!b.name.startsWith('origin/')) || a.name.localeCompare(b.name))
    .filter(row => {
      const name = short(row)
      if (seenShort.has(name)) return false
      seenShort.add(name)
      return true
    })
  // A lane's UAT branch, as the track file names it (`uat.branch`), is that lane's UAT station: no train, and no stray.
  const stations = new Set([trunk.name, ...specs.flatMap(spec => (spec.uatBranch === undefined ? [] : [spec.uatBranch]))])
  const branchRefs: { row: RefRow; name: string; isRemoteOnly: boolean }[] = [
    ...heads.filter(row => !stations.has(row.name)).map(row => ({ row, name: row.name, isRemoteOnly: false })),
    ...remoteOnly.filter(row => !stations.has(short(row))).map(row => ({ row, name: short(row), isRemoteOnly: true })),
  ]
  const localTrunk = heads.find(row => row.name === trunk.name)
  const countOneByOne = async (base: string): Promise<Counts> => {
    const map: Counts = new Map()
    const asked = [...branchRefs.map(one => one.row), ...(localTrunk === undefined ? [] : [localTrunk])]
    await inParallel(asked.slice(0, MOST_BRANCHES * 2), WIDTH, async row => {
      const lr = parseLeftRight(await said(io, ['rev-list', '--left-right', '--count', `${base}...${row.sha}`], cwd))
      if (lr !== undefined) map.set(row.ref, { ahead: lr.right, behind: lr.left })
    })
    return map
  }
  if (spread === undefined) {
    unknowns.push(readWords.oldGit)
    spread = await countOneByOne(trunk.sha)
  }
  const counts = spread
  const localCount = localTrunk !== undefined && trunk.ref !== localTrunk.ref ? counts.get(localTrunk.ref) : undefined
  const localBehindRemote = localCount?.behind ?? 0
  const localAheadOfRemote = localCount?.ahead ?? 0
  // git-4: work merged on the local trunk is merged before it is pushed. The remote keeps the behind and not-pushed notes.
  let localSpread: Counts | undefined
  if (localTrunk !== undefined && localAheadOfRemote > 0) {
    if (aheadBehind === undefined) localSpread = await countOneByOne(localTrunk.sha)
    else if (cache.localAheadBehind?.key === abKey) localSpread = cache.localAheadBehind.map
    else {
      const ran = await tryGit(io, ['for-each-ref', `--format=%(refname)%09%(ahead-behind:${localTrunk.ref})`, 'refs/heads', 'refs/remotes'], cwd)
      if (ran.exitCode === 0) cache.localAheadBehind = { key: abKey, map: (localSpread = parseAheadBehind(ran.stdout)) }
    }
  }
  const trunks = localSpread === undefined || localTrunk === undefined ? [trunk.sha] : [trunk.sha, localTrunk.sha]
  const landed = new Map<string, string>()
  const known = new Map([...await landedBefore ?? [], ...cache.landed])
  const landings = branchRefs.flatMap(({ row }) => known.get(row.sha) ?? [])
  const standing = await stillOnTrunk(quiet, cwd, cache, landings, trunks)
  for (const [tip, into] of known) if (standing.has(into)) landed.set(tip, into)
  /** Counts from the trunk that has most of the branch's work; `behind` stays the remote's, `behindBase` is the base's own. */
  const abOf = (ref: string): { ahead: number; behind: number; base: string; behindBase: number } | undefined => {
    const far = counts.get(ref), near = localSpread?.get(ref)
    const isNear = near !== undefined && localTrunk !== undefined && (localBehindRemote === 0 || far === undefined || near.ahead < far.ahead)
    const ab = isNear ? near : far
    return ab && { ahead: landed.has(shaOf.get(ref) ?? '') ? 0 : ab.ahead, behind: far?.behind ?? ab.behind, base: isNear ? localTrunk.sha : trunk.sha, behindBase: ab.behind }
  }
  /** The base and tip a branch's files and merge are kept by. */
  const pairOf = (row: RefRow): string => `${abOf(row.ref)?.base ?? trunk.sha}:${row.sha}`
  const branchNames = new Map([...heads, ...remotes].map(row =>
    [row.ref, row.kind === 'head' ? row.name : row.name.replace(/^[^/]+\//, '')]))
  const atTip = Map.groupBy([...heads, ...remotes], row => row.sha)
  const agents = branchRefs.filter(one => isAgentBranch(one.name))
  const duplicates = await inParallel(agents, WIDTH, async ({row, name}) => {
    if (abOf(row.ref)?.ahead === 0 || atTip.get(row.sha)?.some(other => branchNames.get(other.ref) !== name)) return name
    // A branch may have advanced since the worktree was cut. A tracking ref
    // for this same branch does not supply a separate base.
    const contains = await tryGit(io, ['for-each-ref', `--contains=${row.sha}`, '--format=%(refname)', 'refs/heads', 'refs/remotes'], cwd)
    if (contains.exitCode === 0 && linesOf(contains.stdout).some(ref => branchNames.has(ref) && branchNames.get(ref) !== name)) return name
  })
  const emptyAgents = new Set(duplicates.filter(name => name !== undefined))
  const candidates = branchRefs.filter(one => !emptyAgents.has(one.name))

  // Worktrees: this folder's own status is the fingerprint's; the others' are read without taking their locks.
  const seen = parseWorktrees(trees.stdout)
  // #20: every worktree takes its turn; the budget is on how many are asked per read, stalest first.
  const others = seen.filter(tree => !samePath(tree.path, root))
  const isFirst = cache.dirt.size === 0
  const stalest = [...others].sort((a, b) => Number(isWatched(b)) - Number(isWatched(a)) || (cache.dirt.get(a.path)?.at ?? -1) - (cache.dirt.get(b.path)?.at ?? -1))
  // A forced read (the slow heartbeat) asks the stalest; an unforced one, set off by the fingerprint, only
  // those never read or whose HEAD moved: a commit there is what changes their files.
  const toAsk = stalest.filter(tree => {
    const kept = cache.dirt.get(tree.path)
    if (kept && kept.files === undefined) return !isWatched(tree) || now - kept.at >= WATCH_MS
    if (kept === undefined || kept.sha !== tree.sha) return true
    return options.force === true && now - kept.at >= STALE_MS
  }).slice(0, isFirst ? MOST_WORKTREES : MOST_STATUS)
  await inParallel(toAsk, WIDTH, readStatus)
  for (const path of [...cache.dirt.keys()]) if (!others.some(tree => tree.path === path)) cache.dirt.delete(path)
  const worktrees: TreeRead[] = seen.map(tree => {
    const isHere = samePath(tree.path, root)
    // #20: edits read at another HEAD are unknown until read again.
    const kept = cache.dirt.get(tree.path)
    const files = isHere ? status.files : kept?.sha === tree.sha ? kept?.files : undefined
    const writtenAt = isHere ? undefined : cache.dirt.get(tree.path)?.writtenAt
    return {
      path: tree.path,
      ...(tree.branch === undefined ? {} : { branch: tree.branch }),
      ...(tree.sha === undefined ? {} : { sha: tree.sha }),
      ...(files === undefined ? {} : { files }),
      ...(writtenAt === undefined ? {} : { writtenAt }),
      isHere,
      isTrunk: tree.branch === trunk.name,
    }
  })
  const unread = worktrees.filter(tree => tree.files === undefined).length
  if (unread > 0) unknowns.push(worktreesNotRead(unread))
  const detachedEdits = worktrees.filter(tree => tree.branch === undefined && !tree.isHere && (tree.files?.length ?? 0) > 0).length
  if (detachedEdits > 0) unknowns.push(readWords.detachedEdits(detachedEdits))
  const dirtyOn = new Map<string, number>()
  for (const tree of worktrees) if (tree.branch !== undefined && (tree.files?.length ?? 0) > 0) dirtyOn.set(tree.branch, tree.files?.length ?? 0)

  // The branches that are work: open ones (commits the trunk lacks), and any with uncommitted files on them.
  const isWork = (one: { row: RefRow; name: string }) => (abOf(one.row.ref)?.ahead ?? 1) > 0 || dirtyOn.has(one.name)
  // The trunk's own checkout with uncommitted files is work too (F3).
  // An unborn trunk has no commit to stand a train on.
  const trunkDirty = !unborn && worktrees.some(tree => tree.isTrunk && (tree.files?.length ?? 0) > 0)
  const ranked = candidates.filter(isWork).sort((a, b) => Number(b.name === status.branch) - Number(a.name === status.branch) || Number(dirtyOn.has(b.name)) - Number(dirtyOn.has(a.name)) || b.row.at - a.row.at)
  const measured = ranked.slice(0, MOST_BRANCHES)
  if (ranked.length > measured.length) unknowns.push(readWords.olderNotTested(ranked.length - measured.length, trunk.name))

  // The scratch object folder, asked only when some merge is still to be tested.
  const needsMerge = measured.some(one => (abOf(one.row.ref)?.ahead ?? 1) > 0 && !cache.merges.has(pairOf(one.row)))
  // #8: a test merge that reached a merge driver would run that program in the checkout: one in the repository's own config leaves merges untested; global and system ones are kept out by mergeTree's environment.
  const driven = setsMergeDriver(config)
  const ours = [root, common, ...seen.map(tree => tree.path)]
  const scratch = driven || io.scratch === undefined ? undefined : await io.scratch(ours)
  // #10: a temporary folder inside this checkout or one of its worktrees would take merge-tree's objects into the repository.
  const objects = scratch !== undefined && isInsideAny(scratch, ours) ? undefined : scratch
  if (objects === undefined && needsMerge) unknowns.push(driven ? readWords.mergeDriver : scratch !== undefined ? readWords.scratchInside : readWords.noScratch)

  // Files and the merge question against the trunk, per branch, kept by both commits.
  await inParallel(measured, WIDTH, async one => {
    if ((abOf(one.row.ref)?.ahead ?? 1) === 0) return
    const key = pairOf(one.row), base = abOf(one.row.ref)?.base ?? trunk.sha
    if (!cache.files.has(key)) {
      // git-6: a renamed file counts under its old name too, which another branch may have edited.
      const ran = await tryGit(io, ['diff', '--name-only', '--no-renames', '-z', `${base}...${one.row.sha}`], cwd, { LC_ALL: 'C' })
      if (ran?.exitCode === 0) cache.files.set(key, nameList(ran.stdout))
    }
    if (!cache.merges.has(key)) {
      const merged = await mergeTree(io, cwd, objects, common, base, one.row.sha, cache)
      if (merged === undefined) return
      cache.merges.set(key, merged.files)
      const into = await landedInto(quiet, cwd, cache, base, merged.tree, cache.files.get(key))
      if (into !== undefined) {
        cache.landed.set(one.row.sha, into)
        landed.set(one.row.sha, into)
      }
    }
  })
  const work = candidates.filter(isWork)
  const mergedCount = candidates.filter(one => !one.isRemoteOnly && (abOf(one.row.ref)?.ahead ?? 1) === 0).length

  // T180: nothing new = no commit ahead, or no file differs from where it left the trunk.
  const checkedOut = new Set(seen.flatMap(tree => tree.branch === undefined ? [] : [tree.branch]))
  const spent = branchRefs.filter(one => !one.isRemoteOnly && !checkedOut.has(one.name) &&
    ((abOf(one.row.ref)?.ahead ?? 1) === 0 || cache.files.get(pairOf(one.row))?.length === 0)).map(one => one.name).sort()

  // Ready tags on branch tips, from the refs already read.
  const readyTemplate = options.readyTag ?? 'dry-run-passed/{branch}'
  const readyPrefix = readyTemplate.endsWith('{branch}') ? readyTemplate.slice(0, -'{branch}'.length) : undefined
  const readyAt = new Map<string, string>()
  if (readyPrefix !== undefined) for (const row of refs) if (row.kind === 'tag' && row.name.startsWith(readyPrefix)) readyAt.set(row.name.slice(readyPrefix.length), row.sha)

  // Each lane's UAT branch and newest release tag.
  const lanes: LaneRead[] = []
  await inParallel(specs, WIDTH, async spec => {
    const lane: LaneRead = {}
    const prefix = spec.tagPrefix
    if (prefix !== undefined) {
      const tags = refs.filter(row => row.kind === 'tag' && isReleaseTag(row.name, prefix)).sort((a, b) => versionOrder(b.name, a.name))
      const newest = tags[0]
      if (newest !== undefined) lane.live = { tag: newest.name, version: newest.name.slice(prefix.length) || newest.name, sha: newest.sha, at: newest.at }
    }
    if (spec.uatBranch !== undefined) {
      const row = refs.find(one => one.ref === `refs/heads/${spec.uatBranch}`) ?? refs.find(one => one.kind === 'remote' && one.name.replace(/^[^/]+\//, '') === spec.uatBranch)
      if (row !== undefined) {
        const base = lane.live?.sha ?? trunk.sha
        const scope = spec.paths.length === 0 ? [] : ['--', ...spec.paths.map(glob => `:(top,glob)${glob}`)]
        const key = `${base}..${row.sha}:${spec.paths.join(',')}`
        let ahead = cache.counts.get(key)
        if (ahead === undefined) {
          const n = Number.parseInt(await said(io, ['rev-list', '--count', `${base}..${row.sha}`, ...scope], cwd), 10)
          if (Number.isFinite(n)) cache.counts.set(key, (ahead = Math.max(0, n)))
        }
        const passed = refs.find(one => one.kind === 'tag' && one.name === `uat-passed/${spec.id}`)
        lane.uat = {
          name: spec.uatBranch,
          ref: row.ref,
          sha: row.sha,
          at: row.at,
          ...(row.subject === undefined ? {} : { subject: row.subject }),
          aheadOfLive: ahead ?? 0,
          checks: passed !== undefined && passed.sha === row.sha ? 'passed' : 'unknown',
        }
      }
    }
    lanes[specs.indexOf(spec)] = lane
  })

  // Branches, each with its lane: by name first, else by the files it changed.
  const lanePaths = specs.map(spec => spec.paths)
  const branches: BranchRead[] = work.map(one => {
    const counted = abOf(one.row.ref)
    const ab = counted ?? { ahead: 0, behind: 0 }
    const key = pairOf(one.row)
    // Work already on the trunk touches nothing any more, so it clashes with nobody.
    const files = landed.has(one.row.sha) ? undefined : cache.files.get(key)
    const conflicts = landed.has(one.row.sha) ? undefined : cache.merges.get(key)
    const byName = laneByName(specs, one.name)
    const dirt = worktrees.find(tree => tree.branch === one.name)?.files ?? []
    const pick = byName >= 0 ? undefined : pickLane(files !== undefined && files.length > 0 ? files : dirt, lanePaths)
    const lane = byName >= 0 ? byName : pick?.kind === 'lane' ? pick.index : undefined
    return {
      name: one.name,
      ref: one.row.ref,
      sha: one.row.sha,
      at: one.row.at,
      ...(one.row.subject === undefined ? {} : { subject: one.row.subject }),
      ahead: ab.ahead,
      behind: ab.behind,
      ...(one.isRemoteOnly ? { isRemoteOnly: true } : {}),
      ...(files === undefined ? {} : { files }),
      merge: counted?.ahead === 0 ? 'clean' : conflicts === undefined ? 'unchecked' : conflicts.length === 0 ? 'clean' : 'conflict',
      ...(conflicts !== undefined && conflicts.length > 0 ? { conflicts: conflicts.slice(0, 3) } : {}),
      ...(lane === undefined ? {} : { lane, laneBy: byName >= 0 ? 'name' as const : 'files' as const }),
      ...(readyAt.get(one.name) === one.row.sha ? { isReady: true } : {}),
    }
  })
  if (trunkDirty) {
    const tree = worktrees.find(one => one.isTrunk && (one.files?.length ?? 0) > 0) as TreeRead
    const row = localTrunk ?? refs.find(one => one.ref === trunk.ref) as RefRow
    const pick = pickLane(tree.files ?? [], lanePaths)
    branches.push({
      name: trunk.name, ref: row.ref, sha: row.sha, at: row.at, ...(row.subject === undefined ? {} : { subject: row.subject }),
      ahead: 0, behind: localBehindRemote, merge: 'clean',
      ...(pick?.kind === 'lane' ? { lane: pick.index, laneBy: 'files' as const } : {}),
    })
  }

  // Which branch tips are already on their lane's UAT branch.
  await inParallel(branches, WIDTH, async branch => {
    const uat = branch.lane === undefined ? undefined : lanes[branch.lane]?.uat
    if (uat === undefined || branch.ahead === 0) return
    if (await ancestor(io, cwd, cache, branch.sha, uat.sha) === true) branch.isOnUat = true
  })
  const trunkRow = refs.find(row => row.ref === trunk.ref)!
  await forkDates(io, cwd, cache, branch => {
    const ab = abOf(branch.ref)
    return { row: localTrunk !== undefined && ab?.base === localTrunk.sha ? localTrunk : trunkRow, behind: ab?.behindBase ?? branch.behind }
  }, branches, refs)
  // Unlike the SHA-keyed answers, observed open tips belong to the published history.
  const openTips = new Map(cache.openTips)
  // An agent observed doing its own work still joins the release queue on merge.
  const queueCandidates = branchRefs.filter(({row, name}) => !emptyAgents.has(name) ||
    abOf(row.ref)?.ahead === 0 && openTips.get(name)?.sha === row.sha)
  for (const {row, name} of agents) if (emptyAgents.has(name) && (abOf(row.ref)?.ahead ?? 1) > 0) openTips.delete(name)
  const unreleased = await unreleasedTips(io, cwd, { ...cache, openTips }, trunks, landed, branches, queueCandidates, abOf, specs, lanes, deletedTipGit)

  // Stacks: a branch whose tip another open branch contains rides under it.
  const stacks = await stacksOf(io, cwd, branches.filter(one => one.ahead > 0), cache)
  const isFull = options.force === true || cache.shas === undefined
  const moved = (sha: string): boolean => cache.shas?.has(sha) !== true
  const clashes = await clashesOf(io, cwd, branches, worktrees, stacks, cache, objects, common, generated, isFull ? undefined : moved)
  if (objects !== undefined && needsMerge && cache.noMergeTree) unknowns.push(readWords.oldMergeTree)
  else if (errors.merge) unknowns.push(readWords.mergeFailed)
  if (errors.files) unknowns.push(readWords.partialClone)
  const why = errors.count ?? errors.first
  if (why !== undefined) {
    if (before?.read.ok || errors.count !== undefined) return { ok: false, why, fingerprint: `failed:${why}`, processes: count() }
    unknowns.push(readWords.git(why))
  }
  cache.openTips = openTips
  cache.shas = new Set(branches.map(one => one.sha))

  const read: GitRead = {
    ok: true,
    fingerprint: print.key,
    root,
    common,
    name,
    trunk: trunk.name,
    trunkRef: trunk.ref,
    trunkSha: trunk.sha,
    ...(localSpread !== undefined && localBehindRemote === 0 ? { localTrunkSha: localTrunk!.sha } : {}),
    here: { path: root, status },
    refs,
    specs,
    hasTrackFile,
    generated,
    ...(parsedTracks?.review === undefined ? {} : { review: parsedTracks.review }),
    branches,
    mergedCount,
    spent,
    branchCount: new Set([...candidates.map(one => one.name),
      ...unreleased.filter(one => one.wasOpen).map(one => one.name)]).size,
    unreleased,
    ...(landed.size === 0 ? {} : { landed }),
    worktrees,
    stacks,
    clashes,
    lanes,
    localBehindRemote,
    ...(localAheadOfRemote > 0 ? { localAheadOfRemote } : {}),
    hasRemote: config !== undefined && /^\s*\[remote "/m.test(config),
    ...(driven ? { isMergeDriven: true as const } : {}),
    ...(fetched === undefined ? {} : { fetchedAt: Math.min(now, fetched) }),
    unknowns,
    ...(why === undefined ? {} : { readProblem: readWords.git(why) }),
    processes: count(),
  }
  // Answers are kept by commit ids; a long-lived chat drops them all now and then rather than grow without end.
  for (const kept of [cache.files, cache.merges, cache.counts, cache.ancestors, cache.forkDates, cache.releaseRefs, cache.judged, cache.followed, cache.trees]) if (kept.size > 4000) kept.clear()
  cache.last = { fingerprint: print.key, at: now, read }
  return read
}

/**
 * Pairs where one open branch contains another. `merge-base --independent`
 * names, in one call, the tips no other tip contains; each of the rest is
 * asked which branches contain it. Two branches on one commit are the same.
 */
async function stacksOf(io: Io, cwd: string, open: readonly BranchRead[], cache: Cache): Promise<Stack[]> {
  const stacks: Stack[] = []
  const bySha = new Map<string, BranchRead[]>()
  for (const one of open) bySha.set(one.sha, [...(bySha.get(one.sha) ?? []), one])
  for (const same of bySha.values()) for (let i = 1; i < same.length; i += 1) stacks.push({ top: (same[i] as BranchRead).name, base: (same[0] as BranchRead).name, isSame: true })
  const shas = [...bySha.keys()].sort()
  if (shas.length < 2) return stacks
  const key = shas.join(',')
  let independent = cache.independent.get(key)
  if (independent === undefined) {
    const ran = await tryGit(io, ['merge-base', '--independent', ...shas], cwd)
    if (ran === undefined || ran.exitCode !== 0) return stacks
    independent = linesOf(ran.stdout)
    cache.independent.clear()
    cache.independent.set(key, independent)
  }
  const free = new Set(independent)
  const contained = shas.filter(sha => !free.has(sha))
  await inParallel(contained, WIDTH, async sha => {
    // Each pair's answer is kept by both commits, so a moved branch asks only its own pairs again.
    const asked = await inParallel(shas.filter(other => other !== sha), WIDTH, async other => {
      const pair = `${sha}<${other}`
      let isIn = cache.ancestors.get(pair)
      if (isIn === undefined) {
        isIn = await asks(io, ['merge-base', '--is-ancestor', sha, other], cwd)
        if (isIn !== undefined) cache.ancestors.set(pair, isIn)
      }
      return isIn === true ? other : undefined
    })
    const base = (bySha.get(sha) as BranchRead[])[0] as BranchRead
    for (const top of asked) if (top !== undefined) for (const branch of bySha.get(top) ?? []) stacks.push({ top: branch.name, base: base.name })
  })
  return stacks
}

/** Every folder above each file: `a/b/c.ts` gives `a` and `a/b`. */
function foldersOf(files: ReadonlySet<string>): Set<string> {
  const folders = new Set<string>()
  for (const file of files) for (let at = file.lastIndexOf('/'); at > 0; at = file.lastIndexOf('/', at - 1)) folders.add(file.slice(0, at))
  return folders
}

/** The files two sides both touch, and (#22) a file on one side that is a folder on the other: `docs` against `docs/readme.md`. */
export function meeting(a: ReadonlySet<string>, b: ReadonlySet<string>): string[] {
  const underA = foldersOf(a), underB = foldersOf(b)
  return [...new Set([...[...b].filter(file => a.has(file) || underA.has(file)), ...[...a].filter(file => underB.has(file))])].sort()
}

/**
 * Pairs of work heading for the same files: committed files since the trunk
 * and uncommitted files in their worktrees. Where both committed the files, the
 * pair goes through merge-tree; past this refresh's budget it is unchecked,
 * never a verdict. A stack is not a clash.
 */
async function clashesOf(io: Io, cwd: string, branches: readonly BranchRead[], worktrees: readonly TreeRead[], stacks: readonly Stack[], cache: Cache, objects: string | undefined, common: string, generated: readonly string[], moved?: (sha: string) => boolean): Promise<Clash[]> {
  // A pair that shares only built files is a rebuild after merge (backlog 14), whatever git says of it.
  const built = (files: readonly string[]): { isGenerated?: true } => (generated.length > 0 && files.length > 0 && files.every(file => isGenerated(file, generated)) ? { isGenerated: true } : {})
  // What a copied clash line names: both branches with their tips, and how many files in all.
  const facts = (a: BranchRead, b: BranchRead, files: readonly string[]): Pick<Clash, 'between' | 'fileCount'> => ({
    between: { a: { branch: a.name, tip: a.sha.slice(0, 7) }, b: { branch: b.name, tip: b.sha.slice(0, 7) } },
    fileCount: files.length,
  })
  const isStack = new Set(stacks.flatMap(one => [`${one.top}|${one.base}`, `${one.base}|${one.top}`]))
  const dirtyOf = new Map<string, Set<string>>()
  for (const tree of worktrees) if (tree.branch !== undefined && (tree.files?.length ?? 0) > 0) dirtyOf.set(tree.branch, new Set(tree.files))
  const members = branches.filter(one => (one.files?.length ?? 0) > 0 || dirtyOf.has(one.name))
  const clashes: Clash[] = []
  let merged = 0
  const pending: { a: BranchRead; b: BranchRead; shared: string[]; isUncommitted: boolean }[] = []
  for (let i = 0; i < members.length; i += 1) {
    const a = members[i] as BranchRead
    const inA = new Set(a.files ?? [])
    const dA = dirtyOf.get(a.name) ?? new Set<string>()
    for (let j = i + 1; j < members.length; j += 1) {
      const b = members[j] as BranchRead
      const inB = new Set(b.files ?? [])
      const dB = dirtyOf.get(b.name) ?? new Set<string>()
      const stacked = isStack.has(`${a.name}|${b.name}`)
      if (stacked) {
        const bothDirty = meeting(dA, dB)
        if (bothDirty.length > 0) clashes.push({ a: a.name, b: b.name, level: 'overlap', files: bothDirty.slice(0, 3), isUncommitted: true, ...built(bothDirty), ...facts(a, b, bothDirty) })
        continue
      }
      const allA = new Set([...inA, ...dA])
      const allB = new Set([...inB, ...dB])
      const shared = meeting(allA, allB)
      if (shared.length === 0) continue
      const bothCommitted = meeting(inA, inB)
      const isUncommitted = shared.length > bothCommitted.length
      if (bothCommitted.length === 0) {
        clashes.push({ a: a.name, b: b.name, level: 'overlap', files: shared.slice(0, 3), isUncommitted: true, ...built(shared), ...facts(a, b, shared) })
        continue
      }
      pending.push({ a, b, shared, isUncommitted })
    }
  }
  await inParallel(pending, WIDTH, async ({ a, b, shared, isUncommitted }) => {
    const [x, y] = a.sha < b.sha ? [a.sha, b.sha] : [b.sha, a.sha]
    const key = `${x}:${y}`
    let conflicts = cache.merges.get(key)
    // Without a scratch folder, or when git ran and gave no answer, the pair cannot be tested here; else it waits its turn.
    let cannot = objects === undefined || cache.noMergeTree === true
    if (conflicts === undefined && (moved === undefined ? merged < MOST_PAIR_MERGES : merged < MOST_PAIR_MERGES_QUICK && (moved(a.sha) || moved(b.sha)))) {
      merged += 1
      conflicts = (await mergeTree(io, cwd, objects, common, x, y, cache))?.files
      if (conflicts !== undefined) cache.merges.set(key, conflicts)
      else cannot = true
    }
    const files = [...new Set([...(conflicts ?? []), ...shared])]
    clashes.push({
      a: a.name,
      b: b.name,
      level: conflicts === undefined ? 'unchecked' : conflicts.length > 0 ? 'conflict' : 'overlap',
      files: files.slice(0, 3),
      isUncommitted,
      ...built(files),
      ...(conflicts === undefined ? { unchecked: cannot ? 'cannot' as const : 'queued' as const } : {}),
      ...facts(a, b, files),
    })
  })
  const rank = (clash: Clash): number => (clash.level === 'conflict' ? 0 : clash.level === 'overlap' ? 1 : 2)
  return clashes.sort((p, q) => rank(p) - rank(q) || p.a.localeCompare(q.a) || p.b.localeCompare(q.b))
}
