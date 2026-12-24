import type { BoxProps, ButtonProps, Register, RenderElement } from 'claude-code'
import { readNoticeLines } from '../src/model.ts'
import { ageAgo, feedbackWords, answering, askLink, bandCard, bandColumns, clashCopy, decisionCard, helpWords, hoverAlt, mod, paneRowPx, partyWords, reviewRowLabel, SNAP_SAID_MS, snapWords, ticket as ticketWords, ticketBand, ticketTab, yardSide } from '../src/words.ts'
import { sideYardOneBranchRows, type YardPill } from '../src/layout/yardmap.ts'
import { remarkOf } from '../src/snaps.ts'
import { isGitWrite, movesHead } from '../src/untracked.ts'
import { clashLine } from '../src/clipboard.ts'
import { colors, neonInk, neonLaneColor } from '../src/draw/looks.ts'
import { drawTicketSheet, overlayCardArt, ticketCardPills } from '../src/draw/index.ts'
import { yardCaptionX } from '../src/draw/yardmap.ts'
import { hasHoverShapes } from '../src/draw/hover.ts'
import { bandColumn, buttonRowSpacer, captionFor, nextPoseAt, bandMeasures, type CardPicture } from '../src/draw/band.ts'
import { gaugeReading } from '../src/draw/band-gauge.ts'
import { bandCueFor, bandFrameRows, bandGaugeRows, bandMode, bandPictures, bandRecallRow, bandRowCapacity, bandRowFit, bandStatusRow, bandText, bandWaitingFit, buttonPx, compactBandCaption, fitBandGauge, fittedBand, fitWords, gatherBand, keepBandSources, poseForBand, textPx, type BandPoses } from '../src/bandfit.ts'
import { bandVisibility } from './band-visibility.ts'
import { backgroundHeard, callEnded, callStarted, classify, loopEnded, turnEnded, turnStarted } from '../src/events.ts'
import { ASK_SCHEMA, clearOffer, CLOSE_SCHEMA, readWaitKey } from '../src/decisions.ts'
import { blankOf, carSpotBox, CELL, clashSpots, menuOf, NBSP, nextWaiting, outcomeRows, pillButtonBox, rowsOf, spacesFor, spotsOf, ticketListSpots, type TicketSpot, ticketOf, ticketPlace, ticketRows, UNSEEN, viewOf } from '../src/answering.ts'
import { bandNote, beat, briefly, changesRepo, checkStore, clearContextReading, closeAsk, compactState, compactTurn, contextForBand, crewDid, dropScratch, ensureIdentity, feedbackSaid, fileAsk, finishCall, gitWriteEnded, gitWriteStarted, holdPress, isNamed, keepsRecord, landingsForYard, liveYard, loggedTests, minute, partyOn, partyStart, partyStop, partyTick, noteFolder, noteSeen, noteShown, pendingPress, personWaits, pressCompact, readCrew, readUsage, refresh, repoForYard, snap, snapInboxNote, ticketBriefingNote, ticketCall, ticketCommand, ticketPromptNote, noteGitWrite, nudgeNotes, turnWatchStart, waitNudge, watchCall, switchOnFirst, ticketsSwitched, titled, undoPress } from './live.ts'
import { BAND_ROWS, commandOf, HOLD_MS, isClosedAsk, type BandRow } from '../src/tickets.ts'
import { isQuietPress } from '../src/quiet.ts'
import { crewPaneFor, enterPane, foldedTicketsFor, hearCalls, hearMotion, logPaneFor, mayShareProjectSeats, motionClock, nextMotionWake, paneFor, paneTime, replayForTickets, slotWidth, ticketsPaneFor, watchMotion } from './picture.ts'
import { endPaneWakes, startPaneWakes, wake, wakePainter } from './pane-wake.ts'
import { clearReplay, createReplayState, renderReplay, replayCommand } from './replay.ts'
import { autoFoldTickets, carFacts, onlySmallFits, ticketCarState, ticketLaneCount, ticketLaneIndex, ticketWaitFor, TICKET_GRID_MIN } from '../src/layout/tickets.ts'
import { emptyCaption, readCaption, captionLine, type CaptionLine, type CaptionState } from '../src/caption.ts'
import type { Yard } from '../types/yard.ts'
import type { Ticket } from '../types/tickets.ts'
import { ticketButtons, ticketSelection, unseen } from './ticket-buttons.ts'
import { nativeTicketFacts, textColumns, ticketFactsLine, ticketFactsRoom, ticketFactsRuns } from './ticket-facts-line.ts'
import { endTicketDetailRow, hoverOutside, nativeCardBox, outsideTicketOverlay, packTicketSheet, paintPaneArt, paintTicketCard, placeCrewList, placeSheetOverlay, placeTallTicketCard, placeTicketList, placeTicketOverlay, softRows, tallControls, ticketControls, ticketDetailLines, ticketDetailsFor, ticketDetailsOf, ticketOverlayRows, wrapTicketDetailLine, type ListPage, type TicketCardPlan, type TicketPicture } from './ticket-details.ts'
import { branchSignalTitle } from '../src/yard-branches.ts'
import { crewStopText } from '../src/layout/crew.ts'
import { crewBlock, wrapCrewLine } from '../src/layout/crew-list.ts'
import { crewFigure } from '../src/draw/crew.ts'
import type { EngineInterface } from 'claude-code'
import { pictureNow, recurringTimer } from './clock.ts'
import { bandIdleWarning, beginIdleTurn, clearIdleTurn } from './live.ts'
import { crewContextsFor, firstSetup, guideTabs, holdClear, isClearedAway, yardForPane, firstStartCommandReply, helperLaunchReceipt, logDigestNote, noteEnded, openAskLink, openBandChat, pressCounts, promoteOrchestrator, readBandSize, recordSetup, saveBandSize, sentPress, sharedLog } from './live.ts'
import { foldState } from '../src/fold.ts'
import { fitRows } from '../src/fit.ts'
import { paneReading, type PaneReading, type PaneReadingState } from '../src/pane-reading.ts'
import type { FactsControl, PackedFacts } from '../src/facts-row.ts'
import { askToolV2, captionLimits, captionWords, crewWords, ellipsis, logWords, minuteMs, moveTimes, noDrift, logScrollGutterPx, overlayPaddingPx, ticketCard, ticketFacts, ticketLane, ticketRoomRows, pictureFrame, rulesText, setupBandMinColumns, setupChoiceGapColumns, setupInputFieldRows, setupNativeRowPx, setupWords, storeCheckMs, ticketFold } from '../src/words.ts'
import { BEAT_MS } from '../src/heartbeat.ts'
import { approvalChoices, type SetupChoice } from '../src/setup.ts'
import { crewLimits, guidedWords, pressNames, ticketName } from '../src/words.ts'
import { guidedRowFit } from '../src/bandfit.ts'
import { cutSetupLaneFit, fitSetupLaneLines, type SetupLaneFit } from '../src/setup-label.ts'

/** What a held press says: a production press tells the asking chat to ask in its own chat. */
function holdingSaid(hold: NonNullable<ReturnType<typeof pendingPress>>): string {
  const seconds = Math.max(0, Math.ceil((HOLD_MS - (Date.now() - hold.at)) / 1000))
  if (hold.choice === undefined) return ticketBand.clearing(seconds)
  return hold.isProduction ? ticketBand.holdingProduction(hold.toName, seconds) : ticketBand.holding(hold.choice, hold.toName, seconds)
}



/** The decision whose ticket is open, and what the last answer said. */
let ticket: string | undefined
let said: string | undefined
/** Whether the open ticket shows its Details: closed each time a ticket opens. */
let details = false
/** The Tickets tab's pressed car: a ticket id (Slice 2, item 6). */
const pressedCar = ticketSelection()
/** The Tickets tab, beside the Yard tab where tickets are on (D7). */
export const TICKETS_PANE = 'oh-my-clawd-tickets'
export const CREW_PANE = 'oh-my-clawd-crew'

/** Reopening an existing id only retitles it. Log opens inside its originating tab. */
async function openTickets($: EngineInterface): Promise<void> {
  try {
    await $.ui.open({ id: 'oh-my-clawd', title: guideTabs()?.guided ? mod.name : ticketTab.yardName })
    await $.ui.open({ id: TICKETS_PANE, title: ticketTab.name })
    await $.ui.open({ id: CREW_PANE, title: crewWords.tab })
    // The desktop can restore the former fourth tab across an update.
    if ((await $.ui.panes()).some(pane => pane.id==='oh-my-clawd-log' && pane.isPlaced))
      await $.ui.close({id:'oh-my-clawd-log'})
  } catch {}
}

type TabUpdates = {
  last?: string; pending: Promise<void>
  /** T560: after a /clear the tabs stay as the person left them: the next look only notes what stands, or every look until the chat has its id back. */
  keep?: 'once' | 'named'
}

function updateTabs($: EngineInterface, state: TabUpdates, force = false): Promise<void> {
  const update = state.pending.then(async () => {
    const tabs = guideTabs()
    if (!tabs) return
    const key = JSON.stringify(tabs)
    if (!force && state.keep !== undefined) {
      if (state.keep === 'once' || isNamed()) state.keep = undefined
      state.last = key
      return
    }
    if (!force && key === state.last) return
    if (!tabs.managed && tabs.crew && tabs.tickets) {
      await openTickets($)
    } else if (!tabs.managed && !tabs.crew && !tabs.tickets) {
      await $.ui.open({ id: 'oh-my-clawd', title: mod.name })
    } else {
      const panes = await $.ui.panes()
      const wanted = [
        { id: 'oh-my-clawd', title: mod.name, open: tabs.yard },
        { id: CREW_PANE, title: crewWords.tab, open: tabs.crew },
        { id: TICKETS_PANE, title: ticketTab.name, open: tabs.tickets },
      ]
      for (const { id, title, open } of wanted) {
        const placed = panes.some(one => one.id === id && (one.isPlaced || one.isShown))
        if (open && !placed) await $.ui.open({ id, title })
        if (!open && placed && tabs.managed) await $.ui.close({ id })
      }
    }
    state.last = key
  })
  state.pending = update.catch(() => undefined)
  return state.pending
}

/** The chat this module runs in: its clocks, its tabs, and what session.start said about it. */
type Run = {
  moves: boolean; opensOnStart: boolean; snaps: boolean; isInteractive: boolean
  heartbeat: Clock; storePoll: Clock; minuteClock: Clock; partyClock: Clock
  tabs: TabUpdates
  stop?: () => void
  /** T560: set by a /clear or an in-process resume, until the mod starts again; it settles once the old session's end is written. */
  goesOn?: Promise<void>
  /** The app can write the new conversation's id late: the chat's next turns look for its name again. */
  seeksName?: true
}
type Clock = ReturnType<typeof recurringTimer>

/** Starts the mod in this chat. `goesOn`: the same chat after a /clear, whose pane stays as the person left it. */
async function startUp($: EngineInterface, run: Run, goesOn = false): Promise<void> {
  run.stop?.()
  let active = true
  run.stop = () => {
    active = false
    clearIdleTurn($)
    run.heartbeat.stop()
    run.storePoll.stop()
    run.minuteClock.stop()
    partyStop(); run.partyClock.stop()
    endPaneWakes()
    watchMotion(undefined)
  }
  const opens = run.opensOnStart && run.isInteractive
  void refresh($, true, run.isInteractive).then(async () => {
    if (!active || !run.isInteractive) return
    await firstSetup($)
    if (active && opens) await updateTabs($, run.tabs)
  }).catch(() => undefined)
  startPaneWakes()
  if (!goesOn) clearPane?.()
  watchMotion(async () => {
    const now = await pictureNow($)
    if (!active) return
    const wakeNext = nextMotionWake(now)
    if (wakeNext!==undefined) wake($,wakeNext)
    try { $.ui.invalidate('ui.render') } catch {}
  },run.moves)
  try {
    await $.command.register({ name: 'clawd', description: mod.commandDescription })
  } catch {}
  // The ask and close tools, in every session: a chat files a decision for the person as a signal.
  try {
    await $.tool.register({
      name: 'ask',
      description: askToolV2,
      inputSchema: ASK_SCHEMA,
      isDeferred: false,
    })
    await $.tool.register({
      name: 'close',
      description: 'Close or withdraw a decision filed with the Oh My Clawd ask tool that no longer needs the person: withdrawn, answered in chat, merged, superseded. Give its id and a short reason.',
      inputSchema: CLOSE_SCHEMA,
      isDeferred: false,
    })
  } catch {}
  // Backlog 27: any chat saves a snap of its pane with the person's words; deferred, so it costs a chat nothing until used.
  if (run.snaps) {
    try {
      await $.tool.register({
        name: 'snap',
        description: snapWords.toolDescription,
        inputSchema: { type: 'object', properties: { remark: { type: 'string', description: snapWords.remarkDescription } } },
        isDeferred: true,
      })
    } catch {}
  }
  if (!active) return
  run.heartbeat.start(tick => $.clock.every(BEAT_MS, tick), () => beat($))
  run.storePoll.start(tick => $.clock.every(storeCheckMs, tick), async () => {
    await checkStore($, true)
    if (active && opens) await updateTabs($, run.tabs)
    // T460: read the Yard after the clock, so a fresher one heard meanwhile is not replaced by an older one.
    const now = await pictureNow($)
    const yard = liveYard()
    if (active && yard) hearMotion(yard, now)
  })
  run.minuteClock.start(tick => $.clock.every(minuteMs, tick), () => minute($))
  void readUsage($, undefined)
  void beat($)
}

/**
 * T560: after a /clear or an in-process resume the process goes on under a new session id and no session.start fires.
 * The first event of the new conversation starts the mod again; a chat that really ended has no `goesOn`.
 */
async function goOn($: EngineInterface, run: Run): Promise<void> {
  const ending = run.goesOn
  if (ending === undefined) return
  await ending
  if (run.goesOn !== ending) return
  run.goesOn = undefined
  await startUp($, run, true).catch(() => undefined)
  run.seeksName = true
}

function seekName($: EngineInterface, run: Run): void {
  if (!run.seeksName) return
  if (isNamed()) run.seeksName = undefined
  else void ensureIdentity($).catch(() => undefined)
}

async function endChat($: EngineInterface, goesOn: boolean): Promise<void> {
  try {
    await noteEnded($)
    if (!goesOn) await dropScratch($)
  } catch {}
}

/** Backlog 27: after a camera press, what stands in the camera's place, and until when. */
let snapSaid: { text: string; until: number } | undefined
/** The camera press's key: the part name for the camera drawing, at the top right of the picture. */
export const CAMERA_PART = 'camera'

import { hiddenMisses, show } from '../src/party.ts'
import { rowText } from '../src/short-line.ts'
function endParty($: EngineInterface, clock: ReturnType<typeof recurringTimer>): void {
  partyStop(); clock.stop()
  try { $.ui.invalidate('ui.render') } catch {}
}

/** A cold open may wait for git. With a picture on screen, keep that tick synchronous. */
async function readForPane($:EngineInterface, previous:RenderElement|undefined, read:typeof liveYard) {
  if (read === liveYard) return yardForPane($)
  const yard=read()
  if (yard) return yard
  if (previous) { void refresh($); return undefined }
  await refresh($)
  return read()
}

type PanePictures = Map<string, { width: number; tree: RenderElement }>

async function snapshotFor($: EngineInterface, id: string, lastPictures: PanePictures,
  pictureHomes: Map<string, string | undefined>, read: typeof liveYard) {
  const snapshot = await readForPane($, lastPictures.get(id)?.tree, read)
  const home = snapshot && repoForYard(snapshot)
  if (read === liveYard && (!snapshot || pictureHomes.get(id) !== home)) lastPictures.delete(id)
  pictureHomes.set(id, home)
  return snapshot
}

function pictureYardAt($: EngineInterface, yard: Yard, now: number, read: typeof liveYard) {
  if (read !== liveYard || yard.roster?.nextCodexAt === undefined) return yard
  const current = liveYard(now) ?? yard
  const next = current.roster?.nextCodexAt
  if (next !== undefined && next > now) wake($, next)
  return current
}

/**
 * T540: a prompt Oh My Clawd sent shows as one short line in the chat row. Only the row's drawing changes; the stored
 * message and what the model reads do not. Anything unrecognised, and every row that is not ours, is drawn as it came.
 */
export function registerShortRow(on: Parameters<Register>[0]) {
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    let text: string | undefined
    try { text = rowText(e.props, e.surface) } catch {}
    return next(text === undefined ? e : { ...e, props: { ...e.props, text } })
  })
}

// An externally driven band supplies its own clock and calls redraw explicitly.
export function registerBand(on: Parameters<Register>[0], pixelsPerColumn: number, moves: boolean,
  manual?: { readYard: typeof liveYard; now: () => number }, passes = (hasSurvey: boolean) => hasSurvey,
  compactInFlight = () => false) {
  let preferredCompact: boolean | undefined
  let savedSize: Promise<void> | undefined
  let savingSize = Promise.resolve()
  let poses: BandPoses | undefined
  let frame: ReturnType<typeof bandPictures> | undefined
  let gaugeWindow: number | undefined
  let frameMode: string | undefined
  let origin: number | undefined
  let returning: { tool: NonNullable<Poses['shown']['tool']>; at: number } | undefined
  let lastBand: { tree: RenderElement; slot: string; setupKey?: string } | undefined
  let reading: ReturnType<typeof gatherBand> | undefined
  let lastDrawAt: number | undefined
  let lastCommon: string | undefined
  let fallback: typeof lastBand
  let setupSaving = false
  let setupFailed: string | undefined
  // B8: the lamp is drawn in the glass's own light colours, not the app's theme colours.
  const lampColor = { text: colors.text, warning: colors.amber, error: colors.red } as const

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    noteSeen()
    const { bodyColumns: columns, maxRows, isCollapsed } = e.props
    const slot = `${e.surface}:${columns}:${maxRows}:${isCollapsed}`
    fallback = lastBand?.slot === slot ? lastBand : undefined
    if (passes(e.props.hasSurvey)) {
      lastDrawAt = undefined
      return next(e)
    }
    let yard = manual ? manual.readYard() : liveYard()
    if (!manual && !yard) yard = await yardForPane($)
    const firstRun = manual || !yard ? undefined : await firstSetup($)
    const pendingSetup = isCollapsed ? undefined : firstRun
    if (!manual) yard = liveYard()
    const landings = yard && landingsForYard(yard)
    const readNotice = bandNote(Date.now()) === noDrift.wrongRepo ? noDrift.wrongRepo
      : (!manual && guideTabs()?.managed || yard?.decisions.some(one => one.setup && one.answer === undefined)) ? undefined : yard?.readNotice
    if (readNotice !== undefined) {
      const { Text } = $.ui.resolve(e)
      return <Text>{readNotice}</Text>
    }
    if (!yard) {
      lastDrawAt = undefined
      return next(e)
    }
    const ui = $.ui.resolve(e)
    const { Box, Text, Button, Input, Link } = ui
    const common = repoForYard(yard)
    if (common !== lastCommon) {
      lastCommon = common
      poses = frame = lastBand = fallback = undefined
      returning = frameMode = origin = undefined
      reading = lastDrawAt = undefined
    }
    // The usual single-line guided row omits the explanation. Keep the limits
    // visible beside the choices, with the same hold and undo as other asks.
    const guideApproval = isCollapsed || pendingPress() ? undefined : yard.decisions.find(one =>
      one.setup && !one.answer && one.settledAt === undefined && readWaitKey(one.id).id === 'setup-approvals')
    const setupPointer = (pendingSetup || guideApproval) && columns < setupBandMinColumns ? setupWords.inCrew() : undefined
    const setup = setupPointer ? undefined : pendingSetup
    const setupKey = pendingSetup ? `${pendingSetup.common}:${pendingSetup.step}` : guideApproval ? guideApproval.id : undefined
    if (fallback?.setupKey !== setupKey) fallback = undefined
    const save = (choice: SetupChoice) => {
      if (!setup || setupSaving) return
      setupSaving = true
      void recordSetup($, choice, setup, setup.common).catch(() => false).then(saved => {
        setupFailed = saved ? undefined : setupKey
        setupSaving = false
        $.ui.invalidate('ui.render')
      }).catch(() => undefined)
    }
    const defaultChoice = { kind: 'default' } as const
    const approvals = !setupPointer && (setup?.step === 'approvals' || guideApproval)
    const heading = approvals ? setupWords.approvals : setup && setupWords[setup.step]
    const inputLabel = setup?.step === 'lanes' ? crewWords.setupLanes : setup?.step === 'release' ? setupWords.command : undefined
    const gap = pixelsPerColumn
    const slotWidthPx = columns * gap
    const slotPx = maxRows * paneRowPx
    const laneNames = setup?.step === 'lanes' && setup.suggestions.length > 0 ? setup.suggestions : undefined
    const defaultLabel = setup?.step === 'steer' ? setupWords.yes : setup?.step === 'release' ? setupWords.nothingYet
      : laneNames ? setupWords.suggested(laneNames) : setupWords.oneLane
    const alternative = setup?.step === 'steer' ? setupWords.no : laneNames ? setupWords.oneLane : undefined
    const failed = setupKey !== undefined && setupFailed === setupKey
    const Svg = 'Svg' in ui ? ui.Svg : undefined
    const graphical = e.surface !== 'terminal' && !!Svg
    const nativeRowPx = graphical ? setupNativeRowPx : paneRowPx
    const choiceRowPx = (lines: number) => nativeRowPx + (lines - 1) * paneRowPx
    const boxRows = (px: number) => (Number.isFinite(px) ? px : nativeRowPx) / paneRowPx
    const textRows = (line: string, room = columns) => wrapTicketDetailLine(line, room, gap).length
    const headingRows = (heading ? textRows(heading) : 0)
      + (approvals ? textRows(setupWords.approvalDetail) + textRows(setupWords.approvalLimits) : 0)
    // On desktop the Lanes field and its submit button share one native row below the label.
    const inputPx = inputLabel ? textRows(inputLabel) * paneRowPx
      + (setup?.step === 'lanes' && graphical ? nativeRowPx : setupInputFieldRows * paneRowPx) : 0
    const choiceGap = setupChoiceGapColumns * gap
    // The native button label is single-line. Its Text child can show explicit line breaks.
    const wrapsLabel = laneNames && (defaultLabel.includes('\n') || buttonPx(defaultLabel) > slotWidthPx)
    const fitted = wrapsLabel ? fitSetupLaneLines(laneNames, slotWidthPx) : undefined
    const relaxEdges = !!wrapsLabel && !fitted
    const unwrappedLabel = defaultLabel.replaceAll('\n', '')
    const keepsFullLabel = !wrapsLabel || fitted?.lines.join('') === unwrappedLabel
    const fitLabel = (room: number) => {
      const fit = laneNames && fitSetupLaneLines(laneNames, room, relaxEdges)
      if (fit && (!keepsFullLabel || fit.lines.join('') === unwrappedLabel)) return fit
    }
    let labelFit = wrapsLabel ? fitted ?? fitLabel(slotWidthPx) ?? cutSetupLaneFit(laneNames, slotWidthPx) : undefined
    if (labelFit && labelFit.lines.length > 1 && alternative) {
      const skipAndError = buttonPx(setupWords.skip) + choiceGap + textPx(crewWords.setupFailed)
      const alternativeWithGap = buttonPx(alternative) + choiceGap
      // Leave room beside Skip for the error when the suggestion already takes two lines.
      if (skipAndError <= slotWidthPx && skipAndError + alternativeWithGap > slotWidthPx) {
        const alongside = fitLabel(slotWidthPx - alternativeWithGap)
        if (alongside?.lines.length === labelFit.lines.length) labelFit = alongside
      }
    }
    const defaultButton = (step: string, fit: SetupLaneFit | undefined) => fit
      ? <Button key={`setup:${step}:default`} variant="primary" label={defaultLabel} onPress={() => save(defaultChoice)}>
        <Text>{(fit.betweenNames ?? fit.lines).join('\n')}</Text>
      </Button>
      : <Button key={`setup:${step}:default`} variant="primary" label={defaultLabel} onPress={() => save(defaultChoice)} />
    const labelLines = labelFit?.lines ?? []
    // Keep the T298 row allocation when a break between names makes the pill narrower.
    const defaultWidth = labelFit
      ? Math.max(...labelLines.map(buttonPx), ...(labelFit.betweenNames ?? []).map(buttonPx))
      : buttonPx(defaultLabel)
    const choices = approvals ? approvalChoices.map(({ key, label, choice }) => ({
      width: buttonPx(label), lines: 1,
      node: <Button key={guideApproval ? `band:${guideApproval.id}:${label}` : `setup:approvals:${key}`}
        label={label} variant={choice.kind === 'default' ? 'primary' : 'secondary'}
        onPress={() => guideApproval ? holdPress($, guideApproval.id, label, guideApproval.askedByName ?? bandCard.recipient, common).catch(() => {}) : save(choice)} />,
    })) : setup ? [
      { width: defaultWidth, lines: Math.max(1, labelLines.length), node: defaultButton(setup.step, labelFit) },
      ...(alternative ? [{ width: buttonPx(alternative), lines: 1,
        node: <Button key={setup.step === 'steer' ? 'setup:steer:no' : 'setup:lanes:one'} label={alternative}
          onPress={() => save({ kind: 'answer', value: setup.step === 'steer' ? false : [] })} /> }] : []),
      { width: buttonPx(setupWords.skip), lines: 1,
        node: <Button key={`setup:${setup.step}:skip`} label={setupWords.skip} onPress={() => save({ kind: 'skip' })} /> },
    ] : []
    const choiceRows: { width: number; px: number; nodes: RenderElement[] }[] = []
    for (const choice of choices) {
      const row = choiceRows.at(-1)
      const px = choiceRowPx(choice.lines)
      if (row && row.width + choiceGap + choice.width <= slotWidthPx) {
        row.width += choiceGap + choice.width
        row.px = Math.max(row.px, px)
        row.nodes.push(choice.node)
      } else choiceRows.push({ width: choice.width, px, nodes: [choice.node] })
    }
    const lastChoiceRow = choiceRows.at(-1)
    const canFitErrorInRow = labelLines.length > 1 && lastChoiceRow !== undefined
      && lastChoiceRow.width + choiceGap + textPx(crewWords.setupFailed) <= slotWidthPx
    const controlsPx = headingRows * paneRowPx + inputPx + choiceRows.reduce((sum, row) => sum + row.px, 0)
    const errorPx = canFitErrorInRow ? 0 : textRows(crewWords.setupFailed) * paneRowPx
    let packed: { headingColumns: number; errorColumns: number; alternativeColumns: number; fit: SetupLaneFit; choicePx: number; px: number } | undefined
    let sideBySide: { columns: number; headingPx: number; inputPx: number; topPx: number; errorTopPx: number; errorColumns: number; fit: SetupLaneFit } | undefined
    if (graphical && laneNames && heading && alternative && controlsPx + errorPx > slotPx) {
      const alternativeColumns = Math.ceil(Math.max(buttonPx(alternative), buttonPx(setupWords.skip)) / gap)
      const room = slotWidthPx - alternativeColumns * gap - choiceGap
      const fit = fitLabel(room)
      // The suggestion occupies the last row, with the other pills stacked beside it.
      const choicePx = Math.max((choices.length - 1) * nativeRowPx, fit ? choiceRowPx(fit.lines.length) : 0)
      const headerColumns = columns - setupChoiceGapColumns
      const headingWidth = textPx(heading)
      const headingColumns = Math.round(headerColumns * headingWidth / (headingWidth + textPx(crewWords.setupFailed)))
      const errorColumns = headerColumns - headingColumns
      const failedHeaderRows = Math.max(textRows(heading, headingColumns), textRows(crewWords.setupFailed, errorColumns))
      if (fit && failedHeaderRows * paneRowPx + inputPx + choicePx <= slotPx) {
        const px = (failed ? failedHeaderRows : headingRows) * paneRowPx + inputPx + choicePx
        packed = { headingColumns, errorColumns, alternativeColumns, fit, choicePx, px }
      } else if (inputLabel) {
        // The input and error can use the space to the left of the final pill row.
        const pillColumns = Math.ceil((buttonPx(alternative) + choiceGap + buttonPx(setupWords.skip)) / gap)
        const fullErrorColumns = Math.ceil(textPx(crewWords.setupFailed) / gap)
        const leftColumns = headerColumns - pillColumns
        for (let controlColumns = fullErrorColumns <= leftColumns ? leftColumns : 0; controlColumns > 0; controlColumns--) {
          const sideHeadingPx = textRows(heading, controlColumns) * paneRowPx
          const sideInputPx = textRows(inputLabel, controlColumns) * paneRowPx + nativeRowPx
          const inputBottomPx = sideHeadingPx + sideInputPx
          if (inputBottomPx + paneRowPx > slotPx) break
          const suggestionRoom = (headerColumns - controlColumns) * gap
          const suggestionFit = fitLabel(suggestionRoom)
          if (!suggestionFit) continue
          const suggestionPx = choiceRowPx(suggestionFit.lines.length)
          const topPx = Math.max(suggestionPx, inputBottomPx + paneRowPx - nativeRowPx)
          if (topPx + nativeRowPx <= slotPx) {
            sideBySide = { columns: controlColumns, headingPx: sideHeadingPx, inputPx: sideInputPx,
              topPx, errorTopPx: Math.max(topPx, inputBottomPx), errorColumns: fullErrorColumns, fit: suggestionFit }
            break
          }
        }
      }
    }
    const errorInRow = !packed && !sideBySide && failed && canFitErrorInRow
    const error = failed ? <Text color="text">{crewWords.setupFailed}</Text> : null
    const laneInput = (px: number) => <Box height={boxRows(px)} flexShrink={0}>
      <Input key="setup:lanes" label={crewWords.setupLanes} submitLabel={crewWords.save} onSubmit={value => save({ kind: 'answer', value: value.split(',').map(one => one.trim()) })} />
    </Box>
    if (errorInRow && error) lastChoiceRow.nodes.push(error)
    const questions = setupPointer ? <Text>{setupPointer}</Text> : sideBySide ? (
      <Box key="first-setup" position="relative" flexDirection="column">
        <Box flexDirection="row" columnGap={setupChoiceGapColumns} minHeight={boxRows(sideBySide.topPx)}>
          <Box width={sideBySide.columns} flexShrink={0}><Text color="text" bold>{heading}</Text></Box>
          {defaultButton('lanes', sideBySide.fit)}
        </Box>
        <Box flexDirection="row" justifyContent="flex-end" columnGap={setupChoiceGapColumns}
          minHeight={boxRows(nativeRowPx)}>{choices.slice(1).map(choice => choice.node)}</Box>
        <Box position="absolute" top={boxRows(sideBySide.headingPx)} left={0} width={sideBySide.columns}>
          {laneInput(sideBySide.inputPx)}
        </Box>
        {error && <Box position="absolute" top={boxRows(sideBySide.errorTopPx)} left={0} width={sideBySide.errorColumns}>{error}</Box>}
      </Box>
    ) : (setup || guideApproval) && (
      <Box key="first-setup" flexDirection="column">
        {packed && error ? <Box flexDirection="row" columnGap={setupChoiceGapColumns}>
          <Box width={packed.headingColumns} flexShrink={0}><Text color="text" bold>{heading}</Text></Box>
          <Box width={packed.errorColumns} flexShrink={0}>{error}</Box>
        </Box> : <Text color="text" bold>{heading}</Text>}
        {approvals && <Text>{setupWords.approvalDetail}</Text>}
        {approvals && <Text>{setupWords.approvalLimits}</Text>}
        {packed && setup ? <Box flexDirection="row" alignItems="center" columnGap={setupChoiceGapColumns} minHeight={boxRows(packed.choicePx)}>
          {defaultButton(setup.step, packed.fit)}
          <Box flexDirection="column" width={packed.alternativeColumns} flexShrink={0}>
            {choices.slice(1).map((choice, i) => <Box key={`setup:${setup.step}:row:${i}`} flexDirection="row"
              minHeight={boxRows(nativeRowPx)}>{choice.node}</Box>)}
          </Box>
        </Box> : choiceRows.map((row, i) => <Box key={`setup:${setup?.step ?? 'approvals'}:row:${i}`} flexDirection="row" alignItems="center" columnGap={setupChoiceGapColumns}
          minHeight={boxRows(row.px)}>{row.nodes}</Box>)}
        {setup?.step === 'lanes' ? laneInput(inputPx) : setup?.step === 'release'
          ? <Input key="setup:release" label={setupWords.command} submitLabel={crewWords.save} onSubmit={value => save({ kind: 'answer', value: value.trim() || null })} />
          : null}
        {packed || errorInRow ? null : error}
      </Box>
    )
    const keep = (band?: RenderElement) => {
      const tree = questions && band ? <Box flexDirection="column">{questions}{band}</Box> : questions ?? band
      if (!tree) return next(e)
      lastBand = { tree, slot, setupKey }
      return tree
    }
    if (guideApproval) return keep()
    const narrow = columns < bandColumns.narrow
    const setupPx = setupPointer ? textRows(setupPointer) * paneRowPx
      : sideBySide ? sideBySide.topPx + nativeRowPx
      : packed?.px ?? (heading ? controlsPx + (failed ? errorPx : 0) : undefined)
    if (questions) fallback ??= { tree: questions, slot, setupKey }
    if (!pendingSetup && !manual && graphical) {
      savedSize ??= readBandSize($).then(value => { preferredCompact = value }).catch(() => undefined)
      await savedSize
    }
    const compact = !!pendingSetup || preferredCompact
    const mode = e.surface === 'terminal' || !Svg ? 'text' : bandMode(columns,e.props.maxRows,compact)
    const now = manual ? manual.now() : await pictureNow($)
    const viewMode = pendingSetup && mode === 'text' ? 'compact-text' : mode
    // A question can start while a draw is waiting for setup, preferences or the clock.
    if (passes(e.props.hasSurvey)) {
      lastDrawAt = undefined
      return next(e)
    }
    if (!manual) yard = pictureYardAt($, yard, now, liveYard)
    const timing = motionClock(now)
    const fit = bandCueFor(yard, mode, moves, timing.cue)
    const activeCue = fit.cue
    const wall = Date.now(), pending = pendingPress(), note = bandNote(wall)
    // T566: an answer held on a question another window has cleared still goes out, so it keeps its line and its Undo.
    const outlivesClear = !!pending && pending.choice !== undefined && isClearedAway(pending.id)
    const hold = pending && (outlivesClear || !isClosedAsk(yard,pending.id)) && (outlivesClear || yard.tickets?.isOn ||
      yard.decisions.some(one => one.id === pending.id && one.ticket === undefined)) ? pending : undefined
    const noted = !!hold || !!note
    // T237: the full band fits the rows it draws, a departing one included, at their real asker heights.
    const { live: liveBand, band } = fittedBand(yard, mode === 'card' ? bandRowCapacity(columns, pixelsPerColumn, e.props.maxRows) : BAND_ROWS,
      e.props.maxRows, mode === 'text' ? 'first' : 'hidden', activeCue, now, fit.full, noted)
    const first = lastDrawAt === undefined || frameMode !== mode || now < lastDrawAt || now - lastDrawAt > moveTimes.drawnAgo
    reading = gatherBand(first || mode === 'narrow' || mode === 'text' ? undefined : reading,yard,liveBand,now)
    if (pendingSetup && liveBand.kind === 'off') return keep()
    if (reading.pending && !manual) wake($,reading.pending.until)
    lastDrawAt = now
    const coming = liveBand.kind === 'busy'
    if (band.kind === 'off') return next(e)
    const small = viewMode === 'compact' || viewMode === 'compact-text'
    const art = viewMode !== 'text' && viewMode !== 'compact-text'
    const full = mode === 'card'
    const width = Math.max(0, columns * gap - (full ? 2 * (bandCard.paddingPx + bandCard.borderPx) : 2 * gap))
    const previous = poses?.shown
    const nextPose = poseForBand(yard,liveBand,now,moves,reading,first ? undefined : poses,noted)
    poses = nextPose.poses
    if (!nextPose.continuing) returning = undefined
    else if (moves && previous?.tool && poses && !poses.shown.tool) returning = { tool:previous.tool, at:now }
    if (returning && now-returning.at >= bandCard.liftMs) returning = undefined
    const cue = nextPoseAt(poses)
    if (!manual && cue !== undefined) wake($,cue)
    origin ??= now
    const { rows, pictureRows, more } = bandWaitingFit(yard,band,viewMode,narrow)
    const context = contextForBand(yard.actors.find(actor => actor.kind === 'this-chat')?.context)
    gaugeWindow = context?.window ?? gaugeWindow
    const contextReading = gaugeReading(context)
    const compactControl = compactInFlight() ? 'resting' : compactState()
    const countButton = more ? <Button key="band-more" label={more.label} onPress={() => openBandChat($,more.chat.session,more.chat.location)} /> : null
    const quietAction = band.kind === 'calm' && band.quiet?.action
    const quietButton = quietAction && !pressCounts(quietAction.id) ? <Button key={quietAction.id} variant="primary" label={ticketBand.whatsNext}
      onPress={() => holdPress($, quietAction.id, ticketBand.whatsNext, quietAction.askedByName ?? bandCard.recipient, common).catch(() => {})} /> : null
    const pressFor = (row: BandRow) => (row.options.length || row.inChat) ? pendingPress(row.decision) : undefined
    const isLeaving = (row: BandRow) => !row.options.length && !row.inChat
    if (art && poses) {
      const heldRows = new Map<string,number>()
      if (hold && isQuietPress(hold.id)) heldRows.set(hold.id, now - (wall - hold.at))
      for (const row of pictureRows) {
        const press = pressFor(row) ?? (isLeaving(row) ? undefined : sentPress(row.decision, false))
        if (press) heldRows.set(row.decision,now-(wall-press.at))
      }
      const nextFrame = bandPictures(yard,band,poses.shown,mode,{ now, origin, motion:moves, ...timing, first,
        cue: activeCue, stay: coming },width,heldRows,returning,frame?.history,landings)
      frame = keepBandSources(nextFrame,first ? undefined : frame)
      frameMode = mode
      if (!manual && frame.nextAt !== undefined) wake($,frame.nextAt)
    } else { frame = undefined; frameMode = mode }
    const pic = (p?: CardPicture, framed = false) => {
      if (!p || !Svg) return null
      const image = <Svg source={p.source} alt={p.alt} width={p.width} height={p.height} />
      return p.alt === bandCard.spacerAlt || !framed ? image : <Box {...pictureFrame} borderColor={colors.line} flexShrink={0} backgroundColor={colors.canvas}>{image}</Box>
    }
    let card = art ? frame?.card : undefined
    const toggle = !pendingSetup && (compact === true || !small && graphical)
      ? <Button key="band-size" label={small ? bandCard.details : bandCard.compact} onPress={() => {
        const preferred = !small
        preferredCompact = preferred
        if (!manual) {
          savingSize = savingSize.then(() => saveBandSize($, preferred)).catch(() => undefined)
          $.ui.invalidate('ui.render')
        }
      }} /> : null
    const makeUndo = (id: string) => <Button key={id === hold?.id ? 'undo' : 'undo:' + id} label={ticketBand.undo} onPress={() => undoPress($, id, common).catch(() => {})} />
    const displaced = hold && (small || !rows.some(r => r.decision === hold.id)) ? hold : undefined
    const notice = displaced ? holdingSaid(displaced) : note
    if (small) {
      const waitButton = quietButton ?? countButton
      const waitSpacer = waitButton && Svg && (!card || setupPx !== undefined) ? buttonRowSpacer() : undefined
      if (setupPx !== undefined) {
        const textHeight = Math.max(paneRowPx, waitButton || displaced ? bandCard.buttonHeightPx : 0, waitSpacer?.height ?? 0)
        const bandRoom = slotPx - setupPx - 2 * bandCard.borderPx
        if (card && Math.max(card.height + 2 * bandCard.borderPx, textHeight) > bandRoom) {
          card = undefined
          frame = undefined
        }
        if (textHeight > bandRoom) {
          lastDrawAt = undefined
          return keep()
        }
      }
      const caption = card ? frame?.caption : poses && captionFor(poses.shown)
      const undo = displaced ? makeUndo(displaced.id) : null
      return keep(<Box flexDirection="row" gap={1} alignItems="center" paddingX={1} borderStyle="round" borderColor={colors.line} backgroundColor={colors.canvas}>
        {pic(card, true)}<Box flexGrow={1} flexShrink={1} minWidth={0}><Text color={colors.text} wrap="truncate-end">{notice ?? (band.kind === 'calm' && band.quiet ? band.line : compactBandCaption(yard, card, caption))}</Text></Box>
        {viewMode === 'compact' && contextReading
          ? [undo, <Text key="band-percent" color={contextReading.hot ? colors.amber : colors.muted}>{crewWords.percent(contextReading.percent)}</Text>]
          : undo}
        <Text color={lampColor[reading.shown.tone]}>{bandCard.lamp}</Text>
        {!card && waitSpacer
          ? <Box flexDirection="row" alignItems="center">{waitButton}{pic(waitSpacer)}</Box>
          : waitButton ?? <Text color={colors.text}>{bandCard.waits(0)}</Text>}{toggle}
      </Box>)
    }

    const underCard = mode === 'narrow' && toggle !== null
    const spacer = e.surface !== 'terminal' && Svg ? buttonRowSpacer() : undefined
    const headSpacer = (more || quietButton || displaced || !underCard && toggle) && spacer ? buttonRowSpacer(rows.length ? bandCard.headAirPx : 0) : undefined
    const columnGap = full && card && card.width > bandCard.columnPx ? 0 : bandCard.columnGap
    const bodyWidth = width - (card ? card.width + (full ? columnGap : gap) : 0)
    const headRoom = bodyWidth - bandText.spare - (headSpacer?.width ?? 0) - [more?.label,quietButton && ticketBand.whatsNext,!underCard && toggle && bandCard.compact,displaced && ticketBand.undo].reduce<number>((sum,s) => sum+(s ? buttonPx(s)+gap : 0),0)
    // T566: the head keeps its words; the note takes what is left.
    const head = fitWords(band.kind === 'busy' ? band.head : band.line,headRoom)
    const noticeWords = notice && fitWords(notice,headRoom-textPx(head)-gap)
    const headWords = <Text bold={band.kind === 'busy'} color={colors.text} wrap="truncate-end">{head}</Text>
    const header = <Box flexDirection="row" flexWrap={more && !full ? 'wrap' : undefined} alignItems="center" gap={1}>
      {noticeWords ? <Box flexShrink={0}>{headWords}</Box> : headWords}
      {noticeWords && noticeWords !== ellipsis ? <Text color={colors.text} wrap="truncate-end">{noticeWords}</Text> : null}
      {displaced ? makeUndo(displaced.id) : null}<Box flexGrow={1}>{pic(headSpacer)}</Box>
      {quietButton ?? countButton}{underCard ? null : toggle}
    </Box>

    // T565: one filled button in the whole band, the top row's first answer.
    const top = rows.find(row => !isLeaving(row))
    const question = (row: BandRow) => {
      const press = pressFor(row)
      const asker = card ? frame?.askers.get(row.decision) : undefined
      // In the narrow band the buttons' line ends in the spacer. A terminal has none, and there the band's border takes two columns.
      const room = bodyWidth - (asker ? bandMeasures.asker.width+gap : 0) - (!narrow ? 0 : spacer ? spacer.width+gap : 2*gap)
      // T462: a terminal without OSC 8 prints a link's whole URL after its label, so it gets no link and keeps no room for one.
      const asked = e.surface === 'terminal' ? { ...row, link: undefined } : row
      const sent = press ? undefined : sentPress(row.decision, isLeaving(row))
      const fit = sent ? bandRowFit({ ...asked, question: holdingSaid(sent), shorter: undefined, old: undefined, options: [], inChat: undefined }, room, gap, narrow)
        : !press && yard.decisions.some(one => one.id === row.decision && one.setup)
        ? guidedRowFit(asked, room, gap, narrow, yard, full)
        : bandRowFit(asked,room,gap,narrow,press && holdingSaid(press),{ yard, full })
      const chatLink = fit.chatLink
      const answers = press ? makeUndo(press.id) : fit.buttons.map((b,i) => <Button key={`band:${row.decision}:${b.choice ?? b.label}`} label={b.label}
        {...(i === 0 && row === top ? { variant:'primary' as const } : {})} onPress={() => (b.choice === undefined
          ? openBandChat($,fit.chat?.session,fit.chat?.location)
          : holdPress($,row.decision,b.choice,row.askedByName ?? bandCard.recipient,common)).catch(() => {})} />)
      // T462: the link leads the answers, so a row without one keeps its tree. bandRowFit gives none when narrow or held.
      const buttons = fit.link === undefined ? answers
        : [<Text key={'mockup:'+row.decision} dimColor size="footnote"><Link href={fit.link} label={askLink(row.asks, 'band')} /></Text>].concat(answers)
      const overflow = !press && fit.moreText ? <Text color={colors.text}>{fit.moreText}</Text> : null
      const clear = fit.clear ? <Button key={`band-clear:${row.decision}`} plain label={ticketBand.clearIt} onPress={() => holdClear($,row.decision,common).catch(() => {})} /> : null
      return <Box key={'row:'+row.decision} flexDirection="column">
        <Box flexDirection="row" gap={1} alignItems="center">{pic(asker)}
          <Box flexDirection="row" alignItems="center" flexGrow={1} flexShrink={1} minWidth={0}>
            <Box flexGrow={1} flexShrink={1} minWidth={0}><Text color={row.old && !press && !sent ? colors.muted : colors.text} wrap="truncate-end">{fit.line}</Text></Box>
            {narrow || asker ? null : pic(spacer)}
          </Box>
          {narrow ? null : buttons}{narrow ? null : overflow}{chatLink
            ? <Button key={`band-chat:${row.decision}`} plain label={ticketBand.startOpen} onPress={() => openBandChat($,chatLink.session)} /> : null}{narrow ? null : clear}
        </Box>
        {narrow ? <Box flexDirection="row" gap={1} alignItems="center" paddingLeft={asker ? Math.round((asker.width+gap)/gap) : 0}>
          {buttons}{overflow}{clear}{press || clear || fit.buttons.length ? pic(spacer) : null}
        </Box> : null}
      </Box>
    }
    const stage = full && band.kind === 'calm' ? pic(frame?.stage) : null
    const frameRows = full ? bandFrameRows(rows.length, rows.map(row => frame?.askers.get(row.decision)?.height)) : undefined
    const contentPx = frameRows === undefined ? 0 : bandColumn.contentPx(frameRows * paneRowPx)
    const questionsEnd = rows.reduce((end,row) => end + (frame?.askers.get(row.decision)?.height ?? bandMeasures.asker.height), headSpacer?.height ?? paneRowPx)
    const stageTop = band.kind === 'calm' ? questionsEnd : bandRecallRow * paneRowPx
    const gauge = full && frame ? fitBandGauge({ rows: rows.length, questionsEnd, contentPx, bodyWidth,
      stage: frame.stage, stageTop, reading: contextReading, window: gaugeWindow, control: compactControl, cell: gap, native: true,
      warn: !yard.party && bandIdleWarning(now, context?.tokens) }) : undefined
    const control = gauge?.picture.control
    const unit = gauge ? <Box key="band-context" position="absolute" bottom={0} right={0} width={gauge.columns} height={bandGaugeRows}
      flexDirection="column" alignItems="flex-end">
      {pic(gauge.picture)}
      {control ? <Box key="band-compact-at" position="absolute" top={0} right={0} width={control.columns} height={1}>
        {pillButtons({Box, Button}, 'band-compact', control.label, control.columns,
          () => { if (!compactInFlight()) pressCompact($, compactControl === 'held') })}
      </Box> : null}
    </Box> : undefined
    const cardColumn = underCard ? <Box flexDirection="column" alignItems="flex-start">
      {pic(card, true)}<Box flexDirection="row" alignItems="center">{toggle}{pic(spacer)}</Box>
    </Box> : pic(card)
    const rightColumn = <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} position={full ? 'relative' : undefined}
      {...(full && !underCard ? { height: contentPx / paneRowPx } : {})}>
      {full && band.kind === 'busy' && frame?.stage
        ? <Box position="absolute" top={bandRecallRow} left={0}>{pic(frame.stage)}</Box> : null}
      {header}{rows.map(question)}{unit ? [stage, unit] : stage}
    </Box>
    if (frameRows !== undefined) {
      const glassHeight = frameRows * paneRowPx
      const status = frame && bandStatusRow(frame.caption, width, glassHeight, gauge && gauge.columns * gap)
      return keep(<Box flexDirection="column" height={frameRows} paddingX={bandCard.paddingPx / gap} paddingY={0}
        borderStyle="round" borderColor={colors.line} backgroundColor={colors.canvas}>
        <Box height={bandCard.topPx / paneRowPx} flexShrink={0} />
        <Box flexDirection="row" gap={columnGap / gap} alignItems="flex-start" flexGrow={1} position="relative">
          {cardColumn}{rightColumn}{status ?
            <Box key="band-status" position="absolute"
              bottom={(glassHeight - bandCard.rowFootPx - status.y - status.picture.height) / paneRowPx}
              left={(status.x - (bandCard.borderPx + bandCard.paddingPx)) / gap}
              right={Math.floor((width - status.picture.width) / gap)} height={status.picture.height / paneRowPx}>
              {pic(status.picture)}
            </Box> : null}
        </Box>
        <Box height={(bandCard.rowFootPx - bandCard.borderPx) / paneRowPx} flexShrink={0} />
      </Box>)
    }
    return keep(<Box flexDirection="row" gap={1} alignItems="flex-start" height={undefined} paddingX={1} paddingY={undefined}
      borderStyle="round" borderColor={colors.line} backgroundColor={colors.canvas}>
      {cardColumn}{rightColumn}
    </Box>)
  }).catch(($, e, next) => {
    if (passes(e.props.hasSurvey)) {
      lastDrawAt = undefined
      return next(e)
    }
    const { bodyColumns, maxRows, isCollapsed } = e.props
    const slot = `${e.surface}:${bodyColumns}:${maxRows}:${isCollapsed}`
    return fallback?.slot === slot ? fallback.tree : next(e)
  })
}

function pillButtons({Box, Button}: Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Button'>,
  key: string, label: string, columns: number, press: () => void) {
  return Array.from({length: columns}, (_, i) => {
    const buttonKey = i === 0 ? key : `${key}-${i}`
    return <Box key={`at:${buttonKey}`} position="absolute" top={0} left={i}>
      <Button key={buttonKey} plain label={i === 0 ? label : NBSP} onPress={press} />
    </Box>
  })
}

export const register: Register = (on, options) => {
  const configuredColumn = options?.pixelsPerColumn
  const pixelsPerColumn = typeof configuredColumn === 'number' && Number.isFinite(configuredColumn) && configuredColumn > 0 ? configuredColumn : CELL.width
  // The picture moves unless the person sets the option "motion" to false.
  const moves = options?.motion !== false
  // The pane opens by itself in every new chat unless the person sets "openOnStart" to false.
  const opensOnStart = options?.openOnStart !== false
  // Development (backlog 27): snaps are saved and the Director told about new ones unless "snaps" is false.
  const snaps = options?.snaps === true
  // A Yard given as the JSON string option "fixture" is drawn instead of reading git: the engine tests' explicit sample, never set by default.
  const fixture = typeof options?.fixture === 'string' ? JSON.parse(options.fixture) as Yard : undefined
  const visibility = bandVisibility()
  const replayState = createReplayState('oh-my-clawd', ['oh-my-clawd', TICKETS_PANE, CREW_PANE])
  registerPanes(on,pixelsPerColumn,moves,snaps,fixture === undefined ? liveYard : () => fixture, sharedLog, replayState)
  const tabUpdates: TabUpdates = { pending: Promise.resolve() }
  const partyClock = recurringTimer()
  const run: Run = { moves, opensOnStart, snaps, isInteractive: true, tabs: tabUpdates,
    heartbeat: recurringTimer(), storePoll: recurringTimer(), minuteClock: recurringTimer(), partyClock }

  on('session.start', async ($, e, next) => {
    run.goesOn = run.seeksName = undefined
    run.tabs.last = run.tabs.keep = undefined
    run.isInteractive = e.isInteractive !== false
    await startUp($, run)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.attach', async ($, e, next) => {
    if (opensOnStart && e.surface === 'desktop') {
      await yardForPane($)
      await firstSetup($)
      await updateTabs($, tabUpdates, true)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    run.stop?.()
    run.stop = undefined
    const goesOn = e.reason === 'clear' || e.reason === 'resume'
    if (goesOn && tabUpdates.last !== undefined) tabUpdates.keep = isNamed() ? 'named' : 'once'
    const ending = endChat($, goesOn)
    run.goesOn = goesOn ? ending : undefined
    await ending
    return next(e)
  }).catch(($, e, next) => next(e))

  // This chat's sidebar title, so the yardmaster panel and other chats name it as the sidebar does.
  on('classic.SessionStart', async ($, e, next) => {
    titled((e as { session_title?: unknown }).session_title, (e as { transcript_path?: unknown }).transcript_path)
    void goOn($, run)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('classic.UserPromptSubmit', async ($, e, next) => {
    titled((e as { session_title?: unknown }).session_title, (e as { transcript_path?: unknown }).transcript_path)
    return next(e)
  }).catch(($, e, next) => next(e))

  // Backlog 27: new snaps reach the Director by themselves, as one line beside the person's next message.
  // A hook, not a chat that polls: it costs nothing while nobody snaps.
  on('prompt.submit', async ($, e, next) => {
    clearIdleTurn($)
    void goOn($, run)
    if (e.command !== undefined || (e.origin.kind !== 'composer' && e.origin.kind !== 'bridge')) return next(e)
    await noteFolder($)
    const waits = await personWaits($)
    // Hidden lines beside the person's message: new snaps (for the Director), and what was answered while the orchestrator was away.
    // Before this folder's first read they wait for the next message.
    const told = waits.isUnread ? [] : await Promise.all([snaps ? snapInboxNote($) : undefined, ticketBriefingNote($), logDigestNote($)])
    const lines = [...told.filter((line): line is string => line !== undefined), ...(waits.notes ?? []), ...nudgeNotes()]
    return next(lines.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...lines] })
  }).catch(($, e, next) => next(e))

  // Add the session rules only when this chat has ticket or guided set-up instructions.
  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    const note = await ticketPromptNote($)
    if (note === undefined) return composed
    return { ...composed, sections: [...composed.sections,
      { id: 'oh-my-clawd:rules', text: rulesText(note.approvals), scope: 'session' },
      { id: 'oh-my-clawd:tickets', text: note.text, scope: 'session' },
    ] }
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'clawd' }, async ($, e) => {
    const replayed = await replayCommand($, replayState, e.args ?? '')
    if (replayed) return replayed
    // T461: `/clawd feedback` prints links to the public issue forms.
    if ((e.args ?? '').trim().toLowerCase() === feedbackWords.command) return { text: await feedbackSaid($) }
    // T392: `/clawd party` plays a made-up repository through the normal pane; a second one stops it. Ends when the show is over or the pane is hidden.
    if ((e.args ?? '').trim().toLowerCase() === partyWords.command) {
      if (partyOn()) { endParty($, partyClock); return { text: partyWords.off } }
      const startedAt = await pictureNow($)
      partyStart(startedAt)
      try { void Promise.resolve($.ui.open({ id: 'oh-my-clawd', title: mod.name })).catch(() => undefined) } catch {}
      let hidden = 0
      partyClock.start(tick => $.clock.every(500, tick), async () => {
        const now = await pictureNow($)
        const yard = partyTick(now)
        // A pane just opened may read not-shown for a while (P84): wait out a grace, then need several misses in a row.
        if (now - startedAt >= show.hiddenAfter) hidden = hiddenMisses(await $.ui.panes().catch(() => undefined), hidden)
        if (!yard || hidden >= show.hiddenTicks) return endParty($, partyClock)
        hearMotion(yard, now)
        try { $.ui.invalidate('ui.render') } catch {}
      })
      return { text: partyWords.on }
    }
    // `/clawd snap` saves a snap, with any words after it as the remark.
    const asked = /^\s*snap\b\s*([\s\S]*)$/i.exec(e.args ?? '')
    if (asked !== null) return { text: snaps ? (await snap($, 'command', remarkOf(asked[1]))).said : snapWords.off }
    // Tickets: `/clawd tickets [on|off]`, and the typed twins `go`, `later`, `no` (they work with no pane, in a terminal).
    const args = e.args ?? ''
    const typed = await ticketCommand($, args)
    if (typed !== undefined) {
      const command = commandOf(args)
      if (command?.kind === 'list' && command.switch === 'on' && await ticketsSwitched($).catch(() => false)) await updateTabs($, tabUpdates, true)
      return { text: typed }
    }
    // A plain /clawd turns tickets on where the switch was never set; a typed `tickets off` is kept.
    const plain = args.trim() === ''
    if (!plain) return { text: helpWords.said(snaps) } // `help`, or a word /clawd does not know.
    await yardForPane($)
    await firstSetup($)
    if (guideTabs()?.managed) {
      await updateTabs($, tabUpdates, true)
      return { text: await firstStartCommandReply($, mod.opened) }
    }
    if (plain) await switchOnFirst($).catch(() => undefined)
    void refresh($)
    // Only a real failure says it could not be shown: a second /clawd with the pane already up
    // (seen on 0.3.0) answers as an open does. The engine's list of panes decides.
    let isPlaced = false
    let reason: string | undefined
    try {
      const opened = await $.ui.open({ id: 'oh-my-clawd', title: mod.name })
      isPlaced = opened.isPlaced
      reason = (opened as { reason?: string }).reason
    } catch (error) {
      reason = error instanceof Error ? error.message : undefined
    }
    if (!isPlaced) {
      try {
        isPlaced = (await $.ui.panes()).some(pane => pane.id === 'oh-my-clawd' && (pane.isPlaced || pane.isShown))
      } catch {}
    }
    // Where tickets are on, open the three project tabs.
    if (isPlaced && (await ticketsSwitched($).catch(() => false))) await openTickets($)
    // The engine's reason rides along, so the next "could not be shown" says why.
    const text = isPlaced ? mod.opened : reason === undefined ? mod.unavailable : reason.startsWith('no-surface') ? mod.noSurface : `${mod.unavailable} (${reason})`
    return { text: plain ? await firstStartCommandReply($, text, !isPlaced) : text }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      compactTurn(true)
      clearIdleTurn($)
      void goOn($, run)
      seekName($, run)
      turnWatchStart()
      await noteFolder($)
      // A message of the person's counts as their use; a background task reporting back does not.
      const byPerson = e.text !== '' && !e.text.trimStart().startsWith('<')
      await crewDid($, (crew, now) => backgroundHeard(turnStarted(crew, now, byPerson), e.text))
      void readUsage($, undefined)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // Only watches: it never judges a call, so a failure of its own lets the call through.
  // After a git commit, merge or push that worked it also notes the no-ticket reminder (T29), and a call that leaves the person something to do is noted for the wait nudge (T30); the call itself is handed back as it came.
  on('tool.call', async ($, e, next) => {
    const id = e.tool_use_id
    const input = e as unknown as Record<string, unknown>
    const seen = classify(e.tool, input)
    await noteFolder($, e.agentId)
    await crewDid($, (crew, now) => callStarted(crew.testRuns === undefined ? { ...crew, testRuns: loggedTests(now) } : crew, id, e.agentId, seen, now, { tool: e.tool, input }))
    try { await watchCall($, e.tool, input, id, e.agentId) } catch {}
    // T460: the Yard is read after the clock, as on the storePoll tick.
    if (seen.family==='agents' || e.tool==='mcp__ccd_session__start_session') { const now = await pictureNow($); hearCalls(liveYard(),sharedLog(),now) }
    if (seen.family === 'agents') void readCrew($)
    let done: Awaited<ReturnType<typeof next>> | undefined
    const writesGit = movesHead(e.tool, input)
    let endQuestion: ReturnType<typeof visibility.start>
    try {
      if (writesGit) gitWriteStarted()
      endQuestion = visibility.start(e.tool, next.signal, () => {
        try { $.ui.invalidate('ui.render') } catch {}
      })
      done = await next(e)
      await noteFolder($, e.agentId)
      if (done?.isError !== true && done?.deny === undefined && isGitWrite(e.tool, input)) await briefly($, () => noteGitWrite($, e.agentId))
      return done
    } finally {
      endQuestion?.()
      try { if (writesGit) await gitWriteEnded($, e.agentId) } catch {}
      await crewDid($, (crew, now) => {
        if (e.agentId === undefined && crew.context === undefined) void readUsage($, undefined)
        return callEnded(crew, id, now, done?.isError === true, done?.deny === undefined ? done?.result : undefined)
      })
      const finish = () => finishCall($, e.tool, input, id, e.agentId, done?.isError === true, done === undefined || done.deny !== undefined, done?.result)
      try { await (keepsRecord(e.tool, input) ? finish() : briefly($, finish)) } catch {}
      if (seen.family === 'agents') void readCrew($)
      if (changesRepo(e.tool)) void refresh($)
    }
  }).catch(($, e, next) => next(e))

  on('agent.spawn', async ($, e, next) => {
    const launched = await next(e)
    if (launched?.agentId) await noteFolder($, launched.agentId)
    if (e.tool_use_id && launched?.agentId) {
      try { await helperLaunchReceipt($, e.tool_use_id, launched.agentId) } catch {}
    }
    return launched
  })

  // These tools answer inside the common watcher so they count as activity too.
  on('tool.call', { tool: 'mcp__oh-my-clawd__ask' }, async ($, e) => ({ result: await fileAsk($, e) }))
  on('tool.call', { tool: 'mcp__oh-my-clawd__close' }, async ($, e) => ({ result: await closeAsk($, e) }))
  on('tool.call', { tool: 'mcp__oh-my-clawd__ticket' }, async ($, e) => ({ result: await ticketCall($, e) }))
  on('tool.call', { tool: 'mcp__oh-my-clawd__snap' }, async ($, e) => ({ result: snaps ? (await snap($, 'tool', remarkOf(e))).said : snapWords.off }))

  on('turn.complete', async ($, e, next) => {
    await noteFolder($, e.agentId)
    if (e.agentId === undefined) {
      compactTurn(false)
      seekName($, run)
      void beginIdleTurn($)
      // An API error or a refusal ends the turn failed; the person's interrupt does not.
      const reason: string | undefined = (e as { reason?: string }).reason
      await crewDid($, (crew, now) => turnEnded(crew, now, reason))
      await readUsage($, undefined)
      void refresh($)
      if (reason === 'answer') await waitNudge($, (e as { answer?: string }).answer)
    } else {
      const loop = e.agentId
      await crewDid($, crew => loopEnded(crew, loop))
    }
    void readCrew($)
    return next(e)
  }).catch(($, e, next) => next(e))

  let compactsInFlight = 0
  on('session.compact', async ($, e, next) => {
    if (e.trigger === 'precompute') return next(e)
    compactsInFlight++
    try {
      if (compactState() === 'held') pressCompact($, true)
      else try { $.ui.invalidate('ui.render') } catch {}
      const result = await next(e)
      if (!result?.skip) await clearContextReading($)
      return result
    } finally {
      compactsInFlight--
      try { $.ui.invalidate('ui.render') } catch {}
    }
  })

  registerShortRow(on)

  registerBand(on,pixelsPerColumn,moves,undefined,visibility.passes,() => compactsInFlight > 0)
}

// The engine refuses a kept return value from a function that gets on, so the clear function is stored here.
let clearPane:(()=>void)|undefined
/** T163: a seat's render starts its tab entry only while the seat itself is shown (a hidden dock's render must not move the visible pane, or the next shown render replays Lights on); a seat the host does not list counts as shown. */
async function enterSeat($: EngineInterface, id: string, enter: (bothShown: boolean) => void) {
  const seats = await $.ui.panes().catch(() => [])
  if (seats.find(p => p.id === id)?.isShown === false) return
  enter(mayShareProjectSeats(id) && seats.filter(p => p.isShown && (p.id === TICKETS_PANE || p.id === 'oh-my-clawd' || p.id === CREW_PANE)).length > 1)
}

function readNoticeFor({ Box, Text }: Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Text'>, yard: Yard) {
  const lines = readNoticeLines(yard)
  if (lines === undefined) return
  const [head, ...body] = lines
  if (body.length === 0) return <Text>{head}</Text>
  return <Box flexDirection="column">
    <Text bold>{head}</Text>
    {body.map(line => <Text key={line}>{line}</Text>)}
  </Box>
}

function crewWordList({ Box, Text, Button, Svg }: ReturnType<EngineInterface['ui']['resolve']>,
  drawn: Extract<ReturnType<typeof crewPaneFor>, { kind: 'words' }>, columns: number, cell: number, now: number | undefined,
  select: (id: string) => void, expanded: boolean, toggle: () => void) {
  const lines = (line: string) => wrapCrewLine(line, columns, cell).map(row => row.text).join('\n')
  const block = (chat: typeof drawn.chats[number]) => {
    const { name, label, rows, height, room, blank } = crewBlock(chat, columns, cell)
    const figure = crewFigure(chat, cell, now)
    // P30/P115: a Button cannot hold an Svg and ignores child colours. Give the
    // native rows and picture one named, blank press above them (P49/P96).
    return <Box key={`crew:block:${chat.id}`} position="relative" width={columns} height={height} flexShrink={0} overflow="hidden">
      <Svg source={figure.source} width={figure.width} height={figure.height} alt={chat.name} />
      <Box position="absolute" left={crewLimits.list.textColumn} top={0} width={room} flexDirection="column">
        <Text bold color={colors.text}>{name}</Text>
        {rows.map(({ question, detail }, index) => <Text key={String(index)} color={colors.muted}>
          {question ? <Text color={colors.text}>{question}</Text> : null}{detail}
        </Text>)}
      </Box>
      <Box position="absolute" top={0} left={0} width={columns} height={height}>
        <Button key={`crew:stop:${chat.id}`} plain label={label} onPress={() => select(chat.id)}><Text>{blank}</Text></Button>
      </Box>
    </Box>
  }
  return <Box flexDirection="column" flexShrink={0}>
    <Text dimColor>{lines(crewWords.header)}</Text>
    {drawn.chats.map(block)}
    {drawn.lines.map(line => line === drawn.more?.text
      ? <Button key="crew:more" plain label={line} onPress={toggle}><Text>{lines(line)}</Text></Button>
      : <Text key={line}>{lines(line)}</Text>)}
    {expanded ? drawn.more?.chats.map(block) : null}
  </Box>
}

export function registerPanes(on:Parameters<Register>[0], pixelsPerColumn:number, moves:boolean, snaps:boolean, read:typeof liveYard=liveYard, readLog:typeof sharedLog=sharedLog,
  replayState = createReplayState('oh-my-clawd', ['oh-my-clawd', TICKETS_PANE, CREW_PANE]),
  /** T469: off, a pick always shows the one-line card and Details, as when the tall card finds no place (the tests of that card). */
  tallCards = true) {
  let crewSelected:string|undefined
  // T492: Crew's "+N more" list is open; T562: and where its shown page starts.
  let crewList=false
  let crewPage:ListPage|undefined
  let setupOpen=false
  let crewNote:string|undefined
  const lastPictures: PanePictures = new Map()
  const pictureHomes = new Map<string, string | undefined>()
  const projectViewports = new Map<string,PaneReadingState>()
  const narrowerViewport = <Props extends PaneReading>(key: string, props: Props) => {
    const current = projectViewports.get(key)?.trusted
    return current === undefined || current.bodyColumns > props.bodyColumns ? props : { ...props, ...current }
  }
  const trackViewport = <Props extends PaneReading>(id: string, surface: string, props: Props) => {
    const key = `${id}:${surface}`
    const state = paneReading(projectViewports.get(key), { bodyColumns: props.bodyColumns, scroll: props.scroll })
    projectViewports.set(key, state)
    const trustedProps = { ...props, ...state.trusted }
    // This render can resume after a resize has already started another render.
    return () => narrowerViewport(key, trustedProps)
  }
  const fittingPicture = (id: string, bodyColumns: number) => {
    const picture = lastPictures.get(id)
    return picture && picture.width <= slotWidth(bodyColumns, pixelsPerColumn) ? picture.tree : undefined
  }
  const recoverPicture = (id: string, surface: string, props: PaneReading) => {
    const tree = fittingPicture(id, narrowerViewport(`${id}:${surface}`, props).bodyColumns)
    return { tree, stale: tree === undefined && lastPictures.delete(id) }
  }
  let captionState:CaptionState|undefined
  const fold=foldState()
  let repo:string|undefined
  // Each seat keeps its own return address, even when both are placed side by side.
  const logRows=new Map<string,number>()
  // A Log in one dock must not restart the rider loops in the other dock. The engine call stays in a top-level function.
  const enterProjectPane=(id:string,bothShown:boolean) => enterPane(logRows.has(id) ? 'log:'+id : id,bothShown)
  // T326: the open list's cell and how many cars it seated at the last board draw that found its count.
  let listSeats: { key: string; part: Parameters<typeof foldedTicketsFor>[1]['parts'][number]; seats: number } | undefined
  let listHome: string | undefined
  const cellTickets = (yard: Yard, part: NonNullable<typeof listSeats>['part']) =>
    foldedTicketsFor(yard, { parts: [part] }, part.id)
  // A cell that stopped folding while its board wasn't drawn (narrow, text, Log, Replay) closes its list for good.
  const seatedList = (yard: Yard) => {
    if (listSeats !== undefined && listSeats.key === pressedCar.list && cellTickets(yard, listSeats.part).length <= listSeats.seats) pressedCar.closeList()
  }
  const currentCaption=(yard:Yard, entries:ReturnType<typeof sharedLog>, now:number) => {
    if (partyOn()) return {...emptyCaption, key:'party', text:partyWords.caption}
    if (repo!==yard.repo.name) {
      logRows.clear()
      repo=yard.repo.name
    }
    // Another repository closes the list; a new display name for the same one doesn't.
    const home = repoForYard(yard)
    if (home !== undefined) {
      if (listHome !== undefined && home !== listHome) pressedCar.closeList()
      listHome = home
    }
    captionState=readCaption(captionState,entries,yard,now)
    return captionLine(captionState,now)
  }
  type PaneUI=Pick<ReturnType<EngineInterface['ui']['resolve']>,'Box'|'Button'|'Text'>
  const hoverLayer = ({ Box, Svg }: Pick<ReturnType<EngineInterface['ui']['resolve']>, 'Box' | 'Svg'>,
    { width, height }: { width: number; height: number }, source: string) => {
    if (!hasHoverShapes(source)) return null
    return <Box key="hover-at" position="absolute" top={0} left={0}>
      <Svg key="hover" source={source} alt={hoverAlt} isInteractive width={width} height={height} />
    </Box>
  }
  // `glass`: the pill's box is drawn in the picture, so the Button is the bare 20 px label (a desktop chip is 28 px and spilled past the strip, T95).
  const logButton=(ui:PaneUI,invalidate:()=>void,id:string,top:number,opening:boolean,originTop=top,glass=false,gutterPx=0) => {
    const {Box,Button}=ui
    const press=() => {
      if (id === TICKETS_PANE) pressedCar.closeList()
      if (opening) logRows.set(id,originTop)
      else logRows.delete(id)
      invalidate()
    }
    const columns=Math.ceil(captionLimits.pillWidth/pixelsPerColumn)
    // T158: a glass pill's word is drawn centred in the picture; a row of unseen Buttons (P40, local hit area) keeps every cell of the pill pressable.
    return <Box key="log-at" position="absolute" top={Math.round(top)} right={Math.round((captionLimits.right+gutterPx)/pixelsPerColumn)} width={columns} {...(glass ? {flexDirection:'row' as const} : {})}>
      {glass ? Array.from({length:columns},(_,i) => i === 0 ? unseen(Button,'log',opening ? logWords.tab : captionWords.back,NBSP,press) : <Button key={'log-'+i} plain label={' '} onPress={press}/>) : <Button key={opening ? 'log' : 'back'} label={opening ? logWords.tab : captionWords.back} onPress={press}/>}
    </Box>
  }
  const textFoot=(ui:PaneUI,line:CaptionLine,gutterPx=0) => {
    const {Box,Text}=ui
    return <Box flexDirection="row" height={Math.round(captionLimits.height/paneRowPx)} paddingRight={Math.ceil((captionLimits.pillWidth+captionLimits.right+captionLimits.gap+gutterPx)/pixelsPerColumn)}>
      {line.time && <Text color={colors.muted}>{line.time} </Text>}
      <Text color={line.ink} wrap="truncate-end">{line.time ? captionWords.dot+line.text : line.text}</Text>
    </Box>
  }
  const openedLog=(ui:PaneUI,invalidate:()=>void,id:string,top:number,yard:Yard,slot:number,entries:ReturnType<typeof sharedLog>,line:CaptionLine,now:number,scroll?:Parameters<typeof fitRows>[1]) => {
    const {Box,Text}=ui
    const {lines}=logPaneFor(yard,slot,entries,now)
    // T129: a Log longer than the pane scrolls; its pills then keep clear of the scroll bar.
    const gutter=lines.length+1>(viewOf(scroll)?.rows ?? Infinity) ? logScrollGutterPx : 0
    const firstRows=Math.floor(top)
    const rows=lines.map((text,i) => <Text key={i===0 ? 'log:head' : entries.at(-i)?.id} dimColor={i===0} wrap="truncate-end">{text}</Text>)
    lastPictures.set(id,{width:slot,tree:<Box flexDirection="column">{rows}</Box>})
    return <Box key="project-pane" flexDirection="column" position="relative" backgroundColor={colors.canvas}>
      <Box flexDirection="column" height={top} flexShrink={0}>{rows.slice(0,firstRows)}</Box>
      {textFoot(ui,line,gutter)}
      {logButton(ui,invalidate,id,top,false,top,false,gutter)}
      {rows.slice(firstRows)}
    </Box>
  }

  let questionPage = {list: '', at: 0}
  on('ui.render', { component: 'Pane', requestId: 'oh-my-clawd' }, async ($, e) => {
    noteSeen()
    if (e.surface === 'terminal') {
      const { Text } = $.ui.resolve(e)
      return <Text>{mod.terminal}</Text>
    }
    const ui = $.ui.resolve(e)
    const { Box, Text, Svg, Button, Link } = ui
    const id='oh-my-clawd'
    const viewport = trackViewport(id, e.surface, e.props)
    const { bodyColumns, scroll } = viewport()
    const walk = await renderReplay($, replayState, id, ui, bodyColumns, pixelsPerColumn, scroll)
    if (walk) return walk
    await enterSeat($,id,both => enterProjectPane(id,both))
    // The first draw waits for the first read; a `$` call's time is not the hook's.
    const snapshot=await snapshotFor($, id, lastPictures, pictureHomes, read)
    if (!snapshot) return fittingPicture(id, viewport().bodyColumns) ?? <Text>{mod.unavailable}</Text>
    const readNotice = readNoticeFor(ui, snapshot)
    if (readNotice !== undefined) {
      lastPictures.set(id,{width:slotWidth(viewport().bodyColumns, pixelsPerColumn),tree:readNotice})
      return readNotice
    }
    const now = await pictureNow($), yard = pictureYardAt($, snapshot, now, read)
    e = { ...e, props: viewport() }
    const slot = slotWidth(e.props.bodyColumns, pixelsPerColumn)
    const entries=readLog(), caption=currentCaption(yard,entries,now)
    if (caption.dimAt!==undefined && now<caption.dimAt) wake($,caption.dimAt)
    const logTop=logRows.get(id)
    if (logTop!==undefined) return openedLog(ui,() => $.ui.invalidate('ui.render'),id,logTop,yard,slot,entries,caption,now,e.props.scroll)
    // Motion off is checked before anything plays: without a clock the picture is the still, and nothing is queued or woken.
    const view = viewOf(e.props.scroll), shownRows = view && Math.floor(view.rows)
    const side = slot < yardSide.maxWidth, waiting = menuOf(yard)
    const hold = pendingPress()
    const sentSaid = hold === undefined ? bandNote(Date.now()) : holdingSaid(hold)
    const menuRows = side ? Number(waiting.length > 0) + Number(said !== undefined) + Number(sentSaid !== undefined) : 0
    const menuFirst = side && shownRows !== undefined && shownRows <= sideYardOneBranchRows
    const room = shownRows === undefined ? undefined : (shownRows - menuRows) * paneRowPx
    if (snapSaid !== undefined && Date.now() >= snapSaid.until) snapSaid = undefined
    const snapLabel = snapSaid?.text ?? snapWords.camera
    const questions = waiting.map(({id, title}) => ({id, title}))
    const list = JSON.stringify([yard.repo.name, questions])
    if (questionPage.list !== list) questionPage = {list, at: 0}
    const page = questionPage
    const note = said !== undefined || sentSaid !== undefined
    const drawn = paneFor(yard, slot, paneTime(moves,now),caption,room,side ? undefined : {
      cell: pixelsPerColumn, columns: e.props.bodyColumns, waiting: questions, page: page.at, note, snap: snaps ? snapLabel : undefined,
    })
    const paneRows = drawn.paneHeight / paneRowPx
    if (drawn.kind === 'svg' && drawn.nextAt !== undefined) wake($, drawn.nextAt)
    if (snaps) {
      const shown = drawn.kind === 'svg' ? { svg: drawn.source } : { lines: drawn.lines }
      noteShown({ ...shown, bodyColumns: e.props.bodyColumns, rows: viewOf(e.props.scroll)?.rows ?? null, width: slot, surface: e.surface, at: Date.now() })
    }
    const redraw = (): void => {
      try {
        $.ui.invalidate('ui.render')
      } catch {}
    }
    const open = (id: string) => () => {
      ticket = ticket === id ? undefined : id
      said = undefined
      details = false
      redraw()
    }
    const close = (): void => {
      ticket = undefined
      said = undefined
      details = false
      redraw()
    }
    const flip = (): void => {
      details = !details
      redraw()
    }
    // D3: every press is held about four seconds with Undo, then sent.
    const answer = (id: string, choice: string) => () => {
      void holdPress($, id, choice, yard.decisions.find(one => one.id === id)?.askedByName ?? bandCard.recipient, repoForYard(yard)).catch(() => {})
      ticket = undefined
      said = undefined
      redraw()
    }
    // Backlog 13: a press on a clash's cross copies one line; where copying fails the line stays available to select.
    const copy = (clash: Yard['clashes'][number]) => (press: { surface: Parameters<typeof $.ui.copy>[0]['surface'] }) => {
      const line = clashLine(yard, clash)
      $.ui.copy({ text: line, surface: press.surface }).then(
        result => { said = result.isCopied ? clashCopy.copied(line) : clashCopy.notCopied(line); redraw() },
        () => { said = clashCopy.notCopied(line); redraw() },
      )
    }
    // Backlog 27: the camera press. "Snapped 14:32" stands in its place for two seconds, then it is the camera again.
    const shoot = (): void => {
      void (async () => {
        const result = await snap($, 'camera', null)
        snapSaid = { text: result.isSaved ? snapWords.snapped(result.at) : snapWords.notSnappedShort, until: Date.now() + SNAP_SAID_MS }
        redraw()
        try {
          await $.clock.after(side ? SNAP_SAID_MS + 50 : SNAP_SAID_MS, redraw)
        } catch {}
      })().catch(() => {})
    }
    const camera = !snaps || !side ? null : (
      <Box key={`at:${CAMERA_PART}`} position="absolute" top={0} right={0}>
        <Button key={CAMERA_PART} plain dimColor label={snapLabel} onPress={shoot} />
      </Box>
    )
    // DESIGN §6 rule 8: the words and side forms keep their native menu.
    const undo = hold === undefined ? null : <Button key="menu-undo" label={ticketBand.undo} onPress={() => undoPress($, undefined, repoForYard(yard)).catch(() => {})} />
    const menu = (!side && drawn.kind === 'svg') || (waiting.length === 0 && !note) ? null : (
      side ? <Box key="menu" flexDirection="column" height={menuRows} flexShrink={0}>
        {waiting.length === 0 ? null : <Box flexDirection="row" height={1} flexShrink={0}>
          <Button key="menu-next" plain dimColor label={answering.menuNext(waiting.length)} onPress={open(nextWaiting(waiting, ticket)!)} />
        </Box>}
        {said === undefined ? null : <Box height={1} flexShrink={0}><Text dimColor wrap="truncate-end">{said}</Text></Box>}
        {sentSaid === undefined ? null : <Box flexDirection="row" height={1} flexShrink={0} gap={1}>
          <Box flexShrink={1} minWidth={0}><Text dimColor wrap="truncate-end">{sentSaid}</Text></Box>
          {undo}
        </Box>}
      </Box> :
      <Box key="menu" flexDirection="row" flexWrap="wrap" gap={1}>
        {waiting.length === 0 ? null : <Text dimColor>{answering.menu}</Text>}
        {waiting.map(one => <Button key={`menu:${one.id}`} label={one.title} onPress={open(one.id)} />)}
        {said === undefined ? null : <Text dimColor>{said}</Text>}
        {sentSaid === undefined ? null : <Text dimColor>{sentSaid}</Text>}
        {undo}
      </Box>
    )
    const question = ticket === undefined ? undefined : ticketOf(yard, ticket)
    const shown = question === undefined ? undefined : { ...question, title: branchSignalTitle(yard, question.id) ?? question.title }
    if (ticket !== undefined && shown === undefined) ticket = undefined
    // DESIGN §6 rules 7 and 9: unseen buttons over each open signal, above the picture; the ticket over both.
    const cell = { width: pixelsPerColumn, height: paneRowPx }
    const spots = drawn.kind === 'words' ? [] : spotsOf(drawn.scene, yard.decisions, cell)
    const heightAt = (width: number) => shown === undefined ? 0 : ticketRows(shown, width, details, cell)
    const stageView = menuFirst && view ? { offset: Math.max(0, view.offset - menuRows), rows: view.rows - Math.max(0, menuRows - view.offset) } : view
    const place = shown === undefined || drawn.kind === 'words' ? undefined
      : ticketPlace(drawn.scene, spots, shown.id, decisionCard.columns, heightAt(decisionCard.columns), cell, stageView, heightAt)
    // What you are deciding, then what each answer sets off; the rest is quieter, the technical why behind Details.
    const card = shown === undefined ? null : (
      <Box key="ticket" flexDirection="column" flexShrink={0} borderStyle="single" borderColor={colors.line} backgroundColor={colors.canvas}
        paddingX={overlayPaddingPx / pixelsPerColumn} paddingY={overlayPaddingPx / paneRowPx} width={place?.width ?? decisionCard.columns}>
        <Text color={colors.text} bold>{shown.title}</Text>
        {outcomeRows(shown).map(row => <Text color={colors.text}><Text bold>{row.answer}</Text>{ticketWords.arrow}{row.what}</Text>)}
        {shown.isProduction === true ? <Text color={colors.text}>{ticketWords.production}</Text> : null}
        {shown.why === undefined ? null : <Text color={colors.muted}>{shown.why}</Text>}
        {shown.isBlocking ? <Text color="error">{ticketWords.stopped}</Text> : null}
        {shown.hasChanged ? <Text color="warning">{ticketWords.changed}</Text> : null}
        {shown.given !== undefined ? <Text color={colors.text}>{shown.given}</Text> : shown.inChat ? <Text color={colors.text}>{ticketWords.inChat}</Text> : null}
        <Text color={colors.muted} size="footnote">{ticketWords.asked(ageAgo(yard.at - shown.since), shown.askedBy)}</Text>
        {/* The answers, Close, Details and the https links the desktop draws as anchors. */}
        <Box flexDirection="row" flexWrap="wrap" gap={decisionCard.controlGap} alignItems="center">
          {shown.options.map((choice, at) => <Button key={`ticket:${shown.id}:${choice}`} label={choice} {...(at === 0 ? { variant: 'primary' as const } : {})} onPress={answer(shown.id, choice)} />)}
          <Button key={`ticket:${shown.id}:close`} label={ticketWords.close} role="dismiss" onPress={close} />
          {shown.details === undefined ? null : <Button key={`ticket:${shown.id}:details`} plain dimColor label={details ? ticketWords.hideDetails : ticketWords.showDetails} onPress={flip} />}
          {shown.link === undefined ? null : <Text dimColor size="footnote"><Link href={shown.link} label={askLink(shown.asks, 'card')} /></Text>}
          {shown.review === undefined ? null : <Text dimColor size="footnote"><Link href={shown.review} label={reviewRowLabel} /></Text>}
        </Box>
        {details && shown.details !== undefined ? <Text color={colors.muted} size="footnote">{shown.details}</Text> : null}
      </Box>
    )
    if (drawn.kind === 'words') {
      const picture = <Box flexDirection="column">{drawn.lines.map(line => <Text>{line}</Text>)}</Box>
      lastPictures.set(id,{width:slot,tree:picture})
      const top=Math.max(paneRows-1,drawn.lines.length)
      const log = logButton(ui,() => $.ui.invalidate('ui.render'),id,top + (menuFirst ? menuRows : 0),true)
      return <Box key="project-pane" position="relative" flexDirection="column" overflow="visible">
        {menuFirst ? menu : null}
        <Box height={top} flexDirection="column">{picture}</Box>{textFoot(ui,caption)}{log}{card}
        {menuFirst ? null : menu}
      </Box>
    }
    const picture = <Svg source={drawn.source} alt={drawn.alt} width={drawn.width} height={drawn.height} />
    lastPictures.set(id,{width:drawn.width,tree:picture})
    // DESIGN §6 rule 5: hover text lives in its own see-through layer over the plain, moving picture.
    const logTopInStage = (drawn.height - captionLimits.pillHeight) / paneRowPx
    const height = Math.ceil(paneRows) + menuRows
    const {pills} = drawn
    const stageWidth = e.props.bodyColumns * cell.width
    const pressPill = (key: string, pill: YardPill, press: () => void, box = pillButtonBox(pill, stageWidth, cell)) => (
      <Box key={`${key}-at`} position="absolute" height={1} {...box}>
        {pillButtons(ui, key, pill.label, box.width, press)}
      </Box>
    )
    const logBox = pills && pillButtonBox(pills.log, stageWidth, cell)
    const notice = note && logBox ? (
      <Box key="yard-note" position="absolute" bottom={0} left={yardCaptionX / pixelsPerColumn} right={logBox.right + logBox.width + 1}
        flexDirection="row" alignItems="flex-end" gap={1}>
        <Box flexDirection="row" flexWrap="wrap" flexShrink={1} minWidth={0} gap={1} backgroundColor={colors.canvas}>
          {said === undefined ? null : <Box flexShrink={1} minWidth={0}><Text dimColor>{said}</Text></Box>}
          {sentSaid === undefined ? null : <Box flexShrink={1} minWidth={0}><Text dimColor>{sentSaid}</Text></Box>}
        </Box>
        {undo}
      </Box>
    ) : null
    return (
      <Box key="project-pane" flexDirection="column" height={fitRows(height,e.props.scroll)} overflow="visible">
        {menuFirst ? menu : null}
        <Box key="stage" position="relative" width={e.props.bodyColumns} height={fitRows(rowsOf(drawn.height, cell),e.props.scroll)} flexShrink={0}>
          {picture}
          {hoverLayer(ui, drawn, drawn.hover)}
          {drawn.copies ? drawn.copies.map(({clash, x, y}, i) => (
            <Box key={`at:yard-copy:${i}`} position="absolute" top={Math.floor(y / cell.height)} left={Math.floor(x / cell.width)}>
              {unseen(Button, `copy:clash:${i}`, pressNames.clash(clash.a, clash.b), NBSP, copy(clash))}
            </Box>
          )) : clashSpots(drawn.scene, yard.clashes, cell).map(spot => (
            <Box key={`at:${spot.key}`} position="absolute" top={spot.row} left={spot.column}>
              {unseen(Button, spot.key, pressNames.clash(yard.clashes[spot.clash]!.a, yard.clashes[spot.clash]!.b), NBSP.repeat(spot.spaces), copy(yard.clashes[spot.clash]))}
            </Box>
          ))}
          {spots.map(spot => (
            <Box key={`at:${spot.key}`} position="absolute" top={spot.row} left={spot.column}>
              {unseen(Button, spot.key, pressNames.decision(yard.decisions.find(one => one.id === spot.decision)?.title ?? spot.decision), NBSP.repeat(spot.spaces), open(spot.decision))}
            </Box>
          ))}
          {pills?.questions.map(pill => 'next' in pill ? pressPill('question-more', pill, () => {
            if (questionPage !== page) return
            questionPage = {list, at: pill.next}
            if (pill.decision === undefined) redraw()
            else open(pill.decision)()
          }) : pressPill(`question:${pill.decision}`, pill, open(pill.decision)))}
          {pills?.snap ? pressPill(CAMERA_PART, pills.snap, shoot) : camera}
          {notice}
          {pills ? pressPill('log', pills.log, () => { logRows.set(id, logTopInStage); redraw() }, logBox)
            : logButton(ui,() => $.ui.invalidate('ui.render'),id,logTopInStage,true,logTopInStage + (menuFirst ? menuRows : 0),true)}
          {card === null || place === undefined ? null : <Box key="ticket-at" position="absolute" top={place.row} left={place.column}>{card}</Box>}
        </Box>
        {menuFirst ? null : menu}
      </Box>
    )
  }).catch(($, e) => {
    const { Text } = $.ui.resolve(e)
    const { tree, stale } = recoverPicture('oh-my-clawd', e.surface, e.props)
    if (stale) void refresh($)
    return tree ?? <Text>{mod.unavailable}</Text>
  })

  on('ui.render', { component: 'Pane', requestId: CREW_PANE }, async ($, e) => {
    const paint = wakePainter($, crewPaneFor)
    noteSeen(true)
    const ui = $.ui.resolve(e)
    const { Box, Text, Button, Input, Svg } = ui
    if (e.surface === 'terminal') return <Text>{mod.terminal}</Text>
    const viewport = trackViewport(CREW_PANE, e.surface, e.props)
    const { bodyColumns, scroll } = viewport()
    const walk = await renderReplay($, replayState, CREW_PANE, ui, bodyColumns, pixelsPerColumn, scroll)
    if (walk) return walk
    await enterSeat($,CREW_PANE,both => enterPane(CREW_PANE,both))
    const snapshot=await snapshotFor($, CREW_PANE, lastPictures, pictureHomes, read)
    if (!snapshot) return fittingPicture(CREW_PANE, viewport().bodyColumns) ?? <Text>{mod.unavailable}</Text>
    const notice = readNoticeFor(ui, snapshot)
    if (notice !== undefined && !snapshot.setup && !snapshot.decisions.some(one => one.id === 'setup-role')) {
      lastPictures.set(CREW_PANE,{width:slotWidth(viewport().bodyColumns, pixelsPerColumn),tree:notice})
      return notice
    }
    const redraw = () => { try { $.ui.invalidate('ui.render') } catch {} }
    const now = await pictureNow($), yard = pictureYardAt($, snapshot, now, read)
    e = { ...e, props: viewport() }
    const slot = slotWidth(e.props.bodyColumns, pixelsPerColumn)
    const motionAt = paneTime(moves, now)
    const drawn = paint(yard, slot, crewContextsFor(yard), motionAt, now)
    const paneRows = drawn.paneHeight / paneRowPx
    const selected = [...drawn.chats, ...drawn.more?.chats ?? []].find(one => one.id === crewSelected)
    const root = drawn.chats.find(one => one.root)
    const select = (id: string) => {
      crewSelected = crewSelected === id ? undefined : id
      crewNote = undefined
      redraw()
    }
    const save = (input: unknown, step?: 'approvals') => {
      void recordSetup($, input, step, repoForYard(yard)).then(saved => {
        crewNote = saved ? crewWords.saved : crewWords.setupFailed
        redraw()
      }).catch(() => { crewNote = crewWords.setupFailed; redraw() })
    }
    const promote = async () => {
      const target = (yard.roster?.actors ?? yard.actors).find(a => a.session === selected?.session && a.kind !== 'agent')
      const saved = target?.session !== undefined && await promoteOrchestrator($, { session: target.session, name: target.name }, repoForYard(yard)).catch(() => false)
      crewNote = saved && target !== undefined ? crewWords.promoted(target.name) : crewWords.promoteFailed
      redraw()
    }
    const cell = { width: pixelsPerColumn, height: paneRowPx }
    // T492: "+N more" opens the chats it hides, waiting first, on the Tickets list card (in words, as more rows); a row selects its chat.
    if (!drawn.more) { crewList = false; crewPage = undefined }
    const toggleList = () => { crewList = !crewList; crewPage = undefined; redraw() }
    const pageList = (next?: ListPage) => () => { if (crewList) { crewPage = next; redraw() } }
    const picture = drawn.kind === 'svg'
      ? <Svg source={drawn.source} alt={crewWords.header} width={drawn.width} height={drawn.height} />
      : crewWordList(ui, drawn, e.props.bodyColumns, pixelsPerColumn, motionAt, select, crewList, toggleList)
    lastPictures.set(CREW_PANE,{width:drawn.kind==='svg' ? drawn.width : slot,tree:picture})
    const listed = crewList && drawn.kind === 'svg' && drawn.more?.box ? placeCrewList(drawn.more.box, drawn.more.chats.map(chat => ({ id: chat.id, text: crewStopText(chat) })),
      cell, { x: 0, y: 0, w: drawn.width, h: drawn.height }, [{ x: 0, y: 0, w: drawn.width, h: paneRowPx }], crewPage) : undefined
    const listBox = listed && { x: listed.bounds.left * cell.width, y: listed.bounds.top * cell.height, w: listed.bounds.width * cell.width, h: listed.bounds.height * cell.height }
    const listArt = listed && drawn.kind === 'svg' ? paintPaneArt({ source: drawn.source, inset: 0, width: drawn.width, height: drawn.height, top: 0 },
      overlayCardArt({ frame: { ...listBox!, y: listBox!.y + paneRowPx / 2, h: listBox!.h - paneRowPx }, lane: 0, soft: softRows(listed.rows, listed.bounds.top + 1, cell), cell: cell.width })) : undefined
    const setup = <Button key="crew:setup" label={setupOpen ? crewWords.closeSetup : crewWords.setup}
      onPress={() => { setupOpen = !setupOpen; crewNote = undefined; redraw() }} />
    return (
      <Box key="project-pane" flexDirection="column" minHeight={paneRows} overflow="visible">
        {drawn.kind === 'words' || setupOpen ? <Box flexDirection="row">{setup}</Box> : null}
        {!setupOpen ? null : (
          <Box key="crew:form" flexDirection="column">
            {yard.setup?.role || yard.decisions.some(one => one.id === 'setup-role') ? <Box flexDirection="column">
              {(['role', 'git'] as const).filter(key => key !== 'git' || yard.setup?.git !== undefined).map(key =>
                <Box key={key} flexDirection="column"><Text>{guidedWords[key].title}</Text>
                  <Box flexDirection="row">{guidedWords[key].options.map(value =>
                    <Button key={value} label={value} variant={yard.setup?.[key] === value ? 'primary' : 'secondary'} onPress={() => save({ [key]: value })} />)}</Box>
                </Box>)}
              <Input key="crew:project" label={guidedWords.project} value={yard.setup?.project ?? ''} submitLabel={crewWords.save} onSubmit={project => save({ project })} />
            </Box> : null}
            <Text>{crewWords.setupSteer}</Text>
            <Box flexDirection="row" gap={1}>
              <Button key="crew:steer:yes" label={crewWords.steerHere} variant={root?.here === true ? 'primary' : 'secondary'} onPress={() => save({ steer: true })} />
              <Button key="crew:steer:no" label={crewWords.steerNamed} variant={root?.here === false ? 'primary' : 'secondary'} onPress={() => save({ steer: false })} />
            </Box>
            {yard.setup?.role && yard.setup?.lanes?.length ? <Button key="crew:assemble" label={guidedWords.crew.options[0]} variant={yard.setup.crew === guidedWords.crew.options[0] ? 'primary' : 'secondary'}
              onPress={() => save({ crew: guidedWords.crew.options[0] })} /> : null}
            <Input key="crew:lanes" label={crewWords.setupLanes} value={yard.setup?.lanes?.join(', ') ?? ''} submitLabel={crewWords.save} onSubmit={value => save({ lanes: value.split(',').map(one => one.trim()) })} />
            <Input key="crew:release" label={yard.setup?.role ? guidedWords.delivery.title : crewWords.setupRelease} value={yard.setup?.release ?? ''} submitLabel={crewWords.save} onSubmit={value => save({ release: value.trim() || null })} />
            <Button key="crew:no-release" label={crewWords.noRelease} onPress={() => save({ release: null })} />
            <Text>{setupWords.approvals}</Text>
            <Text>{setupWords.approvalDetail}</Text>
            <Text>{setupWords.approvalLimits}</Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={setupChoiceGapColumns}>
              {approvalChoices.filter(one => one.value || !yard.setup?.approvals).map(({ key, label, value }) =>
                <Button key={`crew:approvals:${key}`} label={label} variant={value === (yard.setup?.approvals ?? 'none') ? 'primary' : 'secondary'}
                  onPress={() => save({ approvals: value }, 'approvals')} />)}
            </Box>
          </Box>
        )}
        {crewNote === undefined ? null : <Text>{crewNote}</Text>}
        {selected === undefined ? null : (
          <Box flexDirection="row" flexWrap="wrap" gap={1}>
            <Text>{crewStopText(selected)}</Text>
            {selected.root || selected.session === undefined ? null : <Button key="crew:promote" label={noDrift.promote} onPress={promote} />}
          </Box>
        )}
        {drawn.kind === 'words' ? picture : (
          <Box key="crew:map" position="relative" width={e.props.bodyColumns} height={rowsOf(drawn.height, cell)} flexShrink={0}>
            {listArt ? <Svg source={listArt.source} alt={crewWords.header} width={drawn.width} height={drawn.height} /> : picture}
            {listArt?.layer ? <Box key="crew:list-art" position="absolute" top={0} left={0}><Svg source={listArt.layer} alt={crewWords.header} width={drawn.width} height={drawn.height} /></Box> : null}
            {hoverLayer(ui, drawn, listBox ? hoverOutside(drawn.hover, listBox) : drawn.hover)}
            {setupOpen ? null : <Box position="absolute" top={0} right={0}>{setup}</Box>}
            {drawn.stops.map(({ chat, textX, labels, room }) => {
              const top = Math.max(0, Math.round(labels[0].y / cell.height) - 1), left = Math.floor(textX / cell.width), spaces = spacesFor(room)
              // Under the open list a chat's press steps aside: the list's rows take the presses there.
              if (listBox && outsideTicketOverlay({ x: left * cell.width, y: top * cell.height, w: UNSEEN.base + UNSEEN.perSpace * spaces, h: cell.height }, listBox)) return null
              return <Box key={`crew:at:${chat.id}`} position="absolute" top={top} left={left}>
                {unseen(Button, `crew:stop:${chat.id}`, crewStopText(chat), NBSP.repeat(spaces), () => select(chat.id))}
              </Box>
            })}
            {drawn.more?.box ? <Box key="crew:more" position="absolute" top={Math.floor(drawn.more.box.y / cell.height)} left={Math.floor(drawn.more.box.x / cell.width)}>
              {unseen(Button, 'crew:more', pressNames.chats(drawn.more.text), NBSP.repeat(spacesFor(drawn.more.box.w)), toggleList)}
            </Box> : null}
            {listed ? <Box key="crew:list" position="absolute" left={listed.bounds.left} top={listed.bounds.top} width={listed.bounds.width} height={listed.bounds.height} flexShrink={0}>
              {listed.rows.map((row, index) => {
                const inset = 1 + listed.bounds.paddingX, width = listed.bounds.width - 2 * inset
                return <Box key={row.key} position="absolute" top={1 + index} left={inset} width={width} height={1} flexShrink={0}>
                  <Text>{row.text}</Text>
                  {row.chat === undefined && row.more === undefined ? null : <Box position="absolute" top={0} left={0}>
                    {unseen(Button, row.key, row.more?.next ? pressNames.chats(row.text) : row.text, NBSP.repeat(spacesFor(width * cell.width)),
                      row.more ? pageList(row.more.next) : () => select(row.chat!))}
                  </Box>}
                </Box>
              })}
            </Box> : null}
          </Box>
        )}
      </Box>
    )
  }).catch(($, e) => {
    const { Text } = $.ui.resolve(e)
    const { tree, stale } = recoverPicture(CREW_PANE, e.surface, e.props)
    if (stale) void refresh($)
    return tree ?? <Text>{mod.unavailable}</Text>
  })

  // Slice 2: the Tickets tab, from the same Yard as the Yard tab (D7). Hidden, it is not drawn (engine test 5);
  // shown, it reads the Yard as it is now. A press on a car selects it and shows its facts at its lane.
  on('ui.render', { component: 'Pane', requestId: TICKETS_PANE }, async ($, e) => {
    const paint = wakePainter($, ticketsPaneFor)
    noteSeen()
    const ui = $.ui.resolve(e)
    const { Box, Text, Svg, Button, Link } = ui
    if (e.surface === 'terminal') return <Text>{mod.terminal}</Text>
    const viewport = trackViewport(TICKETS_PANE, e.surface, e.props)
    const { bodyColumns, scroll } = viewport()
    if (replayState.visit && replayState.owner === TICKETS_PANE) {
      const seen = read()
      if (seen) seatedList(seen)
    }
    const walk = await renderReplay($, replayState, TICKETS_PANE, ui, bodyColumns, pixelsPerColumn, scroll)
    if (walk) return walk
    await enterSeat($,TICKETS_PANE,both => enterProjectPane(TICKETS_PANE,both))
    const snapshot=await snapshotFor($, TICKETS_PANE, lastPictures, pictureHomes, read)
    if (!snapshot) return fittingPicture(TICKETS_PANE, viewport().bodyColumns) ?? <Text>{mod.unavailable}</Text>
    const notice = readNoticeFor(ui, snapshot)
    if (notice !== undefined) {
      lastPictures.set(TICKETS_PANE,{width:slotWidth(viewport().bodyColumns, pixelsPerColumn),tree:notice})
      return notice
    }
    const now = await pictureNow($), yard = pictureYardAt($, snapshot, now, read)
    e = { ...e, props: viewport() }
    const slot = slotWidth(e.props.bodyColumns, pixelsPerColumn)
    const entries=readLog(), caption=currentCaption(yard,entries,now)
    if (caption.dimAt!==undefined && now<caption.dimAt) wake($,caption.dimAt)
    const logTop=logRows.get(TICKETS_PANE)
    if (logTop!==undefined) {
      seatedList(yard)
      return openedLog(ui,() => $.ui.invalidate('ui.render'),TICKETS_PANE,logTop,yard,slot,entries,caption,now,e.props.scroll)
    }
    const laneCount=ticketLaneCount(yard)
    // T559: a chosen Full gives way while this width cannot draw it, and is back when it can; only the person's press is kept.
    const onlySmall=onlySmallFits(yard,slot,laneCount)
    const folded=fold.folded(autoFoldTickets(yard,slot,laneCount,onlySmall)) || onlySmall
    const chosen = yard.tickets?.list.find(one => one.id === pressedCar.id && one.state !== 'dropped')
    // T492: the ticket's id and title, for the name a screen reader gives the press over its car.
    const ticketNameOf = (id: string) => { const ticket = yard.tickets?.list.find(one => one.id === id); return ticket ? ticketName(ticket) : id }
    const droppedPick = chosen === undefined && pressedCar.id !== undefined
    if (droppedPick) {
      // A dropped pick loses its pill, not the list that is open beside it.
      pressedCar.select(undefined, false, pressedCar.list)
    }
    const listBoard = !!yard.tickets?.isOn
    // T549: under the board's width the side board stands in, and no Small/Full pill is drawn.
    const sideBoard = slot < TICKET_GRID_MIN
    if (!listBoard) seatedList(yard)
    const view = viewOf(e.props.scroll)
    const shownRows = view?.rows
    const waits = chosen === undefined ? undefined : ticketWaitFor(yard, chosen)
    const answeringTicket = pressedCar.answering(waits?.id)
    const hold = pendingPress()
    const choices = hold === undefined && waits && !pressCounts(waits.id) ? waits.options ?? [] : []
    // T566: every open ask a chat filed can be cleared here, old or not.
    const clears = hold === undefined && waits !== undefined && !pressCounts(waits.id) && clearOffer(waits, yard) !== undefined
    const columns = Math.floor(e.props.bodyColumns)
    const gutter = Math.ceil(ticketFacts.gutterPx / pixelsPerColumn)
    const factsWidth = Math.max(1, columns - 2 * gutter)
    const controls = ticketControls(choices, !!chosen, !!hold, clears)
    const replay = replayForTickets(yard, now, moves)
    const cell = { width: pixelsPerColumn, height: paneRowPx }
    const sentSaid = hold === undefined ? bandNote(Date.now()) : holdingSaid(hold)
    const facts = chosen && ticketDetailsOf(chosen, yard.at, waits, replay.workers.get(chosen.id)?.rider, true)
    const protectedPill = (width: number, y: number, row: number) => {
      const x = columns * pixelsPerColumn - Math.round(captionLimits.right / pixelsPerColumn) * pixelsPerColumn
      const hitWidth = Math.ceil(width / pixelsPerColumn) * pixelsPerColumn
      return [{ x: slot - captionLimits.right - width, y, w: width, h: captionLimits.pillHeight },
        { x: x - hitWidth, y: row * paneRowPx, w: hitWidth, h: paneRowPx }]
    }
    // The Log pill under the last stage, and Small at the top while it shows: no card covers them.
    const protectedFor = (priorRows: number, footTop: number) => {
      const pills = protectedPill(captionLimits.pillWidth, (priorRows + footTop) * paneRowPx, priorRows + Math.round(footTop))
      if (listBoard && !sideBoard && !onlySmall) pills.push(...protectedPill(ticketFold.pillWidth, folded ? paneRowPx : 0, folded ? ticketCard.compactPillRow : 0))
      return pills
    }
    // T469: the one tall card: its rows, its pill row, and its place on the pictures as they stand (the track does not drop for it).
    const tallRows = chosen && facts && ticketOverlayRows(chosen, facts, yard.lanes.find(lane => lane.id === chosen.lane)?.name ?? ticketTab.noLane, yard.at, waits, true)
    const tallPills = tallControls(waits?.link === undefined ? undefined : askLink(waits.asks, 'card'), !!hold, clears)
    const tallFor = (layers: TicketPicture[], paneHeight: number) => {
      const picture = layers.find(layer => layer.cardTarget)
      if (!tallCards || !picture || !tallRows) return undefined
      const last = layers.at(-1)!, priorRows = last.top / paneRowPx
      const boardEnd = fitRows(Math.max(paneHeight / paneRowPx, priorRows + rowsOf(last.height, cell)), e.props.scroll)
      const shown = view && { offset: view.offset, rows: Math.min(view.offset + view.rows, boardEnd) - view.offset }
      const pane = { x: 0, y: (shown?.offset ?? 0) * paneRowPx, w: slot, h: (shown?.rows ?? boardEnd) * paneRowPx }
      return placeTallTicketCard(picture, tallRows, cell, pane, protectedFor(priorRows, last.foot / paneRowPx), tallPills, sentSaid)
    }
    const drawn = paint(yard, slot, paneTime(moves,now), chosen?.id,
      shownRows === undefined ? undefined : Math.max(0, shownRows - ticketRoomRows) * paneRowPx,folded,caption,
      { reissue: true, sheet: answeringTicket, replay, onlySmall, card: facts && { cell, facts, controls, view, note: sentSaid, anchor: pressedCar.anchor,
        ...(tallCards ? { tall: (pictures: TicketPicture[], paneHeight: number) => tallFor(pictures, paneHeight) !== undefined } : {}) } })
    const tallPlan = drawn.kind !== 'words' && drawn.tall ? tallFor(drawn.kind === 'stack' ? drawn.pictures : [drawn], drawn.paneHeight) : undefined
    const paneRows = drawn.paneHeight / paneRowPx
    const redraw = (): void => {
      try {
        $.ui.invalidate('ui.render')
      } catch {}
    }
    // T158: like the Log pill, the word is drawn centred in the SVG glass pill; a row of unseen Buttons covers it.
    const foldCols = Math.ceil(ticketFold.pillWidth/pixelsPerColumn)
    const foldButton = <Box key="fold-at" position="absolute" top={folded ? ticketCard.compactPillRow : 0} right={Math.round(captionLimits.right/pixelsPerColumn)} width={foldCols} flexDirection="row">
      {Array.from({length:foldCols},(_,i) => {
        const press = () => { pressedCar.closeList(); fold.press(folded); redraw() }
        return i === 0 ? unseen(Button, 'fold', folded ? ticketFold.full : ticketFold.compact, NBSP, press) : <Button key={'fold-'+i} plain label={' '} onPress={press}/>
      })}
    </Box>
    const select = (id: string, toggle = true, from?: string) => () => {
      pressedCar.select(id, toggle, from)
      redraw()
    }
    // T326: the open list is state, the stage and optional lane its count key names. A press on the count of a list whose
    // card this draw could not show (clipped count, no room) keeps it open rather than closing it unseen.
    const toggleList = (key: string) => () => {
      if (pressedCar.list !== key || listOverlay) pressedCar.toggleList(key)
      listSeats = undefined
      redraw()
    }
    // T558: the last row of a cut list shows the list's next page, as the Yard's "+N more" does its questions.
    const pageList = (key: string, next?: ListPage) => () => {
      pressedCar.pageList(key, next)
      redraw()
    }
    // The pressed car in words, with the answers to what it waits on (held four seconds with Undo, as everywhere).
    const lineFacts = drawn.kind === 'words' && facts ? { ...facts, title: facts.cardTitle } : facts
    const sheetRow = ticketFactsRoom(lineFacts, factsWidth, pixelsPerColumn, sentSaid)
    const factsLine = (key: string, room: number) => chosen && lineFacts &&
      ticketFactsLine(lineFacts, ticketLaneIndex(yard, chosen), { key }, Box, Text, { columns: room, cell: pixelsPerColumn, isHeld: !!hold })
    const sentNote = (width: number) => sentSaid === undefined ? null : (
      <Box width={width} flexShrink={0}><Text dimColor wrap="truncate-end">{sentSaid}</Text></Box>
    )
    // T492: `name`, when given, is what a screen reader says for a press whose words are drawn in the picture; `label` is then its blank.
    const answer = (choice: string | undefined, label: string, suffix: string, name?: string) => chosen && waits &&
      unseen(Button, choice === undefined ? 'car-clear' + suffix : `car:${chosen.id}:${choice}${suffix}`, name, label, () => {
        // T326: an answer pressed outside the open list closes it once the answer is on hold, at the click or when the hold starts later.
        const list = pressedCar.list
        const closeHeld = () => { if (list !== undefined && pressedCar.list === list && pendingPress(waits.id)) { pressedCar.closeList(); redraw() } }
        const held = choice === undefined ? holdClear($, waits.id, repoForYard(yard)) : holdPress($, waits.id, choice, waits.askedByName ?? bandCard.recipient, repoForYard(yard))
        closeHeld()
        held.then(closeHeld, () => {})
      })
    const undo = (label: string, suffix = '', name?: string) => hold && unseen(Button, 'car-undo' + suffix, name, label, () => undoPress($, undefined, repoForYard(yard)).catch(() => {}))
    const controlButton = ({ choice, label }: FactsControl, blank = label, suffix = '', name?: string) => {
      if (choice !== undefined) return answer(choice, blank, suffix, name)
      if (label === ticketTab.hide && chosen) return unseen(Button, `car:${chosen.id}:close${suffix}`, name, blank, select(chosen.id), { role: 'dismiss' })
      if (label === ticketBand.undo) return undo(blank, suffix, name)
      if (label === ticketBand.clearIt) return answer(undefined, blank, suffix, name)
      if (waits?.link !== undefined && label === askLink(waits.asks, 'card')) { const href = waits.link; return unseen(Button, 'car-link' + suffix, name, blank, () => { void openAskLink($, href) }) }
      if (label === ticketTab.details) return unseen(Button, 'car-details' + suffix, name, blank, () => { pressedCar.flipDetails(); redraw() })
      if (label === ticketTab.answer && waits) return unseen(Button, 'car-answer' + suffix, name, blank, () => { pressedCar.openAnswer(waits.id); redraw() })
    }
    // T492: a pill drawn in the picture is covered by one-column presses; the first is named for the pill and draws one blank.
    const pillHit = (button: FactsControl, column: number) => column === 0 ? controlButton(button, NBSP, '', button.label) : controlButton(button, '', `:hit:${column}`)
    const cardDetails = (bounds: ReturnType<typeof nativeCardBox>, footTop: number) => {
      if (!facts || !pressedCar.details) return null
      const room = Math.floor(footTop) - bounds.top - bounds.height
      if (room <= 0) return null
      const lines = ticketDetailLines(facts)
      const lineColumns = lines.slice(0, room).map(line => textColumns(line, pixelsPerColumn))
      const padding = Math.ceil(ticketCard.padX / pixelsPerColumn)
      const width = Math.min(columns - 2 * gutter, Math.max(bounds.width,
        Math.max(...lineColumns) + 2 * padding))
      const textRoom = width - 2 * padding
      const rows = lines.flatMap(line => wrapTicketDetailLine(line, textRoom, pixelsPerColumn))
      const height = Math.min(room, rows.length)
      const shown = rows.slice(0, height)
      if (height < rows.length) shown[height - 1] = endTicketDetailRow(shown[height - 1] ?? '', textRoom, pixelsPerColumn)
      const left = Math.min(bounds.left, columns - gutter - width)
      return <Box key="car-detail-lines" position="absolute" top={bounds.height} left={left-bounds.left} width={width}
        height={height} overflow="hidden" backgroundColor={colors.canvas} paddingLeft={padding} paddingRight={padding} flexDirection="column">
        {shown.map((row, index) => <Text key={'detail:' + index} wrap="truncate-end">{row}</Text>)}
      </Box>
    }
    const cardRow = (plan: TicketCardPlan, footTop: number, expanded: ReturnType<typeof placeTicketOverlay>) => {
      const bounds = nativeCardBox(plan, pixelsPerColumn)
      const { left, top } = bounds
      // Paint the pills above the native canvas fill and below their hitboxes.
      const pillTop = Math.floor(plan.buttons[0]!.y / paneRowPx)
      const pillWidth = Math.ceil(bounds.width * pixelsPerColumn)
      const pillHeight = (plan.buttons[0]!.row + 1 - pillTop) * paneRowPx
      const pills = `<svg xmlns="http://www.w3.org/2000/svg" width="${pillWidth}" height="${pillHeight}" viewBox="${left * pixelsPerColumn} ${pillTop * paneRowPx} ${pillWidth} ${pillHeight}">${ticketCardPills(plan.buttons, pixelsPerColumn)}</svg>`
      return <Box key="selected" position="absolute" {...bounds} overflow="visible" backgroundColor={colors.canvas}>
        <Box position="absolute" top={pillTop-top} left={0}>
          <Svg key="selected-pills" source={pills} alt={hoverAlt} width={pillWidth} height={pillHeight} />
        </Box>
        {expanded?.place !== 'over' && <Box position="absolute" top={plan.row-top} left={plan.column-left} width={plan.words.width} height={1}>
          {nativeTicketFacts(plan.words, { key: 'selected-facts' }, Box, Text)}
        </Box>}
        {plan.note && <Box position="absolute" top={plan.row-top} left={plan.note.column-left} height={1} width={plan.note.columns}>{sentNote(plan.note.columns)}</Box>}
        {plan.buttons.map((button, index) => <Box key={`card-control:${index}`} position="absolute" top={button.row-top} left={button.column-left} width={button.columns} height={1}>
          {/* A long run of spaces can ellipsize over the SVG label. Use empty hits across its width. */}
          {Array.from({ length: button.columns }, (_, column) => <Box key={String(column)} position="absolute" top={0} left={column} width={1} height={1} overflow="hidden">
            {pillHit(button, column)}
          </Box>)}
        </Box>)}
        {!expanded && cardDetails(bounds, footTop)}
      </Box>
    }
    const packed = (plan: PackedFacts, top: number) => (
      <Box key="selected" position="absolute" top={top} left={gutter} width={factsWidth} height={plan.rows} overflow="hidden">
        {plan.showFacts && <Box height={1} flexDirection="row" columnGap={ticketFacts.columnGap}>
          {factsLine('sheet-facts', sheetRow.columns)}
          {sentNote(sheetRow.noteColumns)}
        </Box>}
        {plan.buttons.map((button, index) => (
          <Box key={`sheet-control:${index}`} position="absolute" top={button.row+Number(plan.showFacts)} left={button.column} width={button.columns} height={1}>
            {controlButton(button)}
          </Box>
        ))}
      </Box>
    )
    if (drawn.kind === 'words') {
      seatedList(yard)
      const picture = <Box flexDirection="column">{drawn.lines.map(line => <Text>{line}</Text>)}</Box>
      lastPictures.set(TICKETS_PANE,{width:slot,tree:picture})
      const plan = (facts || controls.length || sentSaid) && packTicketSheet(controls, factsWidth, pixelsPerColumn)
      const top=Math.max(paneRows-1,drawn.lines.length+(plan ? plan.rows : 0))
      return <Box key="project-pane" position="relative" flexDirection="column" overflow="visible">
        <Box minHeight={top} flexDirection="column">{picture}</Box>
        {slot>=TICKET_GRID_MIN && laneCount>0 && yard.tickets?.isOn && !onlySmall ? foldButton : null}
        {textFoot(ui,caption)}{logButton(ui,() => $.ui.invalidate('ui.render'),TICKETS_PANE,top,true)}
        {plan ? packed(plan,top-plan.rows) : null}
      </Box>
    }
    const layers = drawn.kind === 'stack' ? drawn.pictures : [drawn]
    const images = layers.map((p,i) => <Svg key={`picture:${i}`} source={p.source} alt={p.alt} width={p.width} height={p.height} />)
    const layerRows = layers.map(p => rowsOf(p.height,cell))
    const stageTops = layers.map(p => p.top/paneRowPx)
    const footTop=layers.at(-1)!.foot/paneRowPx
    const priorRows=stageTops.at(-1)!
    const boardRows = Math.max(paneRows,priorRows+layerRows.at(-1)!)
    const picture = images.length === 1 ? images[0] : <Box position="relative" height={boardRows} overflow="visible">
      {images.map((image,i) => <Box key={`last:${i}`} position="absolute" top={stageTops[i]} left={0}>{image}</Box>)}
    </Box>
    lastPictures.set(TICKETS_PANE,{width:Math.max(...layers.map(p => p.width)),tree:picture})
    const viewportEnd = view ? Math.min(view.offset+view.rows,fitRows(boardRows,e.props.scroll)) : Infinity
    const visible = view && { offset: view.offset, rows: viewportEnd - view.offset }
    const stages: ReturnType<typeof ticketDetailsFor>[] = layers.map(p => tallPlan ? {} : ticketDetailsFor(p, layers, cell, facts, controls, factsWidth, visible, sentSaid, drawn.answerSheet))
    const edgeIndex = stages.findIndex(stage => stage.sheet?.outsideBand)
    const edgeSheet = edgeIndex < 0 ? undefined : stages[edgeIndex].sheet
    const edgeTop = edgeSheet ? stageTops[edgeIndex] + edgeSheet.top : 0
    // The last stage paints the edge sheet before Log. Keep its position in pane rows for sizing.
    const boardEnd = fitRows(edgeSheet ? Math.max(boardRows, edgeTop + edgeSheet.rows) : boardRows, e.props.scroll)
    const protectedPills = protectedFor(priorRows, footTop)
    const pillIndex = stages.findIndex(stage => stage.card !== undefined)
    const pane = { x: 0, y: (visible?.offset ?? 0) * paneRowPx, w: slot, h: (visible?.rows ?? boardEnd) * paneRowPx }
    const detailRows = chosen && facts && ticketOverlayRows(chosen, facts, yard.lanes.find(lane => lane.id === chosen.lane)?.name ?? ticketTab.noLane, yard.at, waits)
    // T377: a ticket shown with the bottom sheet opens the same card above the sheet, else main's plain lines.
    const sheetIndex = stages.findIndex(stage => stage.sheet)
    const sheetAt = sheetIndex < 0 ? undefined : stages[sheetIndex].sheet!
    const sheetTop = sheetAt && stageTops[sheetIndex] + sheetAt.top
    const sheetOverlay = pressedCar.details && detailRows && sheetAt && sheetTop !== undefined ? placeSheetOverlay(
      { left: gutter, top: sheetTop, buttonsTop: sheetTop + Number(sheetAt.showFacts) + Math.min(...sheetAt.buttons.map(button => button.row)) },
      detailRows, cell, pane, protectedPills) : undefined
    const detailsOverlay = pressedCar.details && detailRows && pillIndex >= 0 ? placeTicketOverlay(layers[pillIndex], stages[pillIndex].card!,
      detailRows, cell, pane, protectedPills) : sheetOverlay
    // T538: every count opens its list, on Small too. There, and on the side board (T549), check that the list fits before putting a
    // Button over the count's hint.
    const checksFit = folded || sideBoard
    const listFor = (layer: TicketPicture, spot: TicketSpot) => {
      const hits = layer.scene.buttonScene ?? layer.scene
      const open = spot.key === pressedCar.list
      const list = foldedTicketsFor(yard, hits, spot.key, open ? replay.workers : undefined)
      if (open) {
        const part = hits.parts.find(part => part.id === spot.key)!
        listSeats = { key: spot.key, part, seats: cellTickets(yard, part).length - list.length }
      }
      const anchor = carSpotBox(spot, cell)
      anchor.y += layer.top
      // A pane scrolled over a tiny car's edge still shows its list; with less than a row of the count in view there is none.
      const visibleTop = Math.max(anchor.y, pane.y), visibleEnd = Math.min(anchor.y + anchor.h, pane.y + pane.h)
      if (visibleEnd - visibleTop < cell.height) return undefined
      anchor.y = visibleTop
      anchor.h = visibleEnd - visibleTop
      const buttonOverhang = Math.max(0, UNSEEN.base + UNSEEN.perSpace - cell.width)
      const obstacles = [{ x: 0, y: 0, w: slot, h: paneRowPx },
        ...protectedPills.map(box => ({ ...box, w: box.w + buttonOverhang })), ...(tallPlan ? [tallPlan.frame] : [])]
      for (const [i, { card, sheet }] of stages.entries()) {
        const y = layers[i].top
        if (card) {
          obstacles.push({ ...card.frame, y: y + card.frame.y })
          for (const button of card.buttons) obstacles.push({ x: button.column * cell.width,
            y: y + button.row * cell.height, w: button.columns * cell.width, h: cell.height })
        }
        if (sheet) obstacles.push({ x: gutter * cell.width, y: y + sheet.top * cell.height,
          w: factsWidth * cell.width, h: sheet.rows * cell.height })
      }
      // Each id takes its own car's ink (src/draw/index.ts paintSmallCar).
      const inkOf = (t: Ticket) => { const state = ticketCarState(yard, t); return state ? neonInk[state] : neonLaneColor(ticketLaneIndex(yard, t)) }
      // One row fits a single ticket. Longer lists need at least one ticket and the remaining count.
      const placed = open ? placeTicketList(anchor, list, cell, pane, obstacles, inkOf, pressedCar.page)
        : placeTicketList(anchor, list.slice(0, 2), cell, pane, obstacles)
      if (!placed?.rows.some(row => row.ticket !== undefined)) return undefined
      return { ...placed, lane: ticketLaneIndex(yard, list[0]!) }
    }
    // A clipped count keeps its open list until it returns. A missing count closes it.
    const listOverlay = pressedCar.list === undefined || !listBoard ? undefined : (() => {
      const namesLane = (key: string) => key.split(':').length > 2
      let isOtherForm = false
      for (const layer of layers) {
        const hits = layer.scene.buttonScene ?? layer.scene
        const spots = ticketListSpots(hits, cell), spot = spots.find(spot => spot.key === pressedCar.list)
        if (spot) return listFor(layer, spot)
        isOtherForm ||= spots.some(spot => namesLane(spot.key) !== namesLane(pressedCar.list!))
      }
      // T549: the side board changes form as the pane's height changes. A list of the other form waits for its own
      // board to come back, as it did while the pane was narrow, and closes once its cell no longer folds.
      // T559: a chosen Full comes back when it fits, so its list waits for it too.
      if ((sideBoard || onlySmall && !fold.folded(true)) && isOtherForm) seatedList(yard)
      else pressedCar.closeList()
    })()
    // T469: presses under the tall card step aside, as under the Details card (its frame has half a row above and below its rows).
    const tallOverlay = tallPlan && { bounds: { left: tallPlan.left, top: tallPlan.top - .5, width: tallPlan.columns, height: tallPlan.rows.length + 1 } }
    const overlay = tallOverlay ?? detailsOverlay ?? listOverlay
    const shownList = detailsOverlay ?? listOverlay
    const presses = (picture: TicketPicture, hover: string, covered?: string[]) => {
      const openList = !listBoard ? undefined : (key: string, spot: TicketSpot) => {
        if (!checksFit) return toggleList(key)
        const fits = key === pressedCar.list ? listOverlay : listFor(picture, spot)
        return fits ? toggleList(key) : undefined
      }
      if (!overlay) return { below: ticketButtons(picture.scene, cell, select, Box, Button, covered, openList, ticketNameOf), above: [] }
      const { left, top, width, height: overlayRows } = overlay.bounds
      const localTop = top - picture.top / paneRowPx
      const clipTop = Math.floor(localTop)
      const clip = { x: left, y: clipTop, w: width, h: Math.ceil(localTop + overlayRows) - clipTop }
      const buttons = new Map<ReturnType<typeof Button>, ButtonProps>()
      const box = (props: BoxProps) => {
        const button = buttons.get(props.children as ReturnType<typeof Button>)!
        const x = Number(props.left), y = Number(props.top)
        // The clip needs whole cells. The Button still sets its own hit width inside it.
        const width = Math.ceil((UNSEEN.base + UNSEEN.perSpace * blankOf(button).length) / pixelsPerColumn)
        const outside = outsideTicketOverlay({ x, y, w: width, h: 1 }, clip)
        if (!outside) return Box(props)
        const { key, ...buttonProps } = button
        return <Box key={props.key} position="absolute" top={props.top} left={props.left}>
          {outside.map(({ x: left, y: top, w, h: tall }, index) => <Box key={String(index)} position="absolute"
            top={top-y} left={left-x} width={w} height={tall} overflow="hidden">
            <Box position="absolute" top={y-top} left={x-left} width={width}>
              {/* T492: called, not written as JSX, so the named Button keeps its blank as its children. */}
              {Button({ ...buttonProps, key: index === 0 ? key : `${key}:clip:${index}` })}
            </Box>
          </Box>)}
        </Box>
      }
      const button = (props: ButtonProps) => {
        const made = Button(props)
        buttons.set(made, props)
        return made
      }
      // T326: blank board space is outside the open list, so a press there closes it, cut around the card like
      // every car press. The hits sit above the stage pictures (a picture takes every press beneath it, P46 and
      // P66) and below the cars' own presses. The last stage also covers the pane's rows under its picture.
      // They leave the cells of the hover hints, so the hints keep the pointer (P45), and each run is clipped to
      // whole cells so it reaches the pane's right edge. Runs under the edge sheet go above its cover.
      const pictureRows = rowsOf(picture.height, cell)
      const last = picture === layers.at(-1)
      const blankRows = overlay !== listOverlay ? 0 : last ?
        Math.max(pictureRows, boardEnd - Math.floor(picture.top / paneRowPx)) : pictureRows
      const closeBlank = () => { pressedCar.closeList(); redraw() }
      const hints = [...hover.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"[^>]*pointer-events="all"/g)]
        .map(match => match.slice(1).map(Number))
      const edgeRow = last && edgeSheet ? edgeTop - priorRows : Infinity
      const edgeColumns = last && edgeWidth ? Math.ceil(edgeWidth / pixelsPerColumn) : 0
      const kind = (row: number, column: number) => hints.some(([x, y, w, h]) => x < (column + 1) * pixelsPerColumn &&
        x + w > column * pixelsPerColumn && y < (row + 1) * paneRowPx && y + h > row * paneRowPx) ? 'hint' :
        row >= edgeRow && row < edgeRow + edgeSheet!.rows && column < edgeColumns ? 'edge' : 'board'
      const below: ReturnType<typeof Box>[] = [], above: ReturnType<typeof Box>[] = []
      for (let row = 0; row < blankRows; row++) {
        for (let start = 0, end = 1; start < columns; start = end++) {
          const run = kind(row, start)
          while (end < columns && kind(row, end) === run) end++
          if (run === 'hint') continue
          const spaces = Math.max(1, Math.ceil(((end - start) * pixelsPerColumn - UNSEEN.base) / UNSEEN.perSpace))
          const key = `blank:${row}:${start}`;
          (run === 'edge' ? above : below).push(<Box key={key} position="absolute" top={0} left={0} width={end} height={row + 1} overflow="hidden">
            {box({ key, position: 'absolute', top: row, left: start,
              children: unseen(button, key, pressNames.closeList, NBSP.repeat(spaces), closeBlank) })}
          </Box>)
        }
      }
      return { below: [...below, ...ticketButtons(picture.scene, cell, select, box, button, covered, openList, ticketNameOf)], above }
    }
    const edgeWidth = edgeSheet && (() => {
      const wordsWidth = facts && edgeSheet.showFacts ? ticketFactsRuns(facts, ticketLaneIndex(yard, chosen!), sheetRow.columns, pixelsPerColumn, false, !!hold).width : 0
      const noteWidth = edgeSheet.showFacts && sentSaid ? sheetRow.noteColumns + ticketFacts.columnGap : 0
      const used = Math.min(factsWidth, Math.max(wordsWidth + noteWidth, ...edgeSheet.buttons.map(button => button.column + button.columns)))
      return Math.min(slot, Math.ceil((gutter + used)*pixelsPerColumn) + ticketLane.insetPx + ticketCard.padX)
    })()
    const edgeArt = edgeSheet && edgeWidth && (() => {
      const lane = layers[edgeIndex].selectedBand!.lane
      const width = edgeWidth
      const height = edgeSheet.rows * paneRowPx
      const source = drawTicketSheet(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"></svg>`,
        width, { top: ticketFacts.edgePx / 2, bottom: height, lane }, height)
      return <Box key="sheet-edge" position="absolute" top={edgeTop-priorRows} left={0}><Svg source={source} alt={hoverAlt} width={width} height={height} /></Box>
    })()
    let overlayCard
    // T469: the "+N more" list lies in the tall card's frame, half a row inside its bounds, each ticket on a soft row.
    const listFrame = shownList === listOverlay && listOverlay ? { x: listOverlay.bounds.left * cell.width, y: (listOverlay.bounds.top + .5) * paneRowPx,
      w: listOverlay.bounds.width * cell.width, h: (listOverlay.bounds.height - 1) * paneRowPx } : undefined
    try {
      if (shownList && listFrame) {
        const inset = 1 + shownList.bounds.paddingX, rowWidth = shownList.bounds.width - 2 * inset
        const { left, top, width, height } = shownList.bounds
        overlayCard = <Box key="car-detail-card" position="absolute" left={left} top={top} width={width} height={height} flexShrink={0}>
          {shownList.rows.map((row, index) => row.ticket !== undefined ? (
            <Box key={row.key} position="absolute" top={1 + index} left={inset} width={rowWidth} height={1} flexShrink={0}>
              <Text><Text color={row.ink}>{row.ticket}</Text>{row.text.slice(row.ticket.length)}</Text>
              <Box position="absolute" top={0} left={0}>
                {unseen(Button, row.key, pressNames.ticket(ticketNameOf(row.ticket)), NBSP.repeat(spacesFor(rowWidth * cell.width)), select(row.ticket, false, pressedCar.list))}
              </Box>
            </Box>
          ) : row.more === undefined ? null : (
            <Box key="list-more" position="absolute" top={1 + index} left={inset} width={rowWidth} height={1} flexShrink={0}>
              <Text>{row.text}</Text>
              <Box position="absolute" top={0} left={0}>
                {unseen(Button, row.key, row.more.next ? pressNames.list : row.text, NBSP.repeat(spacesFor(rowWidth * cell.width)), pageList(pressedCar.list!, row.more.next))}
              </Box>
            </Box>
          ))}
        </Box>
      } else if (shownList) {
        const rowWidth = shownList.bounds.width - 2 * (1 + shownList.bounds.paddingX)
        overlayCard = <Box key="car-detail-card" position="absolute" {...shownList.bounds} flexDirection="column" flexShrink={0}
          borderStyle="single" borderColor={colors.line} backgroundColor={colors.canvas}>
          {shownList.rows.map(row => row.ticket !== undefined ? (
            <Box key={row.key} position="relative" width={rowWidth} height={1} flexShrink={0}>
              <Text><Text color={row.ink}>{row.ticket}</Text>{row.text.slice(row.ticket.length)}</Text>
              <Box position="absolute" top={0} left={0}>
                {unseen(Button, row.key, pressNames.ticket(ticketNameOf(row.ticket)), NBSP.repeat(spacesFor(rowWidth * cell.width)), select(row.ticket, false, pressedCar.list))}
              </Box>
            </Box>
          ) : (
            <Text key={row.key} color={row.tone ? colors.muted : colors.text} bold={row.bold}
              size={row.tone === 'footnote' ? 'footnote' : undefined}>
              {row.answer ? <Text bold>{row.answer}</Text> : null}{row.text.slice(row.answer?.length ?? 0)}
            </Text>
          ))}
        </Box>
      }
    } catch (error) {
      // A list card that fails to build closes, so the next draw doesn't bring it back unasked.
      if (shownList && shownList === listOverlay) pressedCar.closeList()
      throw error
    }
    // T469: the tall card. Its words are native, line by line; its frame, soft answer boxes, pills and pointer are in the picture.
    // During the 4 s hold the pressed answer keeps its box with an amber edge, the others lose theirs and their words go muted.
    const heldChoice = hold && waits && hold.id === waits.id ? hold.choice : undefined
    const pressable = choices.length > 0
    const tallSoft = tallPlan ? softRows(tallPlan.rows, tallPlan.top, cell)
      .filter(span => pressable || span.key === `outcome:${heldChoice}`) : []
    const tallArt = tallPlan ? overlayCardArt({ frame: tallPlan.frame, lane: tallPlan.lane, soft: tallSoft, held: heldChoice && `outcome:${heldChoice}`,
      pills: tallPlan.buttons, cell: cell.width, pointer: tallPlan.pointer }) : ''
    const overlayArt = tallArt + (listFrame && listOverlay ? overlayCardArt({ frame: listFrame, lane: listOverlay.lane,
      soft: softRows(listOverlay.rows, listOverlay.bounds.top + 1, cell), cell: cell.width }) : '')
    const tallCard = tallPlan && (() => {
      const { left, top, columns: width, inset, rows, buttons, note } = tallPlan
      const room = width - 2 * inset
      return <Box key="car-detail-card" position="absolute" top={top} left={left} width={width} height={rows.length} flexShrink={0}>
        {rows.flatMap((row, index) => {
          if (row.key.startsWith('pills:')) return [
            ...buttons.map((button, b) => <Box key={`tall-pill:${b}`} position="absolute" top={index} left={button.column - left} width={button.columns} height={1}>
              {Array.from({ length: button.columns }, (_, column) => <Box key={String(column)} position="absolute" top={0} left={column} width={1} height={1} overflow="hidden">
                {pillHit(button, column)}
              </Box>)}
            </Box>),
            ...(note ? [<Box key="tall-note" position="absolute" top={index} left={note.column - left} width={note.columns} height={1}>{sentNote(note.columns)}</Box>] : []),
          ]
          const choice = row.key.startsWith('outcome:') ? row.key.slice('outcome:'.length, row.key.lastIndexOf(':')) : undefined
          if (choice !== undefined) {
            const line = Number(row.key.slice(row.key.lastIndexOf(':') + 1))
            const ink = heldChoice === undefined || heldChoice === choice ? neonInk.wait : colors.muted
            return [
              <Box key={row.key} position="absolute" top={index} left={inset} width={room} height={1}>
                <Text color={colors.text} wrap="truncate-end">{row.answer ? <Text bold color={ink}>{row.answer}</Text> : null}{row.text.slice(row.answer?.length ?? 0)}</Text>
              </Box>,
              // One unseen Button over the whole soft box, line by line (P115: the words stay outside it).
              ...(pressable ? [<Box key={`${row.key}:press`} position="absolute" top={index} left={1}>
                {answer(choice, NBSP.repeat(spacesFor((width - 2) * pixelsPerColumn)), line ? `:line:${line}` : '', row.text)}
              </Box>] : []),
            ]
          }
          return [<Box key={row.key} position="absolute" top={index} left={inset} width={room} height={1}>
            <Text color={row.tone ? colors.muted : colors.text} bold={row.bold} size={row.tone === 'footnote' ? 'footnote' : undefined} wrap="truncate-end">{row.text}</Text>
          </Box>]
        })}
      </Box>
    })()
    // T377: the plain lines end above the sheet, the visible rows' end and the Log row, and start inside the visible rows.
    const logRow = Math.floor(priorRows + footTop)
    const lineBottom = Math.min(sheetTop ?? 0, visible ? Math.floor(visible.offset + visible.rows) : Infinity, logRow < (sheetTop ?? 0) ? logRow : Infinity)
    const lineRows = Math.max(0, Math.min(2, lineBottom - Math.ceil(visible?.offset ?? 0)))
    return (
      <Box key="project-pane" position="relative" flexDirection="column" height={boardEnd} overflow="visible">
        {layers.map((p,i) => {
          const { sheet, card } = stages[i]
          const stageRows = layerRows[i], band = p.selectedBand
          const sheetHover = sheet && band && !sheet.outsideBand ? drawTicketSheet(p.hover, p.width, band, p.foot) : p.hover
          // T549: on the side board other stations lie under the open list, so their hints go as under the tall card.
          const hover = [tallPlan?.frame, sideBoard ? listFrame : undefined].reduce((hover, frame) =>
            frame ? hoverOutside(hover, { ...frame, y: frame.y - p.top }) : hover, sheetHover)
          // Today's one-line card, then the tall card or the list's frame and rows over it, each in the picture (or a layer of its own when the picture is full).
          const withCard = card ? paintTicketCard(p, card, cell, false) : undefined
          const withArt = overlayArt ? paintPaneArt({ ...p, source: withCard?.source ?? p.source }, overlayArt, tallPlan?.frame) : undefined
          const painted = withCard || withArt ? { source: withArt?.source ?? withCard!.source, layers: [withCard?.layer, withArt?.layer].filter(layer => layer !== undefined) } : undefined
          const hits = presses(p, hover, sheet && drawn.answerSheet !== 'fallback' ? band?.tickets : undefined)
          // The blanks under the edge sheet sit just above its cover, which takes every press beneath it (P46).
          const edgeCover = edgeArt && [edgeArt, ...hits.above]
          const stageArt = [
            <Box key="picture-at" position="absolute" top={0} left={0}>{painted && painted.source !== p.source ?
              <Svg key={`picture:${i}`} source={painted.source} alt={p.alt} width={p.width} height={p.height} /> : images[i]}</Box>,
            hoverLayer(ui, p, hover),
            ...(painted?.layers ?? []).map((layer, n) => <Box key={n ? `card-at:${n}` : 'card-at'} position="absolute" top={0} left={0}><Svg source={layer} alt={hoverAlt} width={p.width} height={p.height} /></Box>),
            ...hits.below,
            i===0 && slot>=TICKET_GRID_MIN && yard.tickets?.isOn && !onlySmall ? foldButton : null,
          ]
          // Keep inline facts above the stage controls. Expanded Details and edge sheets keep Log on top.
          if (i === layers.length - 1 && !edgeSheet && (card ? !pressedCar.details : sheet && !sheet.outsideBand)) {
            return <Box key={`stage:${i}`} {...(layers.length === 1 ? {position:'relative' as const} : {position:'absolute' as const,top:stageTops[i],left:0})}
              width={columns} height={stageRows} flexShrink={0} overflow="visible">
              {stageArt}
              {logButton(ui,() => $.ui.invalidate('ui.render'),TICKETS_PANE,footTop,true,priorRows+footTop,true)}
              {card ? cardRow(card,footTop,overlay) : sheet && packed(sheet,sheet.top)}
            </Box>
          }
          return <Box key={`stage:${i}`} {...(layers.length === 1 ? {position:'relative' as const} : {position:'absolute' as const,top:stageTops[i],left:0})}
            width={columns} height={stageRows} flexShrink={0} overflow="visible">
            {stageArt}
            {card ? cardRow(card,priorRows+footTop-stageTops[i],overlay) : sheet && !sheet.outsideBand ? packed(sheet,sheet.top) :
              chosen === undefined && (sentSaid || hold) && i === layers.length - 1 ?
                <Box position="absolute" top={Math.max(0, Math.floor(footTop) - 1)} left={gutter} flexDirection="row">
                  {sentNote(sheetRow.noteColumns)}{undo(ticketBand.undo)}
                </Box> : null}
            {i===layers.length-1 && edgeCover}
            {i===layers.length-1 && edgeSheet && packed(edgeSheet,edgeTop-priorRows)}
            {i===layers.length-1 && logButton(ui,() => $.ui.invalidate('ui.render'),TICKETS_PANE,footTop,true,priorRows+footTop,true)}
          </Box>
        })}
        {pressedCar.details && facts && sheetAt && !overlay && lineRows > 0 && <Box key="car-detail-lines" position="absolute" top={lineBottom - lineRows} left={gutter}
          width={columns - 2 * gutter} height={lineRows} overflow="hidden" backgroundColor={colors.canvas} flexDirection="column">
          {ticketDetailLines(facts).slice(0, 2).map((line, index) => <Text key={'detail:' + index} wrap="truncate-end">{line}</Text>)}
        </Box>}
        {overlayCard}
        {tallCard}
      </Box>
    )
  }).catch(($, e) => {
    const { Text } = $.ui.resolve(e)
    // T379: a throw with a car chosen would throw again on every render and strand the pane, so drop the
    // choice and redraw once; with nothing chosen this branch cannot run again, so it cannot loop.
    if (pressedCar.id !== undefined || pressedCar.details) {
      // The pick and its Details go; an open list stays, to show again when the read recovers (T326).
      pressedCar.select(undefined, false, pressedCar.list)
      try { $.ui.invalidate('ui.render') } catch {}
    }
    const { tree, stale } = recoverPicture(TICKETS_PANE, e.surface, e.props)
    if (stale) void refresh($)
    return tree ?? <Text>{mod.unavailable}</Text>
  })
  clearPane = () => {
    pressedCar.select()
    clearReplay(replayState)
    lastPictures.clear()
    projectViewports.clear()
    captionState=undefined
    repo=undefined
    logRows.clear()
    enterPane('')
  }
}
