export const isDesktopId = (value: unknown): value is string =>
  typeof value === 'string' && /^local_[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value)

export const sessionIdOf = (value: unknown, aliases: ReadonlyMap<string, string>): string | undefined =>
  isDesktopId(value) ? value : typeof value === 'string' ? aliases.get(value) : undefined

/** Read legacy ledger rows without changing their files or their event keys. */
export function resolveStoredSessions<T extends object>(row: T, aliases: ReadonlyMap<string, string>): T {
  const next: Record<string, unknown> = { ...row }
  const resolve = (id: unknown) => sessionIdOf(id, aliases)
  for (const key of ['session', 'pressSession', 'to']) {
    if (typeof next[key] !== 'string') continue
    const id = resolve(next[key])
    // An explicit but unresolved destination must not fall back to the asker.
    if (id !== undefined || key !== 'session' || 'kind' in row) next[key] = id ?? ''
    else delete next[key]
  }
  for (const key of ['by', 'from', 'target', 'to']) {
    const party = next[key]
    if (party === null || typeof party !== 'object' || !('session' in party)) continue
    const { appId, ...fields } = party as { session: unknown; appId?: unknown }
    next[key] = { ...fields, session: resolve(fields.session) ?? '' }
  }
  return next as T
}
