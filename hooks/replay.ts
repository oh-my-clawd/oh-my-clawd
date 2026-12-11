import type { EngineInterface } from 'claude-code'
import { NBSP, viewOf } from '../src/answering.ts'
import { drawReplay, type ReplayFrame } from '../src/draw/replay.ts'
import { changeReplay, replayVisit, type ReplayControl, type ReplayVisit } from '../src/replay.ts'
import { mod, paneRowPx, replayLayout, replayWords } from '../src/words.ts'
import { pictureNow } from './clock.ts'
import { wake } from './pane-wake.ts'

type UI = Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Button' | 'Svg'>
type Scroll = Parameters<typeof viewOf>[0]

type ReplayState = {
  yard: string
  tabs: readonly string[]
  visit?: ReplayVisit
  owner?: string
  openedYard?: Promise<boolean>
  mounted?: ReplayFrame
  mount: number
}

export function createReplayState(yard: string, tabs: readonly string[]): ReplayState {
  return { yard, tabs, mount: 0 }
}

export function clearReplay(state: ReplayState) {
  state.owner = undefined
  state.visit = undefined
  state.openedYard = undefined
  state.mounted = undefined
}

async function hideReplay($: EngineInterface, state: ReplayState) {
  const opened = state.openedYard
  clearReplay(state)
  try {
    if (await opened) await $.ui.close({ id: state.yard })
  } finally {
    $.ui.invalidate('ui.render')
  }
}

export async function replayCommand($: EngineInterface, state: ReplayState, args: string) {
  if (args.trim().toLowerCase() !== replayWords.command) return
  if (state.visit) {
    await hideReplay($, state)
    return { text: replayWords.closed }
  }
  const seats = (await $.ui.panes().catch(() => [])).filter(pane => state.tabs.includes(pane.id) && pane.isShown)
  const id = (seats.find(seat => seat.isFocused) ?? seats[0])?.id ?? state.yard
  const start = replayVisit(0, await pictureNow($))
  state.owner = id
  state.visit = start
  if (!seats.length) {
    state.openedYard = $.ui.open({ id, title: mod.name }).then(pane => pane.isPlaced, () => false)
    if (!await state.openedYard) {
      if (state.visit === start) clearReplay(state)
      return { text: mod.unavailable }
    }
  }
  $.ui.invalidate('ui.render')
  return { text: replayWords.opened }
}

async function pressReplay($: EngineInterface, state: ReplayState, active: ReplayVisit, control: ReplayControl) {
  if (state.visit !== active) return
  if (control === 'hide') return hideReplay($, state)
  const at = await pictureNow($)
  if (state.visit !== active) return
  state.visit = changeReplay(active, control, at)
  $.ui.invalidate('ui.render')
}

/** Replace the shown tab's body, leaving the host's tab and its own state in place. */
export async function renderReplay($: EngineInterface, state: ReplayState, id: string, { Box, Button, Svg }: UI, columns: number, cell: number, scroll: Scroll) {
  const active = state.visit
  if (!active || state.owner !== id) return
  const now = await pictureNow($)
  if (active !== state.visit) return
  const width = Math.floor(columns * cell)
  const height = Math.floor((viewOf(scroll)?.rows ?? replayLayout.bar.height / paneRowPx) * paneRowPx)
  const frame = drawReplay(active, now, width, height, state.mounted)
  if (frame !== state.mounted) state.mount++
  if (frame.nextAt !== undefined) wake($, frame.nextAt)
  state.mounted = frame
  return Box({ key: 'replay', position: 'relative', height: height / paneRowPx, children: [
    Svg({ key: `replay-frame-${state.mount}`, source: frame.source, alt: frame.alt, width, height }),
    ...frame.pills.map(({ action, x, w }) => {
      const left = Math.round(x / cell), count = Math.round((x + w) / cell) - left
      return Box({ key: action, position: 'absolute', top: frame.pillY / paneRowPx, left, width: count, flexDirection: 'row',
        // T492 (P49): the first press of each pill is named for its drawn word.
        children: Array.from({ length: count }, (_, col) =>
          Button({ key: `${action}-${col}`, plain: true, ...(col === 0 ? { label: replayWords.buttons[action], children: NBSP } : { label: NBSP }), onPress: () => pressReplay($, state, active, action) })) })
    }),
  ] })
}
