import type { Actor, ToolFamily } from './yard.ts'
import type { Held } from '../src/names.ts'

export type CrewContext = NonNullable<Actor['context']> & { compactAt?: number; autoCompactThreshold?: number }
export type CrewChat = {
  /** The actor key and, when known, the full desktop session id. */
  id: string; session?: string; parent?: string; name: string
  root: boolean; here: boolean; quiet: boolean; nightcap: boolean; away: boolean
  state: 'working' | 'waiting' | 'dormant'; tool: ToolFamily
  held?: Held; askSince?: number; directorAction?: true
  wait?: string; red: boolean; platform: boolean
  ticket?: string; title?: string; branch?: string; did?: string; ago?: string
  seen?: string; helpers: number; helperActors?: Pick<Actor, 'id' | 'name' | 'look' | 'move' | 'moveSince' | 'codexPose'>[]; tools: [ToolFamily, number][]
  move?: Actor['move']; moveSince?: number
  shared?: string; context?: CrewContext; spend?: number; strays: string[]
  /** CR3: the chat has no title, so it is named "Chat 2573" and drawn dim. */
  dim?: true
  cold?: true
}
export type Unmanned = { branch: string; ago?: string }
export type Crew = { root?: CrewChat; chats: CrewChat[]; unmanned: Unmanned[]; gone: number; staleBranches: number; at?: number }

export type CrewLabel = {
  value: string; x: number; y: number
  tone: 'name' | 'muted' | 'faint' | 'here' | 'wait' | 'stop'
  size?: number; weight?: number; mono?: boolean
}
export type CrewBar = { x: number; y: number; width: number; share: number }
export type Stop = {
  chat: CrewChat; x: number; y: number; room: number
  textX: number; groupWidth: number; helpers: number; moreHelpers?: string
  hover: string; labels: CrewLabel[]; chip?: { id: string; x: number; y: number; width: number }
  /** T122: one line, the figure and the name: no second line, no tool tiles. */
  slim?: true
  bar?: CrewBar
}
/** CR6: where a row's rail leaves its starter: the starter's row `y`, the bare rail left of its next stop, and the row's entry. Absent: it leaves the root. */
export type CrewFork = { of: string; x: number; y: number; entry: number }
export type CrewLine =
  | { kind: 'family'; stops: Stop[]; y: number; end: number; from?: CrewFork; onward?: true }
  | { kind: 'stray'; stops: Stop[]; y: number; end: number; from?: CrewFork; onward?: true }
  | { kind: 'unmanned'; branch: Unmanned; y: number; end: number; labels: CrewLabel[]; hover: string }
  /** CR7: a last child of the root in the wide shape ("+3 branches with nobody", "+5 more"): a siding ring and a line of text at `x`. */
  | { kind: 'note'; x: number; y: number; end: number; labels: CrewLabel[]; hover: string; from: CrewFork }
export type CrewLayout = {
  width: number; height: number; joint: number; start: number; middle: number
  captionBounds: { right: number; bottom: number }
  scale: number; hand: number; tile: number; root?: Stop; lines: CrewLine[]; more: number
}
