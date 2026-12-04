import { readWords } from '../words.ts'

/** What one git call said. */
export type GitRun = { exitCode: number; stdout: string; stderr: string }

/**
 * The one way the Yard asks git anything: `argv` leaves out the leading `git`.
 * The mod passes one built on `$.process.run`; tests pass recorded output.
 * Rejecting stands for a host that runs no commands.
 */
export type Git = (argv: readonly string[], cwd: string, env?: Readonly<Record<string, string>>) => Promise<GitRun>

/** Keep status from refreshing the index and partial clones from fetching missing objects. */
export const readOnlyGitEnv = (env?: Readonly<Record<string, string>>): Record<string, string> =>
  ({ ...env, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' })

/** Reads a file, or undefined where it cannot be read. */
export type ReadFile = (path: string) => Promise<string | undefined>

/** A file's change time in epoch ms, or undefined. */
export type Stat = (path: string) => Promise<number | undefined>

/**
 * A git object folder outside the repository, for the objects merge-tree
 * writes: the Yard writes nothing into a repository it reads. Undefined where
 * the host cannot give one; merges are then left untested.
 */
/** `avoid`: the checkout, its git folder and its worktrees; a temporary folder inside one is refused before anything is made (#10). */
export type Scratch = (avoid?: readonly string[]) => Promise<string | undefined>

/** What the readers need from the host. */
export type Io = {
  git: Git; readFile: ReadFile; stat?: Stat; scratch?: Scratch
  /** The names in a folder, or undefined where it cannot be listed. */
  list?: (folder: string) => Promise<string[] | undefined>
}

/** A rejected subprocess keeps its reason just like a nonzero exit. */
export async function tryGit(io: Pick<Io, 'git'>, argv: readonly string[], cwd: string, env?: Readonly<Record<string, string>>): Promise<GitRun> {
  try {
    return await io.git(argv, cwd, env)
  } catch (failure) {
    return { exitCode: -1, stdout: '', stderr: failure instanceof Error ? failure.message : String(failure) }
  }
}

export function gitFailure(ran: GitRun): string {
  return (ran.stderr.trim().split(/\r?\n/)[0] || readWords.gitExit(ran.exitCode)).replace(/^fatal:\s*/i, '').slice(0, 120)
}

/** Git's output trimmed when it succeeded, else ''. */
export async function said(io: Io, argv: readonly string[], cwd: string): Promise<string> {
  const ran = await tryGit(io, argv, cwd)
  return ran !== undefined && ran.exitCode === 0 ? ran.stdout.trim() : ''
}

/** For the questions git answers by exit code: 0 yes, 1 no, anything else unknown. */
export async function asks(io: Io, argv: readonly string[], cwd: string): Promise<boolean | undefined> {
  const ran = await tryGit(io, argv, cwd)
  return ran === undefined ? undefined : ran.exitCode === 0 ? true : ran.exitCode === 1 ? false : undefined
}

/** True once `work` settles either way, false if `ms` passes first (T214). `after` is the host's timer; if it fails, only `work` decides. */
export function settlesWithin(work: Promise<unknown>, ms: number, after: (ms: number, run: () => void) => unknown): Promise<boolean> {
  return new Promise(resolve => {
    work.then(() => resolve(true), () => resolve(true))
    try { void Promise.resolve(after(ms, () => resolve(false))).catch(() => {}) } catch {}
  })
}

/** Runs `work` over `items` with at most `width` at once, keeping their order: independent calls run together (PLAN 4.3). */
export async function inParallel<T, R>(items: readonly T[], width: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length)
  let next = 0
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const at = next++
      out[at] = await work(items[at] as T)
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, lane))
  return out
}
