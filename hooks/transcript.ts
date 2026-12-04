import type { EngineInterface } from 'claude-code'
import type { TranscriptRequest, TranscriptResult } from '../src/transcript-scan.ts'
import { transcriptLimits } from '../src/words.ts'

/** Undefined means no scan result arrived. For delivery, false permits a resend and null holds it. */
export async function scanTranscript<Request extends TranscriptRequest>($: EngineInterface, request: Request,
  cwd?: string): Promise<TranscriptResult<Request['kind']> | undefined> {
  try {
    const result = await $.process.run(['node', `${$.plugin.root}/src/transcript-scan.ts`], {
      cwd, env: { OMC_TRANSCRIPT_SCAN: JSON.stringify(request) }, timeoutMs: transcriptLimits.timeoutMs,
    })
    if (result.exitCode === 0) return JSON.parse(result.stdout) as TranscriptResult<Request['kind']>
  } catch {}
  return undefined
}
