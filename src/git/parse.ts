// Pure readers of git's own output. Ported from Signalbox 2 (hooks/git.ts,
// hooks/clashes.ts). Nothing here runs a process.

import { agentWorktreePrefix } from '../words.ts'

export const isAgentBranch = (name: string): boolean => name.startsWith(agentWorktreePrefix)

/** Worktree-agent refs without a commit of their own are not Yard work. */
export const isEmptyAgentBranch = (name: string, ahead?: number): boolean => isAgentBranch(name) && ahead === 0

/** The one for-each-ref format the fingerprint asks for: every ref, its commit, when, and what it says. */
export const REF_FORMAT = '%(refname)%09%(objectname)%09%(*objectname)%09%(committerdate:unix)%09%(creatordate:unix)%09%(symref)%09%(contents:subject)'

export type RefRow = {
  /** The full name, `refs/heads/main`. */
  ref: string
  /** The short name: `main`, `origin/main`, `v0.1.0`. */
  name: string
  kind: 'head' | 'remote' | 'tag'
  /** The commit: an annotated tag's peeled commit, not the tag object. */
  sha: string
  /** Epoch ms: a branch's newest commit, a tag's own date. */
  at: number
  subject?: string
  /** For `refs/remotes/origin/HEAD`: the ref it points to. */
  symref?: string
}

const seconds = (text: string | undefined): number => {
  const n = Number.parseInt(text ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n * 1000 : 0
}

/** The engine's platform names (`$.session.info().platform`) as Node's. */
const nodePlatforms: Record<string, string> = { windows: 'win32', macos: 'darwin', linux: 'linux', wsl: 'linux' }
let toldPlatform: string | undefined
/** The engine's wiring tells the platform once: engine-loaded code has no `process` (a bare read throws there). */
export const tellPlatform = (engine: string | undefined): void => { toldPlatform = engine === undefined ? undefined : nodePlatforms[engine] }

/**
 * Folder names ignore case on Windows and macOS only; elsewhere two paths that differ by case are two folders.
 * The platform is the one told, else Node's (tests, tools); unknown folds, as before.
 */
export const foldPath = (path: string, platform = toldPlatform ?? (globalThis as { process?: { platform?: string } }).process?.platform): string =>
  platform === undefined || platform === 'win32' || platform === 'darwin' ? path.toLowerCase() : path

/** `for-each-ref --format=REF_FORMAT` read into rows; lines that do not parse are left out. */
export function parseRefs(text: string): RefRow[] {
  const rows: RefRow[] = []
  for (const line of text.split('\n')) {
    const [ref, object, peeled, committed, created, symref, ...rest] = line.replace(/\r$/, '').split('\t')
    if (ref === undefined || object === undefined || object === '') continue
    const kind = ref.startsWith('refs/heads/') ? 'head' : ref.startsWith('refs/remotes/') ? 'remote' : ref.startsWith('refs/tags/') ? 'tag' : undefined
    if (kind === undefined) continue
    const name = ref.slice(kind === 'head' ? 11 : kind === 'remote' ? 13 : 10)
    const subject = rest.join('\t').trim().slice(0, 120)
    rows.push({
      ref,
      name,
      kind,
      sha: peeled !== undefined && peeled !== '' ? peeled : object,
      at: kind === 'tag' ? seconds(created) || seconds(committed) : seconds(committed) || seconds(created),
      ...(subject === '' ? {} : { subject }),
      ...(symref === undefined || symref === '' ? {} : { symref }),
    })
  }
  return rows
}

export type Status = {
  /** The branch checked out, or the short commit when detached. */
  branch: string
  isDetached: boolean
  oid?: string
  upstream?: string
  /** Commits ahead of and behind the upstream, where there is one. */
  ab?: { ahead: number; behind: number }
  /** Uncommitted paths: changed, renamed, conflicted or untracked. */
  files: string[]
}

/** Paths follow eight fields for a change, nine for a rename or copy, ten for a conflict and one for an untracked file. */
const pathAfter: Record<string, number> = { '1': 8, '2': 9, u: 10, '?': 1 }

/** Uncommitted files kept per worktree at most, so a folder of build output cannot swamp the model. */
export const MOST_DIRTY = 500

/** `status --porcelain=v2 --branch -z` read: NUL-ended records, names unquoted; a rename or copy's source is the next record. */
export function parseStatus(text: string): Status {
  let branch = ''
  let oid: string | undefined
  let upstream: string | undefined
  let ab: Status['ab']
  const files: string[] = []
  // Test-only fallback: real -z output always holds a NUL (the branch.oid header); NUL-free text is a mock in the old newline form.
  const nul = text.includes('\0')
  const records = nul ? text.split('\0') : text.split('\n').map(line => line.replace(/\r$/, ''))
  for (let index = 0; index < records.length; index += 1) {
    const line = records[index]!
    if (line.startsWith('# branch.head ')) branch = line.slice(14).trim()
    else if (line.startsWith('# branch.oid ')) oid = line.slice(13).trim()
    else if (line.startsWith('# branch.upstream ')) upstream = line.slice(18).trim()
    else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+)\s+-(\d+)/.exec(line)
      if (m) ab = { ahead: Number(m[1]), behind: Number(m[2]) }
    } else if (/^[12u?] /.test(line)) {
      const skip = pathAfter[line[0]!]!
      const fields = line.split(' ')
      const paths = [fields.slice(skip).join(' ')]
      // The source is always taken off the records; only a rename's (R, not C) counts as changed.
      const source = nul && line.startsWith('2 ') ? records[index += 1] : undefined
      if (source !== undefined && fields[skip - 1]?.startsWith('R')) paths.push(source)
      for (const path of paths) {
        const name = path.replace(/\/$/, '')
        if (name !== '' && files.length < MOST_DIRTY) files.push(name)
      }
    }
  }
  const isDetached = branch === '' || branch === '(detached)'
  return {
    branch: isDetached ? (oid === undefined || oid === '(initial)' ? 'detached' : oid.slice(0, 7)) : branch,
    isDetached,
    ...(oid === undefined || oid === '(initial)' ? {} : { oid }),
    ...(upstream === undefined ? {} : { upstream }),
    ...(ab === undefined ? {} : { ab }),
    files,
  }
}

/** `status --porcelain -z` read into paths, including the old name after a rename. */
export function parseDirty(text: string): string[] {
  const entries = text.split('\0')
  const found: string[] = []
  for (let index = 0; index < entries.length && found.length < MOST_DIRTY; index += 1) {
    const entry = entries[index] ?? ''
    if (entry.length < 4) continue
    const code = entry.slice(0, 2)
    found.push(entry.slice(3))
    const renamed = code.includes('R')
    if (renamed || code.includes('C')) {
      index += 1
      const old = entries[index]
      if (renamed && old && found.length < MOST_DIRTY) found.push(old)
    }
  }
  return found
}

/** A worktree as `worktree list --porcelain` gives it; detached ones have no branch. Bare and prunable entries are left out. */
export type TreeSeen = { path: string; branch?: string; sha?: string }

export function parseWorktrees(text: string): TreeSeen[] {
  const found: TreeSeen[] = []
  let current: TreeSeen | undefined
  let skip = false
  const close = (): void => {
    if (current !== undefined && !skip) found.push(current)
    current = undefined
    skip = false
  }
  for (const line of text.split('\n').map(one => one.trim())) {
    if (line.startsWith('worktree ')) {
      close()
      current = { path: line.slice(9).replace(/\\/g, '/') }
    } else if (line.startsWith('HEAD ') && current !== undefined) current.sha = line.slice(5)
    else if (line.startsWith('branch refs/heads/') && current !== undefined) current.branch = line.slice(18)
    else if (line === 'bare' || line === 'prunable' || line.startsWith('prunable ')) skip = true
    else if (line === '') close()
  }
  close()
  return found
}

/** `for-each-ref --format=%(refname)%09%(ahead-behind:<trunk>)` read: each ref's commits ahead of the trunk and behind it. */
export function parseAheadBehind(text: string): Map<string, { ahead: number; behind: number }> {
  const out = new Map<string, { ahead: number; behind: number }>()
  for (const line of text.split('\n')) {
    const [ref, counts] = line.trim().split('\t')
    const m = /^(\d+)\s+(\d+)$/.exec(counts?.trim() ?? '')
    if (ref !== undefined && ref !== '' && m) out.set(ref, { ahead: Number(m[1]), behind: Number(m[2]) })
  }
  return out
}

/** `rev-list --left-right --count A...B`: commits only in A, then only in B. */
export function parseLeftRight(text: string): { left: number; right: number } | undefined {
  const m = /^(\d+)\s+(\d+)$/.exec(text.trim())
  return m ? { left: Number(m[1]), right: Number(m[2]) } : undefined
}

/**
 * `merge-tree --write-tree --name-only -z --no-messages A B`: exit 0 merges clean,
 * exit 1 conflicts, with the conflicted files after the tree's record up to an
 * empty one. Anything else is no verdict.
 */
export function parseMergeTree(exitCode: number, stdout: string): string[] | undefined {
  if (exitCode === 0) return []
  if (exitCode !== 1) return undefined
  // With -z the names are NUL-separated and unquoted; the newline form is kept for recorded fixtures and older callers.
  const lines = stdout.includes('\0') ? stdout.split('\0') : stdout.split('\n').map(one => one.trim())
  const end = lines.indexOf('', 1)
  return [...new Set(lines.slice(1, end < 0 ? undefined : end).filter(one => one !== ''))]
}

/** A ref's log file (`logs/refs/heads/x`): each commit it was moved to, oldest first, when (epoch ms), and by what. */
export const parseReflog = (text: string): { to: string; at: number; by: string }[] => text.split('\n').flatMap(line => {
  const [, to, at, by = ''] = /^[0-9a-f]+ ([0-9a-f]+) .*> (\d+) [+-]\d+(?:\t(.*))?$/.exec(line.replace(/\r$/, '')) ?? []
  return to === undefined ? [] : [{ to, at: Number(at) * 1000, by }]
})

/** Lines of output, trimmed, empties dropped. */
export const linesOf = (text: string): string[] => text.split('\n').map(one => one.trim()).filter(one => one !== '')

/** A short, stable hash of text (FNV-1a), for the fingerprint. */
export function hashOf(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, '0')
}

/**
 * The remote's address, from the text of a git config file: the `origin`
 * remote's url, else none.
 */
export function originUrl(config: string): string | undefined {
  const origin = /\[remote "origin"\]([^[]*)/.exec(config)?.[1] ?? ''
  const url = /^\s*url\s*=\s*(.+?)\s*$/m.exec(origin)?.[1]
  return url === undefined || url === '' ? undefined : url
}

/** The repository's name: the remote's last path part, else its top folder's name. */
export function repoName(url: string | undefined, root: string): string {
  const fromUrl = url?.replace(/\/+$/, '').split(/[/:]/).pop()?.replace(/\.git$/, '') ?? ''
  const fromRoot = root.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? ''
  return (fromUrl || fromRoot).slice(0, 40) || 'repository'
}

/**
 * #8: the repository's own config names a merge driver, or includes another file that might. Global and system drivers are
 * kept out of the test merge by its environment. shortcut: config.worktree is not read; read it if a worktree-scoped driver turns up.
 */
export function setsMergeDriver(config: string | undefined): boolean {
  if (config === undefined) return false
  if (/^\s*\[\s*include(?:if)?\b/im.test(config)) return true
  for (const found of config.matchAll(/\[\s*merge\s+"[^"]*"\s*\]([^[]*)/gi)) if (/^\s*driver\s*=/im.test(found[1] ?? '')) return true
  return false
}
