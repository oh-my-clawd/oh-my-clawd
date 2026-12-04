import type { EngineInterface } from 'claude-code'
import type { CodexBatchRequest } from '../src/codex-rollout.ts'
import { readCodexRuns, type CodexCache, type CodexIo, type CodexRepo } from '../src/codex-runs.ts'
import { codexRuns as limits } from '../src/words.ts'
import { pictureNow } from './clock.ts'

function ioFor($: EngineInterface): CodexIo {
  return {
    now: () => pictureNow($),
    list: async folder => {
      try { return (await $.fs.list(folder)).filter(entry => entry.kind === 'file').map(entry => entry.name) } catch { return [] }
    },
    stat: async path => {
      try {
        const { mtimeMs, size } = await $.fs.stat(path)
        if (typeof mtimeMs === 'number' && typeof size === 'number') return { mtime: mtimeMs, size }
      } catch {}
      return undefined
    },
    read: async (files, repo) => {
      try {
        const request: CodexBatchRequest = { files, repo: { root: repo.root, worktrees: repo.worktrees.map(({ path }) => ({ path })) } }
        const result = await $.process.run(['node', `${$.plugin.root}/src/codex-rollout.ts`], {
          env: { OMC_CODEX_BATCH: JSON.stringify(request) }, timeoutMs: limits.readTimeoutMs,
        })
        if (result.exitCode === 0) {
          const rows = JSON.parse(result.stdout)
          if (Array.isArray(rows)) return rows
        }
      } catch {}
      return []
    },
  }
}

export async function readCodex($: EngineInterface, repo: CodexRepo, now: number, cache: CodexCache, checkedAt?: number) {
  try {
    const configured = await $.env.get('CODEX_HOME')
    const home = configured || await $.env.get('USERPROFILE') || await $.env.get('HOME')
    if (!home) return []
    const root = home.replace(/\\/g, '/').replace(/\/+$/, '')
    return await readCodexRuns(`${root}${configured ? '' : '/.codex'}/sessions`, repo, now, cache, ioFor($), checkedAt)
  } catch { return [] }
}
