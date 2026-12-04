import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** Node 24.0 and 24.1 predate import.meta.main. The launcher path may include a symlink. */
export function readerMain(meta: ImportMeta): boolean {
  if (meta.main !== undefined) return meta.main
  try { return !!process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(meta.url) }
  catch { return false }
}
