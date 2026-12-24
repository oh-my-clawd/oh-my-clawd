import type { Tickets } from './tickets.ts'
import type { Activity } from '../src/activity.ts'
import type { Roster } from '../src/roster.ts'
import type { Held } from '../src/names.ts'
import type { PoseAction } from './scene.ts'

export const STAGES = ['idea', 'building', 'ready', 'uat', 'live'] as const
export type Stage = typeof STAGES[number]

/** A deployable part of the project, from the track file. */
export type Lane = {
  id: string
  name: string
  /** Track-file colour (LAYOUT section 11); absent on the board's lanes. */
  colour?: string
  /** The board folds two unnamed App branches into its stale siding. */
  staleBranchCount?: number
  /** The paused Cloud trial shows a count without naming its branch. */
  parkedBranchCount?: number
  /** Absent for a lane that declares no UAT (uat: null): the track has no UAT station. */
  uat?: { name: string; holds?: string; aheadOfLive: number; checks: 'passed' | 'pending' | 'failed' | 'unknown'; since: number; url?: string }
  live?: { version?: string; since?: number; isObserved: boolean; url?: string; /** Platform's last Actions run passed. */ checks?: 'passed' | 'pending' | 'failed' | 'unknown' }
  isParked?: boolean
}

/** A piece of work: one train. A stack of branches is one train with several carriages. */
export type Work = {
  /** Stable id: a decision or feature id (A4) where there is one, else the branch name. */
  id: string
  title: string
  lane?: string
  stage: Stage
  /** Bottom of the stack first. Empty for an idea with no branch yet. */
  branches: Branch[]
  /** Who is on it now; absent when no chat is seen. */
  driver?: string
  helpers: string[]
  isYours: boolean
  /** Untouched for the stale threshold and far behind; folded into the lane's stale count. */
  isStale?: boolean
}

export type Branch = {
  name: string
  sha?: string
  subject?: string
  ahead: number
  behind: number
  /** Absent when not known. */
  updatedAt?: number
  /** A4's hover says the branch was cut two days ago. */
  cutAt?: number
  /** Commit time of the merge base against the measured trunk. */
  mergeBaseAt?: number
  uncommitted: number
  worktree?: string
  /** Against the trunk: the question asked before any merge. */
  merge: 'clean' | 'conflict' | 'unchecked'
  isReady?: boolean
  isRemoteOnly?: boolean
}

/** Anyone who can be working: this chat, a sub-agent, another chat, a lead. */
export type Actor = {
  codexPose?: import('../src/codex-runs.ts').CodexPose
  id: string
  kind: 'this-chat' | 'agent' | 'chat'
  name: string
  /** A roster helper's name for labels that cannot fit the full name. */
  shortName?: string
  look?: Held | 'plain'
  move?: PoseAction | 'sweep' | 'asking' | null
  moveSince?: number
  unnamed?: true
  /** Start of the call still shown between tools. */
  lastToolSince?: number
  /** The chat's full desktop session id, when known. */
  session?: string
  /** For a work chat started by a lead: the lead's id. For an agent: the chat that spawned it. */
  parent?: string
  status: 'working' | 'waiting-on-you' | 'idle' | 'done' | 'failed'
  /**
   * Why a `failed` actor failed, only with that status: its turn ended in an
   * API error (`error`), the model refused with no fallback (`refusal`), or, for
   * a sub-agent, it was stopped (`killed`, calmer: someone meant it).
   */
  failure?: Failure
  /** The tool in hand and a few words, while a call runs. */
  doing?: { tool: ToolFamily; label: string; since: number; activity?: Activity }
  activity?: Activity
  ticket?: string
  /** Ticket named in a helper's own description, before the display text was shortened. */
  briefTicket?: string
  /** Ordered references extracted before shortening the display description. */
  briefTickets?: readonly string[]
  /** When this helper was first seen in its own chat. */
  startedAt?: number
  did?: string
  lastTestFailedAt?: number
  medicAt?: number
  context?: { tokens?: number; window?: number; percent?: number }
  /** Cumulative session cost in US dollars, when the engine reports it. */
  spend?: number
  worktree?: string
  branch?: string
  seenAt: number
  /** Last activity reported by the desktop for a chat without a heartbeat. */
  desktopActivityAt?: number
  /** Chrome redesign's chat has been idle for two hours, but is still seen. */
  statusSince?: number
  /** The yardmaster hover identifies its model and context usage. */
  model?: string
  /** The yardmaster hover reports 38% context usage. */
  contextPercent?: number
  /** The finished worktree sub-agent reports four changed files. */
  filesChanged?: number
  /** Calls per tool family this session, for the lamp bars. */
  uses?: Partial<Record<ToolFamily, number>>
  /** Ids of the Work items its running call or its sub-agent is touching now; one line is drawn to each. */
  touches?: string[]
  /** The id of the Work it is helping on without driving it, as Explore beside Landing hero. */
  beside?: string
  /** Backlog 19: the role its title starts with ("Designer" in "Designer Example Clawd: …"); absent when the title names none from the list. */
  role?: string
  /** Backlog 19: its middle name ("Example"); absent when it took none. */
  nickname?: string
  /** A sub-agent's type as the engine lists it: Explore, general-purpose, a worktree agent's own. */
  agentType?: string
  /** A sub-agent's description as given when it started; it begins with its name. */
  description?: string
}

export const FAILURES = ['error', 'refusal', 'killed'] as const
export type Failure = typeof FAILURES[number]

export const TOOL_FAMILIES =['you', 'skills', 'memory', 'model', 'files', 'shell', 'network', 'browser', 'agents'] as const
export type ToolFamily = typeof TOOL_FAMILIES[number]

/** One answered decision, kept for the log in the conductor's panel. */
export type Answer = {
  decision: string
  /** LAYOUT §15 "The log": the decision's subject, kept when answered so a log row never needs the decision. */
  subject?: string
  is: 'go' | 'mock-up' | 'later' | 'no' | 'allow' | 'deny' | 'build' | 'drop'
  at: number
  by?: string
}

/** Something waiting on the person: one signal and one lever. */
export type Decision = {
  /** An ordinary decision filed by the optional first-run guide. */
  setup?: true
  version?: number
  revision?: string
  quiet?: true | string[]
  openOnly?: true
  /** T566: the engine's own question card: its chat stands still on it, so it is answered there and never cleared while that chat stands. */
  isCard?: true
  /** T566: the person has sent a message in the asking chat since it asked, so it may be answered already. */
  messaged?: true
  boxOptions?: string[]
  id: string
  /** Tickets to Ride: the ticket (T12) this decision belongs to, where the asker named one. */
  ticket?: string
  asks: 'merge' | 'release' | 'mock-up' | 'build' | 'allow' | 'answer' | 'drop' | 'start'
  title: string
  /** The one short word for an 'allow' signal (LAYOUT section 15.1): the tool's name for a permission prompt; for a shell command, its second word when that starts with a letter, else its first. */
  what?: string
  why?: string
  /** What it holds up: a piece of work, or a lane's stage. */
  on: { work?: string; lane?: string; stage?: Stage }
  askedBy?: string
  since: number
  /** Observed, not self-reported: the asking chat has stopped. */
  isBlocking: boolean
  source: 'filed' | 'permission' | 'question' | 'git'
  evidenceAtAsk?: Evidence
  answer?: { is: Answer['is']; note?: string; at: number;
    /** Whether the asker was stopped when the answer came (LAYOUT section 9: an answered lever keeps its arm) */
    wasBlocking?: boolean }
  delivery?: 'queued' | 'delivered'
  /** The release signal stays answered until the in-progress release settles. */
  settledAt?: number
  /** Build 5: the answers the ticket offers, as the asker named them. Absent where the pane cannot answer (a permission prompt, the engine's own question). */
  options?: string[]
  /** Build 5: the session the answer is sent to. */
  session?: string
  /** Build 5: the asking chat's name, for the ticket. */
  askedByName?: string
  /** Build 5: what git says now differs from what it said when asked. */
  hasChanged?: boolean
  /** Build 5: the answer as the person chose it, where it is not one of `Answer['is']`'s words. */
  choice?: string
  /**
   * Backlog 17: the decision's row on the project's review page (the track
   * file's `review`, joined with the id), while it is open and its id reads as
   * a row's (SR6, AR11, A7). Absent once answered, so nothing is decided twice.
   */
  review?: string
  /** T75: the asker's own https link to what it asks about (a mock-up's artifact or canvas item), shown next to Details. */
  link?: string
  /**
   * What each answer sets off, in the asker's plain words, keyed by the answer
   * as offered (`{ Go: 'the Platform lead deploys it', Later: 'it waits' }`).
   * Only answers that are offered; absent when the asker said none.
   */
  outcomes?: Record<string, string>
  /** The technical why (branches, files, ids), for the ticket's Details; `why` stays the plain sentence. */
  details?: string
  /** The yes puts something live in production: the pane's one answer sends the person to the asking chat to type it. */
  isProduction?: true
}

export type Evidence = { merge: Branch['merge']; behind: number; checks?: string; sharesFilesWith: number; isStacked: boolean }

/** Two pieces of work heading for the same files. */
export type Clash = { a: string; b: string; level: 'conflict' | 'overlap' | 'unchecked'; files: string[]; isUncommitted: boolean
  /**
   * Every file the pair shares is one the project builds (the track file's
   * `generated`, or `linguist-generated` in `.gitattributes`), so the answer is
   * to rebuild after merge, not to untangle by hand. Absent when any shared file is written by hand.
   */
  isGenerated?: true
  /**
   * Why an `unchecked` clash has no verdict yet, only with that level: `queued`
   * when this refresh tested its budget of pairs and a later one will test it;
   * `cannot` when git could not test it here (no scratch folder, or a git with no
   * merge-tree), so it stays unchecked.
   */
  unchecked?: 'queued' | 'cannot'
  /** The two branches the clash was found between, and their tips (seven characters), for a copied line. */
  between?: { a: { branch: string; tip: string }; b: { branch: string; tip: string } }
  /** How many files the pair shares in all; `files` holds the first three. */
  fileCount?: number
}

export type Repo = { name: string; trunk: string; fetchedAt?: number; localBehindRemote: number
  /** T111: the trunk has no commit yet (a new repository). */
  isUnborn?: true
  /** Build 3: false when the repository has no remote at all, so there is nothing to fetch; absent when not known. */
  hasRemote?: boolean
  /**
   * The trunk every train is measured against when it is the remote's
   * (`origin/main`), and when it last moved. Absent when the trunk is local only.
   */
  measuredAgainst?: { ref: string; at: number }
  /**
   * The local trunk branch beside a remote trunk: when it last moved, how far
   * it trails (and leads) the remote, and whether a checkout holds it. A shared
   * checkout nobody pulls trails a lot and is calm: trains are measured against
   * `measuredAgainst`, not it. Absent when there is no remote trunk.
   */
  localTrunk?: { at: number; behind: number; ahead: number; isCheckedOut: boolean; uncommitted: number }
}

export type Yard = {
  /** Latest observed work in this repository, including helpers that have since left. */
  lastWorkedAt?: number
  /** The whole reading is unavailable. The pane shows only this line. */
  readNotice?: string
  /** All non-station branch names, including folded and merged refs. */
  branchCount?: number
  /** Branch tips contained in trunk and outside their latest release. */
  unreleased?: { branch: string; sha: string; at: number; lane?: string }[]
  roster?: Roster
  /** T392: the made-up party yard; its orchestrator wears the party hat. */
  party?: true
  events?: YardEvent[]
  setup?: YardSetup
  /** The moment the snapshot describes, epoch ms; every age is measured from it. */
  at: number
  repo: Repo
  lanes: Lane[]
  work: Work[]
  actors: Actor[]
  decisions: Decision[]
  /** Wait keys of releases confirmed in chat that Git has yet to settle. Never shown as questions. */
  pendingReleases?: string[]
  /** The decision log, newest first. */
  answers: Answer[]
  /** Clashes between pieces of work, by work id, one per pair of trains. */
  clashes: Clash[]
  /**
   * T92: the same clashes by their own branch names, one per pair of branches in
   * different trains, so a link joins the two branches that clash and not the
   * top of a stack. Absent in older fixtures, where `clashes` stands in.
   */
  branchClashes?: Clash[]
  /** What could not be read, in words, so the picture can say so. */
  unknowns: string[]
  /** The Janitor's cleanups today, from its log (read only). Always set by the model; absent only in older fixtures. */
  janitor?: Janitor
  /** Tickets to Ride: set by the live read (src/tickets.ts); absent in demo fixtures. */
  tickets?: Tickets
}

export const approvalLevels = ['none', 'merges', 'team'] as const
export type YardSetup = {
  steer?: boolean; lanes?: string[]; laneIds?: string[]; release?: string | null
  approvals?: typeof approvalLevels[number]
  role?: 'Director' | 'Conductor'; git?: 'Yes' | 'Later'; project?: string
  priority?: 'Look' | 'Words' | 'Launch'; crew?: 'Assemble' | 'Change it'; delivery?: 'Nothing yet' | 'Type it'
}

export type YardEvent = {
  id: string
  kind: 'arrival' | 'departure' | 'verdict' | 'approach' | 'signal' | 'rider' | 'pose' | 'ticket-stage' |
    'merge' | 'release' | 'version' | 'live' | 'commit' | 'test-failed' | 'medic' | 'ticket-change' | 'press' | 'question' | 'helper' | 'start-card' | 'newcomer' | 'clash' | 'all-clear'
  at: number
  branch?: string
  lane?: string
  session?: string
  ticket?: string
  decision?: string
  parent?: string
  name?: string
  choice?: string
  move?: number
  /** Several commits can land in one observed push. */
  count?: number
  /** An unstamped commit moves the train without a Guard visit. */
  stamp?: false
}

/** One cleanup from the Janitor's log: `- <date time> Janitor: <what> (<branch, commit>)`. */
export type JanitorEntry = {
  /** When, epoch ms (the log's local time). */
  at: number
  /** What it cleaned, as written: "swept 6 branches, archived 4 chats". */
  what: string
  branch?: string
  commit?: string
}

/** Today's cleanups, newest first; an empty list when the log is missing. */
export type Janitor = { entries: JanitorEntry[] }
