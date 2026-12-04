/** Question calls live in this chat's hook registration and end with the engine call. */
export function bandVisibility() {
  const open = new Set<() => void>()

  return {
    passes(hasSurvey: boolean): boolean { return hasSurvey || open.size > 0 },
    start(tool: string, signal: AbortSignal, redraw?: () => void): (() => void) | undefined {
      if (tool !== 'AskUserQuestion' || signal.aborted) return
      const finish = () => {
        if (!open.delete(finish)) return
        signal.removeEventListener('abort', finish)
        if (open.size === 0) redraw?.()
      }
      open.add(finish)
      signal.addEventListener('abort', finish, { once: true })
      if (open.size === 1) redraw?.()
      return finish
    },
  }
}
