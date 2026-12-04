/** In pane pixels, origin top-left of the picture. */
export type Box = { x: number; y: number; w: number; h: number }

export const PART_KINDS = ['stage-head', 'lane', 'track', 'node', 'train', 'nameplate', 'critter', 'tool', 'signal', 'lever', 'station', 'clash', 'line', 'panel', 'lamp', 'log-row', 'label', 'footer'] as const
export type PartKind = typeof PART_KINDS[number]

/** The actions a critter can play, drawn pose by pose (src/draw/poses.ts). */
export const POSE_ACTIONS = ['typing', 'reading', 'testing', 'waving', 'tapping', 'sitting', 'sleeping', 'arriving', 'searching', 'thinking', 'sending', 'fetching', 'points', 'spanner', 'clipboard'] as const
export const ROLE_ACTIONS = ['scribe','tester','gardener','guard','medic','launchmaster'] as const
export type PoseAction = typeof POSE_ACTIONS[number] | typeof ROLE_ACTIONS[number]

export type Part = {
  /** Stable across frames (train:A4, signal:push, critter:app-lead, lane:app). */
  id: string
  kind: PartKind
  box: Box
  /** A key the drawing maps to a look (working, stopped, waiting, done, ...). */
  state?: string
  /** Already-chosen display strings from the words module. */
  words?: string[]
  /** The hover text. */
  title?: string
  /** The id of the part it belongs to. */
  parent?: string
  data?: Record<string, string | number | boolean>
}

export type Scene = { width: number; height: number; parts: Part[] }
export type PaneSize = { width: number; height: number }
