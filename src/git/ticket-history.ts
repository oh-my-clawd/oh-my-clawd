import { branchesInMerge, isReleaseTag, millisecondsPerSecond, ticketHistoryGrep, ticketHistoryLimits, ticketIdsInBranch, ticketIdsInRelease, ticketIdsInSubject, ticketReleaseSubject, ticketRevertSubject, ticketRevertTarget } from '../words.ts'
import type { RefRow } from './parse.ts'
import type { Cache, GitRead } from './read.ts'
import { tryGit, type Git } from './run.ts'

export type TaggedTips = ReadonlyMap<string, ReadonlyMap<string, number | undefined>>
export type TicketCommit = { sha: string; at: number; onTrunk: boolean; onBranch: boolean; releaseOnly: boolean }
export type TicketHistory = {
  commits: ReadonlyMap<string, readonly TicketCommit[]>
  tagged: TaggedTips
  covered: ReadonlySet<string>
  reverted?: ReadonlySet<string>
  /** Every commit the walk found on the trunk, local or remote. */
  trunk?: Pick<ReadonlySet<string>, 'has'>
  /** The trunk's merge commits by the branch their subject names, newest first. */
  merges?: ReadonlyMap<string, readonly { sha: string; at: number }[]>
}

type Commit = { sha: string; at: number; subject: string; body: string }
type Walk = { parents: Map<string, string[]>; commits: Commit[] }
type OpenTips = ReadonlyMap<string, string>
type PendingWalk = { key: string; pending: Promise<Walk | undefined> }
type Result = { since?: number; pending: Promise<TicketHistory | undefined>; history?: TicketHistory; complete?: boolean }
export type TicketHistoryCache = {
  common: string
  trunk?: PendingWalk
  side?: PendingWalk
  lastSide?: { walk: Walk; open: OpenTips }
  history?: TicketHistory
  results: WeakMap<GitRead, Result>
  latest?: Result
}

const datedTagAt = (ref: RefRow): number | undefined => ref.at > 0 ? ref.at : undefined

/** The earliest dated release among the tags Git says contain this commit. */
export function firstReleaseAt(refs: readonly RefRow[], containing: ReadonlySet<string>): number | undefined {
  let first: number | undefined
  for (const ref of refs) {
    const at = datedTagAt(ref)
    if (ref.kind === 'tag' && containing.has(ref.name) && at !== undefined && (first === undefined || at < first)) first = at
  }
  return first
}

async function walk(git: Git, cwd: string, since: number | undefined, heads: readonly string[], exclude: readonly string[] = []): Promise<Walk | undefined> {
  const parents = new Map<string, string[]>()
  const commits: Commit[] = []
  if (heads.length === 0) return { parents, commits }
  const range = ['--topo-order', '--max-count=' + ticketHistoryLimits.commitsPerWalk,
    ...(since === undefined ? [] : ['--since=' + new Date(since).toISOString()]),
    ...heads, ...exclude.map(sha => '^' + sha), '--']
  // The filtered log supplies ticket subjects. The lightweight graph keeps the
  // intervening commits needed to prove reachability from a branch or tag.
  const [graph, log] = await Promise.all([
    tryGit({ git }, ['rev-list', '--parents', ...range], cwd),
    tryGit({ git }, ['log', '--no-notes', '--extended-regexp', '--regexp-ignore-case', '--grep=' + ticketHistoryGrep,
      '-z', '--format=%H%x00%ct%x00%s%x00%b', ...range], cwd),
  ])
  if (graph.exitCode !== 0 || log.exitCode !== 0) return undefined
  for (const line of graph.stdout.trim().split(/\r?\n/)) {
    const [sha, ...rest] = line.split(' ')
    if (sha) parents.set(sha, rest)
  }
  const fields = log.stdout.split('\0')
  if (fields.pop() !== '' || fields.length % 4 !== 0) return undefined
  for (let i = 0; i < fields.length; i += 4) {
    const [sha, seconds, subject, body] = fields.slice(i, i + 4) as [string, string, string, string]
    const at = Number(seconds) * millisecondsPerSecond
    if (parents.has(sha) && Number.isFinite(at)) commits.push({ sha, at, subject, body })
  }
  return { parents, commits }
}

function keepWalk(cache: TicketHistoryCache, name: 'trunk' | 'side', key: string, read: () => Promise<Walk | undefined>): Promise<Walk | undefined> {
  const kept = cache[name]
  if (kept?.key === key) return kept.pending
  const pending = read().then(walk => {
    if (walk === undefined && cache[name] === entry) delete cache[name]
    return walk
  })
  const entry = { key, pending }
  cache[name] = entry
  return pending
}

function ancestors(roots: readonly string[], parents: Walk['parents'], visit: (sha: string) => boolean): void {
  const next = [...roots]
  while (next.length > 0) {
    const sha = next.pop()!
    const from = parents.get(sha)
    if (from !== undefined && visit(sha)) next.push(...from)
  }
}

function revertedOnTrunk(trunk: Walk): Set<string> {
  const reverted = new Set<string>()
  const bySha = new Map(trunk.commits.map(commit => [commit.sha, commit]))
  // Newest descendants first, so a revert that is itself reverted has no effect.
  for (const { sha, subject, body } of trunk.commits) {
    const [, verb, quoted] = ticketRevertSubject.exec(subject) ?? []
    if (quoted === undefined || reverted.has(sha)) continue
    const target = ticketRevertTarget.exec(body)?.[1]
    if (target !== undefined) {
      reverted.add(target)
      continue
    }
    // With just a quoted subject, take the nearest exact match in its ancestry. A re-apply undoes that subject's revert.
    const original = verb === 'Reapply' ? `Revert "${quoted}"` : quoted
    const next = [...(trunk.parents.get(sha) ?? [])]
    const seen = new Set<string>()
    for (let i = 0; i < next.length; i++) {
      const parent = next[i]!
      if (seen.has(parent)) continue
      seen.add(parent)
      if (bySha.get(parent)?.subject === original) {
        reverted.add(parent)
        break
      }
      next.push(...(trunk.parents.get(parent) ?? []))
    }
  }
  return reverted
}

function historyOf(trunk: Walk, side: Walk | undefined, open: OpenTips, releases: { ref: RefRow; lanes: string[] }[]): TicketHistory {
  const sideParents = side?.parents ?? new Map<string, string[]>()
  const parents = new Map([...sideParents, ...trunk.parents])
  const all = new Map([...(side?.commits ?? []), ...trunk.commits].map(commit => [commit.sha, commit]))
  const branchCommits = new Map<string, Set<string>>()
  for (const [branch, tip] of open) for (const id of ticketIdsInBranch(branch)) {
    const shas = branchCommits.get(id) ?? new Set<string>()
    branchCommits.set(id, shas)
    ancestors([tip], sideParents, sha => {
      if (shas.has(sha)) return false
      shas.add(sha)
      return true
    })
  }
  const tagged = new Map<string, Map<string, number | undefined>>()
  // The earliest dated release wins. Each commit is visited once per lane.
  releases.sort((a, b) => (datedTagAt(a.ref) ?? Infinity) - (datedTagAt(b.ref) ?? Infinity))
  for (const { ref, lanes } of releases) for (const lane of lanes) {
    ancestors([ref.sha], parents, sha => {
      let tags = tagged.get(sha)
      if (tags?.has(lane)) return false
      if (tags === undefined) tagged.set(sha, (tags = new Map()))
      tags.set(lane, datedTagAt(ref))
      return true
    })
  }
  const reverted = revertedOnTrunk(trunk)
  const commits = new Map<string, TicketCommit[]>()
  for (const { sha, at, subject } of all.values()) {
    if (reverted.has(sha)) continue
    const onTrunk = trunk.parents.has(sha)
    const releaseOnly = ticketReleaseSubject.test(subject)
    for (const id of releaseOnly ? ticketIdsInRelease(subject) : ticketIdsInSubject(subject)) {
      const fact = { sha, at, onTrunk, onBranch: branchCommits.get(id)?.has(sha) ?? false, releaseOnly }
      const rows = commits.get(id)
      if (rows === undefined) commits.set(id, [fact])
      else rows.push(fact)
    }
  }
  const merges = new Map<string, { sha: string; at: number }[]>()
  for (const { sha, at, subject } of trunk.commits) if (!reverted.has(sha)) for (const branch of branchesInMerge(subject)) {
    const rows = merges.get(branch)
    if (rows === undefined) merges.set(branch, [{ sha, at }])
    else rows.push({ sha, at })
  }
  return { commits, tagged, covered: new Set(parents.keys()), reverted, trunk: trunk.parents, merges }
}

export function cachedTicketHistory(cache: Cache | undefined, read: GitRead): TicketHistory | undefined {
  const kept = cache?.ticketHistory
  return kept !== undefined && kept.common === read.common ? kept.results.get(read)?.history ?? kept.history : undefined
}

export async function readTicketCommits(git: Git, cwd: string, cache: Cache, read: GitRead, since?: number): Promise<TicketHistory | undefined> {
  let kept = cache.ticketHistory
  if (kept === undefined || kept.common !== read.common) cache.ticketHistory = kept = { common: read.common, results: new WeakMap() }
  const prior = kept.results.get(read)
  if (prior !== undefined && prior.since === since && prior.complete !== false) return prior.pending
  const historyCache = kept
  const pending = readHistory(git, cwd, kept, read, since).then(({ history, side, complete }) => {
    if (historyCache.latest === result) {
      if (history !== undefined) historyCache.history = history
      if (side !== undefined) historyCache.lastSide = side
    }
    result.history = history ?? result.history ?? historyCache.history
    result.complete = complete
    return result.history
  })
  const result: Result = { since, pending, history: prior?.history }
  kept.results.set(read, result)
  kept.latest = result
  return pending
}

async function readHistory(git: Git, cwd: string, kept: TicketHistoryCache, read: GitRead, since?: number) {
  // A local release counts before it is pushed, even if the upstream trunk is ahead.
  const heads = [...new Set([read.refs.find(ref => ref.ref === 'refs/heads/' + read.trunk)?.sha, read.trunkSha].filter((sha): sha is string => Boolean(sha)))].sort()
  const key = JSON.stringify([since, heads])
  const trunk = await keepWalk(kept, 'trunk', key, () => walk(git, cwd, since, heads))
  if (trunk === undefined) return { complete: false }
  const signed = read.specs.filter(spec => spec.tagPrefix !== undefined)
  const lanesWithTags = signed.length ? signed : read.specs
  const releases = read.refs.filter(ref => ref.kind === 'tag').flatMap(ref => {
    const lanes = lanesWithTags.filter(spec => isReleaseTag(ref.name, spec.tagPrefix)).map(spec => spec.id)
    return lanes.length === 0 ? [] : [{ ref, lanes }]
  })
  const open = new Map(read.branches.filter(branch => branch.ahead > 0).map(branch => [branch.name, branch.sha]))
  const sideHeads = [...new Set([...open.values(), ...releases.map(({ ref }) => ref.sha)].filter(sha => !trunk.parents.has(sha)))].sort()
  const side = await keepWalk(kept, 'side', JSON.stringify([key, sideHeads]), async () => {
    const combined: Walk = { parents: new Map(), commits: [] }
    for (let i = 0; i < sideHeads.length; i += ticketHistoryLimits.sideRootsPerBatch) {
      const batch = await walk(git, cwd, since, sideHeads.slice(i, i + ticketHistoryLimits.sideRootsPerBatch), heads)
      if (batch === undefined) return undefined
      for (const [sha, parents] of batch.parents) combined.parents.set(sha, parents)
      for (const commit of batch.commits) combined.commits.push(commit)
    }
    return combined
  })
  const previous = kept.lastSide
  if (side === undefined && previous !== undefined) {
    const known = new Map([...open].map(([branch, sha]) => [branch,
      trunk.parents.has(sha) || previous.walk.parents.has(sha) ? sha : previous.open.get(branch) ?? sha]))
    return { history: historyOf(trunk, previous.walk, known, releases), complete: false }
  }
  return { history: historyOf(trunk, side, open, releases), side: side && { walk: side, open }, complete: side !== undefined }
}
