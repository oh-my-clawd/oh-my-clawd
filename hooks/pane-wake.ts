import type { EngineInterface } from 'claude-code'
import { nextMotionWake } from './picture.ts'
import { managedTimer, pictureNow } from './clock.ts'

/** One wake at a time. A sooner deadline replaces the pending callback. */
let session: symbol | undefined = Symbol()
let pending: { at: number; cancel?: () => void } | undefined

export function startPaneWakes() {
  endPaneWakes()
  session = Symbol()
}

export function endPaneWakes() {
  session = undefined
  pending?.cancel?.()
  pending = undefined
}

export function wake($: EngineInterface, at: number) {
  const token = session
  void pictureNow($).then(now => { if (token === session) schedule($,at,now) }).catch(() => {})
}

function schedule($: EngineInterface, at: number, now:number) {
  const token = session
  if (token === undefined || !Number.isFinite(at)) return
  if (pending && pending.at < at) at = pending.at
  const delay = at - now
  if (delay > 0 && pending?.at === at) return
  pending?.cancel?.()
  const request: NonNullable<typeof pending> = { at }
  pending = request
  const clear = () => { if (pending === request) pending = undefined }
  const run = () => {
    if (session !== token || pending !== request) return
    clear()
    try {
      $.ui.invalidate('ui.render')
      void pictureNow($).then(now => {
        const next = nextMotionWake(now)
        if (session === token && next !== undefined) schedule($,next,now)
      }).catch(() => {})
    } catch {}
  }
  if (delay <= 0) run()
  else request.cancel = managedTimer(tick => $.clock.after(delay, tick), run, clear)
}

/** A mounted pane passes the drawing's absolute deadline straight to the wake clock.
 * Call it first thing inside the pane's own hook literal: the engine refuses a hook that is not a function literal. */
export function wakePainter<Args extends unknown[], Picture extends { nextAt?: number }>(
  $: EngineInterface,
  draw: (...args: Args) => Picture,
): (...args: Args) => Picture {
  const token = session
  return (...args) => {
    const picture = draw(...args)
    if (session === token && picture.nextAt !== undefined) wake($, picture.nextAt)
    return picture
  }
}

export function paneWithWake<Args extends unknown[], Picture extends { nextAt?: number }, Event, Result>(
  draw: (...args: Args) => Picture,
  render: ($: EngineInterface, event: Event, paint: (...args: Args) => Picture) => Result,
): ($: EngineInterface, event: Event) => Result {
  return ($, event) => render($, event, wakePainter($, draw))
}
