// Tickets to Ride, Slice 1 (steer by text). A ticket is one change: an id, a title, a
// lane, an owner chat, optionally a branch. Its stage is mostly worked out
// (src/tickets.ts) from the ticket log, the decisions carrying its id and git.

import type { Actor } from './yard.ts'

export const TICKET_STAGES = ['idea', 'mock-up', 'approved', 'building', 'review', 'live'] as const
export type TicketStage = typeof TICKET_STAGES[number]

/** Whether a ticket is still going: parked (Later) and dropped (No) are set by a chat or by the person. */
export type TicketState = 'open' | 'parked' | 'dropped'

/** Who wrote a ticket-log line, or who owns a ticket, by full desktop session id. */
export type TicketBy = { session: string; name?: string }
export type TicketTarget = TicketBy
export type PausedStage = { stage: TicketStage; stageSince: number }

/** Where a pressed or typed answer went. `none`: nobody could be told, so it waits. */
export type SendVia = 'send' | 'app' | 'self' | 'none'

/** One line of a session's ticket log. Every line has `id`: a ticket's, or '' for a line about no ticket. */
export type TicketEvent =
  | { kind: 'added'; id: string; at: number; by: TicketBy; title: string; lane?: string; why?: string; ref?: string; release?: string }
  | { kind: 'taken'; id: string; at: number; by: TicketBy; from?: TicketBy }
  /** A branch linked; `sha` is its tip then and `wasAhead` whether it had commits the trunk lacked, so a later read can tell "not started" from "merged". */
  | { kind: 'linked'; id: string; at: number; by: TicketBy; branch: string; sha?: string; wasAhead?: boolean; gitStage?: true }
  /** T555: a linked branch's tip, seen while it held work of its own. `into`: the trunk commit a squash or rebase merge put that work in. No ticket id: every ticket on the branch reads it. */
  | { kind: 'tip'; id: ''; at: number; by: TicketBy; branch: string; sha: string; into?: string }
  | { kind: 'moved'; id: string; at: number; by: TicketBy; stage: TicketStage; reason?: string }
  /** T77: a lane given or changed after the ticket was filed. */
  | { kind: 'laned'; id: string; at: number; by: TicketBy; lane: string }
  | { kind: 'parked'; id: string; at: number; by: TicketBy; reason?: string; pausedStage?: PausedStage }
  | { kind: 'dropped'; id: string; at: number; by: TicketBy; reason?: string; pausedStage?: PausedStage }
  | { kind: 'archived'; id: string; at: number; by: TicketBy; reason: string }
  /** This chat is the repository's orchestrator; the newest claim wins. */
  | { kind: 'orchestrator'; id: ''; at: number; by: TicketBy; target?: TicketBy; name?: string }
  /** An answer, pressed or typed, as a fact: `decision` is the filed decision it answered, '' for a typed Go on a fresh idea. */
  | { kind: 'answered'; id: string; at: number; by: TicketBy; decision: string; choice: string; is: string; stage?: TicketStage; pausedStage?: PausedStage; keepsState?: true }
  | { kind: 'delivery-claimed'; id: string; at: number; by: TicketBy; decision: string }
  /** A send: who pressed (`by`), where it went, whether it arrived. */
  | { kind: 'sent'; id: string; at: number; by: TicketBy; decision: string; choice: string; to: TicketTarget; via: SendVia; isDelivered: boolean; why?: string }
  /** The orchestrator was told about the answers up to `at`. */
  | { kind: 'briefed'; id: ''; at: number; by: TicketBy }

export type Ticket = {
  id: string
  title: string
  lane?: string
  why?: string
  ref?: string
  release?: string
  addedAt: number
  addedBy: TicketBy
  owner?: TicketBy & { since: number }
  /** The live model's lead and helpers for this car. */
  workers?: TicketWorkers
  branch?: string
  /** The branch's tip (a commit): what a lane's tag is asked to contain. */
  tip?: string
  stage: TicketStage
  stageSince: number
  /** Review time before a release gave several tickets the same Live time. */
  reviewSince?: number
  state: TicketState
  /** The stage is a guess: the facts disagree. */
  isUnsure?: boolean
  unsureWhy?: string
  /** An open decision that holds it up, and who it waits on. */
  waitsOn?: { decision: string; title: string; since: number; askedBy?: string; askedByName?: string; options: string[]; asks: string }
  /** An answer already given (pressed or typed) to a decision that stays unsettled until git catches up (a merge, a release): calm progress, not a wait, and not to be sent twice. */
  given?: { decision: string; choice: string }
  /** A press that could not be delivered, waiting for a chat to tell. */
  held?: { decision: string; choice: string; at: number; toName?: string }
  /** Faults the ticket log shows, in words: two tickets with one id. */
  faults: string[]
}

export type TicketRider = {
  actor: Actor
  arrivedAt?: number
}

export type TicketWorkers = {
  lead?: Actor
  rider?: TicketRider
  /** The other currently working helpers in arrival order where known. */
  waiting: TicketRider[]
  /** T288: chats a start card launched for this ticket, by desktop session id. Only these chats ride its Yard car. */
  launched?: string[]
  /** Absolute times for a roof visit. The rider's own move keeps its roster clock. */
  replay?: { from: number; seatedAt: number; leaveAt?: number }
  omitted?: number
}

export type Tickets = {
  /** Switched on for this repository (D4). */
  isOn: boolean
  list: Ticket[]
  /** IDs kept in the log and excluded from the board and its waits. */
  archivedIds?: readonly string[]
  orchestrator?: TicketBy & { since: number; roleName?: string }
  /** T288: every chat a start card launched, by desktop session id. A chat outside it with no parent is the person's own. */
  launched?: string[]
  /** Branches in flight that no ticket names. */
  withoutTicket: number
  /** Branches with commits but none lately: not in flight, shown as one quiet word. */
  stale?: number
}
