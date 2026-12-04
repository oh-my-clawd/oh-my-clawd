// The no-ticket reminder (ticket T29): a chat that commits, merges or pushes on a branch no ticket has
// linked is told once, in one line. Plain TypeScript; the hook only reads git and keeps the sets.

/** `git commit`, `git merge` or `git push`, allowing git's own options before the verb (`git -C dir commit`). */
const GIT_WRITE = /\bgit(?:\s+-[Cc]\s+\S+|\s+--[\w-]+(?:=\S+)?)*\s+(?:commit|merge|push)\b/
const GIT_MOVES_HEAD = /\bgit(?:\s+-[Cc]\s+\S+|\s+--[\w-]+(?:=\S+)?)*\s+(?:commit|merge)\b/

/** Whether a Bash or PowerShell call runs a git commit, merge or push. */
export function isGitWrite(tool: string, input: { command?: unknown }): boolean {
  return (tool === 'Bash' || tool === 'PowerShell') && typeof input.command === 'string' && GIT_WRITE.test(input.command)
}

/** A commit or merge can move the local tip. */
export function movesHead(tool: string, input: { command?: unknown }): boolean {
  return (tool === 'Bash' || tool === 'PowerShell') && typeof input.command === 'string' && GIT_MOVES_HEAD.test(input.command)
}

export type Committed = {
  /** The branch checked out; undefined when detached. */
  branch: string | undefined
  trunk: string
  /** Every lane's UAT branch: releases happen there. */
  stations: readonly string[]
  /** Branches named by a ticket that is not dropped. */
  linked: ReadonlySet<string>
  /** Branches already reminded of in this chat session. */
  reminded: ReadonlySet<string>
}

/** The branch to remind about, or undefined: detached, the trunk, a UAT branch, a linked branch and a reminded one stay quiet. */
export function untrackedBranch(c: Committed): string | undefined {
  const { branch } = c
  if (branch === undefined || branch === '' || branch === c.trunk || c.stations.includes(branch) || c.linked.has(branch) || c.reminded.has(branch)) return undefined
  return branch
}
