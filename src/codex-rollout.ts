import { open, readdir, stat, type FileHandle } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { readerMain } from './reader-main.ts'
import { codexTree, type ChangedRollout, type CodexIo, type CodexRepo, type Rollout } from './codex-runs.ts'
import { codexRuns as limits } from './words.ts'

const token = /\s*("(?:[^"\\]|\\.)*"|[^\s"{}\[\],:]+|[{}\[\],:])/gyu
function next(text: string, at: number) {
  token.lastIndex = at
  const match = token.exec(text)
  return match === null ? undefined : { raw: match[1]!, end: token.lastIndex }
}

function valueEnd(text: string, at: number): number | undefined {
  let part = next(text, at)
  if (part === undefined) return undefined
  const depth = (raw: string) => raw === '{' || raw === '[' ? 1 : raw === '}' || raw === ']' ? -1 : 0
  let open = depth(part.raw)
  while (open > 0) {
    part = next(text, part.end)
    if (part === undefined) return undefined
    open += depth(part.raw)
  }
  return part.end
}

function* fields(text: string, at = 0): Generator<[string, number]> {
  const start = next(text, at)
  if (start?.raw !== '{') return
  let key = next(text, start.end)
  while (key?.raw.startsWith('"')) {
    const colon = next(text, key.end)
    if (colon?.raw !== ':') return
    yield [key.raw, colon.end]
    const end = valueEnd(text, colon.end)
    const comma = end === undefined ? undefined : next(text, end)
    if (comma?.raw !== ',') return
    key = next(text, comma.end)
  }
}

function field(text: string, key: string, at = 0): number | undefined {
  for (const [name, value] of fields(text, at)) if (name === key) return value
  return undefined
}

// Decode only allowlisted values. In particular, neither metadata nor event payloads are deserialized.
function stringAt(text: string, at: number | undefined): string | undefined {
  const raw = at === undefined ? undefined : next(text, at)?.raw
  if (raw?.startsWith('"')) {
    try { return JSON.parse(raw) as string } catch {}
  }
  return undefined
}

function metadata(text: string): Rollout | undefined {
  if (stringAt(text, field(text, '"type"')) !== 'session_meta') return undefined
  const payload = field(text, '"payload"')
  if (payload === undefined) return undefined
  const id = stringAt(text, field(text, '"id"', payload))
  const timestamp = stringAt(text, field(text, '"timestamp"', payload))
  const cwd = stringAt(text, field(text, '"cwd"', payload))
  if (id && timestamp && cwd) return { id, timestamp, cwd }
  return undefined
}

async function range(file: FileHandle, at: number, size: number): Promise<Buffer> {
  const bytes = Buffer.alloc(size)
  let used = 0
  while (used < size) {
    const { bytesRead } = await file.read(bytes, used, size - used, at + used)
    if (bytesRead === 0) break
    used += bytesRead
  }
  return bytes.subarray(0, used)
}

async function firstLine(file: FileHandle, size: number) {
  const chunks: Buffer[] = []
  const end = Math.min(size, limits.headerBytes)
  for (let at = 0; at < end; at += limits.headerChunk) {
    const bytes = await range(file, at, Math.min(limits.headerChunk, end - at))
    const newline = bytes.indexOf(10)
    chunks.push(newline < 0 ? bytes : bytes.subarray(0, newline))
    if (newline >= 0) return { text: Buffer.concat(chunks).toString('utf8'), after: at + newline + 1 }
  }
  return undefined
}

async function lastEvent(file: FileHandle, size: number, after: number): Promise<Rollout['event']> {
  const start = Math.max(after, size - limits.tailBytes)
  const midLine = start > after && (await range(file, start - 1, 1))[0] !== 10
  const bytes = await range(file, start, size - start)
  // No record may start in the middle of a line cut by the tail window.
  const first = midLine ? bytes.indexOf(10) + 1 : 0
  if (midLine && first === 0) return undefined
  const lines = bytes.subarray(first).toString('utf8').split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]!
    if (stringAt(line, field(line, '"type"')) !== 'event_msg') continue
    const payload = field(line, '"payload"')
    if (payload === undefined) continue
    const event = stringAt(line, field(line, '"type"', payload))
    if (event !== 'task_started' && event !== 'task_complete' && event !== 'turn_aborted') continue
    if (i < lines.length - 1 || valueEnd(line, 0) === line.trimEnd().length) return event
  }
  return undefined
}

export async function readRollout(file: ChangedRollout, repo: CodexRepo, openFile = open): Promise<Rollout | false | null> {
  try {
    const handle = await openFile(file.path, 'r')
    try {
      const head = await firstLine(handle, file.size)
      if (head === undefined) return null
      const meta = metadata(head.text)
      if (meta === undefined || codexTree(repo, meta.cwd) === undefined) return false
      return { ...meta, event: await lastEvent(handle, file.size, head.after) }
    } finally { await handle.close() }
  } catch {
    return null
  }
}

export const codexFileIo: CodexIo = {
  list: async folder => {
    try {
      return (await readdir(folder, { withFileTypes: true })).filter(file => file.isFile()).map(file => file.name)
    } catch { return [] }
  },
  stat: async path => {
    try {
      const file = await stat(path)
      return file.isFile() ? { mtime: file.mtimeMs, size: file.size } : undefined
    } catch { return undefined }
  },
  read: (files, repo) => Promise.all(files.map(file => readRollout(file, repo))),
}

export const codexSessionsFolder = () => join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'sessions')

// The mod engine disallows node:fs. Its hook runs this entry point for changed files only.
export type CodexBatchRequest = { files: readonly ChangedRollout[]; repo: CodexRepo }
if (readerMain(import.meta)) {
  try {
    const { files, repo } = JSON.parse(process.env.OMC_CODEX_BATCH ?? '') as CodexBatchRequest
    process.stdout.write(JSON.stringify(await codexFileIo.read(files, repo)))
  } catch { process.exitCode = 1 }
}
