import type { EngineInterface } from 'claude-code'

export async function pictureNow($: EngineInterface) {
  try { return await $.clock.now() } catch { return Date.now() }
}

type Tick = () => void | Promise<void>
type Schedule = (run: Tick) => unknown
type Handle = { cancel(): unknown }

function runTick(tick: Tick) {
  try { return Promise.resolve(tick()).catch(() => {}) } catch {}
}

function cancelHandle(handle: Handle | undefined) {
  try { void Promise.resolve(handle?.cancel()).catch(() => {}) } catch {}
}

function timerHandle(value: unknown): Handle | undefined {
  if (typeof value === 'function') return { cancel: () => value() }
  const handle = value as Handle | undefined
  return typeof handle?.cancel === 'function' ? handle : undefined
}

/** A timer may return its handle after the session that scheduled it has ended. */
export function managedTimer(schedule: Schedule, tick: Tick, failed: () => void = () => {}) {
  let active = true
  let handle: Handle | undefined
  const cancel = () => {
    active = false
    cancelHandle(handle)
    handle = undefined
  }
  const run = () => {
    if (active) return runTick(tick)
  }
  try {
    void Promise.resolve(schedule(run)).then(value => {
      handle = timerHandle(value)
      if (!active) cancel()
    }).catch(failed)
  } catch { failed() }
  return cancel
}

/** Keep a pending or uncancellable registration and point it at the current session. */
export function recurringTimer() {
  type Registration = { handle?: Handle; stopRequested?: true; cancelling?: true }
  let registration: Registration | undefined
  let wanted: { schedule: Schedule; tick: Tick } | undefined

  async function cancel(current: Registration) {
    if (!current.handle || current.cancelling) return
    current.cancelling = true
    try { await current.handle.cancel() } catch {
      current.cancelling = undefined
      return
    }
    registration = undefined
    if (wanted) start(wanted.schedule, wanted.tick)
  }

  function stop() {
    wanted = undefined
    if (!registration) return
    registration.stopRequested = true
    void cancel(registration)
  }

  function start(schedule: Schedule, next: Tick) {
    const request = { schedule, tick: next }
    wanted = request
    if (registration !== undefined) return
    const current: Registration = {}
    registration = current
    const failed = () => {
      if (registration !== current) return
      registration = undefined
      if (wanted && wanted !== request) start(wanted.schedule, wanted.tick)
    }
    try {
      void Promise.resolve(schedule(() => {
        if (registration === current && wanted) return runTick(wanted.tick)
      })).then(value => {
        current.handle = timerHandle(value)
        if (current.stopRequested) void cancel(current)
      }).catch(failed)
    } catch { failed() }
  }

  return { start, stop }
}
