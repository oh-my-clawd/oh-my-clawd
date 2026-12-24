import type { Actor, Answer, Decision, Stage, ToolFamily, Work, Yard, YardSetup } from '../types/yard.ts'
import type { GuideStep, GuideSettings } from './setup.ts'
import type { Batch as SnapBatch } from './snaps.ts'

export const millisecondsPerSecond = 1_000

/** Shared picture and delivery thresholds. */
export const thresholds = {
  minuteMs: 60_000, hourMs: 3_600_000, dayMs: 86_400_000, // LAYOUT.md §12: age boundaries, 1 minute, 60 minutes, 24 hours.
  tapMinutes: 5, // Drawn poses: a stopped critter waves, then from here taps its foot (docs/design/review/poses).
  quietMinutes: 5,
  oldQuestionHours: 24, // T566: a question that has waited this long may be answered already.
  // Former asking escalation, superseded by the single T210 loop.
  askSnappyMinutes: 10,
  grumbleMinutes: 30, // DESIGN.md §5: stopped critters (c-applead on the board).
  nightcapMinutes: 60, // DESIGN.md §5: idle critter (c-chrome on the board).
  staleDays: 14, // NorthStar.dc.html: stale siding hover title.
  logRows: 3, // NorthStar.dc.html: renderVals log, bottom of signal box.
  digestLookbackMs: 120_000, // A row can be stamped before a turn and reach the Log after it.
  allowWhatLength: 10, // LAYOUT.md section 15: longest permission subject beside a signal.
  lastToolSeconds: 90, // T89: a working chat keeps its last tool's loop this long after the call ends, then thinks (the model may be writing a long answer).
  backgroundRunMinutes: 60, // T90: a background command keeps its chat at work this long at most when no word of its end arrives.
  deliveryClaimMs: 60_000, // T168: a claim without a receipt or release becomes an unclear try.
  unclearDeliveryTries: 3, // Stop after this many tries when the last handoff stayed unclear.
  gitReadTimeoutMs: 8_000,
  refreshStuckMs: 30_000, // T214: a git refresh still pending by now is left behind.
  hookHoldMs: 300, // T560: a message or an ordinary tool call waits at most this long for a folder's first git read.
  scratchKeepMs: 7 * 24 * 60 * 60 * 1000, // T480: a chat's scratch git folder in the temp folder older than this is swept away.
  scratchSweepMax: 10, // T491: removals per load; a long run of deletes made the engine flag the mod as a runaway plugin.

} as const

export const ticketHistoryLimits = {
  commitsPerWalk: 50_000,
  sideRootsPerBatch: 128, // Keep a batch of Git revisions within the Windows command-line limit.
} as const

const ticketIdBody = String.raw`(\d{1,6})([a-z]?)`
const typedTicketId = new RegExp(`^t?-?${ticketIdBody}$`, 'i')
const messageTicketId = new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}_./\\-])t-?${ticketIdBody}(?![\p{L}\p{M}\p{N}_/\\-]|\.[\p{L}\p{M}\p{N}_]|:[/\\])`, 'giu')
const canonicalTicketId = (match: RegExpExecArray): string => `T${Number(match[1])}${match[2]!.toLowerCase()}`

/** The tool accepts a bare number; prose needs the T prefix. */
export function ticketIdOf(word: unknown): string | undefined {
  const match = typeof word === 'string' ? typedTicketId.exec(word.trim()) : null
  return match === null ? undefined : canonicalTicketId(match)
}

const leadingTicketId = /T[0-9]+[a-z]?/g
const ticketSubject = /^(?:Merge )?(T[0-9]+[a-z]?(?:(?:, | and |\+)T[0-9]+[a-z]?)*)(?::(?![/\\])| |-(?!\S*[/\\]))/
export const ticketIdsInSubject = (subject: string): string[] => ticketSubject.exec(subject)?.[1]?.match(leadingTicketId)?.map(id => ticketIdOf(id) ?? id) ?? []
export const ticketIdsInRelease = (subject: string): Set<string> => new Set(Array.from(subject.matchAll(messageTicketId), canonicalTicketId))
const ticketBranchId = /(?:^|[/-])(t[0-9]+[a-z]?)(?![0-9a-z])/gi
export const ticketIdsInBranch = (branch: string): string[] => Array.from(branch.matchAll(ticketBranchId), match => ticketIdOf(match[1]) ?? match[1]!)
export const ticketReleaseSubject = /^release\s+v?\d+(?:\.\d+)+\b/i
/** Git titles the revert of a revert `Reapply "..."`. */
export const ticketRevertSubject = /^(Revert|Reapply) "(.+)"$/
/** The moves git's own record of a branch gives to new commits, not to taking in another branch's. */
export const reflogOwnWork = /^(?:commit|cherry-pick|revert|am)\b/
/** What git's own record of the trunk says where it only moved up to a branch, which so stood there first. */
export const reflogMovedUpTo = (branch: string): string => `merge ${branch}: Fast-forward`
export const ticketRevertTarget = /^This reverts commit ([0-9a-f]{40,64})[.,]/m
// Git searches whole messages. The subject parser decides which hits count.
export const ticketHistoryGrep = '^(Merge )?T[0-9]+[a-z]?[:, +-]|^[Rr]elease[[:space:]]+[vV]?[0-9]+\\.[0-9]+|^(Revert|Reapply) "|^Merge (branch(es)?|pull request) '
export const ticketVersionTag = /^v?\d+(?:\.\d+)+(?:\+[\w.-]+)?$/i
// A configured prefix also allows custom tag names. Exclude only version-shaped prereleases.
export const isReleaseTag = (name: string, prefix?: string): boolean => prefix === undefined
  ? ticketVersionTag.test(name)
  : name.startsWith(prefix) && !/^v?\d+(?:\.\d+)+-/i.test(name.slice(prefix.length))

const codexBeatMs = 100
export const codexRuns = {
  quietMs: 15 * thresholds.minuteMs,
  idleMs: thresholds.minuteMs,
  sleepingMs: 5 * thresholds.minuteMs,
  beatMs: codexBeatMs,
  doneMs: 48 * codexBeatMs,
  keyTimePlaces: 8,
  actions: { typing: 'Typing', idle: 'Idle', sleeping: 'Sleeping', done: 'Done' },
  headerChunk: 1024,
  headerBytes: 64 * 1024,
  tailBytes: 256 * 1024,
  batchFiles: 32,
  readTimeoutMs: 5000,
  stillWidth: 1068,
} as const
export type CodexAction = keyof typeof codexRuns.actions

/** The ticket reference used in a helper's own brief. */
const helperTicketPattern = /(?<![\p{L}\p{M}\p{N}_])_*(T-?\d+[a-z]?)_*(?![\p{L}\p{M}\p{N}_])/gu
export const helperTicketIds = (text: string): string[] =>
  [...new Set(Array.from(text.matchAll(helperTicketPattern), match => ticketIdOf(match[1])).filter(id => id !== undefined))]
export const isHelperTicketId = (id: unknown): id is string => typeof id === 'string' && /^T\d+[a-z]?$/.test(id)
export const helperLaunch = {
  labelChars: 120, windowMs: 30_000,
} as const
/** Keep the newest helpers within the listing limit, with more room for those still working. */
export const helperLimits = { listed: 16, active: 64, heartbeat: 32 } as const

// Raised asking drawings from the cast, with their horizontal centre and foot.
export const raisedTools = {
  // The striped slate spans from the hinge to the board's right edge, with its foot at the board's base.
  director: ['t-clap-open', -1.1, 4.5], lead: ['t-flag-wave', -1.75, 3.6],
  developer: ['t-laptop-ask', -1.6, 3.807142857142857], designer: ['t-brush-dab', -1.5, 3.6],
  review: ['t-glass-eye', 2.425, 5.2], explore: ['t-lantern-lit', -1.2, 3.2],
  janitor: ['t-broom-up', -.8, 2.9],
  // T237: the raised baton with its note spans [-3.6, 0.658]; its foot is the cork's lowest corner.
  conductor: ['t-baton-up', -1.471, 3.313],
  // T329: the raised ticked box, and the raised quill with its ink drops.
  foreman: ['t-box-ticked', -2, 4.4], scribe: ['t-quill-up', -1.6, 3.6],
} as const

/**
 * T329: a held thing that moves while its Clawd stands, as [cast part, lift in units, beats]. Each is 48 beats, about a thinking round.
 * The Foreman's box rotates once as the box does in the guard loop (ticked front, quarter, side, quarter, back, quarter, side, quarter),
 * resting on the front and on the back; the Scribe's quill bobs twice.
 */
export const heldStanding = {
  foreman: [['p-foreman', 0, 18], ['p-foreman-side-front', 0, 3], ['p-foreman-edge', 0, 3], ['p-foreman-back-side', 0, 3],
    ['p-foreman-back', 0, 12], ['p-foreman-side-back', 0, 3], ['p-foreman-edge', 0, 3], ['p-foreman-front-side', 0, 3]],
  scribe: [['p-scribe', 0, 20], ['p-scribe', -0.5, 3], ['p-scribe', 0, 2], ['p-scribe', -0.5, 3], ['p-scribe', 0, 20]],
} as const
/**
 * Held roles drawn after the approved board (T237 the Conductor; T329 the Foreman and the Scribe). They sit in `raisedTools`, so a car they lead
 * gets its lead mark and their asking pose has its raised tool, but the replay walk and the board comparisons stay as they were.
 */
export const offBoardHeld: readonly string[] = ['conductor', 'foreman', 'scribe']

/** Striped slate and slim beret, in the cast grid. */
const clapperboard = `<rect x="-2.7" y="2.6" width="3.6" height="1.9" fill="#40565F"/><rect x="-2.3000000000000003" y="3.15" width="1.3" height="0.5" fill="#93A3A0"/><rect x="-0.7000000000000002" y="3.15" width="1.2" height="0.5" fill="#93A3A0"/><rect x="-2.3000000000000003" y="3.85" width="2.8" height="0.5" fill="#6B8590"/><rect x="-2.7" y="1.9" width="3.6" height="0.7" fill="#EAF0EE"/><path d="M-2.7 2.6L-2.25 2.6L-1.8 1.9L-2.5 1.9L-2.7 2.211ZM-1.55 2.6L-0.85 2.6L-0.4 1.9L-1.1 1.9ZM-0.15 2.6L0.55 2.6L0.9 2.056L0.9 1.9L0.3 1.9Z" fill="#40565F"/>`
const clapperStick = (angle: number) => `<g transform="rotate(${angle} -2.7 1.8)"><rect x="-2.7" y="1.05" width="3.6" height="0.75" fill="#EAF0EE"/><path d="M-2.5 1.8L-1.8 1.8L-2.25 1.05L-2.7 1.05L-2.7 1.467ZM-1.1 1.8L-0.4 1.8L-0.85 1.05L-1.55 1.05ZM0.3 1.8L0.9 1.8L0.9 1.633L0.55 1.05L-0.15 1.05Z" fill="#40565F"/></g>`
const clapperHinge = `<rect x="-3.1" y="1.45" width="0.75" height="0.75" fill="#93A3A0"/>`
const clapper = (id: string, angle: number) => `<g id="${id}">${clapperboard}${clapperStick(angle)}${clapperHinge}</g>`
const beretRect = (x: number, y: number, w: number, h: number, fill: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`
const slate = '#56707A', deep = '#435A63', lightSlate = '#7A929C'
export const directorArt = {
  open: clapper('t-clap-open', -27), shut: clapper('p-director', 0),
  beret: '<g id="h-beret">'
    + beretRect(3, -0.5, 5.5, 0.5, deep)
    + beretRect(2.5, -1, 7.5, 0.5, slate)
    + beretRect(3, -1.5, 6.5, 0.5, slate)
    + beretRect(3.5, -1.5, 2, 0.5, lightSlate)
    + beretRect(6, -2, 0.5, 0.5, deep)
    + '</g>',
} as const

/**
 * T237: the Conductor, copied from build9.mjs (figure C · Both: tux and moustache). The dress sits in the beret's slot,
 * the baton in the clapperboard's, and the raised baton carries one pink note where the open clapperboard is raised.
 */
const baton = '<path d="M0 2.6L-2.4 -.2" fill="none" stroke="#EAF0EE" stroke-width="0.5"/><rect x="-2.9" y="-0.8" width="0.8" height="0.8" fill="#7DD3FC"/><rect x="-0.5" y="2.2" width="1" height="1" fill="#E2B988"/>'
export const conductorArt = {
  dress: '<g id="h-conductor">'
    + '<rect x="1" y="5" width="9" height="1" fill="#22404D"/><rect x="4.5" y="5" width="2" height="1" fill="#EAF0EE"/>'
    + '<path d="M3.7 4.9V6.1L5.3 5.5ZM7.3 4.9V6.1L5.7 5.5Z" fill="#F0ABFC"/><rect x="5.1" y="5.2" width="0.8" height="0.6" fill="#EAF0EE"/>'
    + '<rect x="3.9" y="3.5" width="1.4" height="0.5" fill="#EAF0EE"/><rect x="5.7" y="3.5" width="1.4" height="0.5" fill="#EAF0EE"/>'
    + '<rect x="3.4" y="3" width="0.5" height="0.5" fill="#EAF0EE"/><rect x="7.1" y="3" width="0.5" height="0.5" fill="#EAF0EE"/></g>',
  baton: `<g id="p-conductor">${baton}</g>`,
  up: `<g id="t-baton-up"><g transform="rotate(22 0.1,2.7)">${baton}</g>`
    + '<rect x="-3.6" y="-1.6" width="0.9" height="0.7" fill="#F0ABFC"/><rect x="-3.1" y="-3.1" width="0.5" height="1.6" fill="#F0ABFC"/><rect x="-2.6" y="-3.1" width="0.6" height="0.5" fill="#F0ABFC"/></g>',
} as const
/** T237: the steering chat's dress by its held kind: the Conductor's for a Conductor, the film Director's beret for any other. */
export const leadHat = (held?: string | null) => held === 'conductor' ? 'h-conductor' : 'h-beret'
export const isLeadHat = (hat?: string | null | false) => hat === 'h-beret' || hat === 'h-conductor'
/**
 * T237: "conducts a bar", build9.mjs `conducts(k)`, played where the film Director claps: 36 beats, 11 drawings.
 * Each drawing: [baton angle about the hand, face, [note, its rise] or null, squash from the feet or null].
 */
export const conductorMotion = {
  keyPlaces: 5,
  hand: '0.1,2.7',
  // A note's foot [x, y, colour]: the pink note rises from the down beat, the blue one from the up beat.
  notes: [[-4.9, -1.2, '#F0ABFC'], [-2.2, -3.6, '#7DD3FC']],
  // build9.mjs `note()`: three rects [dx, dy, width, height] from the note's foot.
  note: [[0, 0, 0.9, 0.7], [0.5, -1.5, 0.5, 1.6], [1, -1.5, 0.6, 0.5]],
  // The highest ink in cast units, so the band gives it room: the blue note at its last rise, and the raised note in the asking move.
  top: -6.7, askTop: -4.71,
  drawings: {
    ready: [0, 'f-ask', null, null], up: [26, 'f-shut', null, [0.97, 1.06]], down: [-42, 'f-shut', null, [1.05, 0.93]],
    beat: [-42, 'f-shut', [0, 0], null], across: [-14, 'f-shut', [0, 0.8], null], out: [8, 'f-shut', [0, 1.6], null],
    lift: [30, 'f-shut', [1, 0], [0.97, 1.06]], holds: [30, 'f-shut', [1, 0.8], null], looks: [0, 'f-open', [1, 1.6], null],
    rest: [0, 'f-open', null, null], blink: [0, 'f-shut', null, null],
  },
  action: [['ready', 2], ['up', 1], ['down', 2], ['beat', 1], ['across', 2], ['out', 2], ['lift', 2], ['holds', 2], ['looks', 1],
    ['rest', 10], ['blink', 1], ['rest', 10]],
} as const

/** The approved asking and Action! drawings from sheet2. */
export const poseBeat = 0.1
export const poseSecondMs = 1000
export const posePhasePlaces = 6
export const revisedLoopKeyPlaces = 5

export const t210Strip = {
  usage: 'Usage: node tools/strip-t210.mjs <step1|step2> <out dir>',
  title: 'Launchmaster rocket nose',
  loopsTitle: 'T210 role and asking loops',
  motionOff: 'Motion off',
  bandSize: 'Band size',
  hold: (beats: number) => `${beats} ${beats === 1 ? 'beat' : 'beats'} · ${(beats * poseBeat).toFixed(1)} s`,
  boxes: {
    scribe: [-3, -4.5, 17, 14], tester: [-15, -4.5, 29, 14], gardener: [-9, -4.5, 23, 14],
    medic: [-21, -4.5, 35, 14], launchmaster: [-9, -4.5, 22, 14], asking: [-5, -8, 21, 17.5],
  },
  today: 'Today',
  fixed: 'Fixed',
  scale: 6,
  seekSeconds: 0.1,
  gapPx: 16,
} as const

export const askingWays = ['Lifts and holds', 'Waves', 'Looks for you', 'Taps its tool', 'Hops and shows'] as const

const workMoveTitles = new Map([['points', 'Lever'], ['spanner', 'Spanner'], ['clipboard', 'Clipboard tick']])

/** T392 party mode: the made-up yard's words (show script). One helper per role, in the order of ROLE_ACTIONS and the Janitor. */
export const partyWords = {
  command: 'party', on: 'Party mode on.', off: 'Party mode off.',
  caption: 'Party mode: made-up action, not your repository.',
  repo: 'party',
  lanes: [{ id: 'dance', name: 'Dance floor' }, { id: 'snacks', name: 'Snack bar' }, { id: 'fireworks', name: 'Fireworks' }],
  // Round 2: Operations Disco Clawd is left out (Operations has no drawn profile); one branch per lead, in the same order.
  leads: ['Director Confetti Clawd', 'Engineer Kazoo Clawd', 'Artist Glitter Clawd', 'Designer Sequin Clawd', 'Coder Bongo Clawd'],
  branches: ['confetti-cannon', 'kazoo-solo', 'glitter-everywhere', 'sequin-jacket', 'bongo-break'],
  // A lead whose train merged comes back on a fresh branch: the name takes a number.
  again: (branch: string, n: number) => `${branch}-${n}`,
  helpers: ['Tester Pickle Clawd', 'Scribe Noodle Clawd', 'Gardener Turnip Clawd', 'Guard Pretzel Clawd', 'Medic Muffin Clawd', 'Launchmaster Waffle Clawd', 'Janitor Sprinkle Clawd'],
  tickets: ['One more round', 'Blow up the balloons', 'Feed the Clawds', 'Fix the thing', 'Draw a logo', 'Find the missing semicolon'],
} as const

/** `/clawd help`, and the reply to a word /clawd does not know. */
export const helpWords = {
  command: 'help',
  said: (snaps: boolean): string => [
    '/clawd commands:',
    '/clawd  open the pane',
    '/clawd tickets [on|off]  list the tickets, or switch them on or off',
    '/clawd go|later|no <ticket>  answer a waiting decision',
    '/clawd party  play a made-up repository (again to stop)',
    ...(snaps ? ['/clawd snap [remark]  save a snap of the pane'] : []),
    '/clawd replay  replay recent work',
    '/clawd feedback  links to report a problem or an idea',
  ].join('\n'),
}

/** T461: `/clawd feedback` prints links to the public issue forms (.github/ISSUE_TEMPLATE); the mod fetches and sends nothing. */
export const feedbackWords = {
  command: 'feedback',
  repo: 'https://github.com/oh-my-clawd/oh-my-clawd',
  /** `fields` fill a form's inputs by their ids; an unknown one is left out. */
  said(fields: Readonly<Record<string, string | undefined>>): string {
    const filled = Object.entries(fields).flatMap(([id, value]) => value ? [`&${id}=${encodeURIComponent(value)}`] : []).join('')
    const link = (form: string) => `${this.repo}/issues/new?template=${form}.yml${filled}`
    return `Something broke: ${link('bug')}\nIdea: ${link('idea')}\nScreenshots of the pane show your repository and branch names: check them before you post.`
  },
} as const

export const replayWords = {
  command: 'replay',
  opened: 'Animation replay opened.',
  closed: 'Animation replay hidden.',
  buttons: { back: 'Back', replay: 'Replay', next: 'Next', hide: 'Hide' },
  standing: 'Standing',
  asking: 'Asking',
  action: 'Action!',
  cheer: 'Answer cheer',
  sweep: 'Sweeping',
  janitor: 'Janitor',
  roleActions: {
    scribe: 'Writing the log', tester: 'Running tests', gardener: 'Tending the branch',
    guard: 'Stamping the commit', medic: 'Mending a failed check', launchmaster: 'Launching the release',
  } as Record<string, string>,
  anyChat: 'Any chat',
  helper: 'Helper',
  train: 'Branch',
  car: 'Ticket car',
  signal: 'Decision light',
  pane: 'Tickets pane',
  director: 'Director',
  places: {
    standing: 'Crew, band',
    action: 'Crew, Tickets rider, band',
    asking: 'Crew, Tickets rider, band',
    director: 'Crew, Tickets rider, band',
    cheer: 'Yard, Tickets, Crew',
    yard: 'Yard',
    ticket: 'Tickets',
    band: 'Band',
  },
  title: (key: string) => workMoveTitles.get(key) ?? (key.charAt(0).toUpperCase() + key.slice(1)),
  caption: (name: string, who: string, where: string) => `${name}${name.endsWith('!') ? '' : '.'} ${who}. ${where}.`,
  count: (index: number, length: number) => `${index} of ${length}`,
  pictures: {
    drive: 'Driving to the next stage',
    arrival: 'Car arriving',
    commit: 'Car advancing',
    merge: 'Merging into the queue',
    release: 'Car going live',
    helperIn: 'Helper arriving',
    helperOut: 'Helper leaving',
    signalIn: 'Question arriving',
    signalOut: 'Question answered',
    deployCrate: 'Deploy crate lifting and turning',
    deployTick: 'Deploy tick and landing',
    compact: 'Folding to Small',
    full: 'Unfolding to Full',
    card: 'Opening the car card',
  },
  sample: { yard: 'Replay yard', lane: 'Release', ticketId: 'T196', ticket: 'Pack the release', cardTitle: 'Release', ask: 'Ready to merge?',
    branch: 'release/prepare', trunk: 'main', version: '1.0.0', releaseVersion: '1.0.1', commitBatch: 12 },
  usage: 'Usage: node tools/strip-t196.mjs <out dir>',
} as const

export const replayLayout = {
  side: { width: 420, height: 640 },
  bar: { width: 1650, height: 330 },
  margin: 8, gap: 4, font: 13.5, lineHeight: 18, holdMs: 500, beforePressMs: 300, stripSeekMs: 100,
  actor: { x: -15, y: -15, w: 41, h: 26 },
  standing: { x: -6, y: -4, w: 22, h: 14 },
  asking: { x: -9, y: -7, w: 26, h: 17 },
  deploy: { top: -12, artScale: 5.5 },
  ticketWidth: 780, yardWidth: 640, yardHeight: 320,
  picturePad: 8,
  pictureCap: { bar: 4, side: 6, deployBar: 10, deploySide: 16 },
  // Ink extents in each fixed sample's drawing units, before padding.
  // The replay test measures these against the emitted drawings.
  pictureBounds: {
    drive: [116.000192, 47.5, 357, 110.5],
    arrival: [-10.809164, 132.600001, 253.9, 234.5],
    commit: [88, 106.3, 333.85, 203],
    merge: [88, 106.3, 496, 206.5],
    release: [366.000205, 126.5, 588.25, 180.5],
    helperIn: [175.4, 42.00002, 208, 73],
    helperOut: [116, 26.5, 210, 93],
    signalIn: [218.79, 99.3, 229.79, 120.3],
    signalOut: [218.79, 106.3, 229.79, 127.3],
    deployCrate: [-3, -12, 11, 5],
    deployTick: [-0.3, -11.272727, 9.453553, 4.6],
    compact: [11.5, -0.349923, 768.5, 147.5],
    full: [11.5, -0.35, 768.5, 139.499923],
    card: [95.25, 35.5, 758.75, 110],
  },
} as const
export const directorMotion = {
  keyPlaces: 5,
  neutral: 1,
  bobWidth: 0.04, bobHeight: 0.1, rise: -0.25, up: -0.5,
  dip: [1.05, 0.92, 0.3], lift: [0.97, 1.06, -1.6],
  // Keep the prop point (1/6, 3) fixed when scaling down from the snappy show.
  show: {
    director: 'translate(-0.1 -1.9) scale(1.2)',
    lead: 'translate(0.55 -1.5) scale(1.2)',
    developer: 'translate(1.55 -3.25) scale(1.2)',
    designer: 'translate(0.35 -1.5) scale(1.2)',
    review: null,
    explore: 'translate(0.05 -1.9) scale(1.2)',
    janitor: null,
  },
  calm: [['ready', 3], ['rise', 2], ['up', 3], ['rise', 2], ['ready', 3], ['dip', 2], ['lift', 2],
    ['show', 2], ['showRise', 2], ['showUp', 3], ['showRise', 2], ['show', 2], ['lift', 2], ['ready', 3]],
  lowY: 0, raise: [0.98, 1.03, -1.2], upY: -2.2,
  sparks: [[-1.2, -2], [-0.3, -2.6], [0.5, -2]], sparkSize: 0.5, chalk: '#EAF0EE',
  action: [['low', 14], ['raise', 2], ['up', 4], ['open', 6], ['clap', 2], ['after', 8], ['raise', 2], ['low', 8]],
} as const

export const showSheet = {
  width: 760, rowHeight: 164, firstGround: 182, bottomPadding: 24,
  labelX: 18, headingY: 24, labelRise: 34, fontSize: 14,
  columns: [213, 441, 600, 686], largeScale: 12, bandScale: 3,
  ground: 8, groundStart: -7, groundEnd: 11, groundStroke: 1,
} as const

export const askSnappyAt = (since: number) => since + thresholds.askSnappyMinutes * thresholds.minuteMs

export const ticketReplay = {
  queueLimit: 3, dropMs: 600, hopMs: 600, dropPx: 12, hopY: 9,
  markScale: 3.5, quietMarkOpacity: 0.45, markGap: 2, numberRise: 7, nextGap: 6, nextBelow: 11,
  next: (count: number) => `+${count} next`,
  rider: (name: string) => `Rider ${name}`,
  lead: (name: string, lastSeen?: string) => `Lead ${name}${lastSeen === undefined ? '' : `, ${lastSeen}`}`,
} as const

/** All stopped lamps change at this instant, including the instant itself. */
export const waitRedAt = (since: number) => since + thresholds.grumbleMinutes * thresholds.minuteMs
export const waitIsRed = (now: number, redAt?: number) => redAt !== undefined && now >= redAt
/** DESIGN.md section 7, in ms and in the board's own units. */
export const motionTimes = {
  breathe: 2400, sleep: 3600, breatheStretch: 0.04,
  bob: 600, bobLift: 0.34,
  wave: 1400, waveAngles: [-12, 14], waveRight: [10.5, 2.5], waveLeft: [0.5, 2.5],
  zed: 2000, zedFrom: [0, 4], zedTo: [5, -9],
  grumble: 250,
  ring: 1000, ringGrow: 1.8, ringStroke: 1.1,
  dash: 500, agentDash: 1100, dashRun: -10,
  dot: 1400, agentDot: 2200, dotRadius: 2.6, agentDotRadius: 2,
  steam: 1400, steamGap: 450, steamAt: [4, -5], steamDrift: [-7, -16], steamRadius: [1.5, 4.2],
  saw: 1600, sawAngle: 16,
  halo: 1200, haloRadius: [3, 11], haloStroke: 1.2,
  // 0.10.1 (M2, M8): a move lasts at most 1.2 s (`moveTimes.longest`); an arrival or a leaving fades over three beats.
  roll: 500, fade: 300, lineFade: 150, swing: 250, swingOver: 0.12,
  // Slice 3. A change plays beat by beat: the answer and what leaves, then the roll, then what arrives; a stage rolled into is held.
  answer: 300, hold: 50, pop: 50,
  // At most this many riders move at once; a ticket's rider rests this long after each round, chosen by its ticket number.
  moving: 4,
  // 0.9.4: tidying (a gap closing, lanes settling to their new heights) is quicker than the roll; T112 (M4): never under 0.3 s, so it reads as travel.
  tidy: 300,
  // 0.9.7: a car that rides to its lane's Live ring stays there, rider and all, this long before it fades into the ring and the count ticks.
  // The slot a cheer plays in later. With the `motion` option off there is no clock and so no hold.
  linger: 0,
} as const
export const BAND_ROWS = 3
export const UNSURE_MARK = '?'

/** Band D: under `narrow` columns the band shows the top question on two lines; under `noPicture` it drops the picture. */
export const bandColumns = { narrow: 60, noPicture: 45 } as const
export const neonLimits = { titleRatio: .9, titleMinChars: 12, rollingTitleRatio: .8, rollingTitleMinChars: 6,
  titleSize: 11.5, titleWeight: 600, titleBase: -17.5, roofTagSize: 8.5, roofTagBase: -38,
  carWidth: 96, singleCarPercent: 70, pairedCarPercent: 47, maxCarWidth: 230, pairWidthSlack: 4, laneNamePad: 4, ticketsPerCell: 2 } as const
/**
 * T105, the Tickets race car "Number on the wing" (round 33): one shape and one length for every car, nose to the right.
 * A cell shared by two cars may scale both down as a whole, never under `minScale`. The ticket number rests on the rear wing
 * (its baseline `idLift` above the wing's plate, right edge `idRight`); the rider stands on the deck from `riderLeft`, `idClear` or more from the number.
 * The title is one line above the car at board text size, `titleRaised` where a rider stands in the cell; the job word sits on the body.
 */
export const raceCar = {
  length: 126, wing: 22, minScale: .85, foldPairScale: .68, foldMin: 72, roleMinScale: .85, tileMinScale: .75, wheel: 9, wheelRear: 16, wheelFront: 17,
  // T119: the roof is the area box (flat top 30 to 86, its left end 4 px right of the number; one straight slope falls from there to the inner end of the wing): the rider and what it holds (up to 6.6 px left of its 22 px box) stand inside it.
  // Keep at least 2 px from the widest pose to the tile rim at tileMinScale.
  roofLeft: 30, roofRight: 86, riderLeft: 56, riderWidth: 22, tileSize: 16, tileGap: 15, deckY: -33,
  // The number ends `idAir` before whatever the rider holds, which reaches `riderReach` left of its 22 px box (the tester's meter lamp, a phone, a case).
  riderReach: 10, idAir: 3, idRight: 26, idOverhang: 8,idBase: -29, idLift: 4, idClear: 4, idSize: 10.5,
  idBacking: { glyphRatio: .55, padX: 2, top: 1, extraHeight: 2 },
  titleSize: 11.5, titleWeight: 600, titleBase: -44, titleRaised: -65, titleRoom: 6,
  roleSize: 10, roleWeight: 600, roleBase: -12, roleMax: 9, roleRoom: 57,
  laneHeight: 88, laneGap: 4, rail: 75, stackStep: 80, signalReserve: 16,
  chipSize: 11, chipGap: 4, chipLift: 12, chipDrop: 11, chipHitRise: 10, chipHitHeight: 14, stageSign: 96, stageWant: 270, inset: 8,
} as const
/** T538: the tiny car that stands for every ticket its cell has no seat for, with the count in a glass pill over it. A pill `pillHeight` tall
 *  (captionLimits) stands `pillGap` over the car's roof, so a hidden helper's Clawd, at `riderScale` with its feet at (`riderX`, `riderLift`) from the car's
 *  tail and rail, has room under it. A lone car beside the tiny one stands up to `carShift` left of its place's middle. */
export const tinyCar = { width: 42, height: 11, scale: '.3333', pillGap: 11, pillMin: 26, pillPad: 4, countSize: 11.5, countWeight: 600, countDrop: 4,
  riderX: 20, riderLift: 9, riderScale: .62, carShift: 20 } as const
export const ticketSignal = {
  tileClearance: 2, bonnetY: -18, headRise: 31, lowerRise: 19, stemRise: 27,
  targetRise: 39, headRadius: 4.4, headStroke: 1.8,
  haloStrokes: [14, 9, 5, 2.2], titleClearance: 2,
  frame: { width: 18, height: 27, rise: 40, radius: 5, stroke: 1.5 },
} as const
export const ticketHover = { signalBudget: 16_384, signalTitle: 240, overflowTitle: 1024 } as const
export const paneRowPx = 20
/** T129: a whole number of pane rows (16 x 20), so a bottom bar's picture is never taller than the 16 rows it reports. */
export const projectPaneMinHeight = 320
/** `pillWidth` is the Full/Compact glass pill (its Button is a bare 20 px label); `signRoom` is the LIVE sign's width (icon and letters), kept `signGap` clear of the pill (T95). */
export const ticketFold = { laneLimit: 3, durationMs: 300, height: 160, laneTop:51, rail:84, full: 'Full', compact: 'Small', pillWidth: 80, signRoom: 52, signGap: 8 } as const
/** T96: Tickets in a tall, narrow pane (under the board's 640 px). Stages are stations from top to bottom: a sign `sign` tall, then one row for
 * each lane that has cars there, the first rail `ticketFold.rail` under the station's top and `foot` above its bottom. Under `min` it is the word list. */
export const ticketSide = { min: 320, sign: 23, foot: 12, gap: 5, rollThreshold: 0.5 } as const
export const ticketStage = {
  inset: 8, gap: 12, top: 5, labelX: 24, fontSize: 10.5, weight: 400, letterSpacing: '.14em', countGap: 5,
  iconStroke: 1.3,
  // Leftmost point of each icon before the halo stroke.
  iconLeft: { idea: 4, 'mock-up': 3, approved: 2.8, building: 3.4, review: 2.8, live: 4 },
} as const
export const ticketFacts = { gutterPx: 12, maxRows: 2, minAnswerChars: 16, edgeAnswerChars: 3, columnGap: 1,
  glyphPx: 12, edgePx: 1, edgeOpacity: .6, boldWidthAllowance: .05, minFactsChars: 8, minTitleChars: 12, factSeparator: ' · ' } as const
export const ticketNameLimit = 40
export const ticketCard = {
  padX: 10, padY: 2, pointer: 7, minPointer: 4, tipClearance: 1, cornerClearance: 2,
  // Keep the original total horizontal padding of card buttons at native cell boundaries.
  pillPadding: 26.48779296875,
  pillGap: 8, wordsGap: 14, laneGap: 3, besideGap: 8, pillAlignment: 1, minQuestionChars: 1,
  raisedTitleEnd: 7, titleEnd: 3, selectedRise: 39, selectedOutset: 2, selectedDrop: 1,
  railSlideMs: 150, railEaseOut: '.333333 .666667 .666667 1',
  compactPillRow: 1, stillFont: 13, numberDescent: 2,
  // Bounds of the raised tool art in cast.ts, before the mark and car transforms.
  // Stroked shapes include half the stroke width on each side of their geometry.
  toolBounds: {
    't-clap-open': [-2.75, -.5, .9, 4.2], 't-flag-wave': [-3, -1.2, -.35, 3.6],
    't-laptop-ask': [-3.7, .95, .5, 4.1], 't-brush-dab': [-2.9, -.9, -.1, 3.6],
    't-glass-eye': [-.25, .35, 4.65, 5.35], 't-lantern-lit': [-2.9, .2, .5, 3.7],
    't-broom-up': [-2.1, -2.9, .5, 2.9],
    't-baton-up': [-3.6, -3.1, .658, 3.313],
  },
} as const
/** T469: the tall ticket card. It stands `standOff` px off the picked car and its light, never under `minStandOff` once snapped;
 *  each answer is a soft box `answerInset` px in from the card's edge and `answerTrim` px shorter than its rows, white from `answerTop` to `answerBottom`,
 *  with a 1 px cool edge at `answerEdgeOpacity` (glassPill's own; the held answer's amber edge, `heldEdgeOpacity`, replaces it). */
export const tallCard = { sideMinColumns: 48, standOff: 12, minStandOff: 8, answerInset: 8, answerTrim: 3, answerRadius: 6, answerTop: .1, answerBottom: .03,
  answerEdgeOpacity: .5, heldEdgeOpacity: .8, pointerPx: 1, dotRadius: 3 } as const
export const ticketLane = { top: 28, insetPx: 12, radiusPx: 10, edgePx: 1,
  sleeperY: 5, sleeperHeight: 1, nameX: 38, nameY: 52, nameSize: 12.5 } as const
export const ticketWelcome = {
  boardLeft: 108, right: 12, laneHeight: 78, bottom: 4, carGap: 16,
  font: 15.75, lineHeight: 20, bold: 700,
  empty: 'No tickets yet.',
  invite: (name = 'your main chat') => `Tell ${name} what you want built. Each piece of work shows up here as a car.`,
  off: 'Tickets are off in this repository.',
  switch: 'Switch them on with ',
  command: '/clawd tickets on',
  follow: 'Then each piece of work becomes a car you can follow from idea to live.',
} as const
/** `height` is the strip's last engine row and the Log pill's hit area. `grow` extends the strip into the board's spare last 4 px. */
export const captionLimits = { height: 20, grow: 4, pillHeight: 20, font: 13.5, dimMs: 8000, fadeMs: 200, pillWidth: 80, right: 9, gap: 16 } as const
export const pillPadColumns = 1
// Measured in capture 4 on 26 November, without an app metric. The word starts 12 px inside its Button box at scale 1.
export const nativePillPadPx = 11
export const demoLayout = {
  fontSize: 15,
  pillLabelBaseline: 15,
  ticket: { width: 375, height: 75, pillTop: 39, titleX: 12, titleY: 23 },
  timelineBand: { widthRatio: .36, sidePadding: 16 },
} as const
export const demoWords = {
  hostTooltip: (label: string) => `Host approximation · ${label}`,
  numberedChoice: (number: number, label: string) => `${number}. ${label}`,
} as const
export const captionWords = {
  empty: 'Nothing new since you opened this',
  dot: '● ',
  credited: (by: string, sentence: string) => `${by} ${sentence}`,
  burst: (count: number, line: string) => `${count} changes · newest: ${line}`,
  back: 'Back',
} as const

export const FAR_BEHIND = 50
export const agentWorktreePrefix = 'worktree-agent-'
export const yardMapLimits = {
  branchAgeMs: thresholds.dayMs, sidingAgeMs: 3 * thresholds.dayMs, levels: 3, queue: 3,
  titleChars: 28, riderTitleChars: 96, titleInset: 8, titleRight: 22, titleClearance: 8, tileLeft: 13,
  titleInk: { ascent: .8, descent: .2, haloStroke: 3, riderLeft: 20, riderRight: 16, riderHeight: 24, riderShadow: 4,
    tileSize: 16, tileShadow: 3, decisionHalfWidth: 5.5, decisionHeight: 20.5,
    bufferLeft: 9.5, bufferRight: 2.5, bufferTop: 13, bufferBottom: 4, leverLeft: 7.5, leverRight: 13, leverRise: 15, leverDrop: 19 },
  trunk: { x: 22, roomInset: 28, ascent: 4, minSize: 9, maxSize: 15, advance: .6 },
  referenceWidth: 1650, endSpace: 170, mainStart: 78, mainEnd: 20,
  branchLength: 151, lengthPerCommit: 2.45, longestBranch: 420,
  entry: 45, return: 46, pointsGap: 11, junctionClearance: 22,
  legendTop: 34, legendBottom: 37, carHeadroom: 56, railClearance: 8, verticalSlack: 8,
  carClearance: 8, lineClearance: 4, curveChecks: 12,
  railWidth: { shadow: 8, bed: 5, line: 2.2 }, mergeCasing: 4, mergeCasingReach: 6, behindDash: '7 7',
  cutAfterSignal: 8, cutFade: 16, mergeSignalBox: 12, signalInset: 2,
  carWidth: neonLimits.carWidth, carHeight: 37, carGap: 14,
  releaseInset: 125, signalGap: 10, queueGap: 17,
  signalBreathMs: 1200, signalHeight: 24,
  arrivalMs: 1200, drawInMs: 500, arrivalRollAt: 400, arrivalRollEnd: 1000,
  commitMs: 500, growMs: 300, verdictMs: 300, approachMs: 600, signalMs: 200,
  mergeMs: 1000, mergeJoinMs: 50, releaseMs: 800, queueRollMs: 600, versionMs: 300,
  leaveMs: 600, carFadeMs: 300, retractMs: 400, riderMs: 200, resortMs: 600,
  throwShare: .2, mergeFadeShare: .4, neighbourMs: 300,
  /** Y11: on a release the old version and queue lettering are gone by this; the new version fades in over queueRollMs..releaseMs. */
  versionOutMs: 150,
  /** Y12: a siding's hull is its flat length minus hullInset, between carWidth and hullMax. */
  hullInset: 40, hullMax: 200,
  /** N14: the legend row, the foot line and the key's symbol room. */
  legend: { x: 24, y: 26, size: 12, dotGap: 11, step: 35, end: 30, headingGap: 13, reserveCount: 99 }, footInset: 16, keyRoom: 22,
  /** N14: a rider stands `roof` above the rail, `base` plus its id tag from the car's left, between min and max. */
  feet: { roof: 33, base: 20, min: 30, max: 50 },
  // The held thing and its asking loops reach heldReach px left of the 22 px box. The number keeps numberAir px clear, so heldShift is their sum less 5 (16 px number room less the 11 px half box).
  heldReach: raceCar.riderReach, numberAir: raceCar.idAir, heldShift: raceCar.idAir + raceCar.riderReach - 5,
  /** N14: the first siding level's offset from main, growing with pane height, at most `share` of the room. */
  firstLevel: { base: 54, perPx: .15, share: .66 },
} as const

/** T96: the Yard in a tall, narrow side pane, from minWidth up to maxWidth. Main runs down the left edge, every branch
 * is one row off it, `pitch` apart, and the queue and the release stand on main's last stretch along the bottom.
 * A row's words stand `textGap` right of its track's end: the title, the counts with the verdict, then who is on it. */
export const yardSide = {
  minWidth: 320, maxWidth: 640,
  trunkX: 26, trunkTop: 58, labelGap: 12, labelRise: 6, carX: 58, rise: 34, bend: 30, firstRow: 102, pitch: 64, bottomGap: 8, footUp: 8,
  textGap: 16, textInset: 12, titleUp: 30, factsUp: 15, titleSize: 12.5, titleWeight: 600, factsSize: 10.5, whoSize: 11, factsAdvance: .55, dot: 3.4,
  facts: (ahead: number, behind: number) => `${ahead} ahead · ${behind} behind · `, ahead: (ahead: number) => `${ahead} ahead · `,
  waits: (title: string) => `waits on you: ${title}`,
} as const

export const yardMapWords = {
  older: (n: number) => `${n} older ${n === 1 ? 'branch' : 'branches'} with no one`,
  olderShort: (n: number) => `${n} older`,
  shortKey: { clean: 'Clean', clash: 'Clash', behind: 'Behind', unchecked: 'Unchecked' },
  main: 'main', noLane: 'No lane', release: 'Release', areas: 'Areas', mergeSignal: 'Waiting to merge',
  releaseSignal: 'Waiting for release', waitSignal: 'Waits on you', nobodySignal: 'Waiting on nobody', queued: 'Merged into main, waiting for release',
  noCrew: (n: number) => `${n} ${n === 1 ? 'branch' : 'branches'} with no one`,
  more: (n: number) => `+${n} more ${n === 1 ? 'branch' : 'branches'}`,
  ahead: (n: number) => `${n} ${n === 1 ? 'commit' : 'commits'} ahead`,
  behind: (n: number) => `${n} behind`,
  key: { clean: 'Clean merge', clash: 'Would clash', behind: 'Far behind', unchecked: 'Unchecked' },
  verdict: { clean: 'merges clean', clash: 'would clash', behind: 'far behind main', unchecked: 'merge verdict unknown' },
  liveChip: (name: string, version?: string) => version ? `${name} ${version}` : name,
  moreLive: (n: number) => `+${n}`,
  /** T111 F2: the one muted line of a Yard before there is work. */
  noCommits: 'No commits yet. The first one starts this line.',
  noBranches: 'No branches yet. Each piece of work branches off here.',
} as const

export const bandCard = {
  swapMs: 500, gatherMs: 150, fullRows: 8, finishMs: 1000, noteMs: 8000, liftMs: 1000,
  textRowPx: 20, buttonHeightPx: 28, // Desktop layout at 100 % (P31 and P32).
  headAirPx: 8, // The full band's header row is this much taller than a question row, so Compact keeps 4 px clear of the first row's buttons (0.10.2).
  spacerWidth: 1, spacerAlt: 'Button row spacing',
  sizeFile: 'band-compact.json', chatOpenMs: 5000, linkOpenMs: 5000,
  chatLink: (session: string) => `claude://claude.ai/epitaxy/${encodeURIComponent(session)}`,
  poseHold: { holdMs: 2000, waiting: 3 },
  // T109 (B9, B10): four seats under the critter (the last gives way to "+N"), each with its 12 px tool tile; on the calm stage the same critters stand 64 px apart, five at most.
  helpers: 4, lineupMax: 5, lineupPitch: 64, titleLimit: 256, captionWidth: 150, waveMs: 2000, wavePeriodMs: 6000,
  // T123: one eased step, with a beat at home after the question clears.
  stepMs: 900, crewHoldMs: 1000, hop: { queue: .16, risePx: 8, frames: 18 }, stageInset: 8, moreRoom: 28, crewTile: 12,
  stripTile: { left: 4, pitch: 17, size: 15, barGap: 2, barHeight: 2, barStep: 2 },
  // REC-0.10.1, band-62.png: the glass is 184 px outside its two 1 px edges.
  glassHeight: 184, paddingPx: 12, borderPx: 1, columnPx: 160, columnGap: 16,
  topPx: 6, // Vertical padding draws in half rows, so the old 0.6-row paddingY gave 6 px.
  rowFootPx: 3, // The bottom row's foot is this far above the glass edge, including the border.
  rowDrop: 13, // The stage retains the clearance set by the first bottom-row drop.
  statusGapPx: 16, statusClearancePx: 2, statusMaxWidthPx: 10_000, workingStatus: 'working',
  helperDrop: 6, // The helpers and their floor drop by this many pixels.
  captionHeight: 14, helperHeight: 20, helperGap: 4, helperScale: 2, slotPitch: 40,
  crewSeatTileX: 1, crewStageTileX: 23,
  seatInset: 14, stageSeatInset: 4,
  framePx: { compact: [44,32], narrow: [120,61] },
  compactSeat: { x: 11, y: 11, scale: 2 },
  tileTrip: { keyTimes: '0;.3;.6', firstFraction: .4, firstTargetX: 110, handX: 112, risePx: [1,10,22] },
  handoverMs: 1000, handoverContact: '.9', dotMs: 500, peerChangeMs: 300,
  compact: 'Small', details: 'Details', finished: 'finished', lamp: '●',
  waits: (n: number) => n === 0 ? 'none wait' : `${n} wait`,
  more: (n: number) => `+${n}`,
  moreWidth: (n: number) => n < 10 ? 14.1 : 20.3, // The count's measured width at 11.5 px (text-width.ts), so it keeps its place beside a held seat.
  recipient: 'the chat that asked',
  slotFeedInset: 10,
} as const

export const bandHelperStrip = {
  columns: 88, scales: [1, 4], cardPx: 150, seekMs: 850,
  title: 'T222 · Scribe and tester in the band',
  usage: 'Usage: node tools/strip-t222.mjs <main source root>',
  main: 'Main', branch: 'Branch', still: 'Motion off', motion: 'Motion frame',
} as const

/** T329: the strip page for the Foreman's and the Scribe's held profiles (tools/strip-t329.mjs). `?seek=1.8` holds every picture at that second. */
export const heldStrip = {
  columns: 88, scales: [1, 4], cardPx: 150,
  title: 'T329 · The Foreman and the Scribe hold their things',
  chats: ['Foreman Clawd', 'Scribe Clawd'],
  states: [['Standing', 'waiting-on-you'], ['At work', 'working'], ['Asleep', 'idle']],
  band: 'The band', crew: 'Crew, at its real size', still: 'motion off',
} as const

export const deployWait = {
  beatMs: 100,
  raiseMs: 300, riseMs: 400,
  turnMs: 600, turnAtMs: [0, 200, 300, 400, 600],
  squaresMs: 2000, squareFadeInBeats: 3, squareFadeOutBeats: 4, glanceEveryMs: 12000, glanceMs: 500,
  calmAfterMs: 10 * 60 * 1000,
  tickMs: 500, reachMs: 300, pullMs: 300, happyMs: 1000, fadeMs: 300,
  landingWindowMs: 10_000,
  landingTopPx: 4,
  tick: { popPx: [14, 18, 16], radius: .8, ringStroke: .3, checkStroke: .32 },
  compact: { tickInsetPx: 2, tickPopPx: [9, 12, 10] },
  beamFade: { start: 0, knee: .12, bright: .75, dim: .1, end: 1 },
  armFadeUnits: 1, armStroke: 1.1, suckerRadius: .22,
} as const
export const deployLandedMs = deployWait.tickMs + deployWait.reachMs + deployWait.pullMs
export const deployTotalMs = deployLandedMs + deployWait.happyMs + deployWait.fadeMs

// NorthStar.dc.html: stage headings above the tracks.
export const stageWords: Record<Stage, string> = { idea: 'IDEA', building: 'BUILDING', ready: 'READY', uat: 'UAT', live: 'LIVE' }
// NorthStar.dc.html: nine tool lamps; TOOLS/REL family on the doing line.
export const toolWords: Record<ToolFamily, string> = {
  you: 'You', skills: 'Skills', memory: 'Memory', model: 'Model', files: 'Files',
  shell: 'Shell', network: 'Network', browser: 'Browser', agents: 'Agents',
}
export const words = {
  thinking: 'thinking', idle: 'idle', failed: 'failed', // LAYOUT.md section 15: a sub-agent's two lines.
  thisChat: 'this chat', // NorthStar.dc.html: train flag and signal-box name.
  allClear: 'Nothing waiting', // NorthStar.dc.html: renderVals c.need, lever panel.
  nothingNeedsYou: 'nothing needs you', // NorthStar.dc.html: renderVals c.clear, lever panel.
  separator: ' · ', // NorthStar.dc.html: counts line, doing line and TOOLS.on.
  emptyLog: 'no answers yet today', // NorthStar.dc.html: empty log below the sub-agents.
  justNow: 'just now', // NorthStar.dc.html: renderVals log.r0.ago.
  denied: 'denied', // NorthStar.dc.html: general's answered caption.
  carriesOn: 'carries on without it', // NorthStar.dc.html: general's second answered line.
  done: 'done', // NorthStar.dc.html: worktree's caption.
  allowed: 'Allowed', // NorthStar.dc.html: s-push answer.
  notCommitted: 'not committed', // 15 November: beside the dashed join of uncommitted work's rail.
} as const

// NorthStar.dc.html: D.answers; renderVals shortens Mock-up first in the log.
export const answerWords: Record<Answer['is'], string> = {
  go: 'Go', 'mock-up': 'Mock-up first', later: 'Later', no: 'No',
  allow: 'Allow', deny: 'Deny', build: 'Build', drop: 'Drop',
}
export function logAnswer(answer: Answer['is']): string {
  return answer === 'mock-up' ? 'Mock-up' : answerWords[answer] // NorthStar.dc.html: renderVals log.ans.
}

/** LAYOUT.md §12: elapsed milliseconds, always rounded down; short for states/log, long for durations/titles. */
export function age(elapsedMs: number, form: 'short' | 'long'): string {
  if (elapsedMs < thresholds.minuteMs) return words.justNow
  if (elapsedMs < thresholds.hourMs) return `${Math.floor(elapsedMs / thresholds.minuteMs)}${form === 'short' ? 'm' : ' min'}`
  if (elapsedMs < thresholds.dayMs) return `${Math.floor(elapsedMs / thresholds.hourMs)}h`
  const days = Math.floor(elapsedMs / thresholds.dayMs)
  return `${days} ${days === 1 ? 'day' : 'days'}`
}

/** LAYOUT.md §12: caller supplies long form without "ago". */
function withAgo(ageText: string): string {
  return ageText === words.justNow ? ageText : `${ageText} ago`
}

/** LAYOUT.md §12: long form plus "ago" for timestamps, except "just now". */
export function ageAgo(elapsedMs: number): string {
  return withAgo(age(elapsedMs, 'long'))
}

/** LAYOUT.md §12: caller supplies short form without "ago". */
export function stopped(ageText?: string): string {
  return ageText === undefined ? 'stopped' : `stopped ${ageText}` // NorthStar.dc.html: cap-applead, cap-platlead, general caption.
}

/** A start time nobody knows (an older mod wrote 0) has no age: never "just now", never days since 1970. */
export function ageSince(since: number | undefined, now: number, form: 'short' | 'long'): string | undefined {
  return since === undefined ? undefined : age(now - since, form)
}

export function counts(stoppedCount: number, waitingCount: number) {
  const total = stoppedCount + waitingCount
  return total === 0
    ? { need: words.allClear, stopped: '', sep: '', wait: '', clear: words.nothingNeedsYou }
    : {
      need: `${total}${total === 1 ? ' needs you' : ' need you'}`, // NorthStar.dc.html: renderVals c.need.
      // NorthStar.dc.html: renderVals c.stopped. A count of none is left out: "0 stopped" in red read as trouble.
      stopped: stoppedCount ? `${stoppedCount} stopped` : '',
      sep: stoppedCount && waitingCount ? words.separator : '',
      wait: waitingCount ? `${waitingCount} can wait` : '', // NorthStar.dc.html: renderVals c.wait.
      clear: '',
    }
}

export function countsLine(stoppedCount: number, waitingCount: number): string {
  const c = counts(stoppedCount, waitingCount)
  return c.stopped + c.sep + c.wait + c.clear
}

/** LAYOUT §13 and §15: one source for panel, native narrow text, and alt. */
export function countWords(yard: Yard): { count: string; line: string; stopped: string; wait: string } {
  const pending = yard.decisions.filter(d => !d.answer)
  const stopped = pending.filter(d => d.isBlocking).length
  const c = counts(stopped, pending.length - stopped)
  return { count: c.need, line: c.stopped + c.sep + c.wait + c.clear, stopped: c.stopped, wait: c.wait }
}

/**
 * The header ("2 need you · 2 stopped" did not say which two or what to do):
 * one line per asking chat, its short name, then what it asks, stopped chats first, then oldest.
 * A chat asking twice shows its oldest question and "+1". A decision with no asker stands alone.
 */
export type NeedLine = { key: string; who: string; what: string; isBlocking: boolean; decision: string }
export function needLines(yard: Yard): NeedLine[] {
  const open = yard.decisions.filter(d => !d.answer && d.settledAt === undefined)
    .sort((a, b) => Number(b.isBlocking) - Number(a.isBlocking) || a.since - b.since)
  const names = new Map(yard.actors.map(a => [a.id, a.name]))
  const byChat = new Map<string, Decision[]>()
  for (const d of open) byChat.set(d.askedBy ?? d.id, [...(byChat.get(d.askedBy ?? d.id) ?? []), d])
  return [...byChat].map(([key, ds]) => {
    const d = ds[0], name = d.askedByName ?? names.get(d.askedBy ?? '')
    const short = name?.includes(":") && name.split(":")[0].trim() ? name.split(":")[0].trim() : name?.trim()
    return { key, who: short ? `${short}: ` : '', what: d.title + (ds.length > 1 ? ` +${ds.length - 1}` : ''), isBlocking: ds.some(x => x.isBlocking), decision: d.id }
  })
}
/** The header shows this many lines; the rest are counted. */
export const needLinesShown = 3
export function needMore(count: number): string {
  return `+${count} more in the menu below` // the menu under the picture lists every open decision
}
export function needTitle(line: NeedLine): string {
  return `${line.who}${line.what}${line.isBlocking ? ' It has stopped until you answer.' : ''} Press to answer.`
}

export const narrowHint = 'No room to draw here. Widen the pane to see the picture.' // LAYOUT §13.

/** LAYOUT §15, The mod's own words (including the command and pane label). */
/** DESIGN §6 rule 5: the name of the see-through hover layer over the picture. */
export const hoverAlt = 'Rest the pointer on a part of the yard to read about it.'

export const mod = {
  name: 'Oh My Clawd',
  command: '/clawd',
  description: "Your repository as a live picture beside the chat: each piece of work is a car in its lane, each chat is a Clawd critter riding its car, and every decision waiting on you shows as a question.",
  commandDescription: 'Show this repository as a live picture beside the chat',
  opened: 'Oh My Clawd is open beside the chat.',
  unavailable: 'Leaves on the line: Oh My Clawd could not be shown here.',
  // The engine says "no-surface" when the chat has nothing to draw on; that is not an error, so no raw reason.
  noSurface: "Oh My Clawd can't draw in this chat right now: open it in the app, or start a new chat.",
  terminal: 'Oh My Clawd is a picture, and a terminal shows only text. Open this chat in the Claude desktop app to see it.',
  alt(yard: Yard): string {
    const { count, line } = countWords(yard)
    return `${count}: ${line}. The picture shows this repository's work: each lane is a row, each piece of work a car, each decision waiting on you a question.`
  },
} as const

export function filesChanged(count: number): string {
  return `${count} ${count === 1 ? 'file' : 'files'} changed` // NorthStar.dc.html: worktree caption/title, with grammatical number.
}
export function stale(count: number): string {
  return `Stale ${count}` // NorthStar.dc.html: stale siding label.
}
export function staleTitle(count: number, trunk: string): string {
  return `Stale: ${count} ${count === 1 ? 'branch' : 'branches'} untouched for more than ${thresholds.staleDays} days and far behind ${trunk}`
}
export function paused(count: number): string {
  return `Paused · ${count} ${count === 1 ? 'branch' : 'branches'}` // NorthStar.dc.html: paused lane caption, with grammatical number.
}
export function pausedTitle(lane: string, count: number): string {
  return `${lane} is paused. ${count} ${count === 1 ? 'branch' : 'branches'}.` // NorthStar.dc.html: paused lane title, with grammatical number.
}
export function remoteAge(elapsedMs: number): string {
  return `remote as of ${ageAgo(elapsedMs)}` // NorthStar.dc.html: bottom-left footer; LAYOUT.md §12 long plus "ago".
}
export function behindRemote(trunk: string, commits: number): string {
  return `${trunk} ${commits} ${commits === 1 ? 'commit' : 'commits'} behind remote`
}

export function ideaTitle(title: string): string {
  return `${title}. An idea with no branch yet.` // NorthStar.dc.html: i-A5 title.
}
/** LAYOUT.md §15: ordered train hover clauses, using only observed data. */
/** The main checkout (15 November): the trunk itself with changes in it, named for what it is. */
export function checkoutName(trunk: string): string { return `${trunk} checkout` }
export function checkoutOpener(trunk: string): string { return `The main checkout, on ${trunk} itself: not a piece of work` }
export const pendingJoinTitle = 'Not committed yet. It joins the branch when the work is committed.'

export function trainTitle(work: Work, actor: Actor | undefined, now: number): string {
  if (actor?.status === 'failed') actor = undefined
  const branches = work.branches, branch = branches[0]
  const merged = work.stage === 'uat' && branches.length > 0
  const parts = [branches.length === 2
    ? `One stack, two branches: ${branches[1].name} is built on top of ${branch.name}.`
    : branches.length > 2 ? `One stack, ${branches.length} branches. From the front: ${branches.map(b=>b.name).join(', ')}.`
    : `${work.title}.`] // LAYOUT.md §15: opener includes blanked names.
  const commits = branches.reduce((n,b)=>n+b.ahead,0)
  if (merged) parts.push('Merged, in UAT.')
  else if (commits > 0) parts.push(`${commits} ${commits === 1 ? 'commit' : 'commits'} not on main yet${branch.cutAt === undefined ? '' : `, cut ${ageAgo(now-branch.cutAt)}`}, ${branch.merge === 'clean' ? 'merges clean' : branch.merge === 'conflict' ? 'would not merge clean' : 'merge not checked yet'}.`)
  const changes = branches.reduce((n,b)=>n+b.uncommitted,0)
  if (changes) parts.push(`${changes} ${changes === 1 ? 'change' : 'changes'} not committed${branches.every(b=>b.ahead===0) ? ', no commits yet' : ''}.`)
  if (!actor) { if (!merged) parts.push('No chat seen.') }
  else if (actor.status === 'working') {
    if (actor.kind === 'this-chat') parts.push('Driven by this chat, working now.') // LAYOUT.md §15: this chat.
    else if (actor.doing) parts.push(`${actor.name} is working. ${toolWords[actor.doing.tool]}: ${actor.doing.label}.`) // LAYOUT.md §15: working chat.
  } else if (actor.status === 'idle') parts.push(actor.statusSince === undefined ? 'A chat is there, idle.' : `A chat is there, idle ${age(now-actor.statusSince,'long')}.`) // LAYOUT.md §15: idle duration, when known.
  else if (actor.status === 'done') parts.push(`${actor.name} is done.`)
  const updates = branches.flatMap(b=>b.updatedAt === undefined ? [] : [b.updatedAt])
  if (!merged && !actor && updates.length) parts.push(`Last change ${ageAgo(now-Math.max(...updates))}.`)
  if (branches.length === 1) parts.push(`Branch ${branch.name}.`) // LAYOUT.md §15: one-branch ending.
  return parts.join(' ')
}
/** LAYOUT.md §12: caller supplies long form without "ago" for the idle duration. */
export function uncommittedTitle(title: string, changes: number, idleAge?: string, ahead = 0): string {
  return `${title}. ${changes} ${changes === 1 ? 'change' : 'changes'} not committed${ahead === 0 ? ', no commits yet' : ''}.${idleAge === undefined ? '' : ` A chat is there, idle ${idleAge}.`}`
}
export function stackTitle(top: string, bottom: string, count = 2, hasDriver = false): string {
  return [count === 2 ? `One stack, two branches: ${top} is built on top of ${bottom}.` : '', hasDriver ? '' : 'No chat seen.'].filter(Boolean).join(' ') // NorthStar.dc.html: stacked train title.
}
/** LAYOUT.md §12: caller supplies long form without "ago"; the builder adds it for the timestamp. */
export function readyTitle(title: string, commits: number, trunk: string, cutAge: string, clean = true): string {
  return `${title}. ${commits} ${commits === 1 ? 'commit' : 'commits'} not on ${trunk} yet, cut ${withAgo(cutAge)}${clean ? ', merges clean' : ''}.`
}
export function ownTrainTitle(title: string): string {
  return `${title}. Driven by this chat, working now.` // NorthStar.dc.html: t-landing title.
}
export function workingTitle(name: string, family: ToolFamily, label: string): string {
  return `${name} is working. ${toolWords[family]}: ${label}.` // NorthStar.dc.html: c-sitelead title.
}
export function workingTrainTitle(title: string, name: string, family: ToolFamily, label: string): string {
  return `${title}. ${workingTitle(name, family, label)}` // NorthStar.dc.html: Legal pages train title.
}
/** LAYOUT.md §12: caller supplies long form without "ago"; the builder adds it for the timestamp. */
export function unattendedTitle(title: string, lastAge: string): string {
  return `${title}. No chat seen. Last change ${withAgo(lastAge)}.` // NorthStar.dc.html: Notes: beta train title.
}
export function branchTitle(title: string, branch: string): string {
  return `${title}. Branch ${branch}.` // NorthStar.dc.html: t-gate title.
}
export function conflictTitle(a: string, b: string, file: string): string {
  return `Conflict: ${a} and ${b} both change ${file}. Git would not merge them cleanly.` // NorthStar.dc.html: clash title.
}
/** LAYOUT.md §12: caller supplies long form without "ago" for the idle duration. */
export function idleTitle(branch: string, idleAge?: string): string {
  return idleAge === undefined ? `A chat in ${branch}, idle.` : `A chat in ${branch}, idle ${idleAge}.` // NorthStar.dc.html: c-chrome title.
}
export function agentTitle(name: string): string {
  return `${name}, a sub-agent of this chat` // NorthStar.dc.html: c-general title.
}
export function doneAgentTitle(name: string, count: number): string {
  return `${agentTitle(name)}, is done. ${filesChanged(count)}.` // NorthStar.dc.html: c-worktree title.
}
export function helperTitle(name: string, work: string, family: ToolFamily, label: string): string {
  return `${agentTitle(name)}, helping on ${work}. ${toolWords[family]}: ${label}.` // NorthStar.dc.html: Explore handcar title.
}
export function yardmasterTitle(name: string, model?: string, contextPercent?: number): string {
  const detail = [model ? `Model ${model}` : '', contextPercent === undefined ? '' : `context ${contextPercent}%`].filter(Boolean)
  return `${name}, this chat, the yardmaster.${detail.length ? ` ${detail.join(', ')}.` : ''}`
}
export function helperLineTitle(name: string): string {
  return `${agentTitle(name)}, keeps working in the background.` // NorthStar.dc.html: wr-explore title.
}
export function ownLineTitle(work: string): string {
  return `This chat is working on ${work}.` // NorthStar.dc.html: wr-landing title.
}
export function releaseLineTitle(lane: string): string {
  return `This chat is doing the release for ${lane}.` // NorthStar.dc.html: wr-rel title.
}
export function stationTitle(lane: string, stage: 'uat' | 'live'): string {
  return `${lane} ${stage === 'uat' ? 'UAT' : 'live'}` // NorthStar.dc.html: App station titles.
}
export function emptyUatTitle(lane: string): string {
  return `${stationTitle(lane, 'uat')}: nothing new, the same as live.` // NorthStar.dc.html: Website UAT title.
}
/** LAYOUT.md §12: caller supplies long form without "ago"; the builder adds it for the timestamp. */
export function deployedTitle(lane: string, version: string, deployedAge: string): string {
  return `${stationTitle(lane, 'live')}: ${version}, seen deployed ${withAgo(deployedAge)}.` // NorthStar.dc.html: Website live title.
}
/** LAYOUT.md §12: caller supplies long form without "ago"; the builder adds it for the timestamp. */
export function actionsTitle(lane: string, runAge: string, checks: 'passed' | 'failed' | 'pending' = 'passed'): string {
  return `${stationTitle(lane, 'live')}: GitHub Actions on merge. Last run ${withAgo(runAge)}, ${checks === 'pending' ? 'still running' : checks}. No UAT, by design.`
}
export function allowTitle(subject: string): string {
  return `Allow ${subject}?`
}
export function allowQuestion(what?: string): string {
  // LAYOUT.md section 15; NorthStar.dc.html: general question and D permission tickets.
  return what && what.length <= thresholds.allowWhatLength ? `Allow ${what}?` : 'Allow?'
}
export function doing(family: ToolFamily, label: string): string {
  return toolWords[family] + words.separator + label // NorthStar.dc.html: doing line under the yardmaster.
}
export function onWork(work: string, helper: string): string {
  return `on ${work} · ${helper} alongside` // NorthStar.dc.html: TOOLS.on.
}
export function onRelease(version: string, lane: string, helper: string): string {
  return `on ${version}, ${lane} lane · ${helper} alongside` // NorthStar.dc.html: REL.on.
}

// NorthStar.dc.html: D.what in the three answer rows.
export function logSubject(answer: Answer): string {
  return answer.subject ?? ''
}
// LAYOUT.md §15: state now, never a previous decision.
export function chatTitle(actor: Actor, now: number): string | undefined {
  if (actor.status === 'working') return actor.doing ? workingTitle(actor.name,actor.doing.tool,actor.doing.label) : `${actor.name} is working.`
  if (actor.status === 'waiting-on-you') return `${actor.name} has stopped and waits on you.`
  if (actor.status === 'done') return `${actor.name} is done.`
  if (actor.status === 'idle' && actor.branch) return idleTitle(branchName(actor.branch),ageSince(actor.statusSince,now,'long'))
}
export function overflowCount(count: number): string { return `+${count} more` }
/** T538: the count over a tiny car. */
export function tinyCount(count: number): string { return `+${count}` }
export function overflowTitle(titles: string[]): string { return `No room to draw: ${titles.join(', ')}.` }
// A quiet yard: a train with no room is a small wagon; its hover text is the train's, then this.
export function parkedTitle(trainTitle: string): string { return `${trainTitle} Drawn small: no room for its nameplate.` }
// NorthStar.dc.html: branch names on the stacked train and chrome hover.
export function branchName(name: string): string { return name.split('/').at(-1)! }
// 0.9.11: git's own merge question names the branch, so the band row says which one ("Merge with · Merge? · Website" named none); the first part stays the train's title, which the log's subject reads.
export function mergeTitle(trainTitle: string, branch: string): string { return `${trainTitle} · Merge? · ${branchName(branch)}` }
// NorthStar.dc.html: clash caption removes the leading public directory.
export function clashFile(file: string): string { return file.split('/').slice(-2).join('/') }
// One cross can stand for several conflicts: the first file, then how many more.
export function clashWords(file: string, more: number): string { return more > 0 ? `${clashFile(file)} +${more}` : clashFile(file) }
// NorthStar.dc.html: s-A5, s-A4, s-rel, s-push questions/answers.
export function signalWords(decision: Decision): string {
  if (decision.answer) return decision.answer.is === 'allow' ? words.allowed : answerWords[decision.answer.is]
  if (decision.asks === 'allow') return allowQuestion(decision.what)
  return questionWords.get(decision.asks) ?? 'Question'
}

// LAYOUT.md section 15: nothing falls back to another kind's words.
const questionWords = new Map<string, string>([
  ['merge', 'Merge?'], ['release', 'Release?'], ['mock-up', 'Mock-up?'],
  ['build', 'Build?'], ['drop', 'Drop?'], ['answer', 'Answer?'], ['start', 'Start?'],
])
// LAYOUT.md section 15: shortened nameplates and the single counted carriage.
export const ellipsis = '…'
export const t186Still = { sizes: [[1068, 320], [1650, 330]], time: 4, usage: 'Usage: node tools/strip-t186.mjs <out dir>' } as const
export const t188Still = {
  columns: 3, zoom: 3, headingHeight: 44, cropHeight: 88, feetInset: 36,
  bodyWidth: 11, bodyHeight: 8, title: 'T188 · One helper, one clock',
  tickets: 'Tickets', yard: 'Yard', file: 't188.html',
  usage: 'Usage: node .codex-brief/stage-t188.mjs <outdir>', missing: 'The still needs all three panes.',
} as const
export const quoteAnswer = (label: string): string => '“' + label + '”'

/** Whitespace tidied, then cut at the last whole word that fits `most` characters (the mark included), and marked: a title never ends mid-word without saying so (T82). */
export function clip(value: unknown, most: number): string {
  const said = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
  if (said.length <= most) return said
  const room = said.slice(0, most - 1)
  // A cut that lands exactly on a word end keeps that word; otherwise back up to the last space (a single huge word is cut hard).
  const head = said[most - 1] === ' ' ? room : room.includes(' ') ? room.slice(0, room.lastIndexOf(' ')) : room
  return `${head.trimEnd().replace(/[,;:.\-–—]+$/, '')}${ellipsis}`
}
export function carriageCount(count: number): string { return `+${count}` }
// LAYOUT.md section 15: the entire allowed unread vocabulary, never free prose.
export const unreadPhrases = ['checks not read'] as const
export const unreadItemLimit = 40
export const remoteNotFetched = 'remote not fetched yet'
export const firstStartWords = {
  outside: {
    head: 'No Git here yet',
    body: [
      "Oh My Clawd draws a project's Git history, and this folder has none.",
      '1. Ask this chat to set up Git in this folder and make a first commit.',
      '2. The yard draws itself once that commit exists. Nothing to reload.',
    ],
    tool: 'Not done: this folder has no Git repository yet. Set up Git here (git init, then a first commit) and try again.',
  },
  folder: (cwd: string) => `Folder: ${cwd}`,
  wrongFolder: "Wrong folder? Open the chat in your project's folder instead.",
  empty: {
    head: 'One commit to go',
    body: [
      'Git is set up here, but nothing is committed yet.',
      'Make the first commit and the yard draws itself. Nothing to reload.',
    ],
    tool: 'Not done: this repository has no commit yet. Make the first commit and try again.',
  },
  unborn: 'Git is set up here, but nothing is committed yet. Make the first commit and the yard fills in.',
} as const
export const readWords = {
  couldNotRead: 'Could not read this repository.',
  outside: 'This folder is outside a Git repository.',
  gone: 'This folder is gone. Its worktree may have been removed.',
  gitExit: (code: number) => `Git exited with code ${code}.`,
  git: (why: string) => `Git read failed: ${why}`,
  store: (why: string) => `Store read failed: ${why}`,
  changed: 'The store changed during the read.',
  noBranch: 'no branch to measure against yet',
  noPlace: 'git did not report the repository folders',
  oldGit: 'this git is older than 2.41, so ahead and behind are counted one branch at a time',
  olderNotTested: (count: number, trunk: string) => `${count} older branches were not tested against ${trunk}`,
  noScratch: 'merges not tested: no scratch folder',
  detachedEdits: (count: number) => `${count} ${count === 1 ? 'detached worktree has' : 'detached worktrees have'} edits`,
  mergeDriver: 'merges not tested: this repository sets up its own merge driver',
  scratchInside: 'merges not tested: the temporary folder is inside this repository',
  oldMergeTree: 'merges not tested: this git is older than 2.38',
  mergeFailed: 'some merges not tested: git could not try them',
  partialClone: 'some changed files not read: this is a partial clone',
  unlistedConflict: 'a renamed folder',
}
export const trackWarnings = {
  invalidJson: 'the lanes file (tracks.json) is not valid JSON',
  noLanes: 'the lanes file (tracks.json) names no lanes',
} as const
// Build 3: a repository with no remote has nothing to fetch.
export const noRemote = 'no remote: local only'
export function worktreesNotRead(count: number): string {
  return `${count} worktrees not read`
}
export function knownUnread(items: string[]): string[] {
  return items.filter(item => {
    if (item.length>unreadItemLimit) return false
    if (unreadPhrases.some(phrase=>phrase===item)) return true
    const match=/^([1-9]\d*) worktrees not read$/.exec(item)
    return Boolean(match && Number.isSafeInteger(Number(match[1])) && worktreesNotRead(Number(match[1]))===item)
  })
}
export function unreadSummary(items: string[]): string {
  return items[0]+(items.length>1?`${words.separator}+${items.length-1} more`:'')
}
export function unreadTitle(items: string[]): string { return items.join(words.separator) }
export function panelQuestion(decision: Decision): string {
  return signalWords(decision)
}

// LAYOUT section 15: other decisions holding the same train.
export function heldSignalWords(decision: Decision, count: number): string {
  return signalWords(decision)+(count>1 ? ` +${count-1}` : '')
}

/**
 * Build 5, answering in the pane: the ticket and the menu under the picture.
 */
export const answering = {
  menu: 'Waiting on you',
  // T96: the side Yard's rows already say what waits, so its menu is one quiet line; a press opens the next question.
  menuNext: (count: number) => `${count} ${count === 1 ? 'question' : 'questions'} waiting on you ›`,
  // Under the pane, to the person. The answer stays right after the colon.
  sent: (choice: string, how?: string) => `Answered: ${choice}. The chat that asked has been told.${how === undefined ? '' : ` (${how})`}`,
  notSent: (choice: string, why?: string) => `Answered: ${choice}. But the chat that asked could not be told${why === undefined ? '.' : ` (${why}).`}`,
}

/**
 * The ticket, in the order it reads. The person could read a
 * ticket and still not know what to do, so it leads with two plain things: what you are deciding
 * (the title), then what each answer sets off. The technical why waits behind Details.
 */
/** What a chat is told to do for a production yes: a question card in its own chat, and only the person's own click on it counts. Oh My Clawd runs nothing itself. */
const CARD_PRODUCTION = (title: string): string =>
  `Put a question card to the person in this chat (the question tool), Yes / No, naming the action: "Are you sure you want to put this live in production: ${title.replace(/\?$/, '')}?" ` +
  'Go live only if they click Yes on that card; nothing typed or pressed elsewhere is a yes. Oh My Clawd runs nothing itself.'

export const ticket = {
  /** Between an answer and what it sets off: "Go → the Platform lead deploys it tonight". */
  arrow: ' → ',
  /** A production decision has no outcome rows: one plain line says how the yes is given instead. */
  production: 'This goes live, so the yes is a click on a question card in the asking chat, not a press here.',
  stopped: 'Its work waits until you answer.',
  changed: 'Things have changed since this was asked.',
  inChat: 'Answer this one in the chat that asked.',
  /** An answered decision that waits only on git: a status, not a question. */
  given: (choice: string) => `${choice} given \u00b7 waiting for the merge`,
  // DESIGN.md section 7: who asked, and that nothing is run from here; the outcome rows say what happens.
  asked: (ago: string, name?: string) => `${name === undefined ? 'Asked' : `${name} asked`} ${ago} · nothing runs from here.`,
  showDetails: 'Details ▸',
  hideDetails: 'Details ▾',
  close: 'Close',
} as const

/** Native controls on the Yard's decision card. Allow two pane rows per flex line. */
export const decisionCard = { columns: 50, controlGap: 1, rowsPerControlLine: 2, labelSize: 13.5, labelWeight: 400, signalGap: 1 } as const

/** DESIGN §6 rule 7: every press says what it will do before it happens, in its hover. */
export const press = {
  /** A signal's hover: its titles, or several held at one signal. */
  signal: (titles: string) => `Press to open the ticket: ${titles}`,
  lever: (title: string) => `Press to open the ticket: ${title}`,
  clash: (title: string) => `${title} Press to copy this clash as one line.`,
} as const

/** T492 (P49): what a screen reader says for an unseen press over a picture, where the drawing holds the words. None of it is drawn. */
export const pressNames = {
  ticket: (name: string) => `${name}: show its card`,
  waits: (name: string) => `${name}: show what it waits on`,
  list: 'Show the tickets this count hides',
  closeList: 'Close the list',
  chats: (count: string) => `${count}: show the chats it hides`,
  clash: (a: string, b: string) => `Copy the clash between ${a} and ${b} as one line`,
  decision: (title: string) => `${title}: answer`,
} as const

/** T93: an MCP tool's name as words ("mcp__ccd_session_mgmt__archive_session" is "Archive session"); a built-in tool keeps its name. */
export function toolName(tool: string): string {
  const own = /^mcp__.+?__(.+)$/.exec(tool)?.[1]
  if (own === undefined) return tool
  const words = own.replace(/[_-]+/g, ' ').trim()
  return words === '' ? tool : words[0]!.toUpperCase() + words.slice(1)
}

export const closeIdPrefixLength = 32

/**
 * What the ask and close tools answer the chat that called them. A model reads these, and the
 * person sees them in the transcript. "Filed decision <id>", "Not filed:", "Closed decision <id>"
 * and "Not closed:" carry the outcome exactly, and every instruction stays plain; the railway
 * is only the opening and the reason.
 */
export const toolSaid = {
  filed: (id: string, title: string, options: readonly string[]) =>
    `Filed decision ${id} for the person: "${title}", answers ${options.join(' / ')}. It shows in Oh My Clawd in every chat on this repository. ` +
    'The answer will arrive in this chat as a message. If nothing else can be done without it, end your turn now and wait for the answer; do not ask the same thing again in prose. ' +
    `If the person answers in the chat instead, close it with the close tool (id ${id}).`,
  filedProduction: (id: string, title: string, button: string) =>
    `Filed, and locked. Filed decision ${id} for the person as a production decision: "${title}". The pane will not take the yes for it: it offers only "${button}". ` +
    `${CARD_PRODUCTION(title)}`,
  /** What the ask and ticket tools tell a chat that puts up a start card: it files one `start` signal beside it, so the card never waits unseen. */
  startCard:
    'Whenever you put up a start card (start_session), also file an ask with asks "start" and a title naming what the card starts, in the same turn, so the person sees in Oh My Clawd that a card waits in your chat. ' +
    'Do not offer answers for it: its one button, "Open it", only says where the card is. Close it with the close tool once the card has been clicked or dismissed. ',
  notFiledLog: 'Not filed: Oh My Clawd could not write its decision log. Ask the person in the chat instead.',
  notFiled: 'Not filed: Oh My Clawd could not file it. Ask the person in the chat instead.',
  notFiledWhy: (why: string): string => ` The jam: ${why.replace(/\s+/g, ' ').slice(0, 160)}`,
  closed: (id: string, reason: string) => `Closed decision ${id}: ${reason}. It leaves Oh My Clawd in every chat on this repository.`,
  closeNeedsId: "Not closed: give the decision's id.",
  closeUnknown: (id: string) => `Not closed: there is no decision ${id} in this repository's log.`,
  closeAmbiguous: (id: string, matches: readonly string[]) => `Not closed: ${id} matches more than one open decision. Matching ids: ${matches.join(', ')}.`,
  closeSettled: (id: string) => `Not closed: decision ${id} is already settled.`,
  notClosedLog: 'Not closed: Oh My Clawd could not write its decision log.',
  notClosed: 'Not closed: Oh My Clawd could not close it.',
}

/**
 * A model reads these receipts. Keep the decision id when supplied, the quoted title and the
 * person's exact answer. Our own words never say "go" because the answer may be No or Later.
 * A formatted note includes its leading space.
 */
export const told = {
  answered: (id: string, title: string, choice: string, note = '') =>
    `Oh My Clawd: answer noted. The person answered decision ${id} ("${title}"): ${choice}.${note} Confirm it to the person in one short line, then act on it.`,
  // A decision the Yard raised from git: nobody asked for it, so the chat acts only as its own instructions allow.
  answeredFromGit: (title: string, choice: string, note = '') =>
    `Oh My Clawd: answer noted. The person answered "${title}": ${choice}.${note} Oh My Clawd changes nothing itself; act on it only as your own instructions allow.`,
  // Production: plain on purpose. The signal stays red until the person clicks Yes on a question card in the chat.
  production: (id: string, title: string, button: string) =>
    `Oh My Clawd: hold: decision ${id} ("${title}") is a production decision, and the person pressed "${button}" in Oh My Clawd. This is not a yes. ` +
    `${CARD_PRODUCTION(title)}`,
  note: (said: string) => ` Note: ${said}${/[.!?]$/.test(said) ? '' : '.'}`,
}

/**
 * T540: the one short line the person reads in the chat row for a prompt Oh My Clawd sent to a chat (`told`, `ticketTold`, and `noDrift`'s order, requestLiveCard and waitAttribution).
 * Only the row's drawing changes: the sent text, and so what the model reads, stays as it is above. Words settled by Half-Pixel (16 December).
 * No tick anywhere: "✓ No" reads as a yes. A merge, a release or a production press that would go ahead is not a yes yet, so its line says it still needs one.
 * `ticketId` is shown in brackets only where the sent text names a ticket. A decision's id is never shown.
 */
export const shortRow = {
  join: ' · ',
  /** The longest title or note; a longer one is cut at a word. The answer and the ticket number are never cut. */
  chars: 80,
  answered: (choice: string, title: string, ticketId?: string, note?: string): string =>
    `Answered: ${choice}${shortRow.join}${title}${shortRow.ticket(ticketId)}${note === undefined ? '' : `${shortRow.join}"${note}"`}`,
  needsYes: (title: string, ticketId?: string): string => `Still needs your Yes in this chat${shortRow.join}${title}${shortRow.ticket(ticketId)}`,
  parked: (title: string, ticketId: string): string => `Parked${shortRow.join}${title}${shortRow.ticket(ticketId)}`,
  dropped: (title: string, ticketId: string): string => `Dropped${shortRow.join}${title}${shortRow.ticket(ticketId)}`,
  startThis: (title: string, ticketId: string): string => `Go${shortRow.join}${title}${shortRow.ticket(ticketId)}`,
  ticket: (ticketId?: string): string => ticketId === undefined ? '' : ` (${ticketId})`,
  /** The presses on a merge that mean "go ahead", beside the yes words of `ticketApproval`. Any other choice on one shows in full. */
  mergeWords: /^(?:merge|release)\b/i,
}

/**
 * Backlog 13: the copied clash line's verdict, one per state the model names.
 */
export const clashVerdict = {
  conflict: 'real conflict',
  overlap: 'both edit it',
  uncommitted: 'both edit it, not committed yet',
  queued: 'not checked yet',
  cannot: "can't check from here",
  generated: 'rebuild after merge',
} as const

/**
 * A production decision's one answer in the pane. Its press tells the asking chat to ask in its own chat; the row already
 * names that chat, so the button does not (the long button was cut). The argument is kept for callers.
 */
export const productionAnswer = (_chat?: string): string => 'Ask me there'

/** Backlog 17: the ticket's link to the decision's row on the project's review page, its own muted last line. */
export const reviewRowLabel = 'Open in the review ↗'
/** T75, T462, T477: the label of an ask's link, on the card or in the band's question row. Only a mock-up ask's link is a mock-up; an ask with no kind is not. */
export const askLink = (asks: string | undefined, place: 'band' | 'card'): string =>
  asks === 'mock-up' ? (place === 'band' ? 'Mock-up ↗' : 'Open the mock-up ↗') : (place === 'band' ? 'Link ↗' : 'Open the link ↗')
/** T462: what the ask tool adds when a mock-up question carries no link. */
export const askNoLink = 'This mock-up question has no link. Add the mock-up\'s https link, so the person can open it from the question.'

/** Under the pane after a press on a clash's cross: the line, copied or there to select. */
export const clashCopy = {
  copied: (line: string) => `Copied to your clipboard: ${line}`,
  notCopied: (line: string) => `Couldn't reach the clipboard. Select the line to copy it: ${line}`,
}

/**
 * Backlog 19: the roles a chat's or sub-agent's title may start with, "<Role> <Name> Clawd: …".
 * The cast list comes from CLAUDE.md. Longest first is not needed: matched whole.
 */
export const ROLES = ['Director', 'Half-Pixel', 'Data', 'Janitor', 'Ticket', 'Picture', 'Lead', 'Explore', 'Review', 'Quality', 'Spikes', 'Release', 'Originator', 'Checker', 'Designer', 'Conductor', 'Maestro', 'Foreman', 'Scribe'] as const

/** T407: the role loop a crew role plays in a thinking gap, keyed by its cast role as it is written.
 * A role not listed (Director, Builder, Data, Picture, Explore, Half-Pixel...) keeps thinking; Gardener stays event-only. */
export const ROLE_LOOPS: Readonly<Record<string, NonNullable<Actor['move']>>> = {
  Janitor: 'sweep',
  Scribe: 'scribe', 'Facts Tally': 'scribe', Archivist: 'scribe',
  Tester: 'tester', Quality: 'tester', Foreman: 'tester',
  Review: 'guard',
  Fixer: 'medic',
  Release: 'launchmaster',
}

/**
 * Backlog 27, Snap to Director: the camera press, the snap tool's answers and the line the
 * Director reads beside the person's next message.
 * "Snapped" and "Not snapped:" carry the outcome exactly.
 */
export const snapWords = {
  /** The placeholder camera press at the right end of the header. */
  camera: 'Snap',
  cameraTitle: 'Snap what the pane shows, for the Director',
  /** Shown in the camera's place for SNAP_SAID_MS after a press. */
  snapped: (at: number) => `Snapped ${clockTime(at)}`,
  notSnappedShort: 'Snap failed',
  off: 'Oh My Clawd: not snapped, snaps are off. Turn on the "snaps" option of Oh My Clawd to save them.',
  noInbox: "Oh My Clawd: not snapped, it could not find the .claude folder to keep its snaps in.",
  notSnapped: 'Oh My Clawd: not snapped, it could not write the snap.',
  saved: (folder: string, hasPicture: boolean) =>
    `Oh My Clawd: snapped. Saved ${hasPicture ? 'what the pane shows and the yard it was drawn from' : 'the yard (the pane had not drawn in this chat yet, so there is no picture)'} to ${folder}. ` +
    "The Director is told about new snaps at the person's next message in the Oh My Clawd repository; there is nothing more to do here.",
  toolDescription:
    "Save a snap of this chat's Oh My Clawd pane for the Director: exactly what the pane drew last, the yard it was drawn from and the pane's size, " +
    "in one inbox outside every repository. Use it when the person says something about the pane (\"snap, the card overlaps\"); put their words in remark. " +
    'It changes nothing else. A snap cannot show the app\'s own hover callouts or button highlights.',
  remarkDescription: "The person's words about what they see, as they said them.",
} as const

/** How long "Snapped 14:32" stands in the camera's place. */
export const SNAP_SAID_MS = 2000

/** A time of day as the person reads it: 14:32. */
export function clockTime(at: number): string {
  const d = new Date(at)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * The one line handed to the Director beside the person's next message when snaps have come in.
 * Batches are snaps within ten minutes of each other; each says its time span, repositories and remarks.
 */
export function snapInboxLine(batches: readonly SnapBatch[], inbox: string): string {
  const count = batches.reduce((sum, batch) => sum + batch.snaps.length, 0)
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
  const each = batches.map((batch, at) => {
    const span = batch.from === batch.to ? clockTime(batch.from) : `${clockTime(batch.from)}–${clockTime(batch.to)}`
    const where = batch.repos.length === 0 ? '' : ` from ${batch.repos.join(', ')}`
    const remarks = batch.remarks.length === 0 ? 'no remarks' : `remarks: ${batch.remarks.map(r => `"${r}"`).join('; ')}`
    const folders = batch.snaps.length === 1 ? `folder ${batch.snaps[0].folder}` : `folders ${batch.snaps[0].folder} to ${batch.snaps.at(-1)!.folder}`
    return `Batch ${at + 1}: ${span}, ${plural(batch.snaps.length, 'snap', 'snaps')}${where}; ${remarks}; ${folders}.`
  })
  return (
    `Oh My Clawd snaps for the Director: ${plural(count, 'new snap has', 'new snaps have')} come in and need to be investigated further, in ${plural(batches.length, 'batch', 'batches')}. ` +
    `${each.join(' ')} They are in ${inbox}, one folder each (shown.svg is exactly what the pane drew, yard.json the model it was drawn from, snap.json the pane size, version and remark). ` +
    'Tell the person they have come in; investigate a batch as a whole, with a short-lived Darkroom Clawd, rather than snap by snap. They are now marked seen and will not be listed again.'
  )
}

// ---- Tickets to Ride, Slice 1 (steer by text) -------------------------------------
// Words only: nothing here is drawn. A model reads the tool and `told` lines, so
// the ids, titles and answers stay exactly where they are; the rest is the railway's voice.

/** What the ticket tool tells the model about itself: the protocol, so any chat knows it with no setup. */
export const ticketTool = {
  description:
    'Oh My Clawd tickets: one ticket per change, moving Idea, Mock-up, Approved, Building, Review, Live. ' +
    'The way of working: (1) when you plan, register each change with action "add" (title, lane, one plain why); ' +
    '(2) when you start work on one, "take" it and "link" its branch (cut the branch first); ' +
    '(3) when the person must choose, call the ask tool with ticket set to its id; ' +
    '(4) when the person answers in the chat instead, close the ask. Move the ticket when they explicitly approve advancing it. ' +
    '(5) "park" a ticket that waits (Later) and "drop" one that is dead (No). ' +
    '"take" hands a ticket over: any chat may take one, even while its owner is live, and the log records the hand-over; move, park, drop and link stay with the owner or the orchestrator. ' +
    "If you are this repository's orchestrator, say so once with \"orchestrate\": a pressed Go on a fresh idea comes to you, and you put up a start-this card (a session card, with the start_session tool) for the person to click. " +
    "The person's click on that card is the start, and never offer an answer such as \"Started it\", because a press cannot start a chat. " +
    toolSaid.startCard +
    'The stage is mostly worked out from git and the asks, so use "move" only when nobody can tell it (a mock-up was shown, a release went out).',
  action: "add (title, lane, why, ref), take, link (branch), move (stage), lane (lane: give a ticket its lane or change it), park, drop, orchestrate, waits (read only: the open asks, all or one ticket's with id), archive (id and reason), or sweep (read only: list candidates for archiving).",
  project: "For orchestrate, record the person's one-sentence answer about the project.",
  lanes: "For orchestrate, record the crew's lane names.",
  id: 'The ticket id, T12. Not for add: the tool gives the number.',
  title: `What the change is, in at most ${ticketNameLimit} characters of plain words. Put the rest in why.`,
  lane: "For add and lane: the lane that fits the work, by the lanes file's id or name. Required where the repository has lanes.",
  why: 'One plain sentence: why this change.',
  ref: "The row it stands for in the project's own list, such as SR6.",
  release: 'The release it is meant for, as a plain word (v0.9.0). Nothing checks it.',
  branch: 'For link: the branch, which must exist.',
  stage: 'For move: idea, mock-up, approved, building, review or live.',
  reason: 'A few words for park or drop. Required for archive.',
}

/** What the ticket tool answers the chat that called it. */
export const ticketSaid = {
  collision: (id: string, by: string) => `two tickets were filed as ${id} (the second by ${by})`,
  off: 'Tickets are off in this repository. The person switches them on with /clawd tickets on.',
  needsAction: 'No ticket action given. Use add, take, link, move, lane, park, drop, orchestrate, waits, archive or sweep.',
  needsTitle: 'Not added: a ticket needs a title in plain words.',
  longTitle: `A ticket name has at most ${ticketNameLimit} characters. Put the rest in why.`,
  needsId: (action: string) => `Not done: ${action} needs the ticket's id (T12).`,
  noSuchTicket: (id: string, known: readonly string[]) => `No ticket ${id} here. ${known.length === 0 ? 'There are none yet: add one.' : `Known: ${known.slice(0, 8).join(', ')}${known.length > 8 ? ', …' : ''}.`}`,
  noLanes: 'There are no lanes yet. To add them, create a tracks.json file in the repository root and give each lane a name in its tracks list.',
  unknownLane: (lane: string, known: readonly string[]) => `No lane "${lane}" in this repository. Lanes: ${known.join(', ')}.`,
  needsLane: (known: readonly string[]) => `Not done: give the lane that fits this work. Lanes: ${known.join(', ')}.`,
  laned: (id: string, lane: string) => `${id} is in the ${lane} lane now.`,
  ownedBy: (id: string, name: string) => `Not done: ${id} is owned by ${name}, who is still on it. If it is yours now, take it first; the orchestrator may act on it too.`,
  gone: (id: string, state: string) => `Not done: ${id} is ${state}. Move it to a stage to open it again.`,
  needsBranch: 'Not linked: link needs a branch name.',
  noSuchBranch: (branch: string) => `Not linked: there is no branch "${branch}" here. Cut it first, then link it.`,
  unknownStage: (word: string) => `Not moved: "${word}" is not a stage. The stages are idea, mock-up, approved, building, review, live.`,
  noIdentity: "Not done yet: the mod is still finding this chat's id. Make the same call again in a few seconds. If it fails twice more, tell the orchestrator at once which ticket and branch you work on; it links them for you.",
  repoNotRead: "Not done: the mod has not read this chat's folder as a Git repository. Type /clawd in this chat first, then try again. If you can't type it, tell the orchestrator at once which ticket and branch you work on; it links them for you.",
  sweepFolderChanged: "Not done: this chat's folder changed during the sweep. Nothing was written. Try again.",
  notWritten: 'Not done: the ticket log could not be written. Say it in the chat instead.',
  noRepo: "Not done: this chat's folder is not a Git repository the mod can read. Open a readable Git repository and try again.",
  failed: 'Not done: the ticket tool jammed.',
  added: (id: string, title: string, lane?: string) => `Ticket ${id} filed: "${title}"${lane === undefined ? '' : ` in ${lane}`}. It is at Idea. Take it and link its branch when you start work.`,
  taken: (id: string) => `You own ${id} now.`,
  linked: (id: string, branch: string) => `${id} is linked to ${branch}, and you own it. Its stage follows the branch.`,
  moved: (id: string, stage: string) => `${id} moved to ${stage}.`,
  parked: (id: string) => `${id} is parked: it waits, with Later.`,
  dropped: (id: string) => `${id} is dropped: it is off the board, with No.`,
  orchestrating: "You are this repository's orchestrator. A Go on a fresh idea will come to you.",
}

/** What the chats are told: the asker of a pressed answer, the owner of a parked or dropped ticket, the orchestrator of a Go. */
export const ticketTold = {
  // The person's pressed answer to a ticket's own decision: worded as the answer to the chat's own ask.
  answered: (ticketId: string, id: string, title: string, choice: string) =>
    `Oh My Clawd: answer noted. The person answered decision ${id} ("${title}"), your question for ticket ${ticketId}: ${choice}. Confirm it to the person in one short line. ` +
    'This is the answer to your own ask. Advance the ticket only when the person explicitly approves that step.',
  // D1: a merge or a release may be pressed, and is still confirmed with the person in a question card before anything runs.
  confirmFirst: (id: string, title: string, choice: string, ticketId?: string) =>
    `Oh My Clawd: hold at the points: the person pressed "${choice}" for decision ${id} ("${title}")${ticketId === undefined ? '' : ` on ticket ${ticketId}`} in Oh My Clawd. ` +
    `That is a merge or a release, so this is not the go-ahead yet. Put a question card to the person in this chat ("${title.replace(/\?\s*$/, '')}? Yes / No"), and only their click on that card runs it. Oh My Clawd runs nothing itself.`,
  parked: (id: string, title: string) => `Oh My Clawd: the person parked ticket ${id} ("${title}") with Later in Oh My Clawd. Stop work on it for now and leave it.`,
  dropped: (id: string, title: string) => `Oh My Clawd: the person dropped ticket ${id} ("${title}") with No in Oh My Clawd. Stop work on it, and close any ask you filed for it.`,
  // D6: neither a press nor the mod can start a chat; the orchestrator puts up a card and the person clicks it.
  startThis: (id: string, title: string, lane?: string, why?: string, key?: string) =>
    `Oh My Clawd: the person said Go on ticket ${id} in Oh My Clawd: "${title}"${lane === undefined ? '' : ` (lane ${lane})`}${why === undefined ? '' : `. Why: ${why}`}. ` +
    'You are the orchestrator, so start it: put up a "start this" session card for the person to click (the start_session tool, your own initiative; a pressed Go cannot start a chat by itself). ' +
    `The chat that starts it should take ${id} and link its branch with the ticket tool.` +
    (key === undefined ? '' : ` (start key ${key}). If you already put up a start card for start key ${key}, this is a repeat: do nothing more.`),
}

/** The orchestrator's hidden line: what the person answered while it was not looking, and to whom. */
export function ticketBriefing(rows: readonly { id: string; decision: string; choice: string; to: string; isDelivered: boolean }[]): string {
  const each = rows.map(row => `${row.id}${row.decision === '' ? '' : ` (${row.decision})`}: ${row.choice} to ${row.to}${row.isDelivered ? '' : ' (not delivered, owner gone)'}`)
  return `Oh My Clawd tickets: while you were not looking the person answered ${rows.length === 1 ? 'one question' : `${rows.length} questions`} from the pane or the band. ${each.join('; ')}. They are logged; act only if one needs you.`
}

/** `/clawd tickets`, the text list, and the typed twins. */
export const ticketList = {
  branchGone: 'its branch is gone: merged, or dropped?',
  branchOpen: (stage: string) => `marked ${stage}, but its branch is still open`,
  off: 'Tickets are off in this repository. Switch them on with /clawd tickets on.',
  noOrchestrator: 'No orchestrator yet: a chat should say so with the ticket tool (orchestrate), so a Go on an idea has somewhere to go.',
  switchedOn: 'Tickets are on in this repository. A chat registers them with the ticket tool; /clawd tickets lists them.',
  switchedOff: 'Tickets are off in this repository. Nothing was deleted: the log stays. A plain /clawd leaves them off; /clawd tickets on brings them back.',
  head: (open: number, waiting: number) => `${open} open ${open === 1 ? 'ticket' : 'tickets'}${waiting === 0 ? '' : `, ${waiting} waiting on you`}`,
  row: (t: { id: string; stage: string; title: string; owner?: string; waits?: string; age: string; unsure?: string; state?: string }) =>
    [t.id, t.stage + (t.state === undefined ? '' : ` (${t.state})`), t.title, t.owner === undefined ? 'no owner' : t.owner, t.waits === undefined ? undefined : `waits on you: ${t.waits}`, `${t.age} in stage`, t.unsure === undefined ? undefined : `unsure: ${t.unsure}`]
      .filter(part => part !== undefined).join(' · '),
  live: (count: number) => `${count} live (not listed)`,
  without: (count: number, stale = 0) =>
    (count === 0 ? 'Every branch in flight has a ticket.' : `${count} ${count === 1 ? 'branch' : 'branches'} in flight with no ticket.`) + (stale === 0 ? '' : ` · ${stale} stale`),
}

/** The empty board, in /clawd tickets and the Tickets tab: it says who acts. `orchestrator` is that chat's short name. */
export const ticketEmpty = (orchestrator?: string): string =>
  orchestrator === undefined
    ? "No tickets yet. Tell your main chat what you want built, and to say it's the orchestrator."
    : `No tickets yet. Tell ${orchestrator} what you want built.`

/** One section of every chat's system prompt where tickets are on: the tool exists, and the protocol in three lines. */
/** `ticket waits`: the open asks, read only. */
export const ticketWaits = {
  none: 'No open asks.',
  noneFor: (id: string) => `No open asks on ${id}.`,
  head: (n: number, id?: string) => `${n} open ${n === 1 ? 'ask' : 'asks'}${id === undefined ? '' : ` on ${id}`}`,
  row: (ask: { ticket?: string; decision: string; title: string; by: string; age: string }) => `${ask.ticket ?? 'no ticket'} · ${ask.decision} · ${ask.title} · ${ask.by === '' ? 'asker unknown' : ask.by} · ${ask.age}`,
}

/** The line a chat gets when its turn left the person something to do and no ask shows it. */
export const ticketWaitNudge = "Oh My Clawd: the person can't see this wait. File an ask on the ticket (or close it if nothing waits)."

/** The one line a chat gets after it commits on a branch no ticket has linked (once per branch per chat). */
export const ticketUntracked = (branch: string): string =>
  `Oh My Clawd tickets: you committed on ${branch}, which no ticket has linked. Take and link one (ticket take, then link), or say in your reply that this work is untracked.`

/** The five board guardrails (docs/tickets.md, "Guardrails") in one line each, for every chat where tickets are on. */
export const ticketGuardrails: readonly string[] = [
  'Every wait on the person is an ask, filed in the same turn.',
  'Going live is a Yes/No question card, never a typed yes.',
  'Never move Building, Review or Live by hand; git decides them.',
  'Name the ticket in every brief and start card (take T12, then link).',
  'Never delete through a link in a clean-up.',
]

export const ticketPrompt = (orchestrator?: string): string =>
  [
    'Oh My Clawd tickets: on in this repository, one ticket per change, with the ticket tool (mcp__oh-my-clawd__ticket; load its schema first if it is deferred).',
    '1. When you plan or start work, register it with add (title, lane, why), then take it and link your branch. 2. When the person must choose, call the ask tool with the ticket id. 3. If the person answers in the chat instead, close the ask. Advance the ticket only when the person explicitly approves that step.',
    `Guardrails: ${ticketGuardrails.map((rule, at) => `${at + 1}. ${rule}`).join(' ')}`,
    orchestrator === undefined ? 'No chat has said it is the orchestrator yet: if you direct the other chats here, say so once with orchestrate.' : `The orchestrator chat here is ${orchestrator}.`,
  ].join('\n')

export const ticketTyped = {
  missingReceipt: (id: string, choice: string, delivered: boolean) => `${id}: ${choice} recorded. ${delivered ? 'Message sent.' : 'Message undelivered.'} The delivery result could not be saved.`,
  off: ticketList.off,
  usage: 'Typed twins: /clawd go T12 [answer], /clawd later T12, /clawd no T12; /clawd tickets lists them.',
  noSuchTicket: (id: string) => `No ticket ${id} here. /clawd tickets lists them.`,
  alreadyAnswered: (id: string, choice: string) => `${id} already has ${choice} given and waits only for the merge: nothing more to send.`,
  nothingOpen: (id: string, verb: string) => `${id} has no question waiting on you, so there is nothing to ${verb}.`,
  whichAnswer: (id: string, options: readonly string[]) => `${id} offers ${options.join(' / ')}. Type /clawd go ${id} <answer>.`,
  noSuchAnswer: (id: string, said: string, options: readonly string[]) => `${id} has no answer "${said}". It offers ${options.join(' / ')}.`,
  sent: (id: string, choice: string, to: string) => `${id}: ${choice}. Sent to ${to}.`,
  heldBack: (id: string, choice: string, why?: string) => `${id}: ${choice}. Nobody could be told${why === undefined ? '' : ` (${why})`}: the answer waits, and is tried again every minute.`,
  parked: (id: string) => `${id} parked.`,
  dropped: (id: string) => `${id} dropped.`,
  started: (id: string, to: string) => `${id}: Go. Sent to ${to}, who puts up the start-this card.`,
  /** A `start` ask is not answered by typing: its card is in the asking chat. */
  startCard: 'its card waits in the chat that asked: click it there',
  noOrchestrator: (id: string) => `${id}: Go is logged, but there is no orchestrator to start it. Start it yourself, or have a chat say orchestrate.`,
}

/** The shared log (T35): one plain line for each thing that happened, in the Log tab and in the orchestrator's digest. */
export const logWords = {
  tab: 'Log',
  empty: 'Nothing logged yet. Asks, tickets, chats and commits show here as they happen.',
  head: (count: number) => `${count} recent ${count === 1 ? 'entry' : 'entries'}, newest first`,
  /** A row: when, who (git when no chat is known), the ticket if any, what. */
  row: (ago: string, by: string | undefined, line: string) => `${ago} · ${by ?? 'git'} · ${line}`,
  asked: (title: string) => `asked: ${title}`,
  closed: (title: string, reason: string) => `closed an ask: ${title} (${reason})`,
  answered: (title: string, choice: string) => `The person answered ${choice}: ${title}`,
  added: (id: string, title: string) => `added ${id} ${title}`,
  taken: (id: string) => `took ${id}`,
  linked: (id: string, branch: string) => `linked ${id} to ${branch}`,
  moved: (id: string, stage: string) => `moved ${id} to ${stage}`,
  parked: (id: string) => `parked ${id}`,
  dropped: (id: string) => `dropped ${id}`,
  orchestrator: 'is now the orchestrator',
  started: 'started',
  quiet: 'went quiet',
  ended: 'ended',
  branchAppeared: (branch: string) => `branch ${branch} appeared`,
  sidingActive: (branch: string, active: boolean) => active ? `${branch} became active in the Yard` : `${branch} is no longer active in the Yard`,
  branchVerdict: (branch: string, verdict: keyof typeof yardMapWords.verdict) => `${branch} ${yardMapWords.verdict[verdict]}`,
  branchApproach: (branch: string) => `${branch} is waiting to merge`,
  rider: (branch: string, joined: boolean) => joined ? `joined ${branch}` : `left ${branch}`,
  laneRelease: (lane: string, version: string) => `${lane} released ${version}`,
  committed: (branch: string, subject?: string) => `committed on ${branch}${subject === undefined ? '' : `: ${subject}`}`,
  merged: (branch: string, trunk: string) => `${branch} merged into ${trunk}`,
  deleted: (branch: string, isUnmerged: boolean) => `${branch} was deleted${isUnmerged ? ' (not merged)' : ''}`,
  /** The orchestrator's hidden line at the start of a turn: at most five entries, the rest counted. */
  digest: (rows: readonly string[], more: number) => `Oh My Clawd log since your last turn: ${rows.join('; ')}${more === 0 ? '' : `; +${more} older`}.`,
  digestRow: (by: string | undefined, line: string) => `${by ?? 'git'} ${line}`,
}

/** The band: the queue of what waits on the person, in words. */
/** A chat's name without its session title: the words before " · " ("Picture Clawd · Band D step 2" is "Picture Clawd"). */
const chatName = (name: string): string => name.split(' · ')[0]!.trim()

/** T43: a button label cut to its lead token: the text before ' · ' or ', ', else the first word ('A · Boxcar' is 'A', "Keep today's" is 'Keep'). */
export function shortLabel(label: string): string {
  const lead = label.split(/ · |, /)[0]!.trim()
  return lead !== label.trim() ? lead : label.trim().split(/\s+/)[0] ?? label
}

const bandClear = 'Nothing waiting'
export const ticketBand = {
  clear: bandClear,
  quietHead: (next?: { id: string; title: string }) => `Nothing moving · ${next ? `next: ${next.id} ${next.title}` : 'no ticket is next'}`,
  whatsNext: "What's next?",
  quietOrder: `The person pressed "What's next?": nothing is moving. Say what comes next and start it, or ask them one question.`,
  // 0.9.4: the band and the tab always agree, so what the tab draws dim (parked) is counted here too.
  // T111 F1: a zero is never said; with nothing to count the band says "All clear" alone.
  calm: (moving: number, ideas: number, hasOrchestrator: boolean, parked = 0, start = bandClear) => [start, moving > 0 && `${moving} under way`,
    ideas > 0 && `${ideas} ${ideas === 1 ? 'idea' : 'ideas'}`, parked > 0 && `${parked} parked`, !hasOrchestrator && 'no orchestrator'].filter(Boolean).join(' · '),
  /** What is stuck, by name (0.9.9): tickets whose facts disagree ("unsure") and tickets whose answer nobody could be told of ("held"); the car carries a mark for each. Empty when none. */
  stuck: (unsure: readonly string[], held: readonly string[]): string => {
    const list = (label: string, ids: readonly string[]): string => `${ids.length} ${label}: ${ids.slice(0, 3).join(', ')}${ids.length > 3 ? `, +${ids.length - 3}` : ''}`
    return [unsure.length === 0 ? '' : list('unsure', unsure), held.length === 0 ? '' : list('held', held)].filter(one => one !== '').join(' · ')
  },
  head: (need: number, moving: number, stuck: string, parked = 0) => `${need} ${need === 1 ? 'needs' : 'need'} you${moving === 0 ? '' : ` · ${moving} under way`}${parked === 0 ? '' : ` · ${parked} parked`}${stuck === '' ? '' : ` · ${stuck}`}`,
  /** After a merge or release press: the row stays, without buttons, because its card is in the chat that asked. */
  inChat: ticket.inChat,
  more: (count: number) => `+${count} more waiting`,
  /** T43: answers that did not fit the band as buttons; they are given in the asker's chat. */
  moreInChat: (count: number) => `+${count} in its chat`,
  /** T566: the same count where the long form would cut the question. */
  moreAnswers: (count: number) => `+${count}`,
  /** A Go that is already sent and waits only on git: calm progress, not a wait. */
  goSent: (count: number) => `${count === 1 ? '' : `${count} `}Go delivered · waiting for the merge`,
  goQueued: (count: number) => `${count === 1 ? '' : `${count} `}Go queued`,
  goRecorded: (count: number) => `${count === 1 ? '' : `${count} `}Go recorded`,
  /** T566: the short age, its days shorter still ("2 d"): it stands before the question. */
  oldAge: (ms: number) => age(ms, 'short').replace(/ days?$/, ' d'),
  /** T566: `ago` only where the question may be answered already; it then leads the row. */
  question: (ticket: string | undefined, title: string, who: string | undefined, ago?: string) => `${ago === undefined ? '' : `${ago} · `}${ticket === undefined ? '' : `${ticket} · `}${title}${who === undefined ? '' : ` · ${chatName(who)}`}`,
  /** A start card is up in a chat and waits for the person's click (0.9.11): the row names the chat, the one button says "Open it". */
  startQuestion: (title: string, who: string | undefined) => `Start card waits in ${who === undefined ? 'its chat' : chatName(who)} · ${title}`,
  /** A wait with no buttons (a permission prompt, the engine's own question) from any chat, a scheduled run too: the row says where it waits. */
  waitQuestion: (ticket: string | undefined, title: string, who: string | undefined) => `${ticket === undefined ? '' : `${ticket} · `}${title} · waits in ${who === undefined ? 'its chat' : chatName(who)}`,
  /** A press on a decision that is already answered is refused with this short line. */
  alreadyGiven: (choice: string) => `Already answered: ${choice} given \u00b7 waiting for the merge`,
  startOpen: 'Open it',
  /** The mod cannot bring another chat into view, so pressing "Open it" says where the card is; nothing is sent and the row stays. */
  startIsIn: (who: string | undefined) => `It's in ${who === undefined ? 'its chat' : chatName(who)}: click the card there`,
  // T566: the seconds come first, so a cut never takes them.
  holding: (choice: string, to: string, seconds: number) => `Sending ${choice} in ${seconds} s · ${chatName(to)}`,
  /** A production press: what it sends is "ask the person in your own chat", not a yes. */
  holdingProduction: (to: string, seconds: number) => `In ${seconds} s: ${chatName(to)} asks you in its chat`,
  /** T566: a held press's line up to its seconds: the part no cut may take. */
  holdStart: (line: string) => /^.*?\bin \d+ s\b/i.exec(line)?.[0],
  undo: 'Undo',
  /** T566: the person puts a question away without answering it, with the same hold and Undo. */
  clearIt: 'Clear',
  clearing: (seconds: number) => `Clearing in ${seconds} s`,
  clearUndone: 'Undone: the question stays.',
  queued: (choice: string, to: string) => `Queued ${choice} for ${chatName(to)}`,
  sent: (choice: string, to: string) => `Delivered ${choice} to ${chatName(to)}`,
  /** An answer whose delivery stayed unclear after every retry. */
  notDelivered: (choice: string, to: string) => `Not delivered: ${choice} for ${chatName(to)}`,
  sentProduction: (to: string) => `Told ${chatName(to)} to ask you in its chat`,
  /** Band D: the big critter's spoken name, by what it is doing (the tool's label where it has one). */
  critter: {
    asleep: 'This chat is idle',
    working: (label?: string) => (label === undefined || label === '' ? 'This chat is working' : `This chat is working: ${label}`),
    awake: 'This chat is awake: something waits on you',
    /** Band D, step 2: this chat is the one asking, and its question stands in the band. */
    asking: 'This chat is asking you',
    raisedHand: 'This Clawd has a hand raised',
  },
  /** Band D, step 2: the small asker at a question's row, and its dashed outline when it is gone. */
  asker: {
    asking: (name?: string) => `${name ?? 'A chat'} is asking`,
    waited: (name: string | undefined, minutes: number) => `${name ?? 'A chat'} has waited ${minutes} min`,
    gone: 'The chat that asked is gone',
    /** The see-through place at a row where nobody stands needs a name too: a picture with an empty alt text may be skipped as decoration (preview 4: the row got no height). */
    nobody: 'No chat is asking at this row',
  },
  undone: 'Undone: nothing was sent.',
  ownerGone: (choice: string, name?: string) => `Owner gone: ${choice} waits${name === undefined ? '' : ` for ${chatName(name)}`}`,
}

/** Tickets to Ride, Slice 2: the Tickets tab. A ticket's name is the same on its car and on its train. */
export const ticketName = (t: { id: string; title: string }): string => `${t.id} ${t.title}`

export function shortTicketTitle(title: string): string {
  const chars = Array.from(title)
  if (chars.length <= ticketNameLimit) return title
  const room = ticketNameLimit - ellipsis.length
  const end = chars.findLastIndex((char, i) => i <= room && /\s/.test(char))
  return chars.slice(0, end > 0 ? end : room).join('').trimEnd() + ellipsis
}

export const ticketTab = {
  name: 'Tickets',
  /** The first tab's name while the Tickets tab stands beside it; with tickets off it keeps the mod's name. */
  yardName: 'Yard',
  stages: { idea: 'IDEA', 'mock-up': 'MOCK-UP', approved: 'APPROVED', building: 'BUILDING', review: 'REVIEW', live: 'LIVE' } as Record<string, string>,
  noLane: 'No lane',
  more: (count: number) => `+${count} more`,
  /** T558: the last row of a "+N more" list on its last page. */
  listStart: 'Back to the first',
  live: (count: number) => `${count}`,
  liveTitle: (lane: string, count: number) => `${lane}: ${count} ${count === 1 ? 'ticket' : 'tickets'} live.`,
  carTitle: (t: { id: string; title: string; stage: string; owner?: string; branch?: string; age: string; waits?: string; state?: string; unsure?: string; held?: string }) =>
    [`${t.id} ${t.title}.`, `${t.stage}${t.state === undefined ? '' : ` (${t.state})`}, ${t.age} in stage.`, t.owner === undefined ? 'No owner.' : `${t.owner} has it.`,
      t.branch === undefined ? 'No branch yet.' : `Branch ${t.branch}.`, t.waits === undefined ? undefined : `Waits on you: ${t.waits}.`, t.unsure === undefined ? undefined : `Unsure: ${t.unsure}.`, t.held === undefined ? undefined : `Answer held: ${t.held}.`, 'Press the car to select it.']
      .filter(part => part !== undefined).join(' '),
  /** The narrow list: one heading per stage, then its tickets. */
  listHead: (stage: string, count: number) => `${stage} · ${count}`,
  listRow: (t: { id: string; title: string; lane?: string; owner?: string; waits?: string; state?: string }) =>
    `  ${[`${t.id} ${t.title}`, t.lane, t.state, t.owner, t.waits === undefined ? undefined : `waits on you: ${t.waits}`].filter(part => part !== undefined).join(' · ')}`,
  /** The facts for a pressed car. */
  selected: (t: { id: string; title: string; stage: string; owner?: string; lead?: string; rider?: string; branch?: string; age: string; waits?: string; state?: string; unsure?: string; lastSeen?: string }) => {
    const stage = `${t.stage}${t.state === undefined ? '' : ` (${t.state})`}`
    const leadName = t.lead === undefined ? t.owner : ticketReplay.lead(t.lead, t.lastSeen)
    const riderName = t.rider === undefined ? undefined : ticketReplay.rider(t.rider)
    const stageAge = `${stage}, ${t.age}`
    const roles = riderName === undefined ? [stageAge, leadName] : [riderName, leadName, stageAge]
    const facts = ticketFacts.factSeparator + [...roles, t.branch].filter(part => part?.trim()).join(ticketFacts.factSeparator)
    const lead = t.waits === undefined ? undefined : 'Waits on you:'
    const unsure = t.unsure === undefined ? undefined : { lead: 'Unsure:', text: t.unsure }
    const plain = [`${t.id} ${t.title}${facts}`, lead, t.waits, unsure?.lead, unsure?.text]
      .filter(part => part !== undefined).join(' ')
    return { number: t.id, title: t.title, cardTitle: shortTicketTitle(t.title), stage, age: `, ${t.age}`,
      cardLead: leadName, ownerName: t.lead ?? t.owner, folder: t.branch, facts, lead, question: t.waits, unsure, plain }
  },
  /** T469: the card's facts line, "Look · Mock-up · 2 min · Designer Hazel Clawd" (the stage with a capital first letter). */
  factsLine: (lane: string, stage: string, age: string, owner?: string) =>
    [lane, stage.charAt(0).toUpperCase() + stage.slice(1), age, owner].filter(part => part?.trim()).join(ticketFacts.factSeparator),
  /** The status line's own word (0.9.4): it only puts the line away; the ticket stays (it looked like it might close the ticket accidentally). The answer card keeps `ticket.close`. */
  hide: 'Hide',
  answer: 'Answer',
  details: 'Details',
  folder: (branch: string) => `Folder: ${branch}`,
  alt: (open: number, waiting: number) => `Tickets: ${open} open, ${waiting} waiting on you.`,
  /** S1: above this many characters of one picture, riders outside the move hold still (12 % below the pane's 131,072). */
  holdRidersAt: 115_000,
  /** F1: the hover on a stage's "+N" chip names the cars it hides. */
  moreTitle: (names: string[]) => `Also here: ${names.join('; ')}.`,
}
export const proseExtensions = ['.md', '.mdx', '.txt', '.rst']
export const testCommands = [
  'npm test', 'npm run test', 'npm run test:all', 'npm t', 'pnpm test', 'yarn test', 'node --test', 'node tools/mod-check.mjs',
  'npx vitest', 'vitest', 'jest', 'npx jest',
  'pytest', 'python -m pytest', 'python3 -m pytest', 'py -m pytest', 'go test', 'cargo test', 'dotnet test', 'mvn test', 'gradle test',
  './gradlew test', 'deno test', 'bun test', 'claude plugin test',
]
export const lookCommands = [
  'git log', 'git status', 'git diff', 'git show', 'git branch', 'git ls-files', 'git grep', 'git blame',
  'ls', 'dir', 'cat', 'type', 'head', 'tail', 'grep', 'rg', 'find', 'wc', 'pwd', 'tree', 'get-childitem', 'get-content', 'select-string', 'gci', 'gc',
]
export const pruneCommands = [
  'rm', 'del', 'rmdir', 'remove-item', 'git rm', 'git clean', 'git branch -d', 'git branch -D', 'git push --delete',
  'git worktree remove', 'git worktree prune', 'git tag -d', 'git stash drop',
]
export const writeCommands = [
  'set-content', 'add-content', 'out-file', 'new-item', 'copy-item', 'move-item', 'mkdir', 'md', 'ni', 'cp', 'mv', 'copy', 'move', 'touch', 'tee',
]
export const pointsCommands = ['git']
export const spannerCommands = ['node -e', 'node --eval', 'get-date', 'date', 'get-random', 'echo', 'printf', 'write-output']
export const scriptFlags = /^(?:node --eval=|(?:python|python3|py) (?:-(?![cm](?: |$))\S+ )*(?:-c(?: |$)|[^-\s]))/
export const checkoffTools = [
  'TodoWrite', 'TaskCreate', 'TaskUpdate', 'mcp__ccd_turn__update_plan',
  'mcp__oh-my-clawd__ticket', 'AskUserQuestion', 'mcp__oh-my-clawd__ask',
]
export const workMoveExamples = [
  ['points', 'The helper pulls a lever.', 'A Git command starts the move when it is outside the look and prune lists.', 'Have a helper run git rev-parse HEAD.'],
  ['spanner', 'The helper turns a nut with a spanner.', 'A short script or shell command starts the move.', 'Have a helper run Get-Date.'],
  ['clipboard', 'The helper ticks a box and flips the page.', 'A task-list, ticket or question tool call starts the move. A question waiting on you has its own move.', 'Have a helper update its task list.'],
] as const
/** sed with an in-place flag (-i, -i.bak, -ni, --in-place) counts as a file write. */
export const sedInPlace = /^sed\s(?:.*\s)?(?:-[a-z]*i\S*|--in-place(?:=\S*)?)(?:\s|$)/
export const quotedText = /"(?:\\.|[^"\\])*"|'[^']*'|\\./g
export const compactLine = 200_000
export const coldAfterMinutes = 60
export const coldWarnTokens = 100_000
export const idleWarning = 'Idle · expensive wake-up'

/** T365: the band's context gauge and its Compact pill. */
export const bandGauge = {
  compact: 'Compact',
  height: 20, baseline: 14, barWidth: 48, barHeight: 6, barGap: 10, wordsGap: 8, minFill: 3,
  restOpacity: .45,
  // Amber from the mod's compact line, or from this share of a window smaller than that line.
  fullShare: .8,
}
export function compactToast(skipped: boolean, detail: unknown): string {
  const text = skipped ? 'Chat compaction was skipped.' : 'The chat did not compact.'
  const reason = clip(detail, 120)
  return reason ? `${text} ${reason}` : text
}
export const isCompactPoint = (tokens: unknown): tokens is number => typeof tokens === 'number' && Number.isFinite(tokens) && tokens > 0
export const stampEverySeconds = 60

export const motionWords = { pipe:'FWOOMP' }
export const pictureLimit={characters:131072,leanFraction:.85}
export const critterLife = {
  breathMs: 2400, asleepMs: 3600, stretch: 1.03,
  blinkPeriodMs: 5000, blinkMs: 100, helperScale: 2,
  squash: .92, squashMs: 100, recoverMs: 200, trailFadeMs: 200,
} as const
export const moveTimes = {
  burstLimit:3, oldNews:2000,
  /** T192: arrivals and landings still get a shortened first play up to this age. */
  lateMs:10_000, shortRatio:.6,
  /** More events starting together settle to the current picture. */
  queueMax:3,
  seenMax:2_000,
  /** Paused 21 Nov, to see every move: set false to bring the burst rule back. */
  burstPaused:true,
  beat:100, fastLanding:75, gap:200, helperLead:500, happy:1000,
  hop:1100, hopDistance:300, maxHops:4, bump:400, arriving:5000,
  questionBeats:[17,15,21,21], liveHero:3000, referenceWidth:1650,
  /** 0.10.1 (M3): a move may start only from a picture this pane drew this long ago or less; else the pane draws the still of now. */
  drawnAgo:10_000,
  /** 0.10.1 (M2): a move plays once and lasts at most this long. */
  longest:1200,
  /** T112 (M4): a car whose new place is this far or more to its left never drives backwards: it pulls out forwards, fading, and comes in
   * nose first from `noseRun` px behind its new place. `noseOut` and `noseIn` are the shares of the move when it is gone and back. */
  noseFirstAt:24, noseRun:36, noseOut:.42, noseIn:.58,
  /** T112 (M4): a Crew stop or rail whose row moves travels there in this long. */
  crewTravel:600,
}
export const helperHop = {
  waiting: 3, heroFlightBeats: 4, heroTopClear: 28,
  /** Highest pixels above the feet in the authored drawings, in sprite grid units. */
  heroHeadroom: 15, leapHeadroom: 19,
  /** T350 r3: a Tickets arrival's window, B180's whole side trip at its own beats (23 x fastLanding + 10 hops x 60 ms); a test pins it to arrivalFrames. */
  tripMs: 2325,
  /** Rightmost pixel of the airborne leap poses, measured from the feet. */
  leapReach: 6,
  strip: { barWidth: 1650, barHeight: 330, sideWidth: 540, sideHeight: 400,
    stepMs: 100, maxFrames: 20, spreadFrames: 6, cropPad: 12, timePlaces: 1,
    bar: 'bar', side: 'side', title: (pane: string) => `T197 · ${pane}`, time: (seconds: string) => `${seconds} s`,
    zoom: 6, closeupBar: [0, 300, 500], closeupSide: [1900, 2500, 3000], closeupTitle: 'T197 · 6× close-ups',
    usage: 'Usage: node tools/strip-t197.mjs <out dir>' },
} as const
/**
 * T112 (E1 "Lights on"): a tab that is switched to comes in with its lights coming on. The rails and signs take power
 * first (the whole picture under a canvas veil from `power` to clear in `powerMs`); then each car's hull, row by row `rowMs` apart from
 * `firstMs`, catches (`values` at `steps` ms after its start), dips once and holds. Within a row the ignition leads by up to `leadMs`
 * from the side of the tab that was open. More than `rows` rows start together with the last. All of it ends by `ms`.
 */
export const tabEntry = { ms:560, powerMs:115, power:.35, firstMs:95, rowMs:60, rows:6, leadMs:30, rowBand:20,
  values:[.11,.11,.94,.32,1,1], steps:[28,48,69] } as const
/** More than `burstLimit` changes at once settle plain, unless the rule is paused. */
export const isBurst = (count:number) => !moveTimes.burstPaused && count>moveTimes.burstLimit
export const storeCheckMs = 2500
export const minuteMs = 60_000
export const transcriptLimits = { chunkBytes: 128 * 1024, recordBytes: 2 * 1024 * 1024, jsonDepth: 8192, timeoutMs: 15_000 } as const
/** A chat that drew nothing for this long checks the store only every `hiddenStoreCheckMs` (T113). */
export const seenForMs = 90_000
export const hiddenStoreCheckMs = 15_000
export const sessionsCheckMs = 120_000
/** T556: a new chat's app record often lands just after its start, so a missed lookup of its id runs again this long after the first, then every `retryMs`. */
export const identityLimits = { waitMs: 10_000, earlyMs: [10_000, 30_000, 60_000], retryMs: 300_000, appReads: 12 } as const
export const heartbeatWriteMs = 1000
export const heartbeatTimerGraceMs = 2000
export const setupLaneLimit = 3
const skipSetup = 'Skip'
const approvals = {
  title: 'What can the lead approve on its own?',
  options: ['Ask every time', 'Merges', 'All three', skipSetup],
  why: 'Merges need a passed review. “All three” adds starting builders and moving tickets between Idea, Mock-up and Approved.',
  reserved: 'Releases, going live and deleting branches or worktrees always need your Yes.',
} as const
export const guidedWords = {
  guide: { title: 'Want the guided start?', options: ['Guide me', 'Skip'] },
  role: { title: 'Who leads this project?', options: ['Director', 'Conductor'], why: 'The lead takes your ideas, plans the work and asks you for every decision.' },
  git: { title: 'Set up git for this project?', options: ['Yes', 'Later'], why: 'Git saves every change, so anything can be undone.' },
  project: 'What are we building? One sentence is enough.',
  name: 'What do we call it? I can suggest names.',
  path: { title: 'New project or existing?', options: ['New', 'Existing'] },
  folder: { title: 'Where does the project live?', options: ['Make one', 'Pick one'] },
  make: "Make a folder named after the project in the person's Documents, then move this chat there.",
  pick: 'Open the folder picker for the person, then move this chat there.',
  streams: "Propose the project's streams in the chat, three or four short names.",
  tickets: 'Propose the first tickets in the chat, by lane. File them when the person agrees.',
  rule: 'While the guided start is open, follow its steps in order and ask nothing of your own. If the person wants to stop it, call ticket {"action":"orchestrate","guide":"Skip"}.',
  skipHint: 'For orchestrate, end the guided start when the person wants to stop it.',
  stopped: 'The guided start is over: its steps and its rule no longer hold. What was already chosen is kept.',
  notOpen: 'Not done: no guided start is open in this chat.',
  crew: { title: 'Assemble this crew?', options: ['Assemble', 'Change it'], why: '"Change it": say in the chat who should join.' },
  delivery: { title: 'How do changes reach users?', options: ['Nothing yet', 'Type it'], why: 'The lead uses your command only after your Yes.' },
  approvals: { ...approvals, why: `${approvals.why} ${approvals.reserved}` },
  waitInBand: (title: string) => `"${title}" is in the Oh My Clawd band above the prompt. Wait for the person's press there; do not ask it in the chat.`,
  answerInBand: (title: string) => `Or answer "${title}" in the band above the prompt.`,
  init: 'Set up Git in this folder: git init, then a first commit.',
  nameChat: (role: string) => `Name this chat "${role} <Name> Clawd": pick your own middle name, one word.`,
  setUpGit: "On Yes the lead's chat sets it up.",
  assemble: 'On Assemble the lead starts those leads, each with its own lane named like the lead, and one light Scribe chat on a cheap model for the paper trail.',
  typeCommand: 'On Type it the person types the command in the chat.',
} as const

const setupToolHint = (field?: string) => 'ticket ' + JSON.stringify({ action: 'orchestrate', ...(field ? { [field]: field === 'lanes' ? ['…'] : '…' } : {}) })
export function guidePrompt(step: GuideStep | undefined, s: GuideSettings): string | undefined {
  if (step === 'project' || step === 'name') return [guidedWords[step], setupToolHint(step)].join('\n')
  if (step === 'streams' || step === 'members') return [step === 'streams' ? guidedWords.streams : guidedWords.crew.why, setupToolHint('lanes')].join('\n')
  if (step === 'move') return s.folder === guidedWords.folder.options[0] ? guidedWords.make : guidedWords.pick
  if (step === 'init') return guidedWords.init
  if (step === 'tickets') return guidedWords.tickets
  if (step === 'command') return [guidedWords.typeCommand, setupToolHint('release')].join('\n')
  if (step) return guidedWords.waitInBand(guidedWords[step].title)
}

export function guidedMessage(step: GuideStep, choice: string, settings: GuideSettings): string | undefined {
  if (step === 'role') return [guidedWords.nameChat(choice), 'set_session_title'].join('\n')
  if (step === 'crew' && choice === guidedWords.crew.options[0]) return [(settings.proposed ?? settings.lanes)?.join(', '), guidedWords.assemble].filter(Boolean).join('\n')
}
export const setupClaimTimeoutMs = 5_000
export const setupBandMinColumns = 44 // T298: the narrowest slot for the Lanes question.
export const setupInputFieldRows = 2 // The field and submit button sit below the native input's label.
export const setupChoiceGapColumns = 1
export const setupNativeRowPx = 32 // P91: desktop rows reserve room around a native button.
export const setupLaneEdgeChars = 3
export const setupSuggestedLines = 2
export const setupWords = {
  steer: 'Is this chat the one you steer from?',
  lanes: 'Which parts of the project are lanes?',
  release: 'How does a change go live here?',
  approvals: approvals.title,
  approvalOptions: approvals.options,
  approvalDetail: approvals.why,
  approvalLimits: approvals.reserved,
  yes: 'Yes',
  no: 'No',
  skip: skipSetup,
  oneLane: 'One lane',
  suggested: (lanes: readonly string[]) => lanes.join(', '),
  nothingYet: 'Nothing yet',
  command: 'Go-live command',
  inCrew: () => `${crewWords.tab} → ${crewWords.setup}`,
  releasePrompt: (command: string) =>
    `The person configured this go-live command: ${JSON.stringify(command)}. Use it only after they personally answer Yes on the go-live card in this chat.`,
} as const

export const pictureFrame = { borderStyle: 'single', borderColor: 'promptBorder' } as const
export const overlayPaddingPx = 8
/** T129: a strip is shown whole or not at all. The Tickets room is the pane's rows less `ticketRoomRows`; when the board plus the caption strip is taller than the pane, the strip is left out (the Log pill then sits on the board's last row). */
export const ticketRoomRows = 2
export const ticketPaneRoom = (room?: number): number | undefined => room === undefined ? undefined : room + ticketRoomRows * paneRowPx
export const captionFits = (boardPx: number, paneRoom?: number): boolean => paneRoom === undefined || boardPx + captionLimits.height <= paneRoom
/** T129: room a scrolling Log leaves at the right for the scroll bar, so its pills never sit under it. */
export const logScrollGutterPx = 16
export const RULES_VERSION = 11
export const rules = [
  'The lead plans and asks the person. Each lead owns one part. Review checks before a merge. Helpers do the building.',
  'Building goes to the cheapest helper that can do it. One piece of work, one ticket, one branch. Chats stay short.',
  "Review, then merge. A release is a numbered version. Going live always needs the person's Yes.",
  'Take a ticket before you change files (ticket take); a helper that edits works under one too, and every brief or start card names it. Every ticket sits in the lane that fits its work.',
  "A ticket with a working builder is always taken and linked to its branch. If the builder's chat can't use the ticket tool, it tells the orchestrator at once with the ticket and branch, and the orchestrator links it in the same turn.",
  'A helper commits early on its branch and runs in the foreground where it can, so the board can show it.',
  'Anything waiting on the person goes on the board in the same turn, as a question card or an ask; the mod shows it.',
  "An ask about a mock-up or other artifact puts its link in the ask's link field, so it opens from the ticket.",
  'Never set Building, Review or Live; git decides them.',
  'The mod never merges or releases; a press is an order to the orchestrator.',
  "Going live needs the person's Yes in the orchestrator's chat.",
  'A clean-up never deletes through a link: unlink junctions before removing a worktree.',
  'Never end on silence: if nothing is moving and nothing waits on the person, ask them one question about what comes next; start another ticket only if they already approved it.',
  'By default, message another chat only to hand over work or ask; status goes on the board or in notes. Batch it, and send work straight to whoever does it next.',
  "Don't wake a big idle chat for a small thing; a timer checks in code and wakes a chat only when something changed.",
  "The scribe keeps the paper trail: a small, fresh chat on a cheap model, woken by commits, merges, ticket moves and closed asks, not by a timer alone; it writes only real changes and answers the lead's questions.",
].join('\n')
const approvalRules = {
  none: 'the lead must ask the person every time.',
  merges: 'the lead may approve merges on its own once the review has passed; for everything else it asks the person.',
  team: 'the lead may, on its own, approve merges once the review has passed, start builders and move tickets between Idea, Mock-up and Approved.',
}
export function rulesText(approvals?: YardSetup['approvals']) {
  const shared = `Oh My Clawd rules v${RULES_VERSION}\n${rules}`
  if (!approvals) return shared
  return `${shared}\nIn this project ${approvalRules[approvals]} Releases, going live and deletions always need the person's Yes.`
}
export const ticketPromptV2 = (orchestrator?: string, approvals?: YardSetup['approvals']) => [
  'Oh My Clawd tickets are on. Use the ticket tool to add work, take it and link its branch.',
  'Include the ticket id when you file an ask. The mod files engine cards and next-step questions itself.',
  approvals === 'team'
    ? 'In this project the lead may move tickets between Idea, Mock-up and Approved on its own. Building, Review and Live still follow git.'
    : 'Advance a ticket in response to an answer only when the person explicitly approves that step.',
  orchestrator === undefined ? 'Use ticket orchestrate to record the chat that steers this repository.' : `The orchestrator chat here is ${orchestrator}.`,
].join('\n')
export const ticketToolV2 = {
  description: 'Oh My Clawd tickets. Use add to register work in the lane that fits it, lane to give or change a ticket\'s lane, take to record or hand over ownership, link to name the branch, waits to see open questions, and orchestrate to record the chat that steers this repository. Name the ticket in start cards and asks. Use move for Idea, Mock-up and Approved.',
  stage: 'For move: idea, mock-up or approved.',
}
const ticketSweepKinds = { dropped: 'dropped', 'older-live': 'older Live ticket', 'stale-idea': 'stale idea', 'gone-branch': 'gone branch' } as const
const staleIdeaDays = 14
const mergeBranchSubject = /^Merge branch(?:es)? ('[^']+'(?:(?:, | and )'[^']+')*)(?: into .+)?$/
const mergePullSubject = /^Merge pull request #\d+ from [^/\s]+\/(\S+)$/
export const branchesInMerge = (subject: string): string[] => {
  const pulled = mergePullSubject.exec(subject)?.[1]
  return pulled !== undefined ? [pulled] : Array.from(mergeBranchSubject.exec(subject)?.[1]?.matchAll(/'([^']+)'/g) ?? [], match => match[1]!)
}
export const ticketSweep = {
  /** `isOwn` adds the release routine of this mod's own repository. */
  description: (isOwn: boolean): string => [
    'Sweep lists dropped tickets, older Live tickets, stale ideas and tickets whose linked branch is gone without a merge, and local branches that hold nothing new (every commit or its work on the trunk, or only merges of it). It is read only.',
    ...(isOwn ? ['Before packing each release, the Director files one board ask listing the tickets and branches. Reuse id tidy and put the version from .claude-plugin/plugin.json in the title as a separate word.'] : []),
    'Use archive with an id and a reason for each ticket chosen by the person. Archive keeps the id and history in the log and refuses open tickets waiting on a decision. A branch is deleted only by a chat, after the person\'s yes.',
  ].join(' '),
  reasonLimit: 120,
  staleIdeaDays,
  branchesInMerge,
  needsReason: (id: string) => `Not archived: give a reason for clearing ${id}.`,
  waiting: (id: string, decision: string) => `Not archived: ${id} is waiting on open decision ${decision}.`,
  archived: (id: string) => `${id} archived. Its id and history are kept in the ticket log.`,
  alreadyArchived: (id: string) => `${id} is already archived.`,
  none: 'No sweep candidates.',
  head: (count: number) => `${count} sweep ${count === 1 ? 'candidate' : 'candidates'}`,
  spentHead: (count: number) => `${count} ${count === 1 ? 'branch holds' : 'branches hold'} nothing new: every commit or its work is on the trunk, or only merges it. Delete one only after the person's yes in a chat.`,
  spentRow: (name: string) => `${name} · nothing new`,
  kinds: ticketSweepKinds,
  droppedReason: 'The ticket was dropped.',
  olderLiveReason: 'Another Live ticket is kept for this lane.',
  staleIdeaReason: `No ticket activity for at least ${staleIdeaDays} days.`,
  goneBranchReason: (branch: string) => `The linked branch ${branch} is gone and has no recorded merge.`,
  row: (one: { id: string; title: string; lane?: string; kind: keyof typeof ticketSweepKinds; reason: string }): string =>
    `${one.id} · ${one.title} · ${one.lane ?? 'no lane'} · ${ticketSweepKinds[one.kind]} · ${one.reason}`,
  failed: (why: string) => `Sweep failed: ${why}`,
  stopped: (version: string) => `Pack stopped until you file a board decision with id tidy and ${version} in its title.`,
  skipped: 'Skipped the tidy question (--urgent).',
  packed: (count: number, bytes: number, path: string) => `Packed ${count} files, ${(bytes / 1024).toFixed(1)} KB, into ${path}`,
  packFailed: (why: string) => `Pack failed: ${why}`,
  usage: 'Usage: node tools/sweep.mjs [--json]',
}
export const askToolV2 = 'File a decision for the person in Oh My Clawd. Use a plain title, a short why and outcomes for the choices. Include the ticket id. The asking chat receives the answer from the shared log. Engine question or start cards are filed by the mod.'
export const ticketApproval = {
  ticket: 'The id of the ticket this decision belongs to (T12). Register it with the ticket tool first.',
  asks: 'The kind of decision: merge, release, mock-up, build (ask for approval to advance a ticket), drop, start (an open start card in your chat), or answer for any other question.',
  options: 'Two to five short answers. Left out: Go, Later, No. Use Yes or Go when offering explicit approval to advance a ticket.',
  questionLead: /^(?:shall|should|can|may) (?:i|we|you) /i,
  advanceQuestions: [
    /^approve(?: (?:it|this|t-?\d+|(?:this|the) (?:ticket|work|change|mock-up|plan|idea)))?(?: now)?\?$/i,
    /^(?:start|begin)(?: (?:it|this (?:ticket|change)|(?:work|building)(?: on [^?]+)?))?\?$/i,
    /^(?:move|advance)(?: (?:t-?\d+|(?:this|the) (?:ticket|work|change|idea)))? (?:ahead|forward|to approved)\?$/i,
  ],
  // A yes word at the start with any words after it (a trailing "(Recommended)" is ignored); any refusal word anywhere stops it.
  affirmative: /^(?:yes|go|proceed|ok(?:ay)?|approve[ds]?|build|start|ship|move (?:it )?forward)\b/i,
  refusal: /\b(?:no|not|never|later|don['’]?t|hold|wait|stop|deny|reject)\b/i,
}
/** T566: a note to a chat names this many of its questions: the oldest, and the newest because a typed message most likely answers one of those. */
const asksNamed = { most: 6, newest: 2, titleChars: 100 }
const namedAsks = (asks: readonly { id: string; title: string }[]): string => {
  const { most, newest, titleChars } = asksNamed
  const shown = asks.length <= most ? asks : [...asks.slice(0, most - newest), ...asks.slice(-newest)]
  return shown.map(ask => `${ask.id} "${clip(ask.title, titleChars)}"`).join('; ') + (shown.length === asks.length ? '' : `; and ${asks.length - shown.length} more`)
}
const liveCardQuestion = (title: string, key: string) => `Confirm going live [${key}]: ${title.replace(/\?\s*$/, '')}?`
/** T566: added while a release or go-live question is among them: only the card's click is its yes. */
const liveQuestionNote = ' A release or go-live question needs a click on a Yes / No question card in this chat: a typed yes is not enough. Close that one only once the card is answered, the person refuses, or it is already live.'
export const noDrift = {
  gitStages: 'git decides Building, Review and Live',
  alreadyDecided: (answer: string) => `Already decided: ${answer}`,
  changed: 'That question changed',
  wrongRepo: 'That question is from another repository',
  unconfirmedDelivery: 'The chat did not confirm delivery',
  appSendAccepted: /\bMessage delivered\b/i,
  appSendQueued: /\bMessage queued\b/i,
  appSendRejected: /\bMessage not delivered\b/i,
  superseded: 'superseded',
  started: 'started',
  appWouldNotWake: 'the app would not wake it',
  productionPending: 'There is already a go-live question open',
  notOpen: 'That question is no longer open',
  notRecorded: 'The decision log could not be written',
  inChat: 'answered in chat',
  withdrawn: 'withdrawn',
  toolFinished: 'tool finished',
  alreadyClosed: 'That question was already closed',
  question: 'A question for you',
  start: 'Start a chat?',
  wake: 'Oh My Clawd has a pending decision in the shared log.',
  quiet: 'Close the wait in the shared log without starting a turn. True applies to every option, or list the quiet options.',
  askLink: 'An https link to what you ask about, such as the mock-up artifact or canvas item. Shown next to Details on the ticket.',
  quietNote: (title: string, answer: string) => `Oh My Clawd: ${title} ${answer}`,
  openQuestionsNote: (asks: readonly { id: string; title: string }[], hasLive = false) => `Oh My Clawd: your questions to the person still open: ${namedAsks(asks)}. If this message answers one, close only that one with the close tool (reason "answered in chat"). Also close one that no longer needs the person, with the true reason, such as "merged", "withdrawn" or "superseded". Leave open every one they still have to answer, and any you are unsure of.${hasLive ? liveQuestionNote : ''}`,
  liveQuestionNote,
  /** T566: why a question the person cleared away is closed. */
  clearedReason: 'cleared by the person',
  cleared: 'Cleared: no answer was sent.',
  answerComing: 'Your answer is already on its way',
  clearedNote: (title: string) => `The person cleared your question "${title}" without answering. It is closed. That is not a yes and not a no: ask again only if you still need the answer.`,
  recorded: (choice: string) => `Recorded ${choice}`,
  queued: (choice: string) => `${choice} recorded for delivery`,
  waitAttribution: (id: string, message: string) => `${message} Decision ${id}.`,
  noLiveOrchestrator: 'Set an orchestrator before asking to go live',
  order: (id: string, title: string, choice: string, key: string) => `Oh My Clawd: the person chose ${choice} on decision ${id} (${title}). This is their order (order key ${key}). Follow this repository’s instructions for acting on it. If you already acted on order key ${key}, this is a repeat: do nothing more.`,
  queuedByApp: 'queued by the app',
  requestLiveCard: (key: string, title: string) => `Oh My Clawd: for decision ${key}, put a Yes / No question card in this chat. Use this question exactly: “${liveCardQuestion(title, key)}” Their click on that card supplies the decision.`,
  liveCardQuestion,
  liveCardAnswered: (choice: string) => `go-live card answered ${choice}`,
  failedTest: (label: string) => `Test failed: ${label}`,
  ranTest: (label: string) => `Test run: ${label}`,
  helperStarted: (name: string) => `Helper started: ${name}`,
  helperFinished: (name: string) => `Helper finished: ${name}`,
  clash: (a: string, b: string) => `Clash: ${a} and ${b}`,
  live: (name: string) => `Live: ${name}`,
  handedOver: (id: string, name: string) => `Took ${id} from ${name}`,
  promote: 'Make this the one you steer from',
  releaseQuestion: (lane: string) => `${lane} · Release?`,
  stray: { 'no-ticket': 'no ticket', 'unlinked-branch': 'branch with no ticket', 'outside-family': 'outside the orchestrator’s family', 'no-mod': 'no mod loaded', 'old-rules': 'old rules', 'second-orchestrator': 'second orchestrator' },
  /** Door label for a Codex run. */
  codexHelper: 'Codex',
  codexName: (ticket?: string): string => ticket === undefined ? noDrift.codexHelper : `${noDrift.codexHelper} ${ticket}`,
  codexTyping: 'Typing',
}

export const crewLimits = {
  /** T498: leave the held thing room on the left and one clear column before the words. */
  list: { scale: 2, figureColumns: 6, textColumn: 7, figureRows: 2, x: 20, footInset: 4, restRows: 3 },
  meter: { coldMs: thresholds.hourMs, width: 64, height: 3, baseline: 5, tagGap: 6, tagFont: 10.5 },
  labelPitch: 16, topClear: 4, capHeight: 0.72, branchAir: 8,
  caption: { x: 20, baseline: 16, font: 11, weight: 400, pad: 4 },
  helpers: 3, helperTitleChars: 64, tools: 5, usageCheckMs: sessionsCheckMs,
  usagePercentMax: 100, svgHeight: 280, minWidth: 540,
  rows: 12, branchAgeMs: thresholds.dayMs, chatAgeMs: thresholds.dayMs, rowAir: 4,
  /** T492: the least room (px) a drawn chat's name keeps under 1000 px ("Engineer…"): a chat short of it starts its own row under its
   *  starter, then the root's text gives way. A name cut below `nameLetters` letters turns the pane into the words list. */
  nameRoom: 56, nameLetters: 5,
  /** T153: a role's thing is drawn this many times its size, grown about this point of the figure (grid units). */
  heldScale: 2, heldAnchor: [0.5, 3.5],
  /** T154: the stop's roof for the trip (`roofMove`): how far the landing strip starts left of the figure, how wide it is, and the clear room to its left. */
  tripLeft: 38.5, tripSpan: 100, tripClear: 40,
} as const

/**
 * CR7 (T122): a pane this wide and this short grows its tree sideways, one column per generation, a parent at the middle of its children.
 * `bend` is the last stretch of a branch (the 0.12.1 curve) and `gap` the straight run after a parent's text; `span` caps a column's width.
 * `nameTop` is how far a plain row's name reaches above its line, `figureTop` how far the figure on a platform reaches, `slimTop`/`slimBottom` a
 * one-line row's reach; `rows` caps the chats drawn before "+N more"; `bottom` keeps the last row off the pane's foot.
 */
export const crewWide = {
  minWidth: 1000, maxHeight: 600, bend: 48, gap: 10, entry: 12, span: 380, room: 60, rows: 30,
  nameTop: 33, figureTop: 38, slimTop: 26, slimBottom: 5, noteTop: 20, noteBottom: 7, bottom: 8, top: 9, tightAir: 2,
  /** T476: the most air between two plain rows when the tree has height to spare: 64 px row pitch less the 30 px a plain name and line reach. */
  maxAir: 34,
  /** T476: the normal row pitch; growing air never takes a gap past it (or past what it was). */
  pitch: 64,
  /** T476: how far above the pane's foot the footer's text and zed reach; the last row keeps clear of it where its names start left of the footer text's end. */
  footer: 26, footerText: 82,
} as const

export const crewWords = {
  cold: '· cold',
  shortSpend: (usd: number) => {
    if (usd < 0.01) return '<$0.01'
    if (usd < 10) return '$' + usd.toFixed(2)
    if (usd < 1000) return '$' + usd.toFixed(0)
    return '$' + (usd / 1000).toFixed(1) + 'k'
  },
  meterMockup: {
    title: 'Share of crew spend',
    wide: 'Bottom pane · 1650 × 330',
    narrow: 'Narrow pane · 600 px',
  },
  tab: 'Crew',
  /** CR7: the last cells of the wide shape. */
  nobodyBranches: (n: number) => `+${n} ${n === 1 ? 'branch' : 'branches'} with nobody`,
  header: 'Who is at work, and who started whom',
  here: 'you are here',
  waits: (question: string) => `waits on you: ${question}`,
  seen: (time: string) => `last seen ${time}`,
  idle: (time: string) => `idle ${time}`,
  nobody: 'work here, nobody seen',
  lastCommit: (time: string) => `last commit ${time}`,
  gone: (n: number) => `${n} gone quiet`,
  unmanned: (n: number) => `${n} branches with no one`,
  moreRows: (n: number) => `+${n} more`,
  outside: 'not started from here',
  /** CR3: a chat with no title and no role name: the first four characters of its id. */
  unnamed: (id: string) => `Chat ${id.slice(0, 4)}`,
  shared: (ticket: string) => `${ticket} has more than one chat`,
  time: (ms: number) => ms >= thresholds.hourMs && ms < thresholds.dayMs ? `${Math.floor(ms / thresholds.hourMs)} h` : age(ms, 'long'),
  more: (n: number) => `+${n}`,
  used: (tool: ToolFamily, n: number) => `${toolWords[tool] ?? tool} · ${n} call${n === 1 ? '' : 's'} today`,
  context: (number: string) => `Context: ${number}`,
  contextTokens: (tokens: number, window?: number) => window === undefined ? tokens.toLocaleString('en-US') : `${tokens.toLocaleString('en-US')} of ${window.toLocaleString('en-US')}`,
  percent: (n: number) => `${n}%`,
  compactAt: (n: number) => `auto-compacts at ${n}%`,
  empty: 'Nobody seen in this repository yet.',
  /** T111 F4: the orchestrator alone. */
  alone: 'Only this chat so far. Helpers and other chats show up here when they start.',
  setup: 'Set-up',
  closeSetup: 'Close set-up',
  setupSteer: 'Which chat do you steer from?',
  steerHere: 'Use this chat',
  steerNamed: 'Use the recorded appointment',
  setupLanes: 'Lane folders, separated by commas',
  setupRelease: 'How does a change go live here?',
  noRelease: 'Nothing yet',
  save: 'Save',
  saved: 'Saved set-up',
  setupFailed: 'Could not save set-up',
  promoted: (name: string) => `${name} is now the orchestrator`,
  promoteFailed: 'Could not record the orchestrator',
} as const
export const yardSwitch = {
  clean:'merges clean',
  behind:'behind trunk',
  clash:(trunk: string) => `would clash with ${trunk}`,
}
export const yardLastSeen = (elapsed: number) => `last seen ${age(elapsed,'short')}`
