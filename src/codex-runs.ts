import type { Ticket } from '../types/tickets.ts'
import { codexRuns as limits, type CodexAction } from './words.ts'

export type CodexWorktree = { path: string; branch?: string }
export type CodexRepo = { root: string; worktrees: readonly CodexWorktree[] }
export type Rollout = { id: string; timestamp: string; cwd: string; event?: 'task_started' | 'task_complete' }
export type CodexRun = Rollout & { mtime: number; state: 'running' | 'ended'; doneAt?: number }
export type CodexPose = { action: CodexAction; since: number }

type CodexPlayback = { pose: CodexPose; nextAt: number }

export function codexPoseOf(run: CodexRun, now: number, previous?: CodexPose): CodexPlayback | undefined {
  const playback = (action: CodexAction, since: number, nextAt: number) => ({
    pose: previous?.action === action ? previous : { action, since }, nextAt,
  })
  if (run.event === 'task_complete') {
    const since = run.doneAt
    return since !== undefined && now < since + limits.doneMs ? playback('done', since, since + limits.doneMs) : undefined
  }
  const age = now - run.mtime
  if (run.state === 'ended' || age > limits.quietMs) return undefined
  const idleAt = run.mtime + limits.idleMs
  const sleepAt = Math.floor(run.mtime + limits.sleepingMs) + 1
  if (age > limits.sleepingMs) return playback('sleeping', sleepAt, Math.floor(run.mtime + limits.quietMs) + 1)
  if (now >= idleAt) return playback('idle', idleAt, sleepAt)
  return playback('typing', now, idleAt)
}
type FileStamp = { mtime: number; size: number }
export type ChangedRollout = FileStamp & { path: string }
export type CodexIo = {
  list: (folder: string) => Promise<readonly string[]>
  stat: (path: string) => Promise<FileStamp | undefined>
  read: (files: readonly ChangedRollout[], repo: CodexRepo) => Promise<readonly (Rollout | false | null)[]>
  now?: () => Promise<number>
}

type CachedRollout = { mtime: number; rollout?: Rollout; scope?: string; doneAt?: number }
export type CodexCache = Map<string, CachedRollout>

/** Codex can record a Windows verbatim path while git reports ordinary forward slashes. */
export function codexPath(path: string): string {
  const slash = path.replace(/\\/g, '/').replace(/^\/\/\?\/UNC\//i, '//').replace(/^\/\/\?\//, '').replace(/\/+$/, '')
  return /^(?:[a-z]:(?:\/|$)|\/\/)/i.test(slash) ? slash.toLowerCase() : slash
}

export function codexTree(repo: CodexRepo, cwd: string): CodexWorktree | undefined {
  const at = codexPath(cwd)
  return repo.worktrees.find(tree => codexPath(tree.path) === at) ??
    (codexPath(repo.root) === at ? { path: repo.root } : undefined)
}

/** Git lists the main checkout first, even when the mod is running in a linked worktree. */
export function codexTicket(repo: CodexRepo, cwd: string, tickets: readonly Ticket[]): Ticket | undefined {
  const tree = codexTree(repo, cwd)
  if (tree?.branch === undefined || codexPath(tree.path) === codexPath(repo.worktrees[0]?.path ?? repo.root)) return undefined
  const linked = tickets.filter(ticket => ticket.branch === tree.branch && ticket.state !== 'dropped')
  return linked.find(ticket => ticket.state === 'open' && ticket.stage !== 'live') ?? linked[0]
}

export function codexDays(sessions: string, now: number): string[] {
  const today = new Date(now), yesterday = new Date(now)
  yesterday.setDate(today.getDate() - 1)
  const pad = (n: number) => String(n).padStart(2, '0')
  const root = sessions.replace(/[\\/]+$/, '')
  return [today, yesterday].map(day => `${root}/${day.getFullYear()}/${pad(day.getMonth() + 1)}/${pad(day.getDate())}`)
}

/** Keep this cache per repository. Unchanged files cost a stat, including those outside it. */
export async function readCodexRuns(sessions: string, repo: CodexRepo, now: number, cache: CodexCache, io: CodexIo,
  checkedAt = now - limits.doneMs): Promise<CodexRun[]> {
  const scope = [repo.root, ...repo.worktrees.map(tree => tree.path)].map(codexPath).sort().join('\0')
  const days = await Promise.all(codexDays(sessions, now).map(async folder => {
    const files = await io.list(folder)
    return files.filter(name => /^rollout-[^/\\]+\.jsonl$/.test(name)).map(name => `${folder}/${name}`)
  }))
  const paths = days.flat()
  const stamps = await Promise.all(paths.map(path => io.stat(path)))
  const present = new Set<string>()
  const changed: ChangedRollout[] = []
  for (const [i, path] of paths.entries()) {
    const stamp = stamps[i]
    if (stamp === undefined) continue
    present.add(path)
    const was = cache.get(path)
    const inScope = was?.rollout === undefined ? was?.scope === scope : codexTree(repo, was.rollout.cwd) !== undefined
    if (!inScope) cache.delete(path)
    if (inScope && was?.mtime === stamp.mtime) continue
    changed.push({ path, ...stamp })
  }
  for (const path of cache.keys()) if (!present.has(path)) cache.delete(path)

  for (let i = 0; i < changed.length; i += limits.batchFiles) {
    const batch = changed.slice(i, i + limits.batchFiles)
    const read = await io.read(batch, repo)
    for (const [j, { path, mtime }] of batch.entries()) {
      const found = read[j]
      if (found == null) continue // A failed read can retry on the next refresh.
      if (!found) {
        cache.set(path, { mtime, scope })
        continue
      }
      const prior = cache.get(path)
      const same = prior?.rollout?.id === found.id ? prior : undefined
      // An append can push an event outside the tail. Keep the last one seen for this rollout.
      const event = found.event ?? same?.rollout?.event
      // Play for a full round from observation. Cold reads of old completed logs stay ended.
      let doneAt: number | undefined
      if (event === 'task_complete') {
        if (same?.rollout?.event === event) doneAt = same.doneAt
        else if (same !== undefined || mtime > checkedAt) doneAt = await io.now?.() ?? now
      }
      cache.set(path, { mtime, rollout: { ...found, event }, doneAt })
    }
  }
  return [...cache.values()].flatMap(({ mtime, rollout, doneAt }) => rollout === undefined ? [] : [{
    ...rollout, mtime, ...(doneAt === undefined ? {} : { doneAt }),
    // A long rollout can lose its start from the tail. Completion is the final record.
    state: rollout.event !== 'task_complete' && now - mtime <= limits.quietMs ? 'running' as const : 'ended' as const,
  }])
}
