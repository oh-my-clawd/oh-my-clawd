import { createReadStream } from 'node:fs'
import { readerMain } from './reader-main.ts'
import { landedPrompt, transcriptTitle } from './heartbeat.ts'
import { oversizedRecord } from './transcript-landed.ts'
import { transcriptLimits as limits } from './words.ts'

/** Yield bounded records, projected metadata, true for a delivery match, or null at the nesting cap. */
async function* records(path: string, oversized: () => ReturnType<typeof oversizedRecord>,
  maxBytes?: number, unfinished?: () => void): AsyncGenerator<string | true | null> {
  const stream = createReadStream(path, {
    highWaterMark: limits.chunkBytes,
    ...(maxBytes === undefined ? {} : { end: maxBytes - 1 }),
  })
  const partial = Buffer.allocUnsafe(limits.recordBytes)
  let used = 0
  let large: ReturnType<typeof oversizedRecord> | undefined
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    for (let start = 0; start < chunk.length;) {
      const newline = chunk.indexOf(10, start)
      const end = newline < 0 ? chunk.length : newline
      if (used + end - start > partial.length) {
        if (used <= partial.length) {
          large = oversized()
          large.write(partial.subarray(0, used))
        }
        large?.write(chunk.subarray(start, end))
        used = partial.length + 1
      } else if (used === 0 && newline >= 0) yield chunk.toString('utf8', start, end)
      else {
        chunk.copy(partial, used, start, end)
        used += end - start
        if (newline >= 0) yield partial.toString('utf8', 0, used)
      }
      if (newline >= 0) {
        const projected = large?.result()
        if (projected !== undefined) yield projected
        large = undefined
        used = 0
      }
      start = end + 1
    }
  }
  if (large) {
    const projected = large.result()
    if (projected !== undefined) yield projected
    else unfinished?.()
  } else if (used > 0) {
    const tail = partial.toString('utf8', 0, used)
    if (unfinished) {
      try { JSON.parse(tail) } catch { unfinished(); return }
    }
    yield tail
  }
}

export type TranscriptRequest =
  | { kind: 'titles'; files: readonly string[]; maxBytes?: number }
  | { kind: 'typed'; path: string }
  | { kind: 'landed'; path: string; text: string; since: number }
export type TranscriptResult<Kind extends TranscriptRequest['kind'] = TranscriptRequest['kind']> = {
  titles: Record<string, string | null>
  typed: number | null | { incomplete: true; at: number | null }
  landed: boolean | null
}[Kind]

function typedTime(line: string): number {
  if (!line.includes('"human"') || !line.includes('"user"')) return -Infinity
  try {
    const row = JSON.parse(line)
    if (row?.type === 'user' && row.origin?.kind === 'human' && typeof row.timestamp === 'string') {
      const at = Date.parse(row.timestamp)
      if (Number.isFinite(at)) return at
    }
  } catch {}
  return -Infinity
}

export async function scanTranscript(request: TranscriptRequest): Promise<TranscriptResult> {
  const oversized = () => oversizedRecord(request)
  if (request.kind === 'titles') {
    const titles: Record<string, string | null> = Object.create(null)
    for (const file of request.files) {
      let custom: string | undefined, agent: string | undefined
      try {
        for await (const line of records(file, oversized, request.maxBytes)) {
          if (typeof line !== 'string') continue
          const title = transcriptTitle(line)
          if (title?.custom) custom = title.title
          else if (title) agent = title.title
        }
        titles[file] = custom ?? agent ?? null
      } catch { /* Retry an unavailable file on the next lookup. */ }
    }
    return titles
  }
  if (request.kind === 'landed') {
    const matches = landedPrompt(request.text, request.since)
    let inconclusive = false
    try {
      for await (const line of records(request.path, oversized, undefined, () => { inconclusive = true })) {
        if (line === null) inconclusive = true
        else if (line === true || matches(line)) return true
      }
    } catch (error) {
      // T494: only a file that is not there is a complete check; any other failure leaves delivery unknown.
      return (error as NodeJS.ErrnoException).code === 'ENOENT' ? false : null
    }
    return inconclusive ? null : false
  }
  let last = -Infinity
  let incomplete = false
  for await (const line of records(request.path, oversized)) {
    if (line === null) incomplete = true
    else if (typeof line === 'string') last = Math.max(last, typedTime(line))
  }
  const at = Number.isFinite(last) ? last : null
  return incomplete ? { incomplete: true, at } : at
}

// The engine disallows node:fs. The hook runs this reader out of process and receives only metadata.
if (readerMain(import.meta)) {
  try {
    const request = JSON.parse(process.env.OMC_TRANSCRIPT_SCAN ?? '') as TranscriptRequest
    process.stdout.write(JSON.stringify(await scanTranscript(request)))
  } catch { process.exitCode = 1 }
}
