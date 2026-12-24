import type { EngineInterface } from 'claude-code'
import type { Yard } from '../types/yard.ts'
import { readOnlyGitEnv, settlesWithin, type Io, type GitRun } from '../src/git/run.ts'
import { linesOf, tellPlatform } from '../src/git/parse.ts'
import { tellTextPlatform } from '../src/layout/text-width.ts'
import { ancestorsOf, isInsideAny, landedTips, newCache, readGit, slash, treeContaining, type Cache, type GitRead, type ReadFailed } from '../src/git/read.ts'
import { readTicketCommits, type TaggedTips, type TicketHistory } from '../src/git/ticket-history.ts'
import { buildYard, failedYard, firstStartOf, withSetup, yardEvents } from '../src/model.ts'
import { hearDeploy, type DeployLandings } from '../src/deploy.ts'
import { isYardLanding } from '../src/yard-branches.ts'
import { answerSetup, guideFolderChanged, guidedAsk, guidedChoice, guidedStep, guidedText, setupAnswer, setupLaneIds, setupLanes, setupOf, setupOwnerOf, setupStep, suggestedLanes, type GuideSettings, type GuidePlace, type SetupChoice, type SetupOwner, type SetupStep } from '../src/setup.ts'
import { decisionsOf } from '../src/decisions.ts'
import { bandPressDecision, orchestrate } from '../src/tickets.ts'
import { isQuietPress, quietSpell, repositoryWorkAt } from '../src/quiet.ts'
import { crewWords, guidedMessage, guidedWords, guidePrompt } from '../src/words.ts'
import { agentsListed, dailyUses, forgetContext, newCrew, usageSeen, type Crew } from '../src/events.ts'
import { BEAT_MS, DROP_MS, LAST_SEEN_MS, fileName, heartbeatOf, parseHeartbeat, repoKey, transcriptPath, type Heartbeat } from '../src/heartbeat.ts'
import { JANITOR_LOG } from '../src/janitor.ts'
import { isStoreKey, storeFolder } from '../src/store-folder.ts'
import { missingStoreFile, optionalText, reserveTicketId } from './store.ts'
import { bandCard, closeIdPrefixLength, compactToast, crewLimits, feedbackWords, firstStartWords,heartbeatTimerGraceMs, heartbeatWriteMs, hiddenStoreCheckMs, identityLimits, isCompactPoint, isReleaseTag, noDrift, partyWords, seenForMs, readWords, sessionsCheckMs, setupClaimTimeoutMs, setupWords, snapInboxLine, snapWords, storeCheckMs, thresholds, ticketBand, ticketBriefing, ticketIdsInRelease, ticketList, ticketPromptV2, ticketSaid, ticketTold, ticketTyped, ticketUntracked, ticketWaitNudge, toolSaid, trackWarnings, transcriptLimits, words } from '../src/words.ts'
import { untrackedBranch } from '../src/untracked.ts'
import { freshWatch, hasOpenAsk, needsNudge, textLeavesWait, toolLeavesWait, toolWait, type TurnWatch } from '../src/waitnudge.ts'
import { batchesOf, inboxOf, isDirectorChat, isModRepo, parseSeen, parseSnapMeta, SEEN_FILE, seenText, shortId, snapFiles, snapFolderName, unseenSnaps, versionOf, type Shown, type Snap, type SnapSource } from '../src/snaps.ts'
import { answerIs, appDelivery, askedEvent, askOf, claimedDeliveryMessage, closeConflictingProduction, CONFIRM_IN_CHAT, deliveryNeedsGit, foldWaits, isProductionWait, shortName, filedText, logName, mergeLogs, messagedMarks, opensCard, ownAsks, pressMessage, pressPlan, productionCardClose, cardDismissed, prunedLines, quietAnswers, readWaitKey, retireGoneDeliveries, samePress, startedWaits, supersededWaits, openQuestions, clearedQuestions, clearOffer, clearPlan, hiddenCopies, withCardText, withoutClears, signalboxFolder, signalboxLines, uniqueWait, versionedAsk, waitingDeliveries, waitId, waitKey, waitVersion, wakeForPress, type AskedEvent, type By, type DecisionEvent, type PressEvent } from '../src/decisions.ts'
import { answeredFact, branchFacts, briefingOf, candidatesOf, commandOf, firstReleaseAt, goKey, hasNoButtons, heldCandidates, heldPresses, isClosedAsk, HOLD_MS, landingsOf, linkFacts, loggedLandings, workFact, tipEvents, yardListText, mergedSweepTickets, mergeTicketLogs, planAnswer, pressBriefing, sentEvent, startAsksClosed, ticketAction, ticketAnswerText, ticketBranch, ticketBranches, ticketHistorySince, ticketsOf, ticketsOnFrom, ticketToolAction, ticketToolDescription, unstartedLinks, TICKET_SCHEMA, type Command, type ToolContext, type Told } from '../src/tickets.ts'
import type { Ticket, TicketBy, TicketEvent, TicketRider, Tickets, TicketTarget } from '../types/tickets.ts'
import { askEntry, branchEntries, cappedLines, chatEntries, chatEntry, committers, digestOf, eventCount, gitEntries, goneBranches, helperStarted, isDigestEntry, launchedHelperId, launchedSessionId, LOG_SHOWN, mergeSharedLogs, parseLogEntry, routineEntry, sameLog, ticketEntry, updateLogLines, worldEntries, type GitTips, type LogEntry } from '../src/sharedlog.ts'
import { helperLaunchTicket, openHelperTickets, type HelperTickets } from '../src/ticket-workers.ts'
import { orchestratorEvent, orchestratorOf, sessionRows, sessionsOf, steererOf, type AppSession } from '../src/roster.ts'
import { isDesktopId, resolveStoredSessions, sessionIdOf } from '../src/session-ids.ts'
import { readCrewTitles, type TitleCache } from './crew-titles.ts'
import { scanTranscript } from './transcript.ts'
import { managedTimer, pictureNow } from './clock.ts'
import { coldAfterMs, showIdleWarning } from '../src/idle-warning.ts'
import { isTestCall } from '../src/activity.ts'
import { PARTY_MS, partyYard } from '../src/party.ts'
import { heard, resetTicketReplay } from './picture.ts'
import { crewOf, crewUsageOf } from '../src/layout/crew.ts'
import type { CrewContext } from '../types/crew.ts'
import type { CodexCache, CodexRun } from '../src/codex-runs.ts'
import { readCodex } from './codex.ts'

// The live Yard: read from the repository the session is in, within PLAN 4.3's
// budget. The engine calls stay in this file; everything that decides what is
// read or drawn is in src/.

/** What the pane draws: the live Yard, or none yet. */
type TicketGit = { ticketHistory?: TicketHistory; tagged?: TaggedTips; landed?: ReadonlyMap<string, string>; unstarted?: ReadonlySet<string> }
type Held = TicketGit & { cwd: string; fingerprint: string; read: GitRead | ReadFailed; yard?: Yard; key?: string; gitProblem?: string }

let held: Held | undefined
let storeProblem: string | undefined
let running: Promise<void> | undefined
let runningSince = 0
let refreshRun = 0
/** T343: replaced by a reload or a store reset; a git read that began before it may not log its git events. Never tied to refreshRun (T214 replacements still log). */
let logReset: object = {}
let again: { force: boolean; at?: string } | undefined
let beats = 0
const caches = new Map<string, Cache>()
let codexCache: CodexCache = new Map()
let codexCommon: string | undefined
let codexCheckedAt: number | undefined
let codex: readonly CodexRun[] = []

/** One view per Yard (M1): the panes' playlists tell Yards apart by identity, so a fresh copy on every call replayed every change. */
const views = new WeakMap<Yard, Yard>()
const yardRepos = new WeakMap<Yard, string>()

export const repoForYard = (yard: Yard): string | undefined => yardRepos.get(yard)

const deployLandings = new Map<string, DeployLandings>()
export const landingsForYard = (yard: Yard): DeployLandings | undefined => deployLandings.get(repoForYard(yard) ?? '')

/** T392 party mode: a made-up Yard, kept apart from `held` so nothing real is read, logged or written while it plays. */
let party: { startedAt: number; seed: number; yard?: Yard } | undefined
export const partyOn = (): boolean => party !== undefined
export const partyStop = (): void => { party = undefined }
export function partyStart(now: number): void { party = { startedAt: now, seed: now, yard: partyYard(0, now, now) } }
/** One tick: the party Yard for `now`, or undefined (and party off) once the show is over. */
export function partyTick(now: number): Yard | undefined {
  if (party === undefined) return undefined
  if (now - party.startedAt >= PARTY_MS) return void (party = undefined)
  return party.yard = partyYard(now - party.startedAt, party.seed, now)
}

/** The Yard to draw now, or undefined before the first read. */
export function liveYard(now?: number): Yard | undefined {
  if (party !== undefined) return party.yard
  if (held?.fingerprint === 'no-cwd') return
  const next = held?.yard?.roster?.nextCodexAt
  if (now !== undefined && next !== undefined && next <= now) compose(now)
  const yard = held?.yard
  if (yard === undefined || !yard.decisions.some(one => waitKey(one) !== one.id)) return yard
  const kept = views.get(yard)
  if (kept !== undefined) return kept
  const keyOf = (id: string) => waitKey(yard.decisions.find(one => one.id === id) ?? { id })
  // The existing renderers use an id in their Button keys and callbacks. Give them
  // a versioned view of that id, while keeping the id stable in the model and store.
  const view: Yard = { ...yard, decisions: yard.decisions.map(one => ({ ...one, id: waitKey(one) })), tickets: yard.tickets === undefined ? undefined : { ...yard.tickets, list: yard.tickets.list.map(one => one.waitsOn === undefined ? one : { ...one, waitsOn: { ...one.waitsOn, decision: keyOf(one.waitsOn.decision) } }) } }
  const common = repoForYard(yard)
  if (common !== undefined) yardRepos.set(view, common)
  views.set(yard, view)
  return view
}

async function runGit($: EngineInterface, argv: readonly string[], cwd: string, env?: Readonly<Record<string, string>>): Promise<GitRun> {
  const ran = await $.process.run(['git', ...argv], { cwd, timeoutMs: thresholds.gitReadTimeoutMs, env: readOnlyGitEnv(env) })
  return { exitCode: ran.exitCode, stdout: ran.stdout, stderr: ran.stderr }
}

/** This session's scratch git folder, made once, outside every repository. */
let scratchFolder: Promise<string | undefined> | undefined

/** The host's temporary folder: `%TEMP%` through cmd on Windows, else `$TMPDIR` or /tmp. The engine's fs has none. */
async function tempRoot($: EngineInterface): Promise<string | undefined> {
  try {
    const ran = await $.process.run(['cmd', '/d', '/c', 'echo %TEMP%'], { timeoutMs: 5000 })
    const said = ran.stdout.trim()
    if (ran.exitCode === 0 && said !== '' && !said.includes('%')) return said.replace(/\\/g, '/')
  } catch {}
  try {
    const ran = await $.process.run(['sh', '-c', 'printf %s "${TMPDIR:-/tmp}"'], { timeoutMs: 5000 })
    if (ran.exitCode === 0 && ran.stdout.trim() !== '') return ran.stdout.trim().replace(/\/+$/, '')
  } catch {}
  return undefined
}

/** A bare git folder in the temporary folder, made by git itself, whose objects folder takes what merge-tree writes. */
async function makeScratch($: EngineInterface, avoid: readonly string[]): Promise<string | undefined> {
  const root = await tempRoot($)
  // #10: a TEMP inside the watched checkout would put the scratch repository in it.
  if (root === undefined || isInsideAny(root, avoid)) return undefined
  void sweepScratch($, root).catch(() => undefined) // Not awaited: a chat never waits on the clean-up.
  const folder =`${root}/oh-my-clawd-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
  try {
    const ran = await runGit($, ['init', '--bare', '-q', folder], root)
    return ran.exitCode === 0 ? folder : undefined
  } catch {
    return undefined
  }
}

export async function scratchObjects($: EngineInterface, avoid: readonly string[] = []): Promise<string | undefined> {
  if (scratchFolder !== undefined) {
    // T480: another chat's sweep may have taken this folder after a week; make a new one then.
    const kept = await scratchFolder
    if (kept !== undefined && !(await runGit($, ['rev-parse', '--git-dir'], kept).then(ran => ran.exitCode === 0, () => false))) scratchFolder = undefined
  }
  scratchFolder ??= makeScratch($, avoid)
  const folder = await scratchFolder
  if (folder === undefined) scratchFolder = undefined
  return folder === undefined ? undefined : `${folder}/objects`
}

/** Removes a scratch folder: cmd's rmdir first (Windows), then rm -rf. The caller has checked the name. */
async function removeScratchFolder($: EngineInterface, folder: string): Promise<void> {
  try {
    const ran = await $.process.run(['cmd', '/d', '/c', 'rmdir', '/s', '/q', folder.replace(/\//g, '\\')], { timeoutMs: 10000 })
    if (ran.exitCode === 0) return
  } catch {}
  try {
    await $.process.run(['rm', '-rf', '--', folder], { timeoutMs: 10000 })
  } catch {}
}

/** Removes this session's scratch folder, at the session's end. Only a folder this file named is ever removed. */
export async function dropScratch($: EngineInterface): Promise<void> {
  const folder = await scratchFolder
  scratchFolder = undefined
  if (folder === undefined || !/\/oh-my-clawd-[a-z0-9]+$/.test(folder)) return
  await removeScratchFolder($, folder)
}

/** A scratch folder's name is `oh-my-clawd-`, the 8-digit base-36 clock stamp, then up to 6 random characters. */
const scratchName = /^oh-my-clawd-([0-9a-z]{8})[0-9a-z]{0,6}$/
let scratchSwept = false

/** A scratch has a bare repo's HEAD and objects. merge-tree writes objects there without creating refs. */
async function isScratchShaped($: EngineInterface, folder: string): Promise<boolean> {
  try {
    await Promise.all([$.fs.stat(`${folder}/HEAD`), $.fs.stat(`${folder}/objects`)])
    const refs = await runGit($, ['--git-dir=.', 'for-each-ref', '--count=1', '--format=%(refname)'], folder)
    return refs.exitCode === 0 && refs.stdout === '' && refs.stderr === ''
  } catch { return false }
}

/** T480: removes scratch folders left in the temp folder by chats that never ended cleanly. Best effort, once per load. */
async function sweepScratch($: EngineInterface, root: string): Promise<void> {
  if (scratchSwept) return
  scratchSwept = true
  const listings: (readonly string[])[] = [
    ['cmd', '/d', '/c', 'dir', '/b', '/ad', `${root.replace(/\//g, '\\')}\\oh-my-clawd-*`],
    ['ls', '-1p', '--', root], // -p marks folders with a slash; files are skipped below.
  ]
  let removed = 0
  for (const argv of listings) {
    let said: string
    try {
      const ran = await $.process.run(argv, { timeoutMs: 10000 })
      if (ran.exitCode !== 0) continue
      said = ran.stdout
    } catch { continue }
    const isListing = argv[0] === 'ls'
    for (const line of said.split(/\r?\n/).map(line => line.trim())) {
      if (isListing && !line.endsWith('/')) continue // A file, not a folder.
      const name = isListing ? line.slice(0, -1) : line
      // Check the name, age, bare shape and absence of refs before each delete.
      const stamp = scratchName.exec(name)?.[1]
      const made = stamp === undefined ? NaN : parseInt(stamp, 36)
      if (Number.isFinite(made) && Date.now() - made > thresholds.scratchKeepMs && await isScratchShaped($, `${root}/${name}`)) {
        await removeScratchFolder($, `${root}/${name}`)
        if (++removed >= thresholds.scratchSweepMax) return // The rest wait for later loads.
      }
    }
    return
  }
}

async function readText($: EngineInterface, path: string): Promise<string | undefined> {
  try {
    return String(await $.fs.read(path))
  } catch {
    return undefined
  }
}

async function statOf($: EngineInterface, path: string): Promise<number | undefined> {
  try {
    const stat = await $.fs.stat(path)
    return typeof stat.mtimeMs === 'number' ? stat.mtimeMs : undefined
  } catch {
    return undefined
  }
}

async function namesIn($: EngineInterface, path: string): Promise<string[] | undefined> {
  try { return (await $.fs.list(path)).map(entry => entry.name) } catch { return undefined }
}

const storeCache = new Map<string, { size: number; mtime: number; text: string }>()
const populatedFolders = new Set<string>()

async function storedText($: EngineInterface, path: string): Promise<string | undefined> {
  try {
    const { size, mtimeMs } = await $.fs.stat(path)
    const was = storeCache.get(path)
    if (was?.size === size && was.mtime === mtimeMs) return was.text
    const text = String(await $.fs.read(path))
    storeCache.set(path, { size, mtime: mtimeMs, text })
    return text
  } catch (error) {
    if (!missingStoreFile(error)) throw error
    storeCache.delete(path)
    return undefined
  }
}

async function storedFiles($: EngineInterface, dir: string, suffix: string): Promise<string[]> {
  const entries = await $.fs.list(dir).catch((error: unknown) => {
    if (missingStoreFile(error) && !populatedFolders.has(dir)) return []
    throw error
  })
  const paths = new Set(entries.filter(one => one.kind === 'file' && one.name.endsWith(suffix) && !/[/\\]/.test(one.name)).map(one => `${dir}/${one.name}`))
  const files = await Promise.all([...paths].map(async path => {
    const file = await storedText($, path)
    if (file === undefined) throw new Error(readWords.changed)
    return file
  }))
  if (paths.size > 0) populatedFolders.add(dir)
  else populatedFolders.delete(dir)
  for (const path of storeCache.keys()) if (path.startsWith(`${dir}/`) && path.slice(dir.length + 1).endsWith(suffix) && !path.slice(dir.length + 1).includes('/') && !paths.has(path)) storeCache.delete(path)
  return files
}

const parseCache = new Map<string, { files: readonly string[]; extra: unknown; value: unknown }>()

/** T113: reuses the last parse while every file's text (and `extra`) is the same; `own` stores the result as the next `extra`. */
export function parsedOnce<T>(key: string, files: readonly string[], extra: unknown, make: () => T, own = false): T {
  const was = parseCache.get(key)
  if (was && was.extra === extra && was.files.length === files.length && was.files.every((text, i) => text === files[i])) return was.value as T
  const value = make()
  parseCache.set(key, { files: [...files], extra: own ? value : extra, value })
  return value
}

let lastDrawAt = -Infinity
let lastCrewDrawAt = -Infinity
let storeCheckedAt = -Infinity
/** Called at the start of each pane or band render: a chat that draws keeps the fast store timer (T113). */
export function noteSeen(isCrew = false): void {
  drawn = true
  if (isCrew) crewDrawn = true
}
let drawn = false
let crewDrawn = false

function resetStore(): void {
  logReset = {}
  const landings = deployLandings.get(storeCommon ?? '')
  if (landings) for (const id of landings.keys()) landings.set(id, null)
  parseCache.clear()
  storeCheckedAt = -Infinity
  logEvents = []
  ticketEvents = []
  sharedEntries = []
  sharedLaunches = []
  digestDelivered.clear()
  helperTickets = new Map()
  resetTicketReplay()
  setup = undefined
  setupOwner = setupClaim = setupHints = undefined
  guideTool = streamsPrompted = undefined
  setupRun = setupOf([])
  crewContexts.clear()
  titleCache.clear()
  transcriptTitles = new Map()
  sessionsAt = -Infinity
  others = []
  recordedBeats = []
  ticketsOn = false
  resetHeartbeat()
  storeCache.clear()
  populatedFolders.clear()
  storeProblem = undefined
  tagAsked.clear()
  chatsBefore = undefined
  branchLog = []
  hasStarted = false
  pending.clear()
  heldChecked = false
  heldLegacyAliases = undefined
  restoredLegacyPresses.clear()
  bandSaid = undefined
  bandDelivery = undefined
}

/**
 * Reads the repository again. A refresh asked for while one runs is queued,
 * not dropped (F8). Unforced, a refresh whose fingerprint has not moved costs
 * two git processes and draws nothing new.
 */
export async function refresh($: EngineInterface, force = false, interactive?: boolean): Promise<void> {
  if (interactive !== undefined) guideStarted = interactive
  // The session.start hook requests a forced refresh. Periodic and cwd refreshes use refreshGit directly.
  if (force) {
    logReset = {}
    const current = identitySession = {}
    stopIdentity()
    redrawTimer?.cancel?.()
    redrawTimer = undefined
    await quietly(async () => {
      const id = await $.session.id()
      if (identitySession !== current) return
      setHeartbeatSession(id, true)
      const now = await $.clock.now()
      if (identitySession === current) seekIdentity($, id, now)
    })
    await noteFolder($)
  }
  return refreshGit($, force)
}

/** `at`: another folder than the chat's own, read for a helper's call. */
async function refreshGit($: EngineInterface, force: boolean, at?: string): Promise<void> {
  if (running !== undefined) {
    if (Date.now() - runningSince < thresholds.refreshStuckMs) {
      again = { force: force || again?.force === true, at: at ?? again?.at }
      return running
    }
    // T214: start cold so the stuck read's cached worktrees are left behind too.
    caches.clear()
  }
  const run = ++refreshRun
  running = (async () => {
    let asked: typeof again = { force, at }
    while (asked !== undefined && run === refreshRun) {
      again = undefined
      try {
        runningSince = Date.now()
        await readOnce($, asked.force, run, asked.at)
      } catch {
        // Nothing the mod does may break the chat; the next refresh tries again.
      }
      asked = again
    }
  })().finally(() => {
    if (run === refreshRun) running = undefined
  })
  return running
}

/**
 * T556: where the chat itself is. In a helper's hook `$.session.cwd()` is the helper's own folder, so each hook and timer of the
 * chat notes its folder first, and a folder a helper was seen in counts as the chat's move only when one of those says so.
 */
let chatAt: string | undefined
const helperFolders = new Set<string>()

/** Called first in a hook or a timer: `helper` is the id of the helper whose hook it is. */
export async function noteFolder($: EngineInterface, helper?: string): Promise<void> {
  try {
    const cwd = await $.session.cwd() ?? ''
    if (helper === undefined) chatAt = cwd
    else helperFolders.add(cwd)
  } catch {}
}

function ownFolder(cwd: string): string {
  if (chatAt === undefined || !helperFolders.has(cwd)) chatAt = cwd
  return chatAt
}

// An empty answer is a chat without a folder. A refusal leaves the folder unknown.
async function chatFolder($: EngineInterface): Promise<string | undefined> {
  try { return ownFolder(await $.session.cwd() ?? '') } catch { return undefined }
}

/**
 * Engine-loaded code has no `process`: learn the platform once, for path folding and (T537) for the measured font table the
 * layout fits words with: San Francisco and Menlo on a Mac, Segoe UI and Consolas elsewhere. A refusal keeps both as before.
 */
let platformLearned: Promise<void> | undefined
function learnPlatform($: EngineInterface): Promise<void> {
  return platformLearned ??= (async () => {
    try {
      const platform = (await $.session.info())?.platform
      tellPlatform(platform)
      tellTextPlatform(platform)
    } catch {}
  })()
}

function gitIo($: EngineInterface): Pick<Io, 'git' | 'scratch'> {
  return {
    git: (argv, at, env) => runGit($, argv, at, env),
    scratch: avoid => scratchObjects($, avoid),
  }
}

async function readOnce($: EngineInterface, force: boolean, run: number, at?: string): Promise<void> {
  await learnPlatform($)
  const reset = logReset
  const identity = identitySession
  const folder = at ?? await chatFolder($)
  const cwd = folder ?? ''
  let now = Date.now()
  try { now = await $.clock.now() } catch {}
  let cache = caches.get(cwd)
  if (cache === undefined) caches.set(cwd, (cache = newCache()))
  const io: Io = {
    ...gitIo($),
    readFile: path => optionalText($, path),
    stat: path => statOf($, path),
    list: path => namesIn($, path),
  }
  const first = (held?.yard?.tickets?.list ?? []).flatMap(t => t.state === 'open' && t.stage !== 'live' && t.branch !== undefined ? [t.branch] : [])
  let switchRead: Promise<boolean> | undefined
  // rev-parse identifies the shared ticket store before the worktree scan or first-run setup finishes.
  const onRepo = (common: string) => {
    if (!force && held?.read.ok && storeCommon === common) return
    switchRead = loadSwitch($, { cwd, common })
    void switchRead.then(async on => {
      if (on && (at ?? await chatFolder($)) === cwd && identity === identitySession && run === refreshRun) await registerTicketTool($, common)
    }).catch(() => undefined)
  }
  // A squash merge another chat saw stays merged here, also after later edits on the trunk.
  const landed = async (common: string) => loggedLandings(held?.read.ok && storeCommon === common ? ticketEvents : await loadTickets($, { cwd, common }))
  const measured: GitRead | ReadFailed = folder === undefined
    ? { ok: false, why: readWords.couldNotRead, fingerprint: 'no-cwd', processes: 0 }
    : folder === ''
    ? { ok: false, why: readWords.outside, fingerprint: 'outside', processes: 0, outside: true }
    : await readGit(io, cwd, now, cache, { force: force || held?.cwd !== cwd || held?.gitProblem !== undefined, first, onRepo, landed })
      .catch((error: unknown): ReadFailed => {
        const why = reasonOf(error)
        return { ok: false, why, fingerprint: `failed:${why}`, processes: 0 }
      })
  const sessionCache: CodexCache = measured.ok && codexCommon === measured.common ? codexCache : new Map()
  const checkedAt = measured.ok && codexCommon === measured.common ? codexCheckedAt : undefined
  const coldGuide = guideStarted && measured.ok && !measured.hasTrackFile && (!held?.read.ok || held.cwd !== cwd)
  const codexRead = measured.ok ? readCodex($, measured, now, sessionCache, checkedAt) : undefined
  const runs = coldGuide ? undefined : await codexRead
  const confirmed = at ?? await chatFolder($)
  if (run !== refreshRun) return
  if (confirmed !== folder) {
    again = { force: true }
    return
  }
  const gitProblem = measured.ok ? measured.readProblem : measured.noBranch || measured.outside || measured.gone ? undefined : readWords.git(measured.why)
  const read: GitRead | ReadFailed = measured
  const changedRuns = runs !== undefined && JSON.stringify(runs) !== JSON.stringify(codex)
  if (measured.ok && runs !== undefined) {
    codex = runs
    codexCommon = measured.common
    codexCheckedAt = now
    codexCache = sessionCache
  }
  if (held !== undefined && held.cwd === cwd && held.fingerprint === read.fingerprint && !held.gitProblem && !force) {
    if (changedRuns) {
      compose(now)
      await show($, now)
    }
    return
  }
  const previous = held
  const before = previous?.read
  const common = setupCommon(read, cwd)
  const differentRepo = storeCommon !== undefined && common !== undefined && storeCommon !== common
  const firstRead = !before?.ok || differentRepo
  const repo = read.ok ? { cwd, common: read.common } : undefined
  if (read.ok && before?.ok && read.common === before.common && previous) {
    cache.ticketHistory = caches.get(previous.cwd)?.ticketHistory ?? cache.ticketHistory
  }
  const initial = repo !== undefined && firstRead
    ? await Promise.all([loadTickets($, repo), switchRead ?? loadSwitch($, repo)]).catch(() => undefined)
    : undefined
  const [events, on] = initial ?? [differentRepo ? [] : ticketEvents, !differentRepo && ticketsOn]
  const ticketGit = read.ok && on
    ? await readTicketGit($, cwd, cache, read, now, events, differentRepo ? [] : logEvents, differentRepo ? undefined : previous)
    : !differentRepo ? { ticketHistory: previous?.ticketHistory, tagged: previous?.tagged, landed: previous?.landed, unstarted: previous?.unstarted } : {}
  const latest = at ?? await chatFolder($)
  if (run !== refreshRun) return
  if (latest !== folder) {
    again = { force: true }
    return
  }
  if (differentRepo) resetStore()
  if (common !== undefined) storeCommon = common
  if (initial !== undefined) [ticketEvents, ticketsOn] = initial
  // A real earlier snapshot of this folder stays on screen, with the problem noted; only no snapshot at all is "could not read".
  const snapshot = !read.ok && gitProblem && held?.cwd === cwd && held.read.ok ? held.read : read
  held = { ...ticketGit, cwd, fingerprint: read.fingerprint, read: snapshot, gitProblem, yard: differentRepo ? undefined : held?.yard }
  compose(now)
  if (common !== undefined && (firstRead || previous?.cwd !== cwd)) {
    const dir = await beatFolder($, { cwd, common })
    if (dir !== undefined) {
      try {
        await readSetup($, dir, common, read.ok && read.hasTrackFile)
        if (guideStarted && (!read.ok || !read.hasTrackFile)) await firstSetup($)
      } catch (error) { storeProblem = readWords.store(reasonOf(error)) }
    }
  }
  if (!read.ok) {
    return show($, now, true)
  }
  if (coldGuide) {
    const runs = await codexRead
    if (run !== refreshRun || !await stillHere($, { cwd, common: read.common })) return
    if (runs !== undefined) {
      codex = runs
      codexCommon = read.common
      codexCheckedAt = now
      codexCache = sessionCache
    }
  }
  if (firstRead) compose(now)
  await quietly(() => noteTips($, read, cache.landed, { cwd, common: read.common }, now))
  const gitEvents = before?.ok && before.common === read.common && before.fingerprint !== read.fingerprint
    ? await gitLogEntries(io, cache, before, read, now)
    : []
  await watchWorld($, now, gitEvents, { cwd, common: read.common }, reset)
  await publish($)
  await show($, now, true)
}

/** The Yard from the last git read, this chat's crew, the other chats' heartbeats and the decision log. Kept as it was when nothing drawn changed, unless `isTick` (ages move). */
function compose(now: number, isTick = false): void {
  if (held === undefined) return
  // Log writes can resume with a timestamp taken before a newer compose.
  if (held.yard) now = Math.max(now, held.yard.at)
  const { read, cwd, tagged, ticketHistory, landed, unstarted } = held
  const name = cwd.replace(/\\/g, '/').split('/').filter(Boolean).at(-1) ?? 'repository'
  const previousCodex = new Map(held.yard?.actors.filter(actor => actor.codexPose !== undefined).map(actor => [actor.id, actor] as const))
  const yard: Yard & { helperTickets?: HelperTickets } = read.ok
    ? buildYard(read, now, { setup, setupOwner, chatName: nameOfThisChat(session) ?? words.thisChat, ...(janitorText === undefined ? {} : { janitorLog: janitorText }), tickets: { isOn: ticketsOn, events: ticketEvents, tagged, ticketHistory, landed, unstarted }, people: { crew, beats: others, recordedBeats, session, observer, cwd, events: logEvents, sharedLog: sharedLaunches, helperTickets, parentSession, sessions: appSessions, listedAt, transcriptTitles, codex: codexCommon === read.common ? codex : [], previousCodex } })
    : failedYard(read, now, name, cwd)
  if (yard.helperTickets !== undefined) helperTickets = yard.helperTickets
  const common = setupCommon(read, cwd)
  if (common !== undefined) yardRepos.set(yard, common)
  if (read.ok) yard.lastWorkedAt = Math.max(repositoryWorkAt(yard, recordedBeats), held.yard?.lastWorkedAt ?? 0)
  if (!read.ok && common !== undefined && common === storeCommon && read.outside && setupOwner?.guided) {
    yard.setup = setup
    yard.lanes = setupLanes(setup)
    yard.tickets = ticketsOf({ now, isOn: ticketsOn, events: ticketEvents, decisions: [], work: [] })
    Object.assign(yard, decisionsOf({ now, session, events: logEvents, beats: [], actors: [], work: [], lanes: [], clashes: [], trunk: '' }))
  }
  if (held.gitProblem && !yard.unknowns.includes(held.gitProblem)) yard.unknowns.push(held.gitProblem)
  if (storeProblem) yard.unknowns.push(storeProblem)
  const events = read.ok ? yardEvents(held.yard, yard, logEvents, sharedEntries, session) : []
  if (read.ok) {
    yard.events = [...(held.yard?.events ?? []), ...events].slice(-LOG_SHOWN)
    if (!held.gitProblem && events.some(isYardLanding)) {
      let landings = deployLandings.get(read.common)
      if (!landings) deployLandings.set(read.common, landings = new Map())
      const count = landings.size
      hearDeploy(landings, held.yard, yard, events, logEvents, ticketEvents)
      if (landings.size !== count) isDirty = true
    }
  }
  if (read.ok && !held.gitProblem) {
    const changes = branchEntries(held.yard, yard)
    if (changes.length) branchLog = [...branchLog,...changes].slice(-LOG_SHOWN)
  }
  const key = sceneKey(yard)
  const changed = key !== held.key || isTick
  // The roster and set-up also redraw Crew, independently of the Yard and Tickets playlists.
  if (crewKey(yard) !== crewKey(held.yard)) isDirty = true
  held = { ...held, yard, key }
  if (changed || events.length) heard(liveYard() ?? yard, now)
  if (!changed) return
  isDirty = true
}

function crewKey(yard: Yard | undefined): string {
  const roster = yard?.roster
  return JSON.stringify([yard?.setup, roster?.orchestrator, roster?.strays, roster?.sharedTicket, roster?.actors.map(({ seenAt, ticket, ...actor }) =>
    [actor, actor.kind === 'agent' ? undefined : ticket, actor.codexPose === undefined && seenAt !== undefined && yard!.at - seenAt > LAST_SEEN_MS])])
}

/** What decides the picture, without the clock: a Yard whose key is unchanged is not drawn again. */
export function sceneKey(yard: Yard & { helperTickets?: HelperTickets }): string {
  const { events: _, roster: __, setup: ___, tickets, helperTickets: ____, lastWorkedAt, ...scene } = yard
  const actors = yard.actors.map(({ seenAt: _, activity: __, context: ___, spend: _spend, ticket, briefTicket: ____, briefTickets: _____, startedAt: ______, ...actor }) =>
    actor.kind === 'agent' || ticket === undefined ? actor : { ...actor, ticket })
  return JSON.stringify({ ...scene, at: 0, actors, quiet: !!quietSpell(yard),
    tickets: tickets === undefined ? undefined : { ...tickets, list: tickets.list.map(({ workers, ...ticket }) => ({
      ...ticket, workers: workers && [workers.lead?.id, workers.lead?.name, workers.lead?.role, workers.rider && workerKey(workers.rider), workers.waiting.map(workerKey)],
    })) } })
}

const workerKey = ({ actor, arrivedAt }: TicketRider) =>
  [actor.id, actor.name, actor.doing?.tool, actor.look, actor.move, actor.moveSince, arrivedAt, actor.codexPose]

/** Redraws the pane at most once a second, and only when the Yard changed. */
async function show($: EngineInterface, now: number, isNow = false): Promise<void> {
  if (!isDirty) return
  const wait = REDRAW_MS - (now - drawnAt)
  if (isNow || wait <= 0) {
    isDirty = false
    drawnAt = now
    $.ui.invalidate('ui.render')
    return
  }
  if (redrawTimer) return
  const timer: NonNullable<typeof redrawTimer> = {}
  redrawTimer = timer
  const clear = () => { if (redrawTimer === timer) redrawTimer = undefined }
  timer.cancel = managedTimer(tick => $.clock.after(wait, tick), () => {
    clear()
    return quietly(async () => show($, await $.clock.now()))
  }, clear)
}

async function quietly(work: () => Promise<void>): Promise<void> {
  try {
    await work()
  } catch {}
}

function reasonOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split(/\r?\n/)[0]!.slice(0, 120)
}

const REDRAW_MS = 1000
let drawnAt = 0
let isDirty = false
let redrawTimer: { cancel?: () => void } | undefined

// ---- This chat at work -------------------------------------------------------

let crew: Crew = newCrew(0)
let others: Heartbeat[] = []
let recordedBeats: Heartbeat[] = []
let session: string | undefined
let cliSession: string | undefined
let parentSession: string | undefined
const observerId = () => `observer-${shortId()}-${shortId()}`
let observer = observerId()
let retiringObserver = false
let identitySession: object | undefined = {}
type IdentityRead = { work: Promise<boolean>; pollAt?: number }
let identityReading: IdentityRead | undefined
let identityRetryAt = -Infinity
/** The first background lookup of this session's id that missed. */
let identityMissedAt: number | undefined
let userIdentityRetryAt = -Infinity
let userIdentityWait: Promise<boolean> | undefined
const identityTimers = new Set<() => void>()
let chatName: string | undefined

/** Whether this chat's own desktop id is known. */
export const isNamed = (): boolean => session !== undefined

/** Applies one event's change to the crew, then redraws if what is drawn changed. */
export async function crewDid($: EngineInterface, change: (crew: Crew, now: number) => Crew): Promise<void> {
  await quietly(async () => {
    setHeartbeatSession(await $.session.id())
    const now = await $.clock.now()
    crew = change(dailyUses(crew, now), now)
    compose(now)
    await show($, now)
    await publish($)
  })
}

/** This chat's sidebar title, from the classic hooks that carry it, and where its transcript is. */
export function titled(title: unknown, transcript?: unknown): void {
  if (typeof title === 'string' && title.trim() !== '') chatName = title.trim().slice(0, 60)
  if (typeof transcript === 'string' && transcript.trim() !== '') transcriptAt = transcript.replace(/\\/g, '/')
}

/** The transcript, as the classic hooks name it. */
let transcriptAt: string | undefined
let isTitleSought = false
let titleReadAt = -1

async function ownTranscriptPath($: EngineInterface): Promise<string | undefined> {
  if (transcriptAt !== undefined) return transcriptAt
  if (cliSession === undefined) return undefined
  const dir = await claudeDir($)
  if (dir === undefined) return
  const cwd = held && held.fingerprint !== 'no-cwd' ? held.cwd : await chatFolder($)
  return cwd === undefined ? undefined : transcriptPath(dir, cwd, cliSession)
}

/**
 * A fresh chat's title: the hooks carry it only from the second prompt, but
 * the host writes it to the transcript during the first turn. Until a title is
 * known, each beat reads the transcript for it (cheap while it is small).
 */
async function seekTitle($: EngineInterface): Promise<void> {
  if (chatName !== undefined || isTitleSought) return
  const path = await ownTranscriptPath($)
  if (path === undefined) return
  let size: number | undefined
  try {
    const stat = await $.fs.stat(path)
    size = typeof stat.size === 'number' ? stat.size : undefined
  } catch {}
  if (size === undefined) return
  if (size > transcriptLimits.recordBytes) {
    isTitleSought = true
    return
  }
  if (size === titleReadAt) return
  titleReadAt = size
  const titles = await scanTranscript($, { kind: 'titles', files: [path], maxBytes: transcriptLimits.recordBytes })
  if (titles && typeof titles === 'object') {
    const found = titles[path]
    if (typeof found === 'string' && chatName === undefined) chatName = found
  }
}

let crewAsked = 0
let crewLanded = 0

/** The engine's list of this chat's agents, and its model and context. */
export async function readCrew($: EngineInterface): Promise<void> {
  await quietly(async () => {
    // #26: a list that comes back after a newer one has landed is stale: it would bring finished helpers back to work.
    const asked = ++crewAsked
    const listed = await $.agent.list()
    if (asked < crewLanded) return
    crewLanded = asked
    const prior = crew.agents
    await crewDid($, (was, now) => agentsListed(was, listed, now))
    const now = await $.clock.now()
    const by = await byThis($)
    if (by === undefined) return
    await noteLog($, crew.agents.filter(one => (one.status === 'done' || one.status === 'failed') && prior.some(was => was.id === one.id && was.status !== one.status)).map(one => routineEntry('helper-finished', `helper-finished:${by.session}:${one.id}`, now, noDrift.helperFinished(one.name), by)))
  })
}

let contextGeneration = 0
let compactHold: { cancel?: () => void } | undefined
let compactApplying: Pick<Crew, 'context' | 'contextPercent'> | undefined
let compactTurnRunning = false
let idleTurn: { endedAt?: number; cancel?: () => void } | undefined

export function bandIdleWarning(now: number, tokens: number | undefined) {
  return showIdleWarning(now, idleTurn?.endedAt, compactTurnRunning, tokens)
}

export function clearIdleTurn($: EngineInterface) {
  const previous = idleTurn
  idleTurn = undefined
  if (previous) {
    previous.cancel?.()
    redrawAll($)
  }
}

export async function beginIdleTurn($: EngineInterface) {
  idleTurn?.cancel?.()
  const turn: NonNullable<typeof idleTurn> = {}
  idleTurn = turn
  const endedAt = await pictureNow($)
  if (idleTurn !== turn) return
  turn.endedAt = endedAt
  turn.cancel = managedTimer(tick => $.clock.after(coldAfterMs, tick), () => redrawAll($))
}

export function compactState() {
  return compactTurnRunning || compactApplying ? 'resting' : compactHold ? 'held' : 'ready'
}

/** The compact hook can clear Crew's reading before the pill's compact call settles. */
export function contextForBand(context: Crew['context']): Crew['context'] {
  return context ?? compactApplying?.context
}

function cancelCompactHold() {
  const previous = compactHold
  compactHold = undefined
  previous?.cancel?.()
}

export function compactTurn(running: boolean) {
  const previous = compactState()
  compactTurnRunning = running
  if (running) cancelCompactHold()
  if (previous !== compactState() && crew.context?.percent !== undefined) isDirty = true
}

export async function clearContextReading($: EngineInterface) {
  contextGeneration++
  cancelCompactHold()
  if (session !== undefined && crewContexts.delete(session)) isDirty = true
  await crewDid($, forgetContext)
}

const compactOperation = 'session.compact'
type CompactFailure = { error: unknown } | { result: NonNullable<Awaited<ReturnType<EngineInterface['session']['compact']>>> }

function compactErrorFields(error: unknown) {
  const fault = error as { name?: unknown; message?: unknown } | null
  let name: unknown, message: unknown
  try { name = fault?.name } catch {}
  try { message = fault?.message } catch {}
  return { name, message }
}

function compactFailureToast(failure: CompactFailure): string {
  if ('error' in failure) {
    const { message } = compactErrorFields(failure.error)
    return compactToast(false, message ?? failure.error)
  }
  let detail: unknown
  try { detail = failure.result.skip } catch {}
  return compactToast(true, detail)
}

function compactDiagnostic(at: number, failure: CompactFailure): string {
  const meta = { at, operation: compactOperation }
  try {
    return JSON.stringify({ ...meta, ...failure }, (_key, value) =>
      value instanceof Error ? { ...value, name: value.name, message: value.message, stack: value.stack, cause: value.cause } : value)
  } catch {
    const rejected = 'error' in failure
    const value = rejected ? failure.error : failure.result
    const { name, message } = compactErrorFields(value)
    let detail = [name, message].filter(field => typeof field === 'string' && field !== '').join(': ')
    if (!detail) try { detail = String(value) } catch {}
    return JSON.stringify({ ...meta, ...(rejected ? { error: detail } : { result: detail }) })
  }
}

export function pressCompact($: EngineInterface, undo: boolean) {
  if (partyOn()) return
  if (crew.context?.percent === undefined || compactState() !== (undo ? 'held' : 'ready')) return
  if (undo) {
    cancelCompactHold()
    redrawAll($)
    return
  }
  const hold: NonNullable<typeof compactHold> = {}
  compactHold = hold
  hold.cancel = managedTimer(tick => $.clock.after(HOLD_MS, tick), async () => {
    if (compactHold !== hold) return
    cancelCompactHold()
    const previous = { context: crew.context, contextPercent: crew.contextPercent }
    compactApplying = previous
    redrawAll($)
    const repo = repoOfHeld()
    let installed = false
    let failure: CompactFailure | undefined
    let fallbackGeneration: number | undefined
    try {
      const result = await $.session.compact()
      if (result != null && 'skip' in result) failure = { result }
      else installed = true
    } catch (error) {
      failure = { error: error ?? null }
      const { name, message } = compactErrorFields(error)
      if ([name, typeof error === 'string' ? error : message].some(field => typeof field === 'string' && /headless|sdk/i.test(field))) {
        fallbackGeneration = contextGeneration
        try {
          await $.command.run({ command: 'compact' })
          failure = undefined
        } catch {}
      }
    }
    compactApplying = undefined
    if (fallbackGeneration !== undefined && fallbackGeneration !== contextGeneration) {
      redrawAll($)
      return
    }
    if (installed) {
      if (crew.contextCleared) isDirty = true
      await clearContextReading($)
    } else if (crew.contextCleared) {
      const generation = contextGeneration
      await crewDid($, was => {
        if (!was.contextCleared || generation !== contextGeneration) return was
        const { contextCleared: _, ...rest } = was
        return { ...rest, ...previous }
      })
    } else if (crew.context?.percent !== undefined && !compactTurnRunning) {
      redrawAll($)
    }
    if (failure !== undefined) {
      const toast = compactFailureToast(failure)
      const outcome = failure
      await Promise.all([
        quietly(async () => { await $.ui.toast(toast) }),
        quietly(async () => {
          const at = await pictureNow($)
          await noteLog($, [], repo, compactDiagnostic(at, outcome))
        }),
      ])
    }
  }, () => {
    if (compactHold !== hold) return
    compactHold = undefined
    redrawAll($)
  })
  if (compactHold === hold) redrawAll($)
}

export async function readUsage($: EngineInterface, model: string | undefined): Promise<void> {
  await quietly(async () => {
    const generation = contextGeneration
    const { context, cost } = await $.session.usage()
    const breakdown = context?.breakdown
    const point = breakdown?.isAutoCompactEnabled === true && isCompactPoint(breakdown.autoCompactThreshold)
      ? breakdown.autoCompactThreshold : undefined
    const named = model ?? (await $.session.model())
    await crewDid($, was => generation === contextGeneration
      ? usageSeen(was, named, context?.tokens, context?.window, context?.percent, point, cost?.usd) : was)
  })
}

// ---- Heartbeats --------------------------------------------------------------

let storeCommon: string | undefined
let wroteAt = -Infinity
let wroteKey = ''
let heartbeatWriting: Promise<void> | undefined
let heartbeatPending: { kind: 'change' | 'beat'; retryAt?: number } | undefined
let heartbeatTimer: { dueAt: number; cancel?: () => void } | undefined
let heartbeatEnded = false
let heartbeatStartedAt: number | undefined
let heartbeatGeneration = 0
let heartbeatText: { text: string | undefined } | undefined
const heartbeatTempSuffix = `.${Math.random().toString(36).slice(2)}.tmp`
let moveWith: 'cmd' | 'mv' | undefined

function resetHeartbeat(): void {
  heartbeatGeneration++
  wroteAt = -Infinity
  wroteKey = ''
  heartbeatText = undefined
  heartbeatPending = undefined
  cancelHeartbeatTimer()
}

function cancelHeartbeatTimer(): void {
  heartbeatTimer?.cancel?.()
  heartbeatTimer = undefined
}

function setHeartbeatSession(id: string, restarted = false, keepIdentityWait?: () => void): void {
  if (cliSession === id && !restarted) return
  if (cliSession !== id) {
    cliSession = id
    session = isDesktopId(id) ? id : undefined
    parentSession = undefined
    observer = observerId()
    retiringObserver = false
  }
  stopIdentity(keepIdentityWait)
  identityRetryAt = -Infinity
  identityMissedAt = undefined
  userIdentityRetryAt = -Infinity
  heartbeatEnded = false
  heartbeatStartedAt = undefined
  resetHeartbeat()
}

async function heartbeatSessionIsCurrent($: EngineInterface, id: string, generation: number): Promise<boolean> {
  const current = await $.session.id()
  if (generation !== heartbeatGeneration) return false
  setHeartbeatSession(current)
  return current === id
}

/** The user's .claude folder: where the mod itself is installed, else the home folder the host names. */
async function claudeDir($: EngineInterface): Promise<string | undefined> {
  await learnPlatform($)
  claudeAt ??= await findClaudeDir($)
  // #10: a CLAUDE_CONFIG_DIR inside the watched checkout, its git folder or a worktree would put the mod's writes in the repository.
  const read = held?.read
  return claudeAt === undefined || isInsideAny(claudeAt, [held?.cwd, ...(read?.ok ? [read.common, ...read.worktrees.map(tree => tree.path)] : [])]) ? undefined : claudeAt
}

let claudeAt: string | undefined

export async function readBandSize($: EngineInterface): Promise<boolean> {
  const dir = await claudeDir($)
  return dir !== undefined && (await readText($, `${dir}/oh-my-clawd/${bandCard.sizeFile}`))?.trim() === 'true'
}

export async function saveBandSize($: EngineInterface, compact: boolean): Promise<void> {
  if (partyOn()) return
  const dir = await claudeDir($)
  if (dir !== undefined) await $.fs.write(`${dir}/oh-my-clawd/${bandCard.sizeFile}`, JSON.stringify(compact))
}

async function findClaudeDir($: EngineInterface): Promise<string | undefined> {
  try {
    const configured = (await $.env.get('CLAUDE_CONFIG_DIR'))?.replace(/\\/g, '/').replace(/\/+$/, '')
    if (configured && /^(?:[a-z]:)?\//i.test(configured)) return configured
  } catch {}
  const root = $.plugin.root.replace(/\\/g, '/')
  // Only an installed or dev mod's root names the user's .claude folder: a checkout in a
  // repository's own .claude/worktrees (a --plugin-dir run) would put files in that repository.
  const at = root.toLowerCase().search(/\/\.claude\/(plugins|dev-mods)\//)
  if (at >= 0) return root.slice(0, at + '/.claude'.length)
  try {
    const ran = await $.process.run(['cmd', '/d', '/c', 'echo %USERPROFILE%'], { timeoutMs: 5000 })
    const said = ran.stdout.trim()
    if (ran.exitCode === 0 && said !== '' && !said.includes('%')) return `${said.replace(/\\/g, '/')}/.claude`
  } catch {}
  try {
    const ran = await $.process.run(['sh', '-c', 'printf %s "$HOME"'], { timeoutMs: 5000 })
    if (ran.exitCode === 0 && ran.stdout.trim() !== '') return `${ran.stdout.trim()}/.claude`
  } catch {}
  return undefined
}

// ---- The app's own record of this chat (backlog 19) ---------------------------

let desktopAliases = new Map<string, string>()
let redirectAliases = new Map<string, string>()
const directAliases = new Map<string, string>()
const historicalAliases = new Map<string, string | undefined>()
const heartbeatAliases = new Map<string, string>()
const cliByDesktop = new Map<string, string>()
const appCli = (row: Record<string, unknown>) => row.cliSessionId ?? row.cli_session_id
const appId = (row: Record<string, unknown>) => row.sessionId ?? row.session_id ?? row.id
const appHistory = (row: Record<string, unknown>) => row.lastAssistantCliSessionId ?? row.last_assistant_cli_session_id

function rememberAppRecords(records: readonly Record<string, unknown>[], legacy: readonly (readonly [string, string])[] = []): void {
  if (records.length === 0 && !legacy.some(([cli, id]) => heartbeatAliases.get(cli) !== id)) return
  for (const [cli, id] of legacy) heartbeatAliases.set(cli, id)
  for (const row of records) {
    const id = appId(row)
    if (!isDesktopId(id)) continue
    const cliSessionId = appCli(row)
    const lastAssistantCliSessionId = appHistory(row)
    if (typeof lastAssistantCliSessionId === 'string' && lastAssistantCliSessionId !== '') {
      const prior = historicalAliases.get(lastAssistantCliSessionId)
      historicalAliases.set(lastAssistantCliSessionId, !historicalAliases.has(lastAssistantCliSessionId) || prior === id ? id : undefined)
    }
    if (typeof cliSessionId === 'string' && cliSessionId !== '') {
      const previousCli = cliByDesktop.get(id)
      if (previousCli !== undefined && previousCli !== cliSessionId && directAliases.get(previousCli) === id) directAliases.delete(previousCli)
      directAliases.set(cliSessionId, id)
      cliByDesktop.set(id, cliSessionId)
    }
  }
  const aliases = new Map(heartbeatAliases)
  const redirects = new Map(heartbeatAliases)
  for (const [cli, id] of historicalAliases) {
    if (id === undefined) aliases.delete(cli)
    else aliases.set(cli, id)
    // History alone can identify a stored actor, but cannot route an answer.
    if (id === undefined || redirects.get(cli) !== id) redirects.delete(cli)
  }
  for (const [cli, id] of directAliases) {
    aliases.set(cli, id)
    redirects.set(cli, id)
  }
  const changed = (was: ReadonlyMap<string, string>, next: ReadonlyMap<string, string>) =>
    was.size !== next.size || [...next].some(([cli, id]) => was.get(cli) !== id)
  if (changed(desktopAliases, aliases) || changed(redirectAliases, redirects)) {
    desktopAliases = aliases
    redirectAliases = redirects
  }
}

function stopIdentity(keep?: () => void): void {
  identityReading = undefined
  if (keep === undefined) userIdentityWait = undefined
  for (const stop of identityTimers) if (stop !== keep) stop()
}

function waitOnIdentity($: EngineInterface, work: (stop: () => void) => Promise<unknown>): Promise<boolean> {
  return new Promise(resolve => {
    let cancelTimer: (() => void) | undefined
    const finish = (settled: boolean) => {
      if (!identityTimers.delete(stop)) return
      clearTimeout(fallback)
      cancelTimer?.()
      resolve(settled)
    }
    const stop = () => finish(false)
    identityTimers.add(stop)
    // The host may never finish registering its timer.
    const fallback = setTimeout(stop, identityLimits.waitMs)
    cancelTimer = managedTimer(tick => $.clock.after(identityLimits.waitMs, tick), stop, stop)
    if (!identityTimers.has(stop)) cancelTimer()
    void work(stop).then(() => finish(true), () => finish(true))
  })
}

async function listApp($: EngineInterface): Promise<Record<string, unknown>[] | undefined> {
  if (identitySession === undefined) return undefined
  try {
    let rows: Record<string, unknown>[] | undefined
    const reading = $.mcp.call('ccd_session_mgmt', 'list_sessions', { include_archived: true, limit: 100 })
      .then(result => { rows = sessionRows(result) })
    if (await waitOnIdentity($, () => reading)) return rows
  } catch { return undefined }
  return undefined
}

/** Resolve the engine's CLI id at start, or when its app record first arrives. */
function seekIdentity($: EngineInterface, cli: string, now: number, byUser = false): void {
  if (identitySession === undefined || (!byUser && now < identityRetryAt)) return
  if (identityReading !== undefined) {
    // Remember the first due poll while a user retry is still reading.
    if (!byUser) identityReading.pollAt ??= now
    return
  }
  const reading: IdentityRead = {
    work: readIdentity($, cli, now, () => identityReading === reading && !heartbeatEnded).catch(() => false),
    pollAt: byUser ? undefined : now,
  }
  identityReading = reading
  void quietly(async () => {
    let changed: boolean
    try {
      changed = await reading.work
      if (identityReading !== reading) return
    } finally {
      if (identityReading === reading) {
        identityReading = undefined
        if (session === undefined && reading.pollAt !== undefined) {
          if (byUser) seekIdentity($, cli, reading.pollAt)
          else {
            const at = reading.pollAt, first = identityMissedAt ??= at
            identityRetryAt = identityLimits.earlyMs.map(ms => first + ms).find(due => due > at) ?? at + identityLimits.retryMs
          }
        }
      }
    }
    if (!changed || repoOfHeld(true) === undefined || cli !== cliSession || heartbeatEnded) return
    if (polling) pollAgain = true
    else await checkStore($)
  })
}

async function readIdentity($: EngineInterface, cli: string, now: number, isCurrent: () => boolean): Promise<boolean> {
  const reading = readAppRecords($)
  if (!await waitOnIdentity($, () => reading) || !isCurrent()) return false
  let records = await reading
  const direct = records.some(row => appCli(row) === cli)
  let listing = !direct && !isDesktopId(cli) ? await listApp($) : undefined
  if (!isCurrent()) return false
  const matches = (rows: readonly Record<string, unknown>[]) => new Set(rows.filter(row => appHistory(row) === cli).map(appId).filter(isDesktopId))
  const initial = [...(listing ?? []), ...records]
  let historical: string | undefined
  if (!isDesktopId(cli) && !initial.some(row => appCli(row) === cli && isDesktopId(appId(row)))) {
    const found = matches(initial)
    if (found.size === 1) {
      // A historical id may have acquired another claimant since the first lookup.
      const checked = await listApp($)
      if (!isCurrent()) return false
      const rereading = readAppRecords($)
      const reread = await waitOnIdentity($, () => rereading) ? await rereading : undefined
      if (!isCurrent()) return false
      if (checked !== undefined && reread !== undefined) {
        listing = checked
        records = reread
        const current = matches([...checked, ...records])
        const candidate = [...found][0]
        if (current.size === 1 && matches(checked).has(candidate)) historical = candidate
      }
    }
  }
  const priorAliases = desktopAliases, priorSession = session, priorParent = parentSession
  if (listing !== undefined) {
    appSessions = sessionsOf(listing) ?? []
    listedAt = now
  }
  rememberAppRecords([...(listing ?? []), ...records.slice().reverse()])
  const next = isDesktopId(cli) ? cli : directAliases.get(cli) ?? historical ?? session
  const account = records.find(row => appId(row) === next) ?? listing?.find(row => appId(row) === next)
  const from = account?.spawnedFrom as { sessionId?: unknown } | undefined
  const parent = account?.parentSessionId ?? from?.sessionId
  if (account !== undefined || next !== session) parentSession = next !== undefined && isDesktopId(parent) ? parent : undefined
  if (session === undefined && next !== undefined) {
    retiringObserver = true
    resetHeartbeat()
  }
  session = next
  return priorAliases !== desktopAliases || priorSession !== session || priorParent !== parentSession
}

/** The desktop app's private session records, newest first, read only. */
async function readAppRecords($: EngineInterface): Promise<Record<string, unknown>[]> {
  const dir = await claudeDir($)
  let home = dir?.replace(/\/\.claude$/, '')
  try { home = await $.env.get('USERPROFILE') ?? await $.env.get('HOME') ?? home } catch {}
  if (home === undefined) return []
  home = home.replace(/\\/g, '/').replace(/\/+$/, '')
  const list = async (path: string): Promise<{ name: string; kind: string; mtimeMs: number }[]> => {
    try {
      return (await $.fs.list(path)) as { name: string; kind: string; mtimeMs: number }[]
    } catch {
      return []
    }
  }
  const records: { path: string; mtimeMs: number }[] = []
  for (const store of [`${home}/AppData/Roaming/Claude/claude-code-sessions`, `${home}/Library/Application Support/Claude/claude-code-sessions`]) {
    for (const account of await list(store)) {
      if (account.kind !== 'dir') continue
      for (const org of await list(`${store}/${account.name}`)) {
        if (org.kind !== 'dir') continue
        for (const file of await list(`${store}/${account.name}/${org.name}`)) {
          if (file.kind === 'file' && isDesktopId(file.name.replace(/\.json$/, '')) && file.name.endsWith('.json')) records.push({ path: `${store}/${account.name}/${org.name}/${file.name}`, mtimeMs: file.mtimeMs })
        }
      }
    }
  }
  const found: Record<string, unknown>[] = []
  for (const record of records.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, identityLimits.appReads)) {
    try {
      const row = JSON.parse(await readText($, record.path) ?? 'null')
      if (row && isDesktopId(row.sessionId)) found.push(row)
    } catch {}
  }
  return found
}

/** Desktop's Link renderer handles HTTPS. A Button passes the chat URI to the OS. */
export async function openBandChat($: EngineInterface, chat: string | undefined, location?: string): Promise<void> {
  if (partyOn()) return
  if (isDesktopId(chat)) {
    try {
      const windows = (await $.env.get('OS')) === 'Windows_NT'
      const launch = await $.process.run([windows ? 'explorer.exe' : 'open', bandCard.chatLink(chat)], { timeoutMs:bandCard.chatOpenMs })
      if (launch.exitCode === 0) return
    } catch {}
  }
  if (location !== undefined) sayInBand($, location)
}

/** T478: opens an ask's link in the browser, https only, one argv item and no shell; refusals and failed launches are silent. */
export async function openAskLink($: EngineInterface, href: string | undefined): Promise<void> {
  try {
    if (!href || new URL(href).protocol !== 'https:') return
    const windows = (await $.env.get('OS')) === 'Windows_NT'
    await $.process.run([windows ? 'explorer.exe' : 'open', href], { timeoutMs: bandCard.linkOpenMs })
  } catch {}
}

// ---- The Janitor's log -------------------------------------------------------

/** The Janitor's log as last read; undefined when there is none. */
let janitorText: string | undefined
let janitorSeen: number | undefined

/** Reads <.claude>/oh-my-clawd/janitor-log.md when it changed. Read only: the mod never writes it. */
async function readJanitor($: EngineInterface): Promise<void> {
  const dir = await claudeDir($)
  if (dir === undefined) return
  const path = `${dir}/oh-my-clawd/${JANITOR_LOG}`
  const seen = await statOf($, path)
  if (seen === undefined) {
    janitorText = undefined
    janitorSeen = undefined
    return
  }
  if (seen === janitorSeen && janitorText !== undefined) return
  const text = await readText($, path)
  janitorText = text
  janitorSeen = text === undefined ? undefined : seen
}

/** `helper`: the folder of the helper that made the call, in another worktree of the same repository. */
type Repo = { cwd: string; common: string; helper?: { cwd: string; branch?: string } }

// A new folder keeps the same external store key when its lead initializes Git.
function setupCommon(read: GitRead | ReadFailed, cwd: string): string | undefined {
  if (!read.ok && read.outside && !cwd && cliSession) return `unplaced:${repoKey(cliSession)}`
  return read.ok ? read.common : !read.ok && read.outside && cwd ? cwd.replace(/\\/g, '/').replace(/\/+$/, '') + '/.git' : undefined
}

function repoOfHeld(forSetup = false): Repo | undefined {
  const common = held && (forSetup ? setupCommon(held.read, held.cwd) : held.read.ok ? held.read.common : undefined)
  return common === undefined ? undefined : { cwd: held!.cwd, common }
}

async function currentRepo($: EngineInterface, forSetup = false): Promise<Repo | undefined> {
  const cwd = await chatFolder($)
  if (cwd !== undefined) return repoAtFolder($, cwd, forSetup)
}

async function repoAtFolder($: EngineInterface, cwd: string, forSetup = false, at?: string): Promise<Repo | undefined> {
  if (!isReadAt(cwd)) await refreshGit($, true, at)
  const repo = repoOfHeld(forSetup)
  if (repo !== undefined && await stillHere($, repo)) return repo
}

/** A helper's own folder, when it is in the repository that is read. */
async function helperPlace($: EngineInterface, cwd: string): Promise<Repo['helper']> {
  const read = held?.read
  if (!read?.ok) return
  const ran = await runGit($, ['rev-parse', '--path-format=absolute', '--git-common-dir'], cwd).catch(() => undefined)
  if (ran?.exitCode !== 0 || slash(linesOf(ran.stdout)[0] ?? '') !== read.common) return
  const branch = treeContaining(read.worktrees, cwd)?.branch
  return { cwd, ...(branch === undefined ? {} : { branch }) }
}

/**
 * Where a helper's ask, close or ticket call belongs: its own folder's repository. In another worktree of the chat's repository
 * that is the same store, so the chat's own read stays; another repository is read for the call.
 */
async function repoOfHelper($: EngineInterface, forSetup = false): Promise<Repo | undefined> {
  const cwd = await $.session.cwd() ?? ''
  helperFolders.add(cwd)
  const repo = await currentRepo($, forSetup)
  if (cwd === chatAt) return repo
  const helper = repo && await helperPlace($, cwd)
  if (repo && helper) return { ...repo, helper }
  await running // a read of the chat's own folder goes first
  return repoAtFolder($, cwd, forSetup, cwd)
}

const isHelpers = (input: unknown): boolean => (input as { agentId?: unknown } | null | undefined)?.agentId !== undefined

const isReadAt = (cwd: string) => held?.cwd === cwd && held.fingerprint !== 'no-cwd'

/** T560: for a hook that holds a message or a call. Until this folder's first git read is done it waits only briefly, and `work` finishes behind it. */
export async function briefly<T>($: EngineInterface, work: () => Promise<T>): Promise<T | 'unread'> {
  const cwd = await chatFolder($)
  const isRead = cwd === undefined || isReadAt(cwd)
  const done = work()
  return isRead || await settlesWithin(done, thresholds.hookHoldMs, (ms, run) => $.clock.after(ms, run)) ? done : 'unread'
}

async function readOfChat($: EngineInterface): Promise<GitRead | ReadFailed | undefined> {
  try {
    const cwd = await chatFolder($)
    if (held === undefined || held.cwd !== cwd || held.gitProblem !== undefined) return
    const { read } = held
    // First-start advice needs a current read, even while the pane keeps drawing its last Yard; a stuck read is not waited on.
    if (running !== undefined && (read.ok ? read.trunkSha === '' : firstStartOf(read) !== undefined)) {
      await settlesWithin(running, thresholds.refreshStuckMs, (ms, run) => $.clock.after(ms, run))
      if (await chatFolder($) !== cwd || running !== undefined) return
    }
    if (held?.cwd === cwd && held.gitProblem === undefined) return held.read
  } catch {}
}

async function firstStartToolReply($: EngineInterface, fallback: string): Promise<string> {
  const read = await readOfChat($)
  return read?.ok === false ? firstStartOf(read)?.tool ?? fallback : fallback
}

export async function firstStartCommandReply($: EngineInterface, text: string, failed = false): Promise<string> {
  const read = await readOfChat($)
  const tabs = guideTabs()
  // T557: before Git the guide opens no tab, so the steps stand here, and the guide's question in the band.
  if (held && !held.read.ok && tabs?.managed && !tabs.yard) {
    const ask = held.yard?.decisions.find(one => one.setup && one.answer === undefined && one.settledAt === undefined)
    const steps = read?.ok === false ? firstStartOf(read)?.body : undefined
    return [...steps ?? [readWords.couldNotRead], ...(ask ? [guidedWords.answerInBand(ask.title)] : [])].join('\n')
  }
  if (read === undefined) return text
  if (!read.ok) {
    if (read.outside && (setupOwner?.guided || !held?.cwd)) return text
    const body = firstStartOf(read)?.body.join('\n')
    // When the pane failed to open, main's failure words come first; the hint follows.
    return body === undefined ? text : failed ? `${text}\n${body}` : body
  }
  return read.trunkSha === '' ? `${text} ${firstStartWords.unborn}` : text
}

async function stillHere($: EngineInterface, repo: Repo): Promise<boolean> {
  // Final checks must propagate a refusal so a pending write can be cancelled.
  const cwd = await $.session.cwd() ?? ''
  return (ownFolder(cwd) === repo.cwd || cwd === repo.cwd) && held?.cwd === repo.cwd && setupCommon(held.read, repo.cwd) === repo.common
}

/** This repository's heartbeat folder, outside it: <.claude>/oh-my-clawd/<repo key>. */
async function beatFolder($: EngineInterface, repo = repoOfHeld()): Promise<string | undefined> {
  if (repo === undefined) return undefined
  const dir = await claudeDir($)
  if (dir === undefined) return undefined
  const common = repo.common
  const key = dir + '\0' + common
  const known = storeChoice.get(key)
  if (known !== undefined) return known
  const pick = storeFolder(dir + '/oh-my-clawd', common, {
    hasFolder: async path => {
      try { await $.fs.list(path); return true } catch (error) {
        if (missingStoreFile(error)) return false
        throw error
      }
    },
    read: path => optionalText($, path),
    publish: (folder, path, text) => publishStoreFile($, folder, path, text),
  }).catch(error => { storeChoice.delete(key); throw error })
  storeChoice.set(key, pick)
  return pick
}

const storeChoice = new Map<string, Promise<string>>()

/** Moves a file over another in one step, so a reader never sees half of it. */
async function moveOver($: EngineInterface, from: string, to: string): Promise<boolean> {
  const tries: ('cmd' | 'mv')[] = moveWith === undefined ? ['cmd', 'mv'] : [moveWith]
  for (const how of tries) {
    try {
      const ran = how === 'cmd'
        ? await $.process.run(['cmd', '/d', '/c', 'move', '/y', from.replace(/\//g, '\\'), to.replace(/\//g, '\\')], { timeoutMs: 5000 })
        : await $.process.run(['mv', '-f', from, to], { timeoutMs: 5000 })
      if (ran.exitCode === 0) {
        moveWith = how
        return true
      }
    } catch {}
  }
  return false
}

async function replaceLog($: EngineInterface, file: string, text: string, repo: Repo | undefined): Promise<void> {
  const tmp = `${file}.tmp`
  if (repo !== undefined && !await stillHere($, repo)) throw Error()
  await $.fs.write(tmp, text)
  // A failed move leaves the original intact, so never retry by truncating it.
  if ((repo !== undefined && !await stillHere($, repo)) || !await moveOver($, tmp, file)) throw Error()
  populatedFolders.add(file.slice(0, file.lastIndexOf('/')))
}

// Two copies of the mod can share a session. Stage privately and rebuild from the
// latest text on conflict. The final read and move are still separate operations.
async function appendLines($: EngineInterface, file: string, repo: Repo | undefined,
  merge: (previous: string[]) => string[] | undefined, live: () => boolean = () => true): Promise<void> {
  const tmp = `${file}.${Math.random().toString(36).slice(2)}.tmp`
  let disk = await optionalText($, file)
  for (let attempt = 0; attempt <= 3; attempt++) {
    const lines = merge(disk?.split('\n').filter(line => line.trim() !== '') ?? [])
    if (lines === undefined) return
    if (repo !== undefined && !await stillHere($, repo)) throw Error()
    await $.fs.write(tmp, `${lines.join('\n')}\n`)
    if (!live() || (repo !== undefined && !await stillHere($, repo))) throw Error()
    const latest = await optionalText($, file)
    if (!live()) throw Error()
    if (latest !== disk) {
      disk = latest
      continue
    }
    if (!await moveOver($, tmp, file)) throw Error()
    populatedFolders.add(file.slice(0, file.lastIndexOf('/')))
    storeCache.delete(file)
    return
  }
  throw Error()
}

async function retireObserver($: EngineInterface, repo: Repo): Promise<void> {
  const id = session, key = observer
  if (!retiringObserver || id === undefined) return
  await heartbeatWriting
  const dir = await beatFolder($, repo)
  if (dir === undefined || observer !== key || session !== id) return
  const file = `${dir}/${fileName(key)}`
  if (await storedText($, file) !== undefined) {
    // Retire the observer key atomically once it has a desktop ID.
    await replaceLog($, file, JSON.stringify({ session: id }), repo)
    storeCache.delete(file)
  }
  if (observer === key && session === id) retiringObserver = false
}

/** A running write schedules the next attempt when it finishes. Replace a timer that missed its deadline. */
async function trailHeartbeat($: EngineInterface, now: number, deferred = false): Promise<void> {
  if (heartbeatWriting !== undefined || heartbeatPending === undefined) return
  if (heartbeatTimer !== undefined && now <= heartbeatTimer.dueAt + heartbeatTimerGraceMs) return
  heartbeatTimer?.cancel?.()
  const earliest = deferred ? now + heartbeatWriteMs : now
  const timer: NonNullable<typeof heartbeatTimer> = { dueAt: Math.max(earliest, wroteAt + heartbeatWriteMs, heartbeatPending.retryAt ?? -Infinity) }
  const generation = heartbeatGeneration
  const run = async () => {
    if (heartbeatTimer !== timer) return
    heartbeatTimer = undefined
    const pending = heartbeatPending
    if (pending === undefined || heartbeatWriting !== undefined) return
    await quietly(async () => {
      const blocked = await publish($, pending.kind === 'beat', false, generation)
      if (blocked && !deferred) {
        const at = await $.clock.now()
        if (generation === heartbeatGeneration) void trailHeartbeat($, at, true)
      }
    })
  }
  heartbeatTimer = timer
  timer.cancel = managedTimer(tick => $.clock.after(timer.dueAt - now, tick), run, () => {
    if (heartbeatTimer === timer) heartbeatTimer = undefined
  })
}

/** Writes this chat's heartbeat atomically, at most once per heartbeatWriteMs on changes. */
async function publish($: EngineInterface, isBeat = false, isEnd = false, expected?: number): Promise<'blocked' | void> {
  const cli = await $.session.id()
  if (expected !== undefined && expected !== heartbeatGeneration) return
  setHeartbeatSession(cli)
  const id = session
  const keyId = id ?? observer
  const generation = heartbeatGeneration
  if (expected !== undefined && expected !== generation) return
  if (heartbeatEnded && !isEnd) return
  if (isEnd && heartbeatWriting !== undefined) await heartbeatWriting
  const repo = repoOfHeld()
  // A folder read for a helper's call is not the chat's.
  if (held?.yard === undefined || repo === undefined || repo.cwd !== await chatFolder($)) return 'blocked'
  const dir = await beatFolder($, repo)
  if (dir === undefined || !await stillHere($, repo)) return 'blocked'
  const version = (await modVersion($)) ?? undefined
  const now = await $.clock.now()
  if (generation !== heartbeatGeneration || (heartbeatEnded && !isEnd)) return
  heartbeatStartedAt ??= now
  const startedAt = heartbeatStartedAt
  if (held?.yard === undefined || held.cwd !== repo.cwd || storeCommon !== repo.common) return 'blocked'
  const pending = heartbeatPending
  isBeat ||= pending?.kind === 'beat'
  const filed = id === undefined ? [] : held.yard.decisions.filter(one => one.session === id && one.answer === undefined && one.settledAt === undefined && one.source !== 'git' && one.source !== 'permission' && one.source !== 'question')
  const asks = [...ownAsks(crew, id, observer), ...filed.map(one => ({ id: one.id, asks: one.asks === 'allow' ? 'allow' as const : 'answer' as const, title: one.title, since: one.since }))]
  const actors = held.yard.actors.filter(one => !one.id.startsWith('codex:'))
    .map(one => one.kind === 'this-chat' ? { ...one, worktree: held!.cwd } : one)
  const { name, roleName, ...beat } = heartbeatOf(actors, id, held.cwd, now, asks, parentSession, version, observer)
  const heart = { ...beat, ...(name === words.thisChat || name === id ? {} : { name, roleName }), ...(isEnd ? { ended: true as const } : {}) }
  const key = JSON.stringify({ ...heart, at: 0 })
  if (!isEnd) {
    // While a write runs, the latest state may match the last completed write and still need publishing.
    if (heartbeatWriting === undefined && key === wroteKey && (!isBeat || now - wroteAt < BEAT_MS - heartbeatWriteMs)) return
    if (heartbeatWriting !== undefined || now < Math.max(wroteAt + heartbeatWriteMs, pending?.retryAt ?? -Infinity)) {
      heartbeatPending = { ...pending, kind: isBeat ? 'beat' : 'change' }
      void trailHeartbeat($, now)
      return
    }
  }
  heartbeatPending = undefined
  const file = `${dir}/${fileName(keyId)}`
  const text = JSON.stringify(heart)
  const queued = !isEnd && (expected !== undefined || pending !== undefined)
  heartbeatWriting = quietly(async () => {
    try {
      // Separate mod instances can overlap during reload. Compare with what this instance last saw on disk.
      const disk = await optionalText($, file)
      const previous = heartbeatText ?? { text: disk }
      if (queued && previous.text !== disk) return
      // T230: An overlapping instance that started before the end must not wake the chat; a later session start may.
      const ended = isEnd ? undefined : parseHeartbeat(disk ?? '')
      if (ended?.ended === true && (ended.session ?? ended.observer) === keyId && ended.at > startedAt) {
        if (generation === heartbeatGeneration) {
          heartbeatEnded = true
          heartbeatPending = undefined
        }
        return
      }
      if (!await stillHere($, repo)) throw Error()
      if (!await heartbeatSessionIsCurrent($, cli, generation)) return
      heartbeatText = previous
      const tmp = `${file}${heartbeatTempSuffix}`
      await $.fs.write(tmp, text)
      if (queued && previous.text !== await optionalText($, file)) return
      if (!await stillHere($, repo)) throw Error()
      if (!await heartbeatSessionIsCurrent($, cli, generation)) return
      if (!await moveOver($, tmp, file)) throw Error()
      populatedFolders.add(dir)
      if (generation !== heartbeatGeneration) return
      heartbeatText = { text }
      wroteAt = now
      wroteKey = key
    } catch {
      if (isEnd || pending?.retryAt !== undefined) return
      const failedAt = await $.clock.now()
      if (generation !== heartbeatGeneration || heartbeatEnded) return
      heartbeatPending = { kind: isBeat || heartbeatPending?.kind === 'beat' ? 'beat' : 'change', retryAt: failedAt + heartbeatWriteMs }
      cancelHeartbeatTimer()
    }
  })
  await heartbeatWriting
  heartbeatWriting = undefined
  if (heartbeatPending !== undefined) await quietly(async () => { void trailHeartbeat($, await $.clock.now()) })
}

/** Reads the other chats' heartbeats; a file that cannot be read or parsed is skipped. */
async function readOthers($: EngineInterface, now: number): Promise<void> {
  const common = storeCommon
  const dir = await beatFolder($)
  if (dir === undefined) return
  const texts = await storedFiles($, dir, '.json')
  if (common !== storeCommon) return
  const legacyAliases = parsedOnce(`beat-aliases:${dir}`, texts, undefined, () => texts.flatMap(text => {
    let desktop: string | undefined
    const beat = parseHeartbeat(text, raw => {
      if (isDesktopId(raw.appId) && typeof raw.session === 'string' && !isDesktopId(raw.session) && /^[\w-]+$/.test(raw.session)) {
        desktop = raw.appId
        return { session: raw.session }
      }
      return {}
    })
    return beat?.session !== undefined && desktop !== undefined ? [[beat.session, desktop] as const] : []
  }))
  rememberAppRecords([], legacyAliases)
  const beats = parsedOnce(`beats:${dir}`, texts, desktopAliases, () => texts.flatMap(text => {
    const beat = parseHeartbeat(text, raw => {
      const session = sessionIdOf(raw.session ?? raw.appId, desktopAliases)
      const parentSession = session === undefined ? undefined : sessionIdOf(raw.parentSession ?? raw.parentAppId, desktopAliases)
      const observer = typeof raw.observer === 'string' && /^observer-[\w-]+$/.test(raw.observer) ? raw.observer :
        typeof raw.session === 'string' ? `observer-${repoKey(raw.session)}` : undefined
      return { session, parentSession, ...(session === undefined ? { observer } : {}) }
    })
    return beat === undefined ? [] : [beat]
  }))
  // #1: heartbeats read from the repository this chat has since left are not this one's crew.
  recordedBeats = beats.filter(one => (session === undefined || one.session !== session) &&
    (one.observer === undefined || one.observer !== observer && one.observer !== (cliSession ? `observer-${repoKey(cliSession)}` : undefined)))
  others = recordedBeats.filter(one => now - one.at <= DROP_MS)
}

let appSessions: AppSession[] = []
/** When the app was asked for them. A failed call leaves both as they were. */
let listedAt: number | undefined
let sessionsAt = -Infinity
let transcriptTitles = new Map<string, string>()
const titleCache: TitleCache = new Map()
let setup: GuideSettings | undefined
let setupOwner: SetupOwner | undefined
let setupRun = setupOf([])
let setupClaim: Promise<void> | undefined
let setupHints: Promise<string[]> | undefined
let setupWriting: Promise<unknown> = Promise.resolve()
const crewContexts = new Map<string, { checked: number; pending: boolean; value?: CrewContext }>()

/** While an app lookup is pending or fails, Crew uses the chat's heartbeat. */
export function crewContextsFor(yard: Yard): ReadonlyMap<string, CrewContext> {
  const contexts = new Map<string, CrewContext>()
  if (yard.roster === undefined) return contexts
  for (const actor of crewOf(yard).chats) {
    if (actor.session === undefined) continue
    if (actor.session === session && crew.contextCleared) continue
    const prior = crewContexts.get(actor.session)
    if (prior?.value !== undefined) contexts.set(actor.session, prior.value)
  }
  return contexts
}

function pollCrewContexts($: EngineInterface, yard: Yard | undefined, now: number) {
  if (!yard?.roster || now - lastCrewDrawAt > seenForMs) return
  for (const chat of crewOf(yard).chats) {
    const id = chat.session
    if (!id || id === session && crew.contextCleared) continue
    const prior = crewContexts.get(id)
    if (!prior?.pending && now - (prior?.checked ?? -Infinity) >= crewLimits.usageCheckMs) void readCrewContext($, id, now)
  }
}

async function readCrewContext($: EngineInterface, id: string, now: number): Promise<void> {
  const previous = crewContexts.get(id)?.value
  const entry = { checked: now, pending: true, value: previous }
  crewContexts.set(id, entry)
  let value: CrewContext | undefined
  try { value = crewUsageOf(await $.mcp.call('ccd_session_mgmt', 'get_usage', { session_id: id })) } catch {}
  if (crewContexts.get(id) !== entry) return
  entry.pending = false
  entry.value = value
  if (JSON.stringify(value) !== JSON.stringify(previous)) {
    try { $.ui.invalidate('ui.render') } catch {}
  }
}

async function readSessions($: EngineInterface, now: number): Promise<void> {
  const git = held?.read
  if (!git?.ok || now - sessionsAt < sessionsCheckMs) return
  sessionsAt = now
  const listing = session === undefined ? undefined : await listApp($)
  if (listing !== undefined) {
    appSessions = sessionsOf(listing) ?? []
    listedAt = now
    rememberAppRecords(listing)
  }
  const dir = await claudeDir($)
  if (dir === undefined || held?.cwd === undefined) return
  const own = session === undefined ? undefined : { session, cwd: held.cwd, parentSession }
  const titles = await readCrewTitles($, git, appSessions, recordedBeats, own, titleCache, (id, cwd) => {
    const cli = cliByDesktop.get(id)
    return cli !== undefined && /^[\w-]+$/.test(cli) ? transcriptPath(dir, cwd, cli) : undefined
  })
  if (held?.read.ok && held.read.common === git.common && sessionsAt === now) {
    transcriptTitles = titles
    const at = await $.clock.now()
    compose(at)
    await show($, at)
  }
}

let polling = false
let pollAgain = false
/** Reads the store now; `onTimer` marks the 2.5 s timer's tick, the only call T113 may skip in a chat that drew nothing lately. */
export async function checkStore($: EngineInterface, onTimer = false): Promise<void> {
  if (polling) return
  const identity = identitySession
  polling = true
  try {
    if (onTimer) await noteFolder($)
    const cli = await $.session.id()
    setHeartbeatSession(cli)
    const now = await $.clock.now()
    // Draws are stamped with this chat's own clock here, so no engine call sits in a render.
    if (drawn) { lastDrawAt = now; drawn = false }
    if (crewDrawn) { lastCrewDrawAt = now; crewDrawn = false }
    // T113: a chat that drew nothing lately looks at the store only every hiddenStoreCheckMs.
    if (onTimer && now - lastDrawAt > seenForMs && now - storeCheckedAt < hiddenStoreCheckMs &&
        held?.cwd === await chatFolder($)) return
    const repo = await currentRepo($, true)
    if (repo === undefined) return
    storeCheckedAt = now
    try {
      if (identitySession === identity && session === undefined && !heartbeatEnded) seekIdentity($, cli, now)
      await readOthers($, now)
      const beforeDecisions = writing, beforeTickets = ticketWriting, beforeSwitch = ticketsOn
      const [decisions, tickets, on] = await Promise.all([loadLog($, repo), loadTickets($, repo), loadSwitch($, repo)])
      await readSharedLog($)
      const dir = await beatFolder($, repo)
      if (!await stillHere($, repo)) return
      if (on && beforeSwitch === ticketsOn && held?.read.ok && identity === identitySession) void registerTicketTool($, repo.common)
      if (dir !== undefined) await readSetup($, dir, repo.common, held?.read.ok && held.read.hasTrackFile)
      if (!await stillHere($, repo)) return
      // Publish related reads together, without overwriting an action saved during this poll.
      if (beforeDecisions === writing) logEvents = decisions
      if (beforeTickets === ticketWriting) ticketEvents = tickets
      if (beforeSwitch === ticketsOn) ticketsOn = on
      storeProblem = undefined
    } catch (error) {
      storeProblem = readWords.store(reasonOf(error))
      compose(now)
      await show($, now, true)
      return
    }
    if (guideStarted && (!setupOwner && !setupRun.settings || isGuideLeft())) await firstSetup($)
    else if (guideNeedsSync(repo)) await syncGuide($, repo)
    if (!held?.read.ok && !setupOwner?.guided) return
    if (!typedCaughtUp && session !== undefined && !typedScanInFlight && now >= nextTypedScanAt) void catchUpTyped($, repo, now)
    void quietly(() => readSessions($, now))
    crew = dailyUses(crew, now)
    await composeTicketGit($, now)
    if (others.length) await quietly(async () => {
      const by = await byThis($, repo)
      if (by !== undefined) await writeCloses($, startedWaits(logEvents, by, others, now), now, repo)
    })
    updateBandDelivery($, now)
    pollCrewContexts($, held?.yard, now)
    await restorePress($, repo)
    for (const press of pending.values()) {
      if (cancelling.has(press)) await changeHold(() => cancelHold($, press, repo))
      else if (Date.now() - press.at >= HOLD_MS) await changeHold(() => finishHeld($, press, repo.common))
    }
    void deliverAnswers($, repo)
    await watchWorld($, now, [], repo)
    await show($, now)
    await quietly(() => retireObserver($, repo))
    await publish($)
  } catch {} finally {
    polling = false
    if (pollAgain) {
      pollAgain = false
      void checkStore($)
    }
  }
}

const setupOwnerPath = (dir: string) => `${dir}/setup/first-chat.json`

async function readSetup($: EngineInterface, dir: string, common: string, hasTracks = false): Promise<void> {
  const [files, owner] = await Promise.all([
    storedFiles($, `${dir}/setup`, '.jsonl'), storedText($, setupOwnerPath(dir)),
  ])
  if (storeCommon !== common) return
  const saved = setupOwnerOf(owner)
  setupRun = setupOf(files, saved?.carried)
  setup = setupRun.settings
  const resolved = saved && resolveStoredSessions(saved, desktopAliases)
  setupOwner = resolved?.session ? resolved : undefined
  if (hasTracks && !saved && setup?.steer !== false) await ensureSetupOwner($, common, dir)
}

function ensureSetupOwner($: EngineInterface, common: string, dir: string, replaces?: string): Promise<void> {
  if (setupClaim !== undefined) return setupClaim
  const attempt = claimSetup($, common, dir, replaces).finally(() => {
    if (setupClaim === attempt) setupClaim = undefined
  })
  setupClaim = attempt
  return attempt
}

/** Publish a complete store value only if the destination is still absent. */
async function publishStoreFile($: EngineInterface, dir: string, path: string, text: string): Promise<boolean> {
  const env = { OMC_SETUP_DIR: dir, OMC_SETUP_PATH: path, OMC_SETUP_CLAIM: text }
  const argv = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path)
    ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
      '[IO.Directory]::CreateDirectory($env:OMC_SETUP_DIR) | Out-Null; '
      + '$tmp = [IO.Path]::Combine($env:OMC_SETUP_DIR, [Guid]::NewGuid().ToString()); '
      + 'try { [IO.File]::WriteAllText($tmp, $env:OMC_SETUP_CLAIM); [IO.File]::Move($tmp, $env:OMC_SETUP_PATH) } '
      + 'catch { exit 1 } finally { [IO.File]::Delete($tmp) }']
    : ['sh', '-c', 'mkdir -p "$OMC_SETUP_DIR" && tmp=$(mktemp "$OMC_SETUP_DIR/.claim.XXXXXX") || exit 1; '
      + 'trap \'rm -f "$tmp"\' 0; printf %s "$OMC_SETUP_CLAIM" > "$tmp" && ln "$tmp" "$OMC_SETUP_PATH"']
  const result = await $.process.run(argv, { env, timeoutMs: setupClaimTimeoutMs })
  return result.exitCode === 0
}

/**
 * T557: replaces a claim only while it still reads `was`. The old claim is moved aside first, which one chat alone can do, and the
 * new one is published like any first claim. A run cut off in between leaves no claim, so the next chat files its own.
 */
async function replaceStoreFile($: EngineInterface, dir: string, path: string, was: string, text: string): Promise<boolean> {
  const env = { OMC_SETUP_DIR: dir, OMC_SETUP_PATH: path, OMC_SETUP_WAS: was, OMC_SETUP_CLAIM: text }
  const argv = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(path)
    ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
      '$tmp = [IO.Path]::Combine($env:OMC_SETUP_DIR, [Guid]::NewGuid().ToString()); $old = $tmp + ".old"; '
      + 'try { if ([IO.File]::ReadAllText($env:OMC_SETUP_PATH) -cne $env:OMC_SETUP_WAS) { exit 1 }; '
      + '[IO.File]::WriteAllText($tmp, $env:OMC_SETUP_CLAIM); [IO.File]::Move($env:OMC_SETUP_PATH, $old); '
      + 'if ([IO.File]::ReadAllText($old) -cne $env:OMC_SETUP_WAS) { [IO.File]::Move($old, $env:OMC_SETUP_PATH); exit 1 }; '
      + '[IO.File]::Move($tmp, $env:OMC_SETUP_PATH) } '
      + 'catch { exit 1 } finally { [IO.File]::Delete($tmp); [IO.File]::Delete($old) }']
    : ['sh', '-c', 'was() { [ "$(cat "$1")" = "$OMC_SETUP_WAS" ]; }; was "$OMC_SETUP_PATH" || exit 1; '
      + 'tmp=$(mktemp "$OMC_SETUP_DIR/.claim.XXXXXX") || exit 1; trap \'rm -f "$tmp" "$tmp.old"\' 0; '
      + 'printf %s "$OMC_SETUP_CLAIM" > "$tmp" && mv "$OMC_SETUP_PATH" "$tmp.old" || exit 1; '
      + 'was "$tmp.old" || { ln "$tmp.old" "$OMC_SETUP_PATH"; exit 1; }; ln "$tmp" "$OMC_SETUP_PATH"']
  const result = await $.process.run(argv, { env, timeoutMs: setupClaimTimeoutMs })
  return result.exitCode === 0
}

// The pointer contains only an external store key. A destination adopts answers
// only through its exclusive first-chat claim, and only from this chat's open guide.
async function guidePointer($: EngineInterface, id: string) {
  const base = await claudeDir($)
  return base && `${base}/oh-my-clawd/guide-${fileName(id)}`
}

async function priorGuide($: EngineInterface, repo: Repo, currentDir: string, id: string) {
  const file = await guidePointer($, id)
  const key = file && await optionalText($, file)
  if (!key || !isStoreKey(key) || currentDir.endsWith('/' + key)) return
  const base = await claudeDir($)
  if (!base) return
  const dir = `${base}/oh-my-clawd/${key}`
  const owner = setupOwnerOf(await optionalText($, setupOwnerPath(dir)))
  if (!owner?.guided || owner.session !== id) return
  const run = setupOf(await storedFiles($, `${dir}/setup`, '.jsonl'), owner.carried)
  const answers = run.settings ?? {}
  if (run.next && answers.guide !== 'Skip' && !(answers.delivery && answers.release !== undefined)) {
    if (guideFolderChanged(answers, repo.cwd, true)) answers.moved = true
    return { carried: answers, openedWithFiles: owner.openedWithFiles }
  }
}

async function claimSetup($: EngineInterface, common: string, dir: string, replaces?: string): Promise<void> {
  try {
    const repo = repoOfHeld(true)
    if (repo?.common !== common) return
    if (!await ensureIdentity($)) return
    const by = await byThis($, repo)
    if (by === undefined) return
    const at = await $.clock.now()
    if (storeCommon !== common) return
    const guided = replaces !== undefined || !(held?.read.ok && held.read.hasTrackFile) && !setupRun.settings
    const prior = guided ? await priorGuide($, repo, dir, by.session) : undefined
    const openedWithFiles = prior?.openedWithFiles ?? (!!repo.cwd &&
      (await namesIn($, repo.cwd))?.some(name => name !== '.git') === true)
    const claim = JSON.stringify({ session: by.session, name: by.name, at,
      ...(guided ? { guided: true, openedWithFiles, carried: prior?.carried } : {}) })
    if (!await stillHere($, repo)) return
    if (replaces === undefined) await publishStoreFile($, `${dir}/setup`, setupOwnerPath(dir), claim)
    else {
      await replaceStoreFile($, `${dir}/setup`, setupOwnerPath(dir), replaces, claim)
      storeCache.delete(setupOwnerPath(dir))
    }
    await readSetup($, dir, common)
  } catch {}
}

/** T557: another chat owns the guide, and nobody has answered its first question yet. */
function isGuideElsewhere(): boolean {
  return session !== undefined && !!setupOwner?.guided && setupOwner.session !== session && !setupOwner.carried && currentGuideStep() === 'guide'
}

/**
 * T557: nobody can answer an unanswered guide in an archived chat, so the next chat takes it. Where tickets are on, the person has
 * begun without the guide: taking it would close the tabs they work in and hold back their lead.
 */
function isGuideLeft(): boolean {
  return !ticketsOn && isGuideElsewhere() && appSessions.some(one => one.session === setupOwner?.session && one.isArchived)
}

/** Moves an unanswered guide to this chat; false when it was answered or taken meanwhile. */
async function takeGuide($: EngineInterface, repo: Repo): Promise<boolean> {
  const dir = await beatFolder($, repo)
  const claim = dir && await optionalText($, setupOwnerPath(dir))
  if (!dir || !claim) return false
  storeCache.delete(setupOwnerPath(dir))
  await readSetup($, dir, repo.common)
  if (isGuideElsewhere()) await ensureSetupOwner($, repo.common, dir, claim)
  return !!setupOwner?.guided && setupOwner.session === session
}

/** Takes the guide and saves the press that starts it as one step, so no poll asks the question again in between. Undefined: another chat was first. */
function startGuideHere($: EngineInterface, repo: Repo, id: string, version: number, events: readonly DecisionEvent[], now: number): Promise<boolean | undefined> {
  const next = setupWriting.then(async () => {
    const isTaken = await takeGuide($, repo)
    await readLog($, repo)
    const wait = foldWaits(logEvents).get(id)
    if (!isTaken || !wait || wait.answered || wait.closed || waitVersion(wait.asked) !== version) return
    return appendLog($, events, now, repo)
  })
  setupWriting = next.catch(() => undefined)
  return next
}

type FirstSetup = { common: string; step: SetupStep; suggestions: string[] }
let guideTool: string | undefined
let guideStarted = false
let streamsPrompted: string | undefined

function streamsAfterMoveOrInit() {
  return !!held?.read.ok && (setup?.git === guidedWords.git.options[0] || !!setupOwner?.carried && !setup?.git)
}

function guidePlace(): GuidePlace {
  return { cwd: held?.cwd ?? '', hasGit: !!held?.read.ok, openedWithFiles: !!setupOwner?.openedWithFiles,
    hasTicket: ticketEvents.some(one => one.kind === 'added') }
}

function currentGuideStep() {
  if (!setupRun.next || held?.read.ok && held.read.hasTrackFile || setup?.guide === 'Skip') return
  return setupRun.next === 'approvals' ? 'approvals' : guidedStep(setup ?? {}, guidePlace())
}

function guideMovedHere(repo: Repo): boolean {
  if (!setup || setup.moved) return false
  // Older claims can carry New without an origin. That claim crossed stores
  // before any folder choice recorded at the destination.
  const carried = setupOwner?.carried
  return guideFolderChanged(setup, repo.cwd) || !!carried && guideFolderChanged(carried, repo.cwd, true)
}

function guideNeedsSync(repo: Repo): boolean {
  if (storeCommon !== repo.common || !setupOwner?.guided || setupOwner.session !== session) return false
  const step = currentGuideStep()
  const ask = guidedAsk(step)
  if (step && (guideTool !== repo.common || guideMovedHere(repo))) return true
  if (step === 'streams' && streamsAfterMoveOrInit() && streamsPrompted !== repo.common) return true
  const waits = foldWaits(logEvents)
  if ([...waits.values()].some(one => one.asked.auto === 'setup' && !one.closed && !one.answered && (one.asked.id !== ask?.id || one.asked.by.session !== session))) return true
  if (!ask) return false
  const previous = waits.get(ask.id)
  return !previous || previous.answered !== undefined || previous.closed !== undefined
}

// Serialize presses, explicit chat answers and Crew edits on the same settings log.
function syncGuide($: EngineInterface, repo: Repo, input?: Record<string, unknown>): Promise<string | undefined> {
  const next = setupWriting.then(() => advanceGuide($, repo, input))
  setupWriting = next.catch(() => undefined)
  return next
}

/** T557: ends the guide as its Skip answer does; what was already chosen stays. */
function skipGuide($: EngineInterface, common: string): Promise<boolean> {
  const next = setupWriting.then(() => writeSetup($, common, { guide: guidedWords.guide.options[1] }, undefined, true))
  setupWriting = next.catch(() => undefined)
  return next
}

async function advanceGuide($: EngineInterface, repo: Repo, input?: Record<string, unknown>): Promise<string | undefined> {
  const dir = await beatFolder($, repo)
  if (!dir || !await stillHere($, repo)) return
  await readSetup($, dir, repo.common)
  if (!setupOwner?.guided || setupOwner.session !== session || !await stillHere($, repo)) return
  const by = await byThis($, repo)
  if (!by) return
  await readLog($, repo)
  const waits = foldWaits(logEvents)
  const now = await $.clock.now()
  if (guideTool !== repo.common && currentGuideStep()) {
    const pointer = await guidePointer($, by.session)
    if (!pointer || !await stillHere($, repo)) return
    // Returning to an earlier folder can find this same chat's older claim.
    const prior = await priorGuide($, repo, dir, by.session)
    if (prior && Object.entries(prior.carried).some(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(setup?.[key as keyof GuideSettings]))) {
      if (!await writeSetup($, repo.common, prior.carried, undefined, true)) return
    }
    await replaceLog($, pointer, dir.slice(dir.lastIndexOf('/') + 1), repo)
    if (setup?.role) {
      if (!await storedText($, `${dir}/tickets/switch.json`) && !await setTickets($, true, repo)) return
      await readTicketLog($, repo)
      if (!ticketEvents.some(one => one.kind === 'orchestrator') &&
        !await appendTicketLog($, [orchestrate(whoOf(by), now, setup.role)], repo)) return
    }
    await registerTicketTool($, repo.common)
    guideTool = repo.common
  }
  if (guideMovedHere(repo)) {
    if (!await writeSetup($, repo.common, { moved: true }, undefined, true)) return ticketSaid.notWritten
  }
  let reply: string | undefined
  if (input?.guide === guidedWords.guide.options[1] && currentGuideStep()) {
    if (!await writeSetup($, repo.common, { guide: input.guide }, undefined, true)) return ticketSaid.notWritten
    reply = guidedWords.stopped
    input = undefined
  }
  for (;;) {
    if (!await stillHere($, repo)) return
    // T557: another chat can take an unanswered guide while this one works on it.
    if (setupOwner?.session !== session) return reply
    const settings = setup ?? {}
    const step = currentGuideStep()
    const ask = guidedAsk(step)
    // A Crew edit or a Git initialization can retire the displayed question. One the guide's former chat asked is asked again here.
    for (const [id, wait] of waits) {
      if (id === ask?.id && wait.asked.by.session === by.session || wait.asked.auto !== 'setup' || wait.answered || wait.closed) continue
      await writeCloses($, [{ kind: 'closed', id, version: waitVersion(wait.asked), at: now, by, reason: noDrift.superseded }], now, repo)
      waits.delete(id)
    }
    if (!step) return reply
    if (!ask) {
      const prompt = guidePrompt(step, settings)
      if (!input) {
        // A folder move or git init can advance the guide without a button press
        // or a tool reply to carry the next instruction back to the lead.
        if (step === 'streams' && prompt && streamsAfterMoveOrInit() && streamsPrompted !== repo.common) {
          const marker = `${dir}/setup/streams-prompt.json`
          if (!await storedText($, marker)) {
            const told = await tell($, [by], prompt, repo)
            if (!told.isDelivered) return prompt
            await replaceLog($, marker, JSON.stringify({ at: now }), repo)
          }
          streamsPrompted = repo.common
        }
        return reply && step === 'tickets' ? reply : prompt ?? reply
      }
      const answer = guidedText(step, input)
      if (!answer) return prompt ?? ticketSaid.notWritten
      if (!await writeSetup($, repo.common, answer, undefined, true)) return ticketSaid.notWritten
      reply = step === 'members' ? [answer.lanes!.join(', '), guidedWords.assemble, guidedWords.tickets].join('\n') : crewWords.saved
      input = undefined
      continue
    }
    const wait = waits.get(ask.id)
    if (!wait || wait.closed && !wait.answered) {
      const event = askedEvent(askOf(ask, now), now, by, [], [])
      await storeAsk($, { ...event, auto: 'setup' }, repo)
      return guidePrompt(step, settings)
    }
    if (wait.asked.auto !== 'setup' || !wait.answered) return guidePrompt(step, settings)
    const answer = guidedChoice(ask.step, wait.answered.choice, settings, repo.cwd)
    if (!answer) return reply
    if (answer.role) {
      if (!await setTickets($, true, repo)) return ticketSaid.notWritten
      await readTicketLog($, repo)
      const recorded = ticketEvents.findLast(one => one.kind === 'orchestrator')
      if (recorded?.kind !== 'orchestrator' || recorded.target?.session !== by.session || recorded.target.name !== answer.role) {
        const event = orchestrate(whoOf(by), now, answer.role)
        if (!await appendTicketLog($, [event], repo)) return ticketSaid.notWritten
        await noteLog($, [ticketEntry(event)!], repo)
      }
      reply = ticketSaid.orchestrating
      input = undefined
    }
    if (!await writeSetup($, repo.common, answer, step === 'approvals' ? 'approvals' : undefined, true)) return ticketSaid.notWritten
  }
}

export async function firstSetup($: EngineInterface): Promise<FirstSetup | undefined> {
  guideStarted = true
  const read = held?.read
  const repo = repoOfHeld(true)
  if (!repo || !read || (read.ok && read.hasTrackFile) || !setupRun.next) return
  const dir = await beatFolder($, repo)
  if (!dir || storeCommon !== repo.common) return
  if (!setupOwner && (!setupRun.settings || setupRun.next === 'approvals')) await ensureSetupOwner($, repo.common, dir)
  // The switch can be unread at a chat's start, or newer than the last poll.
  if (isGuideLeft() && !await readSwitch($, repo)) await takeGuide($, repo)
  if (setupOwner?.guided) {
    if (guideNeedsSync(repo)) await syncGuide($, repo)
    return
  }
  if (!read.ok) return
  const id = session
  const step = id === undefined ? undefined : setupStep(setupOwner, setupRun, id, false)
  if (!step || storeCommon !== read.common) return
  const suggestions = step !== 'lanes' ? [] : await (setupHints ??=
    runGit($, ['ls-files', '-z', '--cached'], read.root)
      .then(result => result.exitCode === 0 ? suggestedLanes(result.stdout) : []).catch(() => []))
  if (storeCommon === read.common) return { common: read.common, step, suggestions }
}

/** Called by first-run and Crew set-up when the person chooses an answer. */
export function recordSetup($: EngineInterface, input: unknown, first: FirstSetup | 'approvals' | undefined, common: string | undefined): Promise<boolean> {
  if (partyOn()) return Promise.resolve(false)
  const step = setupWriting.then(() => writeSetup($, common, input, first))
  setupWriting = step.catch(() => undefined)
  return step
}

async function writeSetup($: EngineInterface, common: string | undefined, input: unknown, source?: FirstSetup | 'approvals', guided = false): Promise<boolean> {
  const first = typeof source === 'object' ? source : undefined
  const repo = await currentRepo($, true)
  const read = held?.read
  if (repo === undefined || !read || common !== repo.common || (first && (!read.ok || first.common !== common))) return false
  const dir = await beatFolder($, repo)
  if (dir === undefined) return false
  const by = await byThis($)
  if (by === undefined) return false
  if (!guided) await readSetup($, dir, repo.common)
  if (first && read.ok) {
    if (setupStep(setupOwner, setupRun, by.session, read.hasTrackFile) !== first.step) return false
  }
  const at = await $.clock.now()
  const file = `${dir}/setup/${logName(by.session)}`
  const answer = first ? answerSetup(first.step, input as SetupChoice, first.suggestions) : setupAnswer(input, setupOwner?.guided)
  const card = !guided && !first && setupOwner?.guided
  if (card && answer.lanes && !answer.crew) answer.crew = guidedWords.crew.options[1]
  if (card && answer.crew === guidedWords.crew.options[0] && setup?.proposed?.length && !setup.lanes?.length) answer.lanes = setup.proposed
  if (answer.lanes && !(guided && answer.laneIds)) answer.laneIds = setupLaneIds(answer.lanes, setupRun)
  if (card && answer.release !== undefined) answer.delivery = guidedWords.delivery.options[answer.release === null ? 0 : 1]
  let old: string
  try { old = (await optionalText($, file)) ?? '' } catch { return false }
  if (storeCommon !== common) return false
  const lead = held?.yard?.roster?.orchestrator ?? setupOwner
  if (card && lead && answer.role && answer.role !== setup?.role) {
    const event = orchestratorEvent(whoOf(by), { session: lead.session, name: answer.role }, at)
    if (!await appendTicketLog($, [event], repo)) return false
    await noteLog($, [ticketEntry(event)!], repo)
  }
  if (!guided && answer.steer === true && !(await promoteOrchestrator($, whoOf(by), repo.common))) return false
  // An empty approvals answer is a Skip, including in the guide and the narrow Crew form.
  const step = source === 'approvals' ? source : guided ? 'guided' : first?.step
  const whole = `${old.trim() === '' ? '' : `${old.trimEnd()}\n`}${JSON.stringify({ at, answer, step })}\n`
  try { await replaceLog($, file, whole, repo) } catch { return false }
  storeCache.delete(file)
  if (card && lead) {
    const order = answer.role && answer.role !== setup?.role ? guidedMessage('role', answer.role, setup ?? {})
      : answer.git === guidedWords.git.options[0] && !read.ok ? guidedWords.setUpGit
      : answer.crew === guidedWords.crew.options[0] && setup?.lanes?.length ? guidedMessage('crew', answer.crew, setup) : undefined
    if (order) await tell($, [lead], order, repo)
  }
  await readSetup($, dir, repo.common)
  if (storeCommon !== common) return true
  compose(at)
  if (!guided) {
    if (setupOwner?.guided) void checkStore($)
    else await checkStore($)
  }
  redrawAll($)
  return true
}

/**
 * The slow heartbeat, every 20 seconds: this chat's heartbeat written and the
 * others' read; a git fingerprint, so a commit or a checkout made by another
 * chat still shows; every sixth beat reads git in full, for other worktrees'
 * uncommitted files, which no fingerprint here sees.
 */
export async function beat($: EngineInterface): Promise<void> {
  beats += 1
  await noteFolder($)
  await checkStore($)
  await quietly(async () => {
    setHeartbeatSession(await $.session.id())
    const now = await $.clock.now()
    await seekTitle($)
    await readJanitor($)
    await composeTicketGit($, now)
    await show($, now)
    await publish($, true)
  })
  void refreshGit($, beats % 6 === 0)
}

/** Pane reads validate the cwd before presenting a cached snapshot after a move. */
export async function yardForPane($: EngineInterface): Promise<Yard | undefined> {
  if (partyOn()) return liveYard()
  await noteFolder($)
  const cwd = await chatFolder($)
  if (cwd === undefined) return
  if (!identitySession) await refresh($, true, true)
  else if (held?.cwd === cwd && held.fingerprint !== 'no-cwd') return liveYard()
  else await refreshGit($, true)
  const confirmed = await chatFolder($)
  return held?.cwd === confirmed ? liveYard() : undefined
}

export function guideTabs() {
  if (!held) return
  // Before Git the band may be waiting for the first chat to claim the guide.
  // In a readable repository, only an actual guide takes over manual commands.
  const awaitingGit = !held.read.ok && !!repoOfHeld(true) && !setupOwner && !setupRun.settings
  const guided = !!setupOwner?.guided && setupOwner.session === session
  const managed = awaitingGit || guided && !!currentGuideStep()
  return { common: storeCommon, guided, managed, yard: !managed || held.read.ok,
    crew: managed ? held.read.ok && !!setup?.crew && !!setup.lanes?.length : ticketsOn || guided || setup?.guide === 'Skip',
    tickets: managed ? held.read.ok && guidePlace().hasTicket : ticketsOn || setup?.guide === 'Skip' }
}

/** Tools whose calls can change the repository: edits and the shell. Reads do not refresh (F8). */
const CHANGES = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'Monitor'])

export function changesRepo(tool: string): boolean {
  return CHANGES.has(tool)
}

// ---- Decisions (Build 5) -------------------------------------------------------

/** Every session's decision log, merged, as last read. */
let logEvents: DecisionEvent[] = []
let writing: Promise<unknown> = Promise.resolve()

/** Reads every session's log; a line that does not parse is skipped. */
async function readLog($: EngineInterface, repo = repoOfHeld()): Promise<void> {
  if (repo === undefined) return
  const before = writing
  const next = await loadLog($, repo)
  // #1: a read begun in the repository this chat has since left is dropped.
  if (await stillHere($, repo) && before === writing) logEvents = next
}

async function loadLog($: EngineInterface, repo: Repo): Promise<DecisionEvent[]> {
  const folder = await beatFolder($, repo)
  if (folder === undefined) return []
  const dir = `${folder}/decisions`
  await writing
  const files = await storedFiles($, dir, '.jsonl')
  // Signalbox 2's log is in git's common folder and is read only.
  if (held?.read.ok) files.push(signalboxLines(await storedFiles($, signalboxFolder(repo.common), '.jsonl')))
  return parsedOnce(`log:${dir}`, files, desktopAliases, () => mergeLogs(files).map(one => {
    const resolved = resolveStoredSessions(one, desktopAliases)
    if (one.kind === 'asked') {
      const recipient = one.to ?? one.by.session
      if (sessionIdOf(recipient, redirectAliases) === undefined) return { ...resolved, to: '' }
    }
    if (one.kind === 'pressed' && one.to !== undefined && sessionIdOf(one.to, redirectAliases) === undefined) return { ...resolved, to: '' }
    return resolved
  }))
}

/** Adds lines to this session's own log: written whole to a temporary file, then moved over. Kept in memory at once, so the picture shows them before any read. */
async function appendLog($: EngineInterface, events: readonly DecisionEvent[], now: number, repo: Repo): Promise<boolean> {
  const dir = await beatFolder($, repo)
  if (dir === undefined || session === undefined) return false
  const file = `${dir}/decisions/${logName(session)}`
  const lines = events.map(one => JSON.stringify(one))
  const step = writing.then(async () => {
    // Release a claim in the log where it was made, even if this chat has since changed folders.
    const releasing = events.length === 1 && events[0].kind === 'delivery-released'
    await appendLines($, file, releasing ? undefined : repo, previous =>
      prunedLines([...previous, ...lines], now, storeCommon === repo.common ? logEvents : []))
    if (storeCommon === repo.common) logEvents = mergeLogs([logEvents.map(one => JSON.stringify(one)).join('\n'), lines.join('\n')])
  })
  writing = step.catch(() => undefined)
  try {
    await step
    return true
  } catch {
    return false
  }
}

function nameOfThisChat(id: string | undefined): string | undefined {
  return chatName ?? appSessions.find(one => one.session === id)?.name
}

async function byThis($: EngineInterface, repo = repoOfHeld()): Promise<By | undefined> {
  const id = session
  if (id === undefined) return undefined
  const cwd = repo?.cwd ?? (await chatFolder($))
  if (cwd === undefined) return
  const self = storeCommon === repo?.common ? held?.yard?.actors.find(actor => actor.kind === 'this-chat') : undefined
  const name = nameOfThisChat(id)
  const at = repo?.helper ?? { cwd, branch: self?.branch }
  return { session: id, ...(name === undefined ? {} : { name }), cwd: at.cwd.replace(/\\/g, '/'), ...(at.branch === undefined ? {} : { branch: at.branch }) }
}

/** User actions can retry after reload while the background poll is still backed off. */
export async function ensureIdentity($: EngineInterface): Promise<boolean> {
  if (session !== undefined) return true
  const current = identitySession
  if (current === undefined) return false
  if (userIdentityWait === undefined) {
    const wait = waitOnIdentity($, async stop => {
      if (!identityTimers.has(stop)) return
      const cli = await $.session.id()
      if (!identityTimers.has(stop)) return
      const now = await $.clock.now()
      if (!identityTimers.has(stop)) return
      setHeartbeatSession(cli, false, stop)
      if (session !== undefined || heartbeatEnded) return
      const fresh = () => {
        if (identityReading !== undefined || now < userIdentityRetryAt) return false
        userIdentityRetryAt = now + identityLimits.waitMs
        seekIdentity($, cli, now, true)
        return true
      }
      const started = fresh()
      await identityReading?.work
      // A read that was already running may have looked before this chat's record named it: read again.
      if (!started && session === undefined && !heartbeatEnded && identityTimers.has(stop) && fresh()) await identityReading?.work
    }).finally(() => {
      if (userIdentityWait === wait) userIdentityWait = undefined
    })
    userIdentityWait = wait
  }
  return await userIdentityWait && identitySession === current && session !== undefined
}

/** The ask tool: files a decision in this session's log and answers what the model reads. */
export async function fileAsk($: EngineInterface, input: unknown): Promise<string> {
  try {
    const repo = isHelpers(input) ? await repoOfHelper($) : await repoAtFolder($, await $.session.cwd() ?? '')
    if (repo === undefined) return firstStartToolReply($, toolSaid.notFiledLog)
    if (!await ensureIdentity($)) return toolSaid.notFiledLog
    const now = await $.clock.now()
    let ask = askOf(input, now)
    const by = await byThis($, repo)
    if (by === undefined) return toolSaid.notFiledLog
    const call = (input ?? {}) as { id?: unknown; tool_use_id?: unknown; agentId?: unknown }
    if (typeof call.id !== 'string' && typeof call.tool_use_id === 'string') ask = { ...ask, id: waitId(by.session, call.tool_use_id) }
    // A ticket id is checked where tickets are on: an unknown one is left off the ask, and the model is told.
    let warning = ''
    if (ask.ticket !== undefined && await readSwitch($, repo)) {
      await readTicketLog($, repo)
      compose(now)
      const known = held?.yard?.tickets?.list.map(one => one.id) ?? []
      if (!known.includes(ask.ticket)) {
        warning = ` ${ticketSaid.noSuchTicket(ask.ticket, known)} The decision is filed without a ticket.`
        const { ticket: _, ...rest } = ask
        ask = rest
      }
    }
    const yard = held?.yard
    const event = askedEvent(ask, now, by, yard?.work ?? [], yard?.clashes ?? [], yard)
    if (typeof call.id !== 'string' && typeof call.tool_use_id === 'string') event.toolUseId = call.tool_use_id
    const saved = await storeAsk($, event, repo)
    if (saved === undefined) return toolSaid.notFiledLog
    if (call.agentId === undefined && await stillHere($, repo)) watch.asked = true
    return `${filedText({ ...ask, id: saved.id })}${warning}`
  } catch (error) {
    return `${toolSaid.notFiled}${toolSaid.notFiledWhy(error instanceof Error ? error.message : String(error))}`
  }
}

let askingWrite: Promise<unknown> = Promise.resolve()

async function storeAsk($: EngineInterface, event: AskedEvent, repo: Repo): Promise<AskedEvent | undefined> {
  const step = askingWrite.then(() => writeAsk($, event, repo))
  askingWrite = step.catch(() => undefined)
  return step
}

async function writeAsk($: EngineInterface, event: AskedEvent, repo: Repo): Promise<AskedEvent | undefined> {
  await readLog($, repo)
  if (!await stillHere($, repo)) return undefined
  const candidate = uniqueWait(event, logEvents)
  const next = versionedAsk(candidate, logEvents)
  if (next === undefined) return foldWaits(logEvents).get(candidate.id)?.asked
  if (!await appendLog($, [next], next.at, repo)) return undefined
  if (next.auto !== 'permission') await noteLog($, [askEntry({ kind: 'asked' }, next.id, next.title, next.at, whoOf(next.by), next.ticket, next.version)], repo)
  compose(next.at)
  await show($, next.at, true)
  await publish($)
  return next
}

async function closeToolWait($: EngineInterface, target: AskedEvent | string, reason: string, repo: Repo): Promise<void> {
  await readLog($, repo)
  const now = await $.clock.now()
  const by = await byThis($, repo)
  if (by === undefined || !await stillHere($, repo)) return
  const close = [...foldWaits(logEvents).values()].filter(({ asked, answered, closed }) =>
    answered === undefined && closed === undefined && asked.by.session === by.session && (
      typeof target === 'string' ? asked.auto === 'start' && asked.card === target
        : waitKey(asked) === waitKey(target) && asked.toolUseId === target.toolUseId
    )).map(({ asked }): DecisionEvent => ({ kind: 'closed', id: asked.id, at: now, by, version: waitVersion(asked), reason }))
  await writeCloses($, close, now, repo)
}

async function writeCloses($: EngineInterface, close: readonly DecisionEvent[], now: number, repo: Repo): Promise<boolean> {
  if (close.length === 0) return true
  if (!await appendLog($, close, now, repo)) return false
  const waits = foldWaits(logEvents)
  await noteLog($, close.flatMap(one => {
    const ask = waits.get(one.id)?.asked
    return one.kind !== 'closed' || ask === undefined || ask.auto === 'permission' ? [] : [askEntry({ kind: 'closed', reason: one.reason }, one.id, ask.title, now, whoOf(one.by), ask.ticket, one.version)]
  }), repo)
  compose(now)
  await show($, now, true)
  await publish($)
  return true
}

type PersonWaits = { notes?: string[]; isUnread?: true }
let readingPersonWaits: Promise<unknown> = Promise.resolve()
let typedCaughtUp = false
let typedScanInFlight = false
let nextTypedScanAt = -Infinity

async function catchUpTyped($: EngineInterface, repo: Repo, now: number): Promise<void> {
  typedScanInFlight = true
  try {
    const by = await byThis($, repo)
    if (by === undefined || supersededWaits(logEvents, by, now, turnAsks).length === 0) return
    const path = await ownTranscriptPath($)
    if (path === undefined) return
    const result = await scanTranscript($, { kind: 'typed', path })
    const incomplete = result !== null && typeof result === 'object' && result.incomplete === true
    const at = incomplete ? result.at : result
    if (at !== null && typeof at !== 'number') return
    if (at !== null) {
      const step = readingPersonWaits.then(async () => {
        await readLog($, repo)
        if (!await stillHere($, repo)) return false
        const closedAt = await $.clock.now()
        return writeCloses($, supersededWaits(logEvents, by, closedAt, turnAsks, at), closedAt, repo)
      })
      readingPersonWaits = step.catch(() => undefined)
      if (!await step) return
    }
    typedCaughtUp = !incomplete
  } catch {
    // Keep polling if catch-up fails.
  } finally {
    if (!typedCaughtUp) nextTypedScanAt = await pictureNow($) + storeCheckMs
    typedScanInFlight = false
  }
}

export async function personWaits($: EngineInterface): Promise<PersonWaits> {
  const repo = await briefly($, () => currentRepo($))
  if (repo === 'unread') {
    // Nothing is marked as told, so the next message carries the notes. The poll closes the start cards this one supersedes.
    typedCaughtUp = false
    return { isUnread: true }
  }
  if (repo === undefined) return {}
  const step = readingPersonWaits.then(() => consumePersonWaits($, repo))
  readingPersonWaits = step.catch(() => undefined)
  return step
}

async function consumePersonWaits($: EngineInterface, repo: Repo): Promise<PersonWaits> {
  await readLog($, repo)
  const by = await byThis($, repo)
  const now = await $.clock.now()
  if (by === undefined || !await stillHere($, repo)) return {}
  await writeCloses($, supersededWaits(logEvents, by, now, turnAsks), now, repo)
  // T358: the person's message may answer one of this chat's open questions; the chat closes that one itself.
  const open = openQuestions(logEvents, by.session, new Set(watchingCalls.keys()))
  const asking = open.length === 0 ? {} : { notes: [noDrift.openQuestionsNote(open, open.some(asked => isProductionWait({ asked })))] }
  const marks = messagedMarks(logEvents, open, by, now)
  if (marks.length > 0 && await appendLog($, marks, now, repo)) {
    compose(now)
    await show($, now, true)
  }
  const quiet = quietAnswers(logEvents, by.session)
  const cleared = clearedQuestions(logEvents, by.session)
  if (quiet.length === 0 && cleared.length === 0) return asking
  const told = (asked: AskedEvent): DecisionEvent & { kind: 'delivered' } => ({ kind: 'delivered', id: asked.id, at: now, by, version: waitVersion(asked) })
  const seen = [...quiet.map(({ asked }) => told(asked)), ...cleared.map(asked => ({ ...told(asked), cleared: true as const }))]
  if (!await appendLog($, seen, now, repo)) return asking
  return { notes: [...quiet.map(({ asked, press }) => noDrift.quietNote(asked.title, press!.choice)), ...cleared.map(asked => noDrift.clearedNote(asked.title)), ...(asking.notes ?? [])] }
}

/** The close tool: a chat closes an open decision, its own or another's, with a reason the log keeps. */
export async function closeAsk($: EngineInterface, input: unknown): Promise<string> {
  try {
    const raw = (input ?? {}) as Record<string, unknown>
    const requestedId = typeof raw.id === 'string' ? raw.id.trim() : ''
    const reason = (typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 120) : '') || 'closed'
    if (requestedId === '') return toolSaid.closeNeedsId
    const repo = isHelpers(input) ? await repoOfHelper($, true) : await currentRepo($, true)
    if (repo === undefined) return toolSaid.notClosedLog
    if (!await ensureIdentity($)) return toolSaid.notClosedLog
    await readLog($, repo)
    if (!await stillHere($, repo)) return toolSaid.notClosedLog
    const waits = foldWaits(logEvents)
    let asked = waits.get(requestedId)?.asked
    if (requestedId.length >= closeIdPrefixLength && (requestedId.length === closeIdPrefixLength || asked === undefined)) {
      const prefix = requestedId.slice(0, closeIdPrefixLength)
      const matches = [...waits.values()].filter(wait =>
        wait.closed === undefined && wait.answered === undefined && wait.asked.id.startsWith(prefix))
      if (requestedId === prefix || matches.some(wait => wait.asked.id === prefix)) {
        if (matches.length > 1) return toolSaid.closeAmbiguous(prefix, matches.map(wait => wait.asked.id))
        if (matches.length === 0 && asked !== undefined) return toolSaid.closeSettled(requestedId)
        asked = matches[0]?.asked
      }
    }
    if (asked === undefined) return toolSaid.closeUnknown(requestedId)
    const { id } = asked
    // T557: closing the guide's open question is the way out of the guide. Skip is saved first, or the guide would ask again.
    const wait = waits.get(id)
    const endsGuide = asked.auto === 'setup' && !wait?.answered && !wait?.closed
    if (endsGuide && !await skipGuide($, repo.common)) return toolSaid.notClosedLog
    const now = await $.clock.now()
    const closedBy = await byThis($, repo)
    if (closedBy === undefined) return toolSaid.notClosedLog
    // Withdrawing the newest copy of a question leaves the older ones open, as a dismissed card does, unless they go with it (T566).
    const copies = reason === noDrift.withdrawn ? hiddenCopies(logEvents, id) : []
    if (!await appendLog($, [asked, ...copies].map((one): DecisionEvent => ({ kind: 'closed', id: one.id, at: now, by: closedBy, version: one.version, reason })), now, repo)) return toolSaid.notClosedLog
    if (asked.auto !== 'permission') await noteLog($, [askEntry({ kind: 'closed', reason }, id, asked.title, now, whoOf(closedBy), asked.ticket, asked.version)], repo)
    compose(now)
    await show($, now, true)
    return endsGuide ? `${toolSaid.closed(id, reason)} ${guidedWords.stopped}` : toolSaid.closed(id, reason)
  } catch {
    return toolSaid.notClosed
  }
}

export type Answered = { isRecorded: boolean; isDelivered: boolean; why?: string; /** Who is to be told, by name. */ to?: string; said?: string; queued?: PressEvent }

/**
 * Tells the first chat that can be told: the engine's send, then the app's own route (which wakes a closed
 * chat, engine test 1), then, for this chat itself, a prompt of the mod's own (spike S8). `isDelivered`
 * means queued, never read. Nothing throws; nobody told is `via: 'none'` with the first reason.
 */
async function tell($: EngineInterface, candidates: readonly TicketTarget[], text: string, repo: Repo): Promise<Told> {
  const whys: string[] = []
  for (const who of candidates) {
    if (!isDesktopId(who.session)) continue
    if (!await stillHere($, repo)) return { isDelivered: false, via: 'none', why: noDrift.wrongRepo }
    const unconfirmed: Told = { isDelivered: false, via: 'none', why: noDrift.unconfirmedDelivery, to: who }
    if (who.session === session) {
      // A chat cannot send to itself ("no live session on this machine has id …", 14 November 2026).
      const sent = await submitAnswer($, text, repo, false)
      if (sent === 'sent') return { isDelivered: true, via: 'self', to: who }
      if (sent === 'unclear') return unconfirmed
      continue
    }
    // The engine answers a send it could not deliver with `isDelivered: false` and a reason; it does not reject.
    const cli = cliByDesktop.get(who.session)
    if (cli !== undefined && directAliases.get(cli) === who.session) {
      try {
        const sent = await $.session.send({ to: { sessionId: cli }, text })
        if (sent.isDelivered) return { isDelivered: true, via: 'send', to: who }
        whys.push(sent.reason.slice(0, 80))
      } catch { return unconfirmed }
    }
    try {
      if (!await stillHere($, repo)) return { isDelivered: false, via: 'none', why: noDrift.wrongRepo }
      const routed = appDelivery(await $.mcp.call('ccd_session_mgmt', 'send_message', { session_id: who.session, message: text }))
      if (routed === 'sent') return { isDelivered: true, via: 'app', to: who }
      if (routed === 'queued') return { isDelivered: true, via: 'app', to: who, why: noDrift.queuedByApp }
      if (routed === 'unclear') return unconfirmed
      whys.push(noDrift.appWouldNotWake)
    } catch { return unconfirmed }
  }
  return { isDelivered: false, via: 'none', ...(whys.length === 0 ? {} : { why: whys[0] }) }
}

const ticketDeliveryClaim = (id: string, by: TicketBy, at: number): TicketEvent => ({ kind: 'delivery-claimed', id, decision: '', by, at })

const whoOf = (by: By): TicketBy => ({ session: by.session, ...(by.name === undefined ? {} : { name: by.name }) })

/**
 * The person's answer from the pane, the band or a typed twin: written to the log first, so a failed
 * send still shows answered. The same recorded answer updates its ticket; delivery can follow later.
 */
let pressing: Promise<unknown> = Promise.resolve()

export function answerFromPane($: EngineInterface, key: string, choice: string, common: string | undefined): Promise<Answered> {
  const step = pressing.then(() => recordPress($, key, choice, common))
  pressing = step.catch(() => undefined)
  return step
}

/**
 * T566: the person clears one open question from the pane: `clearFromPane($, offer.key, repoForYard(yard))`, with `offer` from
 * `clearOffer(decision, yard)`. It closes the question for every chat, answers nothing and wakes nobody; the asking chat is told once,
 * beside the person's next message there. It waits its turn behind a press being recorded, and an answer always wins over a clear.
 */
export function clearFromPane($: EngineInterface, key: string, common: string | undefined): Promise<{ isCleared: boolean; said: string }> {
  const step = pressing.then(() => recordClear($, key, common))
  pressing = step.catch(() => undefined)
  return step
}

async function recordClear($: EngineInterface, key: string, common: string | undefined): Promise<{ isCleared: boolean; said: string }> {
  const refused = (said: string) => ({ isCleared: false, said })
  if (partyOn()) return refused(partyWords.caption)
  try {
    const repo = await currentRepo($, true)
    if (repo === undefined) return refused(readWords.couldNotRead)
    if (repo.common !== common) return refused(noDrift.wrongRepo)
    await readLog($, repo)
    const now = await $.clock.now()
    const by = await byThis($, repo)
    if (!await stillHere($, repo)) return refused(noDrift.wrongRepo)
    if (by === undefined) return refused(noDrift.notRecorded)
    const { id } = readWaitKey(key)
    // An answer still in its Undo time is not in the log yet.
    if ([...pending.values()].some(held => held.choice !== undefined && readWaitKey(held.id).id === id && pressCounts(held.id))) return refused(noDrift.answerComing)
    const plan = clearPlan(logEvents, key, now, by)
    if (plan.close === undefined) return refused(plan.why)
    if (!await writeCloses($, [plan.close], now, repo)) return refused(await stillHere($, repo) ? noDrift.notRecorded : noDrift.wrongRepo)
    return { isCleared: true, said: noDrift.cleared }
  } catch {
    return refused(noDrift.notRecorded)
  }
}

async function recordPress($: EngineInterface, key: string, choice: string, common: string | undefined): Promise<Answered> {
  let reopened: { from: DecisionEvent[]; to: DecisionEvent[] } | undefined
  let isSaved: boolean | undefined
  try {
    const repo = await currentRepo($, true)
    if (repo === undefined) return { isRecorded: false, isDelivered: false, why: readWords.couldNotRead }
    if (repo.common !== common) return { isRecorded: false, isDelivered: false, why: noDrift.wrongRepo }
    const { id, version, revision } = readWaitKey(key)
    const seen = held?.yard && bandPressDecision(held.yard, id)
    const quiet = isQuietPress(id)
    if (quiet) {
      if (!await readSwitch($, repo)) return { isRecorded: false, isDelivered: false, why: noDrift.notOpen }
      await readOthers($, await $.clock.now())
    }
    await readLog($, repo)
    await readTicketLog($, repo)
    const now = await $.clock.now()
    if (!await stillHere($, repo)) return { isRecorded: false, isDelivered: false, why: noDrift.wrongRepo }
    // T566: an answer wins over a clear, so the question is read as if it stood: another window may have cleared it during the hold.
    if (isClearedAway(key)) {
      reopened = { from: logEvents, to: withoutClears(logEvents, id) }
      logEvents = reopened.to
    }
    compose(now)
    const decision = held?.yard && bandPressDecision(held.yard, id)
    if (seen && decision && (seen.session !== decision.session || seen.ticket !== decision.ticket || seen.title !== decision.title)) {
      return { isRecorded: false, isDelivered: false, why: noDrift.changed }
    }
    const by = await byThis($, repo)
    if (by === undefined) return { isRecorded: false, isDelivered: false, why: noDrift.notRecorded }
    const production = decision?.isProduction === true || decision?.options?.[0] === CONFIRM_IN_CHAT
    const ticket = held?.yard?.tickets?.list.find(one => one.id === decision?.ticket)
    const root = held?.yard?.roster?.orchestrator ?? held?.yard?.tickets?.orchestrator
    if (production && root === undefined) return { isRecorded: false, isDelivered: false, why: noDrift.noLiveOrchestrator }
    const step = currentGuideStep()
    const ask = decision?.setup ? guidedAsk(step) : undefined
    const guide = ask?.id === id
    // T557: the guide starts, or is skipped, in the chat where the person pressed it.
    const isElsewhere = guide && isGuideElsewhere()
    const to = production || decision?.source === 'git' ? root?.session ?? by.session : isElsewhere ? by.session : decision?.session
    if (decision?.setup && !guide) return { isRecorded: false, isDelivered: false, why: noDrift.changed }
    const receipt = decision === undefined ? '' : pressMessage(decision, choice, ticket === undefined ? undefined : ticketAnswerText(ticket, decision, choice, answerIs(choice)))
    const settings = setup ?? {}
    const choiceAnswer = guide && ask ? guidedChoice(ask.step, choice, settings, repo.cwd) : undefined
    const after = choiceAnswer && { ...settings, ...choiceAnswer }
    const next = after && step !== 'approvals' ? guidedStep(after, guidePlace()) : undefined
    const order = ask && after ? [guidedMessage(ask.step, choice, settings), guidePrompt(next, after)].filter(Boolean).join('\n') : undefined
    const text = quiet ? ticketBand.quietOrder : order ? `${receipt}\n${order}` : receipt
    const plan = pressPlan(decision, id, version, choice, now, by, logEvents, to, text, held?.yard?.decisions, revision)
    if (plan.openOnly === true) return { isRecorded: false, isDelivered: false, said: ticketBand.startIsIn(decision?.askedByName) }
    if (plan.events === undefined || decision === undefined) return { isRecorded: false, isDelivered: false, why: plan.events === undefined ? plan.why : noDrift.notOpen }
    const answer = plan.events.find(one => one.kind === 'answered')
    if (ticket && answer && !production) {
      const fact = answeredFact(ticket, id, choice, answer.is, decision.asks, now, whoOf(by), decision.title)
      answer.ticketFact = {
        approves: fact.stage === 'approved',
        preceding: ticketEvents.filter(one => one.id === ticket.id && one.at === now).length,
        ...(fact.keepsState ? { keepsState: true } : {}),
        ...(fact.pausedStage === undefined ? {} : { pausedStage: fact.pausedStage }),
      }
    }
    const isStart = isElsewhere && choice === guidedWords.guide.options[0]
    isSaved = isStart ? await startGuideHere($, repo, id, version, plan.events, now) : await appendLog($, plan.events, now, repo)
    if (isSaved === undefined) return { isRecorded: false, isDelivered: false, why: noDrift.changed }
    if (!isSaved) return { isRecorded: false, isDelivered: false, why: await stillHere($, repo) ? noDrift.notRecorded : noDrift.wrongRepo }
    const closed = plan.events.some(one => one.kind === 'closed')
    const logs = [askEntry({ kind: 'answered', choice }, id, decision.title, now, whoOf(by), decision.ticket, version)]
    if (closed) logs.push(askEntry({ kind: 'closed', reason: choice }, id, decision.title, now, whoOf(by), decision.ticket, version))
    await noteLog($, logs, repo)
    if (guide && setupOwner?.session === session) await syncGuide($, repo)
    else if (isElsewhere) await skipGuide($, repo.common)
    compose(now)
    await show($, now, true)
    if (plan.press.message === undefined) return { isRecorded: true, isDelivered: false, said: noDrift.recorded(choice) }
    const destination = plan.press.to
    // A press for an orchestrator named only by history stays queued; its own chat takes it once directly resolved.
    const viaRoot = quiet || production || decision.source === 'git'
    if (destination !== undefined && destination !== by.session && !(viaRoot && !await rootRoutable($, repo, root))) {
      await readOthers($, now)
      const beat = recordedBeats.find(one => one.session === destination)
      const app = appSessions.find(one => one.session === destination)
      const wake = wakeForPress(plan.press, by.session, (beat !== undefined && now - beat.at <= LAST_SEEN_MS) || app?.isRunning === true)
      if (wake !== undefined && (app !== undefined || beat !== undefined) && app?.isArchived !== true) {
        try { if (await stillHere($, repo)) await $.mcp.call('ccd_session_mgmt', 'send_message', wake) } catch {}
      }
    } else if (destination === by.session) void deliverAnswers($, repo)
    return { isRecorded: true, isDelivered: false, said: noDrift.queued(choice), queued: plan.press,
      to: production || decision.source === 'git' ? root?.name : isElsewhere ? by.name : decision.askedByName }
  } catch {
    return { isRecorded: false, isDelivered: false, why: noDrift.notRecorded }
  } finally {
    // The answer was refused after all: the clear stands.
    if (reopened !== undefined && !isSaved && logEvents === reopened.to) {
      logEvents = reopened.from
      compose(await $.clock.now().catch(() => Date.now()))
    }
  }
}

let delivering = false
type DeliveryReceipt = Extract<DecisionEvent, { kind: 'delivered' }>
const acceptedReceipts = new Map<string, DeliveryReceipt[]>()

async function deliverAnswers($: EngineInterface, repo: Repo): Promise<void> {
  if (delivering || session === undefined) return
  delivering = true
  try {
    const by = await byThis($, repo)
    const at = await $.clock.now()
    if (by === undefined || !await stillHere($, repo)) return
    const receipts = acceptedReceipts.get(repo.common) ?? []
    if (receipts.length > 0) {
      if (!await appendLog($, receipts, at, repo)) return
      acceptedReceipts.delete(repo.common)
      compose(at)
    }
    await readLog($, repo)
    const folds = foldWaits(logEvents)
    const needsGit = waitingDeliveries(logEvents, by.session, undefined, at).some(press => deliveryNeedsGit(folds.get(press.id)!.asked))
    const gitRead = !needsGit || await settlesWithin(refresh($), thresholds.refreshStuckMs, (ms, run) => $.clock.after(ms, run))
    if (!await stillHere($, repo)) return
    // T554: only the answers that need git wait for it.
    const gitWaits = needsGit && (!gitRead || held?.gitProblem !== undefined)
    const isReady = (id: string) => {
      const ask = folds.get(id)?.asked
      return !gitWaits || (ask !== undefined && !deliveryNeedsGit(ask))
    }
    compose(at)
    const current = held?.yard?.decisions
    if (current === undefined) return
    await writeCloses($, retireGoneDeliveries(logEvents, by, at, current).filter(one => isReady(one.id)), at, repo)
    if (!gitWaits) await writeCloses($, closeConflictingProduction(logEvents, by, at, current), at, repo)
    for (const press of waitingDeliveries(logEvents, by.session, current, at)) {
      if (!isReady(press.id)) continue
      const ask = folds.get(press.id)?.asked
      const now = Math.max(await $.clock.now(), press.at)
      const claim = { id: press.id, version: press.version, by, at: now, pressAt: press.at, pressSession: press.session, ...(ask?.ticket === undefined ? {} : { ticket: ask.ticket }) }
      // A retry first looks for the earlier try in this chat's transcript (T171).
      // An answer can still arrive twice if the earlier try is queued, so orders keep their keys.
      if (!await appendLog($, [{ ...claim, kind: 'delivery-claimed' }], now, repo)) return
      let finished = false
      try {
        const checksGit = ask !== undefined && deliveryNeedsGit(ask)
        const checked = !checksGit || await settlesWithin(refresh($), thresholds.refreshStuckMs, (ms, run) => $.clock.after(ms, run))
        await readLog($, repo)
        if (!await stillHere($, repo)) return
        compose(now)
        const wait = foldWaits(logEvents).get(press.id)
        const message = checksGit && (!checked || held?.gitProblem !== undefined) ? undefined
          : claimedDeliveryMessage(wait, press, held?.yard?.decisions ?? [])
        if (message === undefined) continue
        const landed = (wait?.deliveryTries ?? 0) > 1 ? await landedHere($, message, press.at) : false
        // T494: a transcript that cannot be checked leaves the earlier try unclear, so it never sends again and stops at the cap.
        const sent = landed === undefined ? 'unclear' : landed ? 'sent' : await submitAnswer($, message, repo)
        if (sent !== 'sent') {
          if (sent === 'unclear' && (wait?.deliveryTries ?? 0) >= thresholds.unclearDeliveryTries) {
            finished = await appendLog($, [{ ...claim, kind: 'delivery-failed' }], now, repo)
          }
          continue
        }
        finished = true
        const receipt: DeliveryReceipt = { ...claim, kind: 'delivered' }
        acceptedReceipts.set(repo.common, [receipt])
        if (!await appendLog($, [receipt], now, repo)) return
        acceptedReceipts.delete(repo.common)
        compose(now)
      } finally {
        if (!finished) await appendLog($, [{ ...claim, kind: 'delivery-released' }], now, repo)
      }
    }
  } catch {} finally {
    delivering = false
  }
}

/** "unsent": nothing went for certain; "unclear": the engine failed during the last handoff. */
async function submitAnswer($: EngineInterface, text: string, repo: Repo, asUser = true): Promise<'sent' | 'unsent' | 'unclear'> {
  try {
    const submitted = await $.prompt.submit({ text, ...(asUser ? { asUser: true } : {}) })
    if (submitted === undefined || submitted === null) return 'unclear'
    if (submitted.drop === undefined) return 'sent'
  } catch (failure) {
    // The host refuses a submit from a command hook before anything is sent (it would wait on its own turn): that is a sure "not sent", so the append below tells the chat on its next turn.
    if (!(failure instanceof Error && failure.message.includes('(host check)'))) return 'unclear'
  }
  try {
    if (!await stillHere($, repo)) return 'unsent'
    const appended = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })
    if (appended === undefined || appended === null) return 'unclear'
    return appended.deny === undefined ? 'sent' : 'unsent'
  } catch {
    return 'unclear'
  }
}

async function landedHere($: EngineInterface, text: string, since: number): Promise<boolean | undefined> {
  try {
    const reported = transcriptAt !== undefined
    const path = await ownTranscriptPath($)
    // T494: an unknown transcript, or an inferred path that is not there, cannot show the earlier try.
    if (path === undefined) return
    if (!reported) {
      try { await $.fs.stat(path) } catch (error) {
        if (missingStoreFile(error)) return
      }
    }
    const landed = await scanTranscript($, { kind: 'landed', path, text, since })
    if (typeof landed === 'boolean') return landed
  } catch {}
}

// ---- Tickets to Ride, Slice 1 --------------------------------------------------
// The ticket log (one JSONL file per session, outside the tracked tree, merged by every
// reader, never pruned), the per-repository switch (D4), the ticket tool, the typed twins,
// the held press with Undo (D3) and the orchestrator's catch-up line. What decides things
// is in src/tickets.ts; this is the engine's side.

/** Whether tickets are switched on in this repository, as last read. */
let ticketsOn = false
let ticketEvents: TicketEvent[] = []
let ticketWriting: Promise<unknown> = Promise.resolve()
/** Answers for linked tips outside the ticket history, keyed by the lane's exact tags. */
const tagAsked = new Map<string, number | undefined | null>()

/** The merged ledger is oldest first. Only its recent tail can move a car between two readings. */
export function ticketMovesBetween(after: number, through: number) {
  const start = ticketEvents.findLastIndex(row => row.at <= after) + 1
  return ticketEvents.slice(start).filter((row): row is Extract<TicketEvent, { kind: 'moved' }> =>
    row.kind === 'moved' && row.at <= through)
}

async function ticketFolder($: EngineInterface, repo: Repo): Promise<string | undefined> {
  const dir = await beatFolder($, repo)
  return dir === undefined ? undefined : `${dir}/tickets`
}

/** The switch: `<repo folder>/tickets/switch.json`. Outside the tracked tree, shared by every chat on the repository. */
async function readSwitch($: EngineInterface, repo: Repo): Promise<boolean> {
  const on = await loadSwitch($, repo)
  if (!await stillHere($, repo)) return false
  ticketsOn = on
  return on
}

async function loadSwitch($: EngineInterface, repo: Repo): Promise<boolean> {
  const dir = await ticketFolder($, repo)
  if (dir === undefined) return false
  const file = `${dir}/switch.json`
  const saved = await storedText($, file)
  if (saved !== undefined) return ticketsOnFrom(saved)
  if (!ticketsOnFrom(await storedText($, `${dir}/default-switch.json`))) return false
  // An explicit choice may have landed before the default became visible.
  const latest = await storedText($, file)
  return latest === undefined || ticketsOnFrom(latest)
}

export async function setTickets($: EngineInterface, on: boolean, repo?: Repo): Promise<boolean> {
  repo ??= await currentRepo($)
  if (repo === undefined) return false
  const dir = await ticketFolder($, repo)
  if (dir === undefined) return false
  const now = await $.clock.now()
  try {
    if (!await stillHere($, repo)) return false
    await $.fs.write(`${dir}/switch.json`, JSON.stringify({ on, at: now }))
  } catch {
    return false
  }
  if (storeCommon !== repo.common) return true
  ticketsOn = on
  compose(now)
  await show($, now, true)
  return true
}

/**
 * A plain `/clawd` switches tickets on where nobody has ever set the switch (0.9.4). A switch written off stays off:
 * only an explicit `/clawd tickets off` wins. Where the folder is unknown or the write fails, tickets stay off.
 */
export async function switchOnFirst($: EngineInterface): Promise<void> {
  const repo = await currentRepo($)
  if (repo === undefined) return
  const dir = await ticketFolder($, repo)
  if (dir === undefined) return
  const file = `${dir}/switch.json`
  const now = await $.clock.now()
  if (!await stillHere($, repo) || await optionalText($, file) !== undefined || !await stillHere($, repo)) return
  const text = JSON.stringify({ on: true, at: now })
  if (!await publishStoreFile($, dir, file, text).catch(() => false)
    && await optionalText($, file) === undefined && await stillHere($, repo)) {
    // The engine can stage the file when the host publisher cannot write it. Move-Item without Force keeps any explicit choice.
    let published = false
    // Pass only paths that cmd and PowerShell can both parse as literals.
    if (/^[a-z]:[\\/][\p{L}\p{N}_ .\\/-]+$/iu.test(dir)) {
      const staged = `${file}.${Math.random().toString(36).slice(2)}.tmp`
      const paths = [staged, file].map(path => path.includes(' ') ? `'${path}'` : path)
      const command = ['cmd', '/d', '/c', 'powershell.exe', '-NoProfile', '-NonInteractive', '-Command']
      try {
        await $.fs.write(staged, text)
        if (!await stillHere($, repo)) return
        const result = await $.process.run([...command, 'move', '-ErrorAction', 'Stop', '-LiteralPath', ...paths], { timeoutMs: setupClaimTimeoutMs })
        published = result.exitCode === 0
      } catch {} finally {
        if (!published) await $.process.run([...command, 'Remove-Item', '-ErrorAction', 'SilentlyContinue', '-LiteralPath', paths[0]!],
          { timeoutMs: setupClaimTimeoutMs }).catch(() => undefined)
      }
    }
    if (!published && await optionalText($, file) === undefined && await stillHere($, repo)) {
      await $.fs.write(`${dir}/default-switch.json`, text)
    }
  }
  if (!await readSwitch($, repo)) return
  compose(now)
  await show($, now, true)
  await registerTicketTool($, repo.common)
}

/** Reads this repository's switch, once the first git read has told where it is. */
export async function ticketsSwitched($: EngineInterface): Promise<boolean> {
  const repo = await currentRepo($)
  return repo !== undefined && await readSwitch($, repo)
}

async function readTicketLog($: EngineInterface, repo = repoOfHeld()): Promise<void> {
  if (repo === undefined) return
  const before = ticketWriting
  const next = await loadTickets($, repo)
  if (await stillHere($, repo) && before === ticketWriting) ticketEvents = next
}

async function loadTickets($: EngineInterface, repo: Repo): Promise<TicketEvent[]> {
  const dir = await ticketFolder($, repo)
  if (dir === undefined) return []
  await ticketWriting
  const files = await storedFiles($, dir, '.jsonl')
  return parsedOnce(`tickets:${dir}`, files, desktopAliases, () => ticketRows(dir, files).map(one => {
    if (one.kind !== 'sent') return resolveStoredSessions(one, desktopAliases)
    const to = { ...one.to, session: sessionIdOf(one.to.session, redirectAliases) ?? '' }
    return resolveStoredSessions({ ...one, to }, desktopAliases)
  }))
}

function ticketRows(dir: string, files: readonly string[]): TicketEvent[] {
  return parsedOnce(`ticket-rows:${dir}`, files, undefined, () => mergeTicketLogs(files))
}

/** The id the orchestrator's appointment was stored with: routing checks that, not the id drawn for it. */
async function rootSourceOf($: EngineInterface, folder: string, rows: readonly TicketEvent[], root: Tickets['orchestrator']): Promise<string | undefined> {
  const appointment = root === undefined ? undefined : rows.find(one => one.kind === 'orchestrator' && one.at === root.since)
  return appointment?.kind === 'orchestrator' ? (appointment.target ?? appointment.by).session :
    root === undefined || rows.some(one => one.kind === 'orchestrator') ? undefined : setupOwnerOf(await storedText($, setupOwnerPath(folder)))?.session
}

/** History alone names a chat for display; it cannot route to it (Rule B). */
const historicalOnly = (source: string | undefined, id: string) =>
  sessionIdOf(source, desktopAliases) === id && sessionIdOf(source, redirectAliases) === undefined

/** Whether the orchestrator can be sent to now: false when only a historical alias names it. */
async function rootRoutable($: EngineInterface, repo: Repo, root: Tickets['orchestrator']): Promise<boolean> {
  const folder = await beatFolder($, repo)
  if (folder === undefined || root === undefined) return false
  const dir = `${folder}/tickets`
  const source = await rootSourceOf($, folder, ticketRows(dir, await storedFiles($, dir, '.jsonl')), root)
  return !historicalOnly(source, root.session)
}

/** Check the original destinations before using ticket ids resolved for display. */
async function ticketRoutes($: EngineInterface, repo: Repo, ticket: Ticket | undefined, root: Tickets['orchestrator']): Promise<TicketTarget[]> {
  // An owner whose id is unresolved is still the owner: the message waits for it, not for the orchestrator.
  if (ticket?.owner !== undefined && ticket.owner.session === '') return []
  const candidates = candidatesOf(undefined, ticket, root)
  if (candidates.length === 0) return candidates
  const folder = await beatFolder($, repo)
  if (folder === undefined) return []
  const dir = `${folder}/tickets`
  const rows = ticketRows(dir, await storedFiles($, dir, '.jsonl'))
  const take = ticket?.owner === undefined ? undefined : rows.findLast(one => one.kind === 'taken' && one.id === ticket.id && one.at === ticket.owner?.since)
  const rootSource = await rootSourceOf($, folder, rows, root)
  const blocked = candidates.findIndex(({ session }) => historicalOnly(session === ticket?.owner?.session ? take?.by.session : rootSource, session))
  return blocked < 0 ? candidates : candidates.slice(0, blocked)
}

/** Adds lines to this session's own ticket log, whole to a temporary file and moved over, never pruned. */
async function appendTicketLog($: EngineInterface, events: readonly TicketEvent[], repo: Repo): Promise<boolean> {
  const dir = await ticketFolder($, repo)
  if (dir === undefined || session === undefined) return false
  const file = `${dir}/${logName(session)}`
  const lines = events.map(one => JSON.stringify(one))
  const step = ticketWriting.then(async () => {
    await appendLines($, file, repo, previous => [...previous, ...lines])
    if (storeCommon === repo.common) ticketEvents = mergeTicketLogs([ticketEvents.map(one => JSON.stringify(one)).join('\n'), lines.join('\n')])
  })
  ticketWriting = step.catch(() => undefined)
  try {
    await step
    return true
  } catch {
    return false
  }
}

// A session shares its in-flight or successful registration. A refusal can retry on the next switch read.
const ticketRegistrations = new WeakMap<object, Promise<void>>()
function registerTicketTool($: EngineInterface, common: string): Promise<void> {
  const identity = identitySession
  if (!identity) return Promise.resolve()
  const previous = ticketRegistrations.get(identity)
  if (previous) return previous
  const attempt = (async () => {
    const manifest = await readText($, `${common.replace(/\/\.git$/, '')}/.claude-plugin/plugin.json`)
    await $.tool.register({ name: 'ticket', description: ticketToolDescription(manifest), inputSchema: TICKET_SCHEMA, isDeferred: false })
  })().catch(() => { ticketRegistrations.delete(identity) })
  ticketRegistrations.set(identity, attempt)
  return attempt
}

/** The ticket tool: checked in src/tickets.ts, written here. */
export async function ticketCall($: EngineInterface, input: unknown): Promise<string> {
  try {
    const action = ticketToolAction(input)
    const folder = isHelpers(input) ? await repoOfHelper($, true) : await currentRepo($, true)
    const fields = (input ?? {}) as Record<string, unknown>
    const hasAnswer = fields.name !== undefined || fields.project !== undefined || fields.lanes !== undefined || fields.release !== undefined
      || fields.guide === guidedWords.guide.options[1]
    if (folder && setupOwner?.guided && setupOwner.session === session) {
      await setupWriting
      const step = currentGuideStep()
      if (step) {
        if (!await stillHere($, folder)) return ticketSaid.repoNotRead
        if (action === 'orchestrate' && hasAnswer) {
          if (fields.agentId !== undefined) return ticketSaid.notWritten
          return await syncGuide($, folder, fields) ?? ticketSaid.notWritten
        }
        if (action === 'orchestrate' ||
            ['role', 'project', 'name', 'path', 'folder', 'move', 'git', 'init'].includes(step)) {
          // A status request reports the outstanding press, including during its hold.
          // Only an explicit guide answer enters the advance/write path.
          const open = held?.yard?.decisions.find(one => one.setup && one.session === session && !one.answer && one.settledAt === undefined)
          return open ? guidedWords.waitInBand(open.title) : guidePrompt(step, setup ?? {})!
        }
      }
    }
    if (action === 'orchestrate' && hasAnswer) return fields.guide === undefined ? ticketSaid.notWritten : guidedWords.notOpen
    const allowFolder = setupOwner?.guided && !!held?.cwd && setup?.git === guidedWords.git.options[1] && action === 'add'
    const repo = held?.read.ok || allowFolder ? folder : undefined
    if (repo === undefined) return firstStartToolReply($, ticketSaid.off)
    if (!await readSwitch($, repo)) return ticketSaid.off
    if (!await ensureIdentity($)) return ticketSaid.noIdentity
    if (action === 'add' || action === 'lane') {
      const dir = await beatFolder($, repo)
      if (dir) await readSetup($, dir, repo.common)
    }
    await readLog($, repo)
    await readTicketLog($, repo)
    const now = await $.clock.now()
    const by = await byThis($, repo)
    if (by === undefined) return ticketSaid.noIdentity
    if (!await stillHere($, repo)) return ticketSaid.repoNotRead
    const isSweep = ticketToolAction(input) === 'sweep'
    if (isSweep) {
      await composeTicketGit($, now)
      if (!await stillHere($, repo)) return ticketSaid.sweepFolderChanged
    } else compose(now)
    const yard = held?.yard
    if (yard?.tickets === undefined || held === undefined || !held.read.ok && !allowFolder) return ticketSaid.failed
    const read = held.read
    const branches = ticketBranches(read.ok ? read.refs : [])
    const ctx: ToolContext = {
      now, by: whoOf(by), events: ticketEvents, tickets: yard.tickets, decisions: yard.decisions, lanes: yard.lanes,
      lanesConfigured: read.ok && read.hasTrackFile || Boolean(yard.setup?.lanes?.length),
      branches, ahead: new Set((read.ok ? read.branches : []).filter(one => one.ahead > 0).map(one => one.name)),
      live: new Set([by.session, ...others.flatMap(one => one.session === undefined ? [] : [one.session])]),
    }
    if (isSweep && read.ok) {
      const decisionEvents = logEvents
      const merged = await mergedSweepTickets((argv, cwd) => runGit($, argv, cwd), repo.cwd, caches.get(repo.cwd) ?? newCache(), read, ctx, held.ticketHistory)
      if (!await stillHere($, repo)) return ticketSaid.sweepFolderChanged
      return ticketAction(input, { ...ctx, decisionEvents, merged, spent: read.spent ?? [] }).said
    }
    if (action === 'link') {
      const branch = ticketBranch(fields.branch)
      // rev-parse also accepts revision expressions where the ticket needs a literal branch.
      if (branch && !branches.has(branch) && !/[~^:]|@\{|\.\./.test(branch)) {
        const ran = await runGit($, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], repo.cwd).catch(() => undefined)
        if (ran?.exitCode === 0) branches.set(branch, ran.stdout.trim())
      }
    }
    const done = ticketAction(input, ctx)
    const added = done.events.find(one => one.kind === 'added')
    if (added !== undefined) {
      const dir = await ticketFolder($, repo)
      const id = dir !== undefined && await stillHere($, repo) ? await reserveTicketId($, dir) : undefined
      if (id === undefined) return ticketSaid.notWritten
      added.id = id
      done.said = ticketSaid.added(id, added.title, added.lane)
    }
    if (done.events.length > 0 && !await appendTicketLog($, done.events, repo)) return ticketSaid.notWritten
    // T34: a take or a link by another chat closes the ticket's open start card.
    const taken = done.events.find(one => one.kind === 'taken' || one.kind === 'linked')
    if (taken !== undefined) {
      const closing = startAsksClosed(yard.decisions, taken.id, by, now)
      await writeCloses($, closing, now, repo)
    }
    await noteLog($, done.events.flatMap(one => ticketEntry(one) ?? []), repo)
    if (added && guideNeedsSync(repo)) await syncGuide($, repo)
    compose(now)
    await show($, now, true)
    return done.said
  } catch {
    return ticketSaid.failed
  }
}

async function composeTicketGit($: EngineInterface, now: number): Promise<void> {
  const current = held
  if (ticketsOn && current?.read.ok) {
    const { cwd, read } = current
    const cache = caches.get(cwd)
    const events = ticketEvents, decisions = logEvents
    if (cache !== undefined) {
      const git = await readTicketGit($, cwd, cache, read, now, events, decisions, current)
      if (held?.read !== read || held.cwd !== cwd || ticketEvents !== events || logEvents !== decisions || !ticketsOn) return
      held = { ...held, ...git }
    }
  }
  compose(now)
}

/** Merges this chat wrote down, so two chats that disagree never answer each other for ever. */
const landingsNoted = new Set<string>()

/** Keeps the newest tip of each linked branch in the ticket log, so a deleted branch can still be told from an unmerged one. */
async function noteTips($: EngineInterface, read: GitRead, landed: ReadonlyMap<string, string>, repo: Repo, now: number): Promise<void> {
  const by = ticketsOn ? await byThis($, repo) : undefined
  if (by === undefined) return
  const lacking = () => tipEvents(ticketEvents, read, landed, whoOf(by), now).filter(one => !landingsNoted.has(`${one.sha}:${one.into}`))
  if (lacking().length === 0) return
  // Another chat may have written the line since the last store poll.
  await readTicketLog($, repo)
  const lines = lacking()
  if (lines.length === 0 || !await stillHere($, repo) || !await appendTicketLog($, lines, repo)) return
  for (const one of lines) if (one.into !== undefined) landingsNoted.add(`${one.sha}:${one.into}`)
}

/** Resolve a snapshot's Git evidence before any of it is published to the board. */
async function readTicketGit($: EngineInterface, cwd: string, cache: Cache, read: GitRead, now: number,
  events: readonly TicketEvent[], decisionEvents: readonly DecisionEvent[], previous?: TicketGit): Promise<TicketGit> {
  if (!events.some(one => one.kind === 'added')) return {}
  read = withSetup(read, setup)
  const ticketHistory = await readTicketCommits((argv, at) => runGit($, argv, at), cwd, cache, read, ticketHistorySince(events, decisionEvents)) ?? previous?.ticketHistory
  const tagged = new Map<string, Map<string, number | undefined>>()
  // Linked tips may predate the walk. Ask Git about those tips directly,
  // including open branches and parked tickets from before pauses saved a stage.
  const links = linkFacts(events)
  const { list } = ticketsOf({ now, isOn: true, events, decisionEvents, decisions: [], work: [], branch: branchFacts(read) })
  const unstarted = await unstartedLinks(path => optionalText($, path), cache, read,
    list.flatMap(({ id, state }) => state === 'dropped' ? [] : links.get(id) ?? []), ticketHistory)
  const branch = branchFacts(read, unstarted)
  const landedAt = landingsOf({ events, landed: cache.landed, ticketHistory })
  // A branch deleted right after a squash merge was never read as merged: its last tip is judged here.
  const unproven = list.flatMap(({ id, state }) => {
    const link = state === 'open' ? links.get(id) : undefined
    if (link === undefined) return []
    const last = branch(link.branch, link.sha, link.wasAhead, link.start).state === 'gone' ? link.tip : link.done.at(-1)
    return last === undefined || landedAt(last.sha) !== undefined ? [] : [last]
  })
  await landedTips(gitIo($), cwd, cache, read, [...new Set(unproven.sort((a, b) => b.at - a.at).map(tip => tip.sha))])
  const hasPrefixes = read.specs.some(spec => spec.tagPrefix !== undefined)
  for (const ticket of list) {
    const link = links.get(ticket.id)
    if (link === undefined || ticket.state === 'dropped') continue
    const git = workFact(link, branch, landedAt, ticketHistory)
    const tip = git?.sha
    if (git === undefined || tip === undefined || git.state === 'fresh' || (git.state === 'gone' && link.wasAhead === false) ||
      ticketHistory?.covered.has(tip) || ticketHistory?.reverted?.has(tip)) continue
    for (const { id, tagPrefix } of read.specs) {
      if ((ticket.lane !== undefined && ticket.lane !== id) || (hasPrefixes && tagPrefix === undefined)) continue
      const refs = read.refs.filter(ref => ref.kind === 'tag' && isReleaseTag(ref.name, tagPrefix))
      if (refs.length === 0) continue
      const key = JSON.stringify([read.common, tip, refs.map(ref => [ref.name, ref.sha, ref.at])])
      if (!tagAsked.has(key)) {
        try {
          const ran = await runGit($, ['tag', '--contains', tip], cwd)
          if (ran.exitCode === 0) {
            const names = new Set(linesOf(ran.stdout))
            tagAsked.set(key, refs.some(ref => names.has(ref.name)) ? firstReleaseAt(refs, names) : null)
          }
        } catch {}
      }
      const was = previous?.tagged?.get(tip)
      if (!tagAsked.has(key) && !was?.has(id)) continue
      const at = tagAsked.has(key) ? tagAsked.get(key) : was?.get(id)
      if (at === null) continue
      const lanes = tagged.get(tip) ?? new Map<string, number | undefined>()
      lanes.set(id, at)
      tagged.set(tip, lanes)
    }
  }
  return { ticketHistory, tagged, landed: cache.landed, unstarted }
}

// ---- The held press (D3) ---------------------------------------------------------

/** T566: a hold without a choice is a clear: it answers nothing, and an older mod that reads the saved holds skips it. */
type Pending = { id: string; choice?: string; to?: string; toName: string; at: number; /** A production decision asks for the person's card in the orchestrator chat. */ isProduction: boolean }
const pending = new Map<string,Pending>()
const cancelling = new WeakSet<Pending>()
const committing = new WeakSet<Pending>()
/** T566: the last press of each row whose hold ran out: the row keeps its line, without buttons, until it leaves the band. */
const sending = new Map<string, Pending>()
let heldChecked = false
let heldLegacyAliases: ReadonlyMap<string, string> | undefined
const restoredLegacyPresses = new Set<string>()
let changingHold: Promise<unknown> = Promise.resolve()
let bandSaid: { text: string; until: number } | undefined
let bandDelivery: { press: PressEvent; to: string } | undefined
let bandUndelivered: { press: PressEvent; to: string } | undefined

// The panes show the newest hold. The band can undo any row independently.
const isHeld = (press: Pending): boolean => !cancelling.has(press) && !committing.has(press)
export const pendingPress = (id?: string): Pending | undefined => {
  const press = id === undefined ? [...pending.values()].findLast(isHeld) : pending.get(id)
  return press && isHeld(press) ? press : undefined
}
/** The answer still counts while being committed, even though Undo is already gone. */
export const pressCounts = (id: string): boolean => {
  const press = pending.get(id)
  return press !== undefined && !cancelling.has(press)
}
/** T566: the press a row has just sent. `isLeaving`: the row is only drawn on its way out; a row that still waits keeps the line while its press is written. */
export const sentPress = (id: string, isLeaving: boolean): Pending | undefined => {
  const press = sending.get(id)
  return press && (isLeaving || committing.has(press)) ? press : undefined
}
export const bandNote = (now: number): string | undefined => bandSaid && now < bandSaid.until ? bandSaid.text
  : bandDelivery ? ticketBand.queued(bandDelivery.press.choice, bandDelivery.to)
  : bandUndelivered ? ticketBand.notDelivered(bandUndelivered.press.choice, bandUndelivered.to) : held?.gitProblem ?? storeProblem
    ?? Object.values(trackWarnings).find(warning => held?.yard?.unknowns.includes(warning))

function redrawAll($: EngineInterface): void {
  try { $.ui.invalidate('ui.render') } catch {}
}

function sayInBand($: EngineInterface, text: string): void {
  bandSaid = { text, until: Date.now() + bandCard.noteMs }
  redrawAll($)
  try { void $.clock.after(bandCard.noteMs, () => redrawAll($)) } catch {}
}

function updateBandDelivery($: EngineInterface, now: number): void {
  // From the shared log, so the presser's chat shows it too, and it survives a reload.
  const waits = foldWaits(logEvents, undefined, now)
  const failed = [...waits.values()].filter(one => one.undelivered && !one.delivered && !one.closed && one.press !== undefined).sort((a, b) => a.press!.at - b.press!.at).at(-1)
  bandUndelivered = failed === undefined ? undefined : { press: failed.press!, to: failed.asked.by.name ?? failed.press!.to ?? '' }
  if (bandDelivery === undefined) return
  const { press, to } = bandDelivery
  const wait = waits.get(press.id)
  if (samePress(wait?.press, press) && wait?.delivered) {
    bandDelivery = undefined
    sayInBand($, ticketBand.sent(press.choice, to))
  } else if (samePress(wait?.press, press) && wait?.undelivered) {
    bandDelivery = undefined
  } else if (wait?.closed || !samePress(wait?.press, press)) {
    bandDelivery = undefined
    sayInBand($, noDrift.notOpen)
  }
}

/** T566: the person cleared this very question, here or in another window. */
export function isClearedAway(key: string): boolean {
  const { id, version } = readWaitKey(key)
  const fold = foldWaits(logEvents).get(id)
  return fold?.closed?.cleared === true && waitVersion(fold.asked) === version
}

/** T566: a held clear gives way to the person's answer; an answer already held gives way to nothing. */
const holdsPlace = (id: string, choice: string | undefined): boolean => {
  const press = pending.get(id)
  return press !== undefined && (choice === undefined || press.choice !== undefined)
}

/** T566: the clear of an open question, held as an answer is. */
export function holdClear($: EngineInterface, id: string, common: string | undefined): Promise<void> {
  return holdPress($, id, undefined, '', common)
}

function changeHold(change: () => Promise<void>): Promise<void> {
  const step = changingHold.then(change)
  changingHold = step.catch(() => undefined)
  return step
}

/** `choice` is undefined for a clear (`holdClear`). */
export function holdPress($: EngineInterface, id: string, choice: string | undefined, to: string, common: string | undefined): Promise<void> {
  if (partyOn()) return Promise.resolve()
  let shown: Pending | undefined
  // T221: the hold shows at the click, not when the queue reaches it; a press waiting behind another answer's delivery looked lost.
  if (common !== undefined && common === storeCommon && !holdsPlace(id, choice)) {
    const yard = liveYard()
    const card = yard && bandPressDecision(yard, id)
    if (choice === undefined ? card && clearOffer(card, yard) : !(yard && isClosedAsk(yard, id) && !isClearedAway(id)) && !(card && (opensCard(card) || hasNoButtons(card)))) {
      shown = showHold($, id, choice, to, yard, card)
    }
  }
  return changeHold(() => beginHold($, id, choice, to, common, shown).catch(error => {
    if (shown && pending.get(id) === shown) {
      pending.delete(id)
      redrawAll($)
    }
    throw error
  }))
}

function showHold($: EngineInterface, id: string, choice: string | undefined, to: string, yard: Yard | undefined, card: Yard['decisions'][number] | undefined): Pending {
  const recipient = card?.isProduction || card?.source === 'git' ? yard?.roster?.orchestrator ?? yard?.tickets?.orchestrator
    : card?.setup && isGuideElsewhere() ? { session, name: nameOfThisChat(session) ?? bandCard.recipient } : undefined
  // The pane's id already includes the wait's version and revision when needed.
  const press = { id, choice, to: recipient?.session ?? card?.session, toName: recipient?.name ?? to, at: Date.now(), isProduction: card?.isProduction === true }
  pending.delete(id) // a clear it replaces: the newest hold is the one the panes show
  pending.set(id, press)
  bandSaid = undefined
  bandDelivery = undefined
  redrawAll($)
  return press
}

async function beginHold($: EngineInterface, id: string, choice: string | undefined, to: string, common: string | undefined, shown?: Pending): Promise<void> {
  const drop = () => { if (shown && pending.get(id) === shown) pending.delete(id) }
  const repo = await currentRepo($, true).catch(() => undefined) // a refused cwd read fails closed
  if (repo === undefined) { drop(); sayInBand($, readWords.couldNotRead); return }
  if (common !== repo.common) { drop(); sayInBand($, noDrift.wrongRepo); return }
  const yard = liveYard()
  const card = yard && bandPressDecision(yard, id)
  // B5: a press for a question that has closed is dropped, with a note: the buttons leave in the draw that closes it, so this is a press that was already on its way.
  if (yard !== undefined && isClosedAsk(yard, id) && !(choice !== undefined && isClearedAway(id))) {
    drop()
    sayInBand($, noDrift.alreadyClosed)
    return
  }
  if (choice === undefined ? !card || !clearOffer(card, yard) : card && (opensCard(card) || hasNoButtons(card))) {
    drop()
    if (choice === undefined) { sayInBand($, noDrift.notOpen); return }
    sayInBand($, ticketBand.startIsIn(card!.askedByName))
    return
  }
  const path = await heldFile($, repo)
  if (!path) { drop(); sayInBand($, noDrift.notRecorded); return }
  await restorePress($, repo)
  if (!await stillHere($, repo)) { drop(); sayInBand($, noDrift.wrongRepo); return }
  if (shown !== undefined) {
    if (pending.get(id) !== shown || !isHeld(shown)) return
  } else if (holdsPlace(id, choice)) return
  const press = shown ?? showHold($, id, choice, to, yard, card)
  try {
    await saveHeld($, path, repo)
  } catch {
    if (pending.get(id) === press) pending.delete(id)
    sayInBand($, await stillHere($, repo) ? noDrift.notRecorded : noDrift.wrongRepo)
    return
  }
  if (isHeld(press)) scheduleHeld($, press, repo.common)
}

function scheduleHeld($: EngineInterface, press: Pending, common: string): void {
  const due = Math.max(0, HOLD_MS - (Date.now() - press.at))
  try { $.clock.after(due, () => changeHold(() => finishHeld($, press, common)).catch(() => undefined)) } catch {}
  // The store clock also picks up overdue presses when the band is hidden.
}

async function finishHeld($: EngineInterface, press: Pending, common: string): Promise<void> {
  if (pending.get(press.id) !== press || !isHeld(press)) return
  const repo = await currentRepo($, true)
  if (repo === undefined) { sayInBand($, readWords.couldNotRead); return }
  if (repo.common !== common) { sayInBand($, noDrift.wrongRepo); return }
  const path = await heldFile($, repo)
  if (!path || pending.get(press.id) !== press || !isHeld(press)) return
  committing.add(press)
  for (const [id, one] of sending) if (Date.now() - one.at > thresholds.minuteMs) sending.delete(id)
  sending.set(press.id, press)
  redrawAll($)
  const result: Answered & { said?: string } = press.choice !== undefined ? await answerFromPane($, press.id, press.choice, common)
    : await clearFromPane($, press.id, common).then(({ isCleared, said }) => ({ isRecorded: isCleared, isDelivered: false, ...(isCleared ? { said } : { why: said }) }))
  committing.delete(press)
  if (!result.isRecorded && sending.get(press.id) === press) sending.delete(press.id)
  if (pending.get(press.id) !== press) return
  if (result.why === noDrift.notRecorded || result.why === noDrift.wrongRepo) { sayInBand($, result.why); return }
  pending.delete(press.id)
  if (result.queued === undefined) {
    sayInBand($, result.said ?? result.why ?? noDrift.recorded(press.choice ?? ''))
  } else {
    bandSaid = undefined
    bandDelivery = { press: result.queued, to: result.to ?? press.toName }
    updateBandDelivery($, Date.now())
    redrawAll($)
  }
  await saveHeld($, path, repo)
}

async function heldFile($: EngineInterface, repo: Repo): Promise<string | undefined> {
  const dir = await beatFolder($, repo)
  return dir === undefined || session === undefined ? undefined : `${dir}/held/${fileName(session)}`
}

async function saveHeld($: EngineInterface, path: string, repo: Repo): Promise<void> {
  const text = JSON.stringify([...pending.values()].filter(press => !cancelling.has(press)).map(press => press.choice === undefined ? { ...press, clear: true } : press))
  if (!await stillHere($, repo)) throw Error()
  await $.fs.write(`${path}.tmp`, text)
  if (!await stillHere($, repo)) throw Error()
  if (!await moveOver($, `${path}.tmp`, path)) {
    if (!await stillHere($, repo)) throw Error()
    await $.fs.write(path, text)
  }
}

async function restorePress($: EngineInterface, repo: Repo): Promise<void> {
  if (heldChecked) return
  const path = await heldFile($, repo)
  if (!path || heldChecked) return
  const id = session, aliases = desktopAliases
  let text = await storedText($, path)
  const isLegacy = text === undefined
  if (isLegacy) {
    // A later listing can reveal more CLI files. A canonical file, even [], takes precedence.
    if (heldLegacyAliases === aliases) return
    const folder = path.slice(0, path.lastIndexOf('/'))
    const legacyFiles = [...aliases].flatMap(([old, desktop]) =>
      desktop === id && !isDesktopId(old) ? [`${folder}/${fileName(old)}`] : [])
    const legacy = await Promise.all(legacyFiles.map(file => storedText($, file)))
    const rows = legacy.flatMap(one => {
      try { const saved = JSON.parse(one ?? 'null'); return Array.isArray(saved) ? saved : [saved] } catch { return [] }
    })
    text = JSON.stringify(rows.filter(Boolean).sort((a, b) => b.at - a.at))
  }
  if (!await stillHere($, repo) || heldChecked || id !== session) return
  if (isLegacy) {
    if (heldLegacyAliases === aliases || aliases !== desktopAliases) return
    heldLegacyAliases = aliases
  } else heldChecked = true
  let saved
  try { saved = JSON.parse(text ?? 'null') } catch { return }
  // Previous versions stored a single object, or null after Undo.
  for (const item of Array.isArray(saved) ? saved : [saved]) {
    const isClear = item?.choice === undefined && item?.clear === true
    if (!item || typeof item.id !== 'string' || (typeof item.choice !== 'string' && !isClear) || !Number.isFinite(item.at)) continue
    if (isLegacy && restoredLegacyPresses.has(item.id)) continue
    if (isLegacy) restoredLegacyPresses.add(item.id)
    if (pending.has(item.id)) continue
    const to = sessionIdOf(item.to, redirectAliases)
    const toName = typeof item.toName === 'string' ? item.toName : typeof item.to === 'string' && to === undefined ? item.to :
      held?.yard?.decisions.find(one => one.id === item.id)?.askedByName ?? appSessions.find(row => row.session === to && row.name !== to)?.name ?? ''
    const press: Pending = { id:item.id, ...(isClear ? {} : { choice:item.choice }), to, toName, at:item.at, isProduction:item.isProduction === true }
    pending.set(press.id,press)
    scheduleHeld($, press, repo.common)
  }
  if (pending.size) redrawAll($)
}

export function undoPress($: EngineInterface, id: string | undefined, common: string | undefined): Promise<void> {
  if (partyOn()) return Promise.resolve()
  const target = common === storeCommon ? pendingPress(id) : undefined
  if (target !== undefined) {
    cancelling.add(target)
    redrawAll($)
  }
  return changeHold(async () => {
    const repo = await currentRepo($, true)
    if (repo === undefined) { sayInBand($, readWords.couldNotRead); return }
    if (common !== repo.common) { sayInBand($, noDrift.wrongRepo); return }
    await cancelHold($, target, repo)
  })
}

async function cancelHold($: EngineInterface, press: Pending | undefined, repo: Repo): Promise<void> {
  if (!press || pending.get(press.id) !== press) return
  const path = await heldFile($, repo)
  if (!path || pending.get(press.id) !== press) return
  try { await saveHeld($, path, repo) }
  catch {
    sayInBand($, await stillHere($, repo) ? noDrift.notRecorded : noDrift.wrongRepo)
    return
  }
  if (pending.get(press.id) === press) pending.delete(press.id)
  sayInBand($, press.choice === undefined ? ticketBand.clearUndone : ticketBand.undone)
}

// ---- Typed twins and the list --------------------------------------------------

/** The words for the person's `/clawd tickets`, `go`, `later` and `no`; undefined where the args are none of tickets'. */
export async function ticketCommand($: EngineInterface, args: string): Promise<string | undefined> {
  const command = commandOf(args)
  if (command === undefined) return undefined
  try {
    if (command.kind === 'usage') return ticketTyped.usage
    if (partyOn()) return partyWords.caption // Party touches nothing real.
    const repo = await currentRepo($)
    if (repo === undefined) return ticketSaid.noRepo
    if (command.kind === 'list') {
      if (command.switch !== undefined) {
        if (!(await setTickets($, command.switch === 'on', repo))) return ticketSaid.notWritten
        if (command.switch === 'on') await registerTicketTool($, repo.common)
        await readTicketLog($, repo)
        const now = await $.clock.now()
        await composeTicketGit($, now)
        return `${command.switch === 'on' ? ticketList.switchedOn : ticketList.switchedOff}\n${yardListText(held?.yard, now)}`
      }
      await readSwitch($, repo)
      await readLog($, repo)
      await readTicketLog($, repo)
      const now = await $.clock.now()
      await composeTicketGit($, now)
      return yardListText(held?.yard, now)
    }
    return await typedAnswer($, command, repo)
  } catch {
    return ticketSaid.failed
  }
}

function typedAnswerText(ticket: Ticket, choice: string, events: readonly TicketEvent[], sender: string): string {
  const is = answerIs(choice)
  return is === 'go'
    ? ticketTold.startThis(ticket.id, ticket.title, ticket.lane, ticket.why, goKey(events, ticket.id, sender))
    : ticketAnswerText(ticket, { id: '', title: ticket.title, asks: 'answer' }, choice, is)
}

async function typedAnswer($: EngineInterface, command: Extract<Command, { kind: 'answer' }>, repo: Repo): Promise<string> {
  // #1: a typed answer acts on the repository the chat is in now, not the one last read.
  if (!await readSwitch($, repo)) return ticketTyped.off
  await readLog($, repo)
  await readTicketLog($, repo)
  const now = await $.clock.now()
  if (!await stillHere($, repo)) return noDrift.wrongRepo
  compose(now)
  const tickets = held?.yard?.tickets
  const ticket = tickets?.list.find(one => one.id === command.id)
  if (tickets === undefined || ticket === undefined) return ticketTyped.noSuchTicket(command.id)
  const plan = planAnswer(command.verb, ticket, command.arg)
  if (plan.kind === 'refuse') return plan.said
  if (plan.kind === 'decision') {
    const decision = held?.yard?.decisions.find(one => one.id === plan.decision)
    const result = await answerFromPane($, waitKey(decision ?? { id: plan.decision }), plan.choice, repo.common)
    if (!result.isRecorded) return `${ticket.id}: ${plan.choice}. Not recorded (${result.why ?? 'unknown'}).`
    return result.said ?? (result.isDelivered ? ticketTyped.sent(ticket.id, plan.choice, result.to ?? 'the chat that asked') : ticketTyped.heldBack(ticket.id, plan.choice, result.why))
  }
  const by = await byThis($, repo)
  if (by === undefined) return ticketSaid.noIdentity
  const who = whoOf(by)
  const choice = plan.kind === 'idea' ? 'Go' : plan.kind === 'park' ? 'Later' : 'No'
  // Go on an idea goes to the orchestrator alone (D6); Later and No tell the owner, then the orchestrator.
  const ownerTicket = plan.kind === 'idea' ? undefined : ticket
  const candidates = await ticketRoutes($, repo, ownerTicket, tickets.orchestrator)
  const events = [answeredFact(ticket, '', choice, answerIs(choice), 'answer', now, who), ticketDeliveryClaim(ticket.id, who, now)]
  if (!await appendTicketLog($, events, repo)) return ticketSaid.notWritten
  const text = typedAnswerText(ticket, choice, events, who.session)
  const done = plan.kind === 'park' ? ticketTyped.parked(ticket.id) : ticketTyped.dropped(ticket.id)
  const told = await tell($, candidates, text, repo)
  const receiptSaved = await appendTicketLog($, [sentEvent(ticket.id, '', choice, told, who, now)], repo)
  compose(now)
  await show($, now, true)
  if (!receiptSaved) return ticketTyped.missingReceipt(ticket.id, choice, told.isDelivered)
  if (candidatesOf(undefined, ownerTicket, tickets.orchestrator).length === 0) return plan.kind === 'idea' ? ticketTyped.noOrchestrator(ticket.id) : done
  if (!told.isDelivered) return ticketTyped.heldBack(ticket.id, choice, told.why)
  const name = told.to?.name ?? told.to?.session ?? 'nobody'
  return plan.kind === 'idea' ? ticketTyped.started(ticket.id, name) : `${done} ${ticketTyped.sent(ticket.id, choice, name)}`
}

/** Retry held ticket deliveries each minute. */
let retryingHeld = false
async function retryHeld($: EngineInterface, repo: Repo): Promise<void> {
  if (retryingHeld || !ticketsOn || held?.yard?.tickets === undefined) return
  const yard = held.yard
  const by = await byThis($, repo)
  if (by === undefined || retryingHeld) return
  const who = whoOf(by)
  retryingHeld = true
  try {
    // Unclear tries are counted per press: a fresh answer on the ticket (an 'answered' row) starts the count again.
    const unclearTries = (id: string): number => ticketEvents.reduce((n, row) => row.id !== id || (row.kind !== 'answered' && row.kind !== 'sent') || row.decision !== '' ? n : row.kind === 'answered' ? 0 : row.why === noDrift.unconfirmedDelivery ? n + 1 : n, 0)
    const now = await $.clock.now()
    for (const one of heldPresses(ticketEvents, now).filter(one => one.decision === '' && one.by.session === who.session && !(one.why === noDrift.unconfirmedDelivery && unclearTries(one.id) >= thresholds.unclearDeliveryTries)).slice(0, 5)) {
      const ticket = yard.tickets?.list.find(row => row.id === one.id)
      if (ticket === undefined) continue
      const is = answerIs(one.choice)
      const isIdea = is === 'go'
      const ownerTicket = isIdea ? undefined : ticket
      const root = yard.tickets?.orchestrator
      const candidates = one.why === noDrift.unconfirmedDelivery ? heldCandidates(one, ownerTicket, root) : await ticketRoutes($, repo, ownerTicket, root)
      if (candidates.length === 0) continue
      const text = typedAnswerText(ticket, one.choice, ticketEvents, who.session)
      const at = Math.max(await $.clock.now(), one.at)
      if (!await appendTicketLog($, [ticketDeliveryClaim(ticket.id, who, at)], repo)) return
      const told = await tell($, candidates, text, repo)
      await appendTicketLog($, [sentEvent(ticket.id, one.decision, one.choice, told, who, at, one)], repo)
    }
  } finally {
    retryingHeld = false
  }
}

/** The orchestrator's hidden line: what the person answered while it was not looking, once. Only in the orchestrator's own chat, and only where tickets are on. */
export async function ticketBriefingNote($: EngineInterface): Promise<string | undefined> {
  try {
    const repo = await currentRepo($)
    if (repo === undefined) return undefined
    if (!ticketsOn || held?.yard?.tickets?.orchestrator === undefined) return undefined
    if (session === undefined) return undefined
    await readTicketLog($, repo)
    await readLog($, repo)
    if (!await stillHere($, repo)) return undefined
    const root = held?.yard?.tickets?.orchestrator
    if (root === undefined) return undefined
    const rows = [...briefingOf(ticketEvents, root, session), ...pressBriefing(logEvents, ticketEvents, root, session)]
    if (rows.length === 0) return undefined
    if (!await appendTicketLog($, [{ kind: 'briefed', id: '', at: await $.clock.now(), by: { session } }], repo)) return undefined
    return ticketBriefing(rows)
  } catch {
    return undefined
  }
}

type PromptNote = { text: string; approvals?: GuideSettings['approvals'] }

/** Session instructions for tickets, the current guided step or the guided chat's saved release command, and the approvals its rules follow. */
export async function ticketPromptNote($: EngineInterface): Promise<PromptNote | undefined> {
  try {
    const step = setupOwner?.guided && setupOwner.session === session ? currentGuideStep() : undefined
    if (step && step !== 'guide') {
      return { text: [guidedWords.rule, guidePrompt(step, setup ?? {})].filter(Boolean).join('\n'), approvals: liveYard()?.setup?.approvals }
    }
    await noteFolder($, 'prompt') // The event does not say whether the prompt is a helper's.
    const cwd = await chatFolder($)
    if (cwd && !isReadAt(cwd)) {
      const read = running ?? refreshGit($, true)
      const early = await Promise.race([promptFromStore($, cwd).catch(() => 'unread' as const), read.then(() => 'unread' as const)])
      if (early !== 'unread') return early
    }
    if (!(await ticketsSwitched($))) {
      const repo = await currentRepo($, true)
      if (repo?.common === storeCommon && setupOwner?.guided && setupOwner.session === session && setup?.release) return { text: setupWords.releasePrompt(setup.release), approvals: liveYard()?.setup?.approvals }
      return undefined
    }
    await readTicketLog($)
    return promptNoteOf(held?.yard?.roster?.orchestrator ?? held?.yard?.tickets?.orchestrator, liveYard()?.setup?.approvals, held?.yard?.setup?.release)
  } catch {
    return undefined
  }
}

function promptNoteOf(who: Tickets['orchestrator'], approvals: GuideSettings['approvals'], release: string | null | undefined): PromptNote {
  const prompt = ticketPromptV2(who?.name === undefined ? undefined : shortName(who.name), approvals)
  return { text: who?.session === session && release ? `${prompt}\n${setupWords.releasePrompt(release)}` : prompt, approvals }
}

/**
 * T560: the request cannot leave before its system prompt is made, and a chat keeps its first one. So before a folder's first
 * whole git read the note comes from the store alone. 'unread': only the read can tell (no repository, no branch, a guide still going on).
 */
async function promptFromStore($: EngineInterface, cwd: string): Promise<PromptNote | undefined | 'unread'> {
  const ran = await runGit($, ['rev-parse', '--show-toplevel', '--path-format=absolute', '--git-common-dir', '--branches'], cwd)
  const [root, common, branch] = linesOf(ran.stdout).map(slash)
  const home = await claudeDir($)
  if (ran.exitCode !== 0 || !root || !common || !branch || !/^(?:[a-z]:)?\//i.test(common) || home === undefined || isInsideAny(home, [root, common])) return 'unread'
  const repo = { cwd, common }
  const dir = await beatFolder($, repo)
  if (dir === undefined) return 'unread'
  const [on, files, ownerText] = await Promise.all([loadSwitch($, repo), storedFiles($, `${dir}/setup`, '.jsonl'), storedText($, setupOwnerPath(dir))])
  const saved = setupOwnerOf(ownerText)
  const { settings, next } = setupOf(files, saved?.carried)
  // The guided chat and the lead get more than the tickets' lines, and a guide can have moved here: those need this chat's own id.
  if ((!saved || saved.guided || on && settings?.release) && !await ensureIdentity($)) return 'unread'
  const pointer = saved || session === undefined ? undefined : await guidePointer($, session)
  if (pointer !== undefined && await optionalText($, pointer) !== undefined) return 'unread'
  const first = saved && resolveStoredSessions(saved, desktopAliases)
  const isGuided = !!first?.guided && first.session === session
  if (isGuided && next && settings && settings.guide !== 'Skip') return 'unread'
  if (on) await registerTicketTool($, repo.common)
  const events = on ? await loadTickets($, repo) : []
  if (await chatFolder($) !== cwd) return 'unread'
  if (!on) return isGuided && settings?.release ? { text: setupWords.releasePrompt(settings.release), approvals: settings.approvals } : undefined
  const who = steererOf(orchestratorOf(events, []), first?.session ? { session: first.session, name: first.name, since: first.at } : undefined, settings?.steer)
  return promptNoteOf(who, settings?.approvals, settings?.release)
}

/** Branches this chat was already reminded of, and the reminders not yet handed over (one line each). */
const reminded = new Set<string>()
let reminders: string[] = []
let gitWriting = 0
let gitWrote: string | undefined

export function gitWriteStarted(): void {
  gitWriting++
}

export async function gitWriteEnded($: EngineInterface, helper?: string): Promise<void> {
  try {
    if (held === undefined) return
    const run = await runGit($, ['rev-parse', 'HEAD'], helper === undefined ? held.cwd : await $.session.cwd())
    if (run.exitCode === 0) {
      const sha = run.stdout.split('\n', 1)[0]?.trim()
      if (sha !== undefined && /^[0-9a-f]{40}$/.test(sha)) gitWrote = sha
    }
  } catch {} finally {
    gitWriting = Math.max(0, gitWriting - 1)
  }
}

/** After a git commit, merge or push that succeeded: queues one reminder if the branch checked out is linked to no ticket. Reads only; never throws. */
export async function noteGitWrite($: EngineInterface, helper?: string): Promise<void> {
  try {
    if (!(await ticketsSwitched($)) || held === undefined || !held.read.ok) return
    const at = helper === undefined ? held.cwd : (await helperPlace($, await $.session.cwd()))?.cwd
    if (at === undefined) return
    const run = await runGit($, ['symbolic-ref', '-q', '--short', 'HEAD'], at)
    const branch = run.exitCode === 0 ? run.stdout.trim() : undefined
    if (branch === undefined) return
    await readTicketLog($)
    compose(await $.clock.now(), true)
    const tickets = held.yard?.tickets
    if (tickets === undefined) return
    const linked = new Set(tickets.list.filter(one => one.state !== 'dropped' && one.branch !== undefined).map(one => one.branch as string))
    const stations = held.read.specs.flatMap(spec => (spec.uatBranch === undefined ? [] : [spec.uatBranch]))
    const found = untrackedBranch({ branch, trunk: held.read.trunk, stations, linked, reminded })
    if (found === undefined) return
    reminded.add(found)
    reminders = [...reminders, ticketUntracked(found)]
  } catch {}
}

// ---- The shared log (T35) ------------------------------------------------------
// One plain line for each thing that happened here, written by every chat's mod from what it
// already sees and read by every chat: <repo folder>/log/<session>.jsonl, outside the tracked
// tree, one file per session, capped. What decides it is in src/sharedlog.ts.

let sharedEntries: LogEntry[] = []
/** Helper starts, and start cards that recorded the chat they launched (T288). */
let sharedLaunches: LogEntry[] = []
const isLaunch = (one: LogEntry) => one.event === 'helper' || one.launchedSession !== undefined
let helperTickets: HelperTickets = new Map()
let sharedWriting: Promise<unknown> = Promise.resolve()
/** The chats seen at the last beat, to tell what changed. */
let chatsBefore: Map<string, TicketBy> | undefined
let branchLog: LogEntry[] = []
let hasStarted = false
/** The last turn or first look. The digest also checks just before it for late writes. */
let digestAt: number | undefined
/** Reported occurrences still in the merged Log, including rows counted in the digest's overflow. */
let digestDelivered = new Map<string, number>()

/** The log as last read, oldest first (the Log tab draws it newest first). */
export const sharedLog = (): readonly LogEntry[] => sharedEntries.filter(one => one.event !== 'test-run')

async function sharedFolder($: EngineInterface): Promise<string | undefined> {
  const dir = await beatFolder($)
  return dir === undefined ? undefined : `${dir}/log`
}

/** Reads every chat's log file; a change marks the pane to be drawn again. */
async function readSharedLog($: EngineInterface): Promise<void> {
  const common = storeCommon
  const dir = await sharedFolder($)
  if (dir === undefined) return
  const files = await storedFiles($, dir, '.jsonl')
  if (common !== storeCommon) return
  // Include writes that finished while the folder was being read.
  const own = sharedEntries
  const rows = [...files, own.map(one => JSON.stringify(one)).join('\n')]
  const read = parsedOnce(`shared:${dir}`, rows, desktopAliases, () => {
    const all = mergeSharedLogs(rows, Infinity, one => resolveStoredSessions(one, desktopAliases))
    return { shown: all.slice(-LOG_SHOWN), launches: all.filter(isLaunch) }
  })
  if (!sameLog(sharedEntries, read.shown)) { sharedEntries = read.shown; isDirty = true }
  if (!sameLog(sharedLaunches, read.launches)) { sharedLaunches = read.launches; if (ticketsOn) isDirty = true }
}

function isCompactDiagnostic(line: string): boolean {
  try { return JSON.parse(line)?.operation === compactOperation } catch { return false }
}

/** Adds entries not logged yet to this chat's own file (whole to a temporary file, then moved over). Never throws: a log that cannot be written costs nothing else. */
async function noteLog($: EngineInterface, logged: readonly LogEntry[], repo = repoOfHeld(), diagnostic?: string, gitEvents: readonly LogEntry[] = [], reset = logReset): Promise<void> {
  try {
    if (repo === undefined || (logged.length === 0 && gitEvents.length === 0 && diagnostic === undefined)) return
    const folder = await beatFolder($, repo)
    if (folder === undefined || session === undefined) return
    const file = `${folder}/log/${logName(session)}`
    const step = sharedWriting.then(async () => {
      let changed: LogEntry[] = []
      await appendLines($, file, repo, previous => {
        // T343: drop stale git events after the read and guard against reloads during the write.
        const entries = reset === logReset ? [...logged, ...gitEvents] : logged
        const log: string[] = [], diagnostics: string[] = []
        for (const line of previous) {
          if (isCompactDiagnostic(line) && parseLogEntry(line) === undefined) diagnostics.push(line)
          else log.push(line)
        }
        const update = entries.length === 0 ? { lines: log, changed: [] }
          : updateLogLines(log, entries, storeCommon === repo.common ? sharedEntries : [])
        changed = update.changed
        if (diagnostic === undefined && !changed.length) return
        if (diagnostic !== undefined) diagnostics.push(diagnostic)
        // Diagnostics share the file but have their own retention limit.
        return [...update.lines, ...cappedLines(diagnostics)]
      }, () => gitEvents.length === 0 || reset === logReset)
      if (changed.length && storeCommon === repo.common) {
        const saved = changed.map(one => JSON.stringify(one)).join('\n')
        sharedEntries = mergeSharedLogs([sharedEntries.map(one => JSON.stringify(one)).join('\n'), saved])
        if (changed.some(isLaunch)) sharedLaunches = mergeSharedLogs([
          sharedLaunches.map(one => JSON.stringify(one)).join('\n'), saved,
        ], Infinity).filter(isLaunch)
        isDirty = true
      }
    })
    sharedWriting = step.catch(() => undefined)
    await step
  } catch {}
}

function gitTips(read: GitRead): GitTips {
  return { trunk: read.trunk, trunkSha: read.localTrunkSha ?? read.trunkSha, specs:read.specs, branches: new Map(read.branches.map(one => [one.name, one])), refs: new Map(read.refs.map(one => [one.ref, one.sha])) }
}

/** Runs with the serialized git refresh so every comparison uses one pair of reads. */
async function gitLogEntries(io: Io, cache: Cache, before: GitRead, read: GitRead, now: number): Promise<LogEntry[]> {
  const previous = gitTips(before), tips = gitTips(read)
  const gone = goneBranches(previous, tips)
  const reachable = new Map(await ancestorsOf(io, read.root, cache, gone.map(one => one.sha), tips.trunkSha))
  for (const { sha } of gone) if (read.landed?.has(sha)) reachable.set(sha, true)
  const name = nameOfThisChat(session)
  const self = session === undefined ? undefined : {
    who: { session, ...(name === undefined ? {} : { name }) },
    branch: read.here.status.isDetached ? undefined : read.here.status.branch,
    writing: gitWriting > 0,
    wrote: gitWrote,
  }
  const onBranch = committers(tips, others.filter((one): one is Heartbeat & { session: string } => one.session !== undefined), self)
  return gitEntries(previous, tips, now, onBranch, reachable)
}

/** At each beat: this chat starting, a chat that came or went quiet, and events from the Yard and git. */
async function watchWorld($: EngineInterface, now: number, gitEvents: readonly LogEntry[], repo: Repo, reset = logReset): Promise<void> {
  try {
    if (session === undefined || held === undefined) return
    const self = await byThis($, repo)
    if (self === undefined || !await stillHere($, repo)) return
    const seen = new Map<string, TicketBy>(others.flatMap(one => one.session === undefined ? [] : [[one.session, { session: one.session, name: one.name }]]))
    seen.set(self.session, self)
    const ended = new Set(sharedEntries.flatMap(one =>
      one.session !== undefined && one.id.startsWith('end:') && now - one.at < 2 * DROP_MS ? [one.session] : []))
    const out = chatEntries(chatsBefore, seen, now, ended)
    out.push(...worldEntries(held.yard?.events ?? [], seen), ...branchLog)
    branchLog = []
    chatsBefore = seen
    if (!hasStarted && identitySession !== undefined) {
      hasStarted = true
      out.push(chatEntry('started', self, now))
    }
    digestAt ??= now
    await noteLog($, out, repo, undefined, gitEvents, reset)
  } catch {}
}

/** This chat's end, said once from session.end. */
export async function noteEnded($: EngineInterface): Promise<void> {
  identitySession = undefined
  stopIdentity()
  redrawTimer?.cancel?.()
  redrawTimer = undefined
  try {
    const cli = await $.session.id()
    if (identitySession !== undefined) return
    setHeartbeatSession(cli)
    const generation = heartbeatGeneration
    heartbeatEnded = true
    heartbeatPending = undefined
    cancelHeartbeatTimer()
    const now = await $.clock.now()
    const by = await byThis($)
    if (by !== undefined) await noteLog($, [chatEntry('ended', whoOf(by), now)])
    hasStarted = false // T560: a chat that goes on after a /clear says it started again.
    // #29: the heartbeat says so too, so other chats stop showing this one at work.
    await publish($, false, true, generation)
  } catch {}
}

/** The orchestrator's hidden line: what other chats did since its last turn, at most five entries; nothing when nothing changed, in any other chat, and where tickets are off. */
export async function logDigestNote($: EngineInterface): Promise<string | undefined> {
  try {
    if (!ticketsOn || held?.yard?.tickets?.orchestrator === undefined) return undefined
    if (held.yard.tickets.orchestrator.session !== session) return undefined
    const now = await $.clock.now()
    await readSharedLog($)
    const since = (digestAt ?? now) - thresholds.digestLookbackMs
    digestAt = now
    const unseen = sharedEntries.filter(one => digestDelivered.get(one.id) !== one.at)
    const note = digestOf(unseen, session, since)
    digestDelivered = new Map(sharedEntries
      .filter(one => digestDelivered.get(one.id) === one.at || isDigestEntry(one, session, since))
      .map(one => [one.id, one.at]))
    return note
  } catch {
    return undefined
  }
}

/** What this chat's turn has done so far that bears on the wait nudge (T30). */
let watch: TurnWatch = freshWatch()
type WatchedCall = { common: string; raised?: Promise<AskedEvent | undefined>; helper?: LogEntry; start?: LogEntry }
const watchingCalls = new Map<string, WatchedCall>()
/** The wrap-up asks and start cards this turn filed: a prompt typed mid-turn does not supersede them, the next turn's prompt does. */
const turnAsks = new Set<string>()

export const loggedTests = (now: number): number => eventCount(sharedEntries, session ?? '', 'test-run', now)

/** A new turn of this chat's own loop starts clean. */
export function turnWatchStart(): void {
  watch = freshWatch()
}

/** Whether the call is itself a question, a start card or a helper's launch: its record is written before the call goes on, however long the read takes. */
export const keepsRecord = (tool: string, input: Record<string, unknown>): boolean =>
  tool === 'AskUserQuestion' || tool === 'Agent' || tool === 'Task' || tool === 'mcp__ccd_session__start_session' || toolLeavesWait(tool, input)

/** File the call's wait at the source: only a call that is itself a question or a card (a real ask), never a guess. */
export async function watchCall($: EngineInterface, tool: string, input: Record<string, unknown>, id: string, loop: string | undefined): Promise<void> {
  const repo = keepsRecord(tool, input) ? await currentRepo($) : await briefly($, () => currentRepo($))
  if (repo === undefined || repo === 'unread') return
  const by = await byThis($, repo)
  if (by === undefined) return
  const at = await $.clock.now()
  const active: WatchedCall = { common: repo.common }
  watchingCalls.set(id, active)
  // A wrap_up's ask is not filed again when this turn already filed its own ask.
  const filed = toolWait(tool, input, by, at, loop === undefined && watch.asked)
  const wait = filed === undefined ? undefined : withCardText(filed, input)
  if (wait !== undefined) {
    active.raised = storeAsk($, wait, repo)
    const saved = await active.raised
    if (saved !== undefined && loop === undefined && (saved.auto === 'wrap-up' || saved.auto === 'start')) turnAsks.add(saved.id)
  }
  const ticket = held?.yard?.actors.find(one => one.kind === 'this-chat')?.ticket
  if (tool === 'Agent' || tool === 'Task') {
    const parentTicket = loop === undefined ? ticket : held?.yard?.actors.find(one => one.id === loop)?.ticket ?? ticket
    active.helper = helperStarted(`helper:${by.session}:${id}`, at, tool, input, whoOf(by))
    const open = openHelperTickets(held?.yard?.tickets?.list ?? [])
    active.helper.ticket = helperLaunchTicket(open, active.helper.briefTickets ?? [], parentTicket)
    await noteLog($, [active.helper], repo)
  }
  if (tool === 'mcp__ccd_session__start_session') {
    const caption = typeof input.title === 'string' ? input.title : typeof input.caption === 'string' ? input.caption : noDrift.start
    active.start = routineEntry('start-card', `start-card:${by.session}:${id}`, at, caption, whoOf(by), ticket)
    await noteLog($, [active.start], repo)
  }
}

/** The engine ties the spawn to its Agent tool call before a foreground helper finishes. */
export async function helperLaunchReceipt($: EngineInterface, id: string, helperId: string): Promise<void> {
  const active = watchingCalls.get(id)
  const repo = repoOfHeld()
  if (active?.helper === undefined || active.common !== repo?.common) return
  await noteLog($, [{ ...active.helper, helperId }], repo)
  void readCrew($)
}

export async function finishCall($: EngineInterface, tool: string, input: Record<string, unknown>, id: string, loop: string | undefined, failed: boolean, denied: boolean, result: unknown): Promise<void> {
  const active = watchingCalls.get(id)
  watchingCalls.delete(id)
  const label = crew.did ?? tool // Read now: this may finish behind, after the chat's next call.
  const repo = await currentRepo($)
  if (repo === undefined || (active !== undefined && active.common !== repo.common)) return
  if (active?.helper !== undefined && !failed && !denied) {
    const helperId = launchedHelperId(result)
    if (helperId !== undefined) await noteLog($, [{ ...active.helper, helperId }], repo)
  }
  // T288: the launch record names the started chat's desktop id and the one ticket its title names.
  const launchedSession = active?.start !== undefined && !failed && !denied ? launchedSessionId(result) : undefined
  if (active?.start !== undefined && launchedSession !== undefined) {
    const [launchedTicket, ...more] = ticketIdsInRelease(typeof input.title === 'string' ? input.title : '')
    await noteLog($, [{ ...active.start, launchedSession, ...(launchedTicket === undefined || more.length ? {} : { launchedTicket }) }], repo)
  }
  const wait = await active?.raised?.catch(() => undefined)
  if (wait !== undefined) {
    if (failed || denied || tool === 'AskUserQuestion' || !toolLeavesWait(tool, input)) await closeToolWait($, wait, failed || denied || (tool === 'AskUserQuestion' && cardDismissed(result)) ? noDrift.withdrawn : noDrift.toolFinished, repo)
    if (!failed && !denied && tool === 'mcp__ccd_session__start_session') {
      const card = (result as { task_id?: unknown; card_id?: unknown; taskId?: unknown } | undefined)
      const cardId = card?.task_id ?? card?.card_id ?? card?.taskId
      if (typeof cardId === 'string') await rememberStartCard($, wait, cardId, repo)
    }
  }
  if (tool === 'AskUserQuestion' && loop === undefined && !failed && !denied) {
    await readLog($, repo)
    const now = await $.clock.now()
    const by = await byThis($, repo)
    // T566: the person cleared this card's row while the chat looked gone, then answered the card: the answer is what the chat is told.
    if (wait !== undefined && by !== undefined && !cardDismissed(result) && clearedQuestions(logEvents, by.session).some(one => waitKey(one) === waitKey(wait))) {
      await appendLog($, [{ kind: 'delivered', id: wait.id, at: now, by, version: waitVersion(wait), cleared: true }], now, repo)
    }
    const closed = by === undefined ? undefined : productionCardClose(logEvents, by, now, result, input.questions)
    if (closed !== undefined) await writeCloses($, [closed], now, repo)
  }
  if (tool === 'mcp__ccd_session__dismiss_task' && !failed && !denied) {
    const card = input.task_id ?? input.card_id ?? input.taskId
    if (typeof card === 'string') await closeToolWait($, card, noDrift.withdrawn, repo)
  }
  if (loop === undefined && !denied && isTestCall({ tool, input })) {
    const by = await byThis($, repo)
    if (by === undefined) return
    const now = await $.clock.now()
    const ticket = held?.yard?.actors[0]?.ticket
    await noteLog($, [routineEntry('test-run', `test-run:${by.session}:${id}`, now, noDrift.ranTest(label), by, ticket), ...(failed ? [routineEntry('test-failed', `test-failed:${by.session}:${id}`, now, noDrift.failedTest(label), by, ticket)] : [])], repo)
  }
  if (loop === undefined && !failed && !denied && toolLeavesWait(tool, input)) watch.toolWait = true
}

async function rememberStartCard($: EngineInterface, wait: AskedEvent, card: string, repo: Repo): Promise<void> {
  const one = foldWaits(logEvents).get(wait.id)?.asked
  if (one !== undefined && waitKey(one) === waitKey(wait) && one.card !== card) await appendLog($, [{ ...one, card }], await $.clock.now(), repo)
}

/** A Crew promotion records the target in the pressing chat's own file. */
export async function promoteOrchestrator($: EngineInterface, target: TicketBy, common: string | undefined): Promise<boolean> {
  if (partyOn()) return false
  const repo = await currentRepo($)
  if (repo === undefined || repo.common !== common) return false
  const by = await byThis($, repo)
  if (by === undefined || !isDesktopId(target.session)) return false
  const now = await $.clock.now()
  const event = orchestratorEvent(by, target, now)
  if (!await appendTicketLog($, [event], repo)) return false
  await noteLog($, [ticketEntry(event)!], repo)
  compose(now)
  return true
}

/**
 * The end of this chat's own turn: if it left the person something to do (a tool call, or its final words) and no ask shows it, queues the one line for its next turn.
 * At most one per turn; reads only; never throws.
 */
export async function waitNudge($: EngineInterface, answer: string | undefined): Promise<void> {
  const turn = watch
  watch = freshWatch()
  turnAsks.clear()
  try {
    if (turn.asked || (!turn.toolWait && !textLeavesWait(answer)) || reminders.includes(ticketWaitNudge)) return
    if (!(await ticketsSwitched($)) || held === undefined) return
    if (session === undefined) return
    await readLog($)
    await readTicketLog($)
    compose(await $.clock.now(), true)
    const yard = held.yard
    if (yard === undefined) return
    const owned = (yard.tickets?.list ?? []).filter(one => one.owner?.session === session && one.state === 'open' && one.stage !== 'live').map(one => one.id)
    if (needsNudge(turn, answer, hasOpenAsk(yard.decisions, session, owned))) reminders = [...reminders, ticketWaitNudge]
  } catch {}
}

/** The lines waiting for this chat's next turn (the no-ticket reminder, the wait nudge), once. */
export function nudgeNotes(): string[] {
  const out = reminders
  reminders = []
  return out
}

/** Once a minute, so ages stay true (DESIGN §6 rule 6): the Yard is built again at the new time and the pane redrawn. */
export async function minute($: EngineInterface): Promise<void> {
  await quietly(async () => {
    await noteFolder($)
    const repo = await currentRepo($)
    if (repo === undefined) return
    const now = await $.clock.now()
    await readLog($, repo)
    await readTicketLog($, repo)
    await retryHeld($, repo)
    compose(now, true)
    updateBandDelivery($, now)
    isDirty = true
    await show($, now, true)
  })
}

// ---- Snap to Director (backlog 27) --------------------------------------------

/** What the pane drew last in this chat, for the next snap. */
let lastShown: Shown | undefined
/** This build's version, read once from its plugin.json. */
let versionRead: Promise<string | null> | undefined
function modVersion($: EngineInterface): Promise<string | null> {
  return versionRead ??= readText($, `${$.plugin.root.replace(/\\/g, '/')}/.claude-plugin/plugin.json`).then(versionOf)
}

/** T461: the feedback links, filled with what the engine tells; a fact it will not give is left out. */
export async function feedbackSaid($: EngineInterface): Promise<string> {
  const ask = async <T,>(read: () => Promise<T>): Promise<T | undefined> => { try { return await read() } catch { return undefined } }
  const [version, app, surfaces, info] = await Promise.all([
    ask(() => modVersion($)), ask(() => $.session.version()), ask(() => $.session.surfaces()), ask(() => $.session.info()),
  ])
  // A hosted session's platform is the server's, not the person's; the engine's 'unknown' tells nothing.
  const os = info?.isHosted || info?.platform === 'unknown' ? undefined : info?.platform
  return feedbackWords.said({ version: version ?? undefined, app: app?.version, surface: surfaces?.join(', '), os })
}

/** The render hook notes each picture it draws; a snap saves the last one exactly. */
export function noteShown(shown: Shown): void {
  lastShown = shown
}

/** The snap inbox, under the user's .claude folder: the same from every repository, inside none. */
async function snapInbox($: EngineInterface): Promise<string | undefined> {
  const dir = await claudeDir($)
  return dir === undefined ? undefined : inboxOf(dir)
}

export type Snapped = { isSaved: boolean; said: string; at: number; folder?: string }

/** Saves one snap: shown.svg (or shown.txt), yard.json and snap.json, in a folder of its own in the inbox. */
export async function snap($: EngineInterface, source: SnapSource, remark: string | null): Promise<Snapped> {
  if (partyOn()) return { isSaved: false, said: partyWords.caption, at: Date.now() }
  let at = Date.now()
  try {
    at = await $.clock.now()
    const inbox = await snapInbox($)
    if (inbox === undefined) return { isSaved: false, said: snapWords.noInbox, at }
    const repo = held === undefined ? null : held.read.ok ? held.read.root : held.cwd.replace(/\\/g, '/')
    const folder = `${inbox}/${snapFolderName(at, shortId())}`
    const files = snapFiles({ at, source, remark, version: await modVersion($), repo, session: session ?? null, shown: lastShown, yard: liveYard() })
    for (const file of files) await $.fs.write(`${folder}/${file.name}`, file.text)
    return { isSaved: true, said: snapWords.saved(folder, lastShown !== undefined), at, folder }
  } catch {
    return { isSaved: false, said: snapWords.notSnapped, at }
  }
}

/**
 * The line handed to the Director beside the person's message when snaps have come in, or none.
 * Only in a chat in this mod's own repository whose title names the Director; the snaps it lists
 * are marked seen in the inbox's seen.json, so each is reported once.
 */
export async function snapInboxNote($: EngineInterface): Promise<string | undefined> {
  try {
    // Never holds the person's message for a git read: before the first read, the next message tells.
    if (held === undefined || !held.read.ok) return undefined
    if (!isModRepo(await readText($, `${held.read.root}/.claude-plugin/plugin.json`))) return undefined
    if (chatName === undefined) await seekTitle($)
    if (!isDirectorChat(chatName)) return undefined
    const inbox = await snapInbox($)
    if (inbox === undefined) return undefined
    let entries: { name: string; kind: string }[]
    try {
      entries = await $.fs.list(inbox)
    } catch {
      return undefined
    }
    const folders = entries.filter(entry => entry.kind === 'dir').map(entry => entry.name)
    const seen = parseSeen(await readText($, `${inbox}/${SEEN_FILE}`))
    const fresh = folders.filter(name => !seen.includes(name))
    if (fresh.length === 0) return undefined
    const snaps: Snap[] = []
    for (const name of fresh) {
      const meta = parseSnapMeta(await readText($, `${inbox}/${name}/snap.json`))
      if (meta !== undefined) snaps.push({ folder: name, meta: { ...meta, session: sessionIdOf(meta.session, desktopAliases) ?? null } })
    }
    const unseen = unseenSnaps(snaps, seen)
    if (unseen.length === 0) return undefined
    await $.fs.write(`${inbox}/${SEEN_FILE}`, seenText(seen, unseen.map(one => one.folder), folders))
    return snapInboxLine(batchesOf(unseen), inbox)
  } catch {
    return undefined
  }
}
