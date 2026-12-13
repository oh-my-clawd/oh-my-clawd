import { repoKey, samePath } from './heartbeat.ts'

type StoreIO = {
  hasFolder: (dir: string) => Promise<boolean>
  read: (path: string) => Promise<string | undefined>
  /** Publish the complete marker only if absent. False means to read the winner. */
  publish: (dir: string, path: string, common: string) => Promise<boolean>
}

export const isStoreKey = (key: string): boolean => /^[0-9a-f]{8}(?:-[0-9a-f]{8}(?:-[1-9][0-9]*)?)?$/.test(key)

/** Unmarked stores predate ownership. The first common to claim one keeps it. */
export async function storeFolder(base: string, common: string, io: StoreIO): Promise<string> {
  const fresh = base + '/' + repoKey(common)
  const legacy = base + '/' + repoKey(common, 'win32')
  async function owns(dir: string): Promise<boolean> {
    const marker = dir + '/repo.common'
    let owner = await io.read(marker)
    if (owner === undefined) {
      if (await io.publish(dir, marker, common)) return true
      owner = await io.read(marker)
      if (owner === undefined) throw Error()
    }
    return samePath(owner, common)
  }

  // Prefer an existing current store. Otherwise let the legacy store's first opener claim it.
  const freshExists = fresh !== legacy && await io.hasFolder(fresh)
  if (freshExists && await owns(fresh)) return fresh
  if (fresh !== legacy && await io.hasFolder(legacy) && await owns(legacy)) return legacy
  if (!freshExists && await owns(fresh)) return fresh

  const alternate = fresh + '-' + repoKey(common, 'linux')
  let dir = alternate
  for (let n = 1; !await owns(dir); n++) dir = alternate + '-' + n
  return dir
}
