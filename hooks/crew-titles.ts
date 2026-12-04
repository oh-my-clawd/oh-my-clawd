import type { EngineInterface } from 'claude-code'
import type { GitRead } from '../src/git/read.ts'
import { samePath, type Heartbeat } from '../src/heartbeat.ts'
import { readableChatName, titleLookup, type AppSession, type ChatIdentity } from '../src/roster.ts'
import { scanTranscript } from './transcript.ts'

type TitleFile = { size: number; mtimeMs: number; title?: string }
export type TitleCache = Map<string, TitleFile>

/** CR5. When the app listing has no title, look for that CLI session's
 * transcript in its repository and parent folders. Keep only title metadata. */
export async function readCrewTitles($: EngineInterface,
  git: Pick<GitRead, 'root' | 'worktrees'>, sessions: readonly AppSession[], beats: readonly Heartbeat[],
  own: ChatIdentity | undefined, cache: TitleCache, transcriptOf: (session: string, cwd: string) => string | undefined): Promise<Map<string, string>> {
  const lookup = titleLookup(git, sessions, beats)
  const repoFolders = [git.root, ...git.worktrees.map(tree => tree.path)]
  const listed = sessions.filter(row => !row.isArchived && repoFolders.some(path => samePath(path, row.cwd)))
  const wanted = new Map<string, Map<string, string>>()
  for (const chat of [...beats, ...listed, ...(own ? [own] : [])]) {
    const id = chat.session
    if (!id) continue
    const { title, folders } = lookup(chat)
    if (title) continue
    for (const cwd of folders) {
      const path = transcriptOf(id, cwd)
      if (path === undefined) continue
      const slash = path.lastIndexOf('/')
      const folder = path.slice(0, slash)
      if (!wanted.has(folder)) wanted.set(folder, new Map())
      wanted.get(folder)!.set(path.slice(slash + 1), id)
    }
  }
  const titles = new Map<string, string>()
  const seen = new Set<string>()
  for (const [folder, ids] of wanted) {
    try {
      const files = (await $.fs.list(folder)).filter(file => file.kind === 'file' && !file.isLink &&
        ids.has(file.name))
      const changed = files.filter(file => {
        const path = `${folder}/${file.name}`
        seen.add(path)
        const prior = cache.get(path)
        return prior?.size !== file.size || prior.mtimeMs !== file.mtimeMs
      })
      if (changed.length) {
        const records = await scanTranscript($, { kind: 'titles', files: changed.map(file => file.name) }, folder)
        if (records && typeof records === 'object') {
          for (const file of changed) {
            if (!Object.hasOwn(records, file.name)) continue
            cache.set(`${folder}/${file.name}`, {
              size: file.size, mtimeMs: file.mtimeMs, title: readableChatName(records[file.name] ?? undefined),
            })
          }
        }
      }
      for (const file of files) {
        const title = cache.get(`${folder}/${file.name}`)?.title
        const id = ids.get(file.name)!
        if (title && !titles.has(id)) titles.set(id, title)
      }
    } catch { /* A moved or unreadable folder does not hide the other worktrees. */ }
  }
  for (const path of cache.keys()) if (!seen.has(path)) cache.delete(path)
  return titles
}
