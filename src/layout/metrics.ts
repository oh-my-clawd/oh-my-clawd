/** Fixed reference-pane measurements. Offsets are relative to the named origin,
 * especially railY (R). No layout or text measurement is performed here. */
export const metrics = {
  detail: {
    defaultSize: 10.5, normalWeight: 400, hairline: 1, // LAYOUT.md §1; board root SVG and rule lines.
    knobBeyondArm: 2, flagNotch: 3.5, // LAYOUT.md §5, §9; board flag and lever knob centres.
    handcarLeverStroke: 1.6, grumbleStroke: 1.1, // LAYOUT.md §5; board handcar and grm path.
    grumblePath: 'M9 -6c1.2-3 2.2 2 3.4 0s2.2 2 3.4 0', // LAYOUT.md §5; board c-applead, verbatim art.
    ideaRiderX: -4, ideaRiderY: -24, ideaWordsX: -8, ideaWordsYs: [-44, -33], // LAYOUT.md §5; board z-A5 and cap-a5, relative to Idea start and rail.
    mergedWheelInsets: [12, 36], // LAYOUT.md §4; board t-a4 .w2 translated -48 after merge.
    emptyLogY: 393, logStroke: 1.6, // LAYOUT.md §8; board empty log and log marks.
    logYes: 'M0 -4l3 3 5 -6', logNo: 'M1 -7l6 6M7 -7l-6 6', // LAYOUT.md §8; board log paths relative to mark x, baseline y.
  },
  frame: {
    width: 960, height: 440, // LAYOUT.md §1 The frame (reference picture).
    left: [12, 212], tracks: [224, 948], // LAYOUT.md §1 The frame.
    stageStarts: [300, 372, 662, 812, 866, 948], // LAYOUT.md §1 The frame.
    stageCenters: [336, 517, 737, 839, 907], // LAYOUT.md §1 The frame.
    headY: 30, headSize: 10, headSpacing: 1.4, // LAYOUT.md §1 The frame.
    railEnds: [300, 940], nodes: [372, 662, 812], // LAYOUT.md §1 The frame.
  },
  lane: {
    overflowGap: 8, // LAYOUT.md §15: after the lane name.
    x: 224, width: 724, radius: 10, firstY: 40, gap: 8, // LAYOUT.md §2 Lanes.
    singleHeight: 92, singleRailY: 68, // LAYOUT.md §2 Lanes.
    emptyHeight: 50, emptyRailY: 36, emptyVersionHeight: 66, emptyVersionRailY: 52, // LAYOUT.md §15: a lane with nothing on it; taller when a version stands over its Live ring.
    doubleHeight: 136, upperRailY: 58, mainRailY: 116, // LAYOUT.md §2 Lanes.
    tileX: 236, tileY: 14, tileSize: 9, tileRadius: 2.5, // LAYOUT.md §2 Lanes.
    nameX: 251, nameY: 23, nameSize: 14.5, nameWeight: 600, // LAYOUT.md §2 Lanes.
  },
  paused: {
    rowStep: 22, footerBelowTile: 34, // LAYOUT.md §15: one row per paused lane, footer after last tile.
    tileX: 236, tileY: 20, nameX: 251, nameY: 29, nameSize: 11.5, // LAYOUT.md §2 Lanes.
    lineEnds: [318, 392], lineY: 25, lineWidth: 1.5, dash: [4, 4], // LAYOUT.md §2 Lanes.
    wordsX: 402, wordsY: 29, // LAYOUT.md §2 Lanes.
  },
  footer: { y: 430, leftX: 236, rightX: 946 }, // LAYOUT.md §2 Lanes.
  footerFlow: { belowBand: 32, bottomPadding: 10, unreadStep: 14 }, // LAYOUT.md §15; §1: preserve the reference footer's bottom margin.
  track: {
    sleeperWidth: 10, sleeperDash: [2, 8], bedWidth: 5, railWidth: 1.5, // LAYOUT.md §3 Track.
    nodeRadius: 3.2, nodeStroke: 1.5, // LAYOUT.md §3 Track.
    detachedStart: -12, detachedEnd: 18, // LAYOUT.md §3 Track.
    bufferWidth: 4, bufferHeight: 14, bufferRadius: 1, bufferY: -7, // LAYOUT.md §3 Track.
    staleEnds: [240, 292], staleWidth: 1.5, staleDash: [3, 3], // LAYOUT.md §3 Track.
    staleBufferX: 236, staleWordsX: 240, staleWordsY: 18, // LAYOUT.md §3 Track.
  },
  train: {
    blankWheelXs: [7,21], // LAYOUT.md §15: blank carriage wheels.
    stageClearance: 6, blankWidth: 28, maxWidth: 160, countSize: 10.5, // LAYOUT.md §15: stage end, blank carriage, nameplate cap, +N.
    plateY: -22, plateHeight: 18, plateRadius: 4, strokeWidth: 1.5, // LAYOUT.md §4 Trains.
    noseY: -19, noseRun: 6, noseDrop: 6, noseVertical: 5, // LAYOUT.md §4 Trains.
    wheelRadius: 3.2, wheelInset: 12, wheelY: -3, wheelStroke: 1.5, // LAYOUT.md §4 Trains.
    titleX: 8, titleY: -9, titleSize: 11.5, titleWeight: 600, // LAYOUT.md §4 Trains.
    gitTitleX: 7, gitTitleSize: 10.5, // LAYOUT.md §4 Trains.
    stackGap: 4, couplingY: -8, couplingWidth: 2, // LAYOUT.md §4 Trains.
    titlePadding: 16, widthMultiple: 4, minWidth: 96, // LAYOUT.md §4 Trains.
    buildingOffset: 52, readyOffset: 10, nextGap: 28, // LAYOUT.md §4 Trains.
    carriageX: 816, carriageWidth: 46, carriageWheels: [826, 852], versionX: 839, // LAYOUT.md §4 Trains.
  },
  critter: {
    zSize: 4, // LAYOUT.md §5; reference/cast.svg: zed path spans 0..4 on both axes, before scaling.
    workingEyesX: 0.5, // LAYOUT.md §5 Eyes at rest: working faces look right towards the tool, before scaling.
    gridWidth: 11, gridHeight: 8, ownScale: 10, chatScale: 3, agentScale: 2, // LAYOUT.md §5 Critters.
    riderX: 4, riderY: -46, // LAYOUT.md §5 Critters.
    toolSize: 16, toolRadius: 4, toolX: 37, toolY: 6, iconSize: 12, iconInset: 2, // LAYOUT.md §5 Critters.
    wordsY: [6, 17], wordsX: 40, wordsWithToolX: 60, // LAYOUT.md §5 Critters.
    zPositions: [[37, 6], [43, -2]], grumbleX: 9, grumbleY: -6, // LAYOUT.md §5 Critters.
  },
  wagon: {
    width: 10, height: 8, radius: 2, gap: 3, inset: 6, stroke: 1.2, // LAYOUT.md §15 A quiet yard: a train with no room, drawn small.
    wheelXs: [2.5, 7.5], wheelY: -2.5, wheelRadius: 1.8, wheelStroke: 1, // LAYOUT.md §15 A quiet yard.
  },
  handcar: {
    x: -44, deckY: -9, width: 36, height: 4, radius: 1, // LAYOUT.md §5 Critters.
    wheelRadius: 2.6, wheelXs: [7, 29], wheelY: -3, wheelStroke: 1.2, // LAYOUT.md §5 Critters.
    postX: 30, postYs: [-9, -19], leverXs: [23, 37], leverY: -19, // LAYOUT.md §5 Critters.
    critterX: 1, critterY: -25, tetherY: -7, // LAYOUT.md §5 Critters.
    wordsX: -8, wordsYs: [-15, -4], // LAYOUT.md §5 Critters.
  },
  ownTrain: {
    poleX: 7, poleY: -22, poleHeight: 20, poleWidth: 1.2, // LAYOUT.md §5 Critters.
    flagWidth: 14, flagHeight: 8, // LAYOUT.md §5 Critters.
    wordsX: 26, wordsY: -29, toolX: 74, toolY: -38, toolSize: 16, // LAYOUT.md §5 Critters.
  },
  signal: {
    headX: -5, headY: -42, headWidth: 10, headHeight: 20, headRadius: 3, // LAYOUT.md §6 Signals, stops, stations, clashes.
    postYs: [-22, -2], postWidth: 2, lampRadius: 2.6, lampYs: [-36.5, -28], // LAYOUT.md §6 Signals, stops, stations, clashes.
    questionSize: 11.5, questionWeight: 600, aboveY: -50, besideX: 10, besideY: -28, // LAYOUT.md §6 Signals, stops, stations, clashes.
    frontGap: 14, nextStageOffset: 5, // LAYOUT.md §6 Signals, stops, stations, clashes.
  },
  station: {
    ideaRadius: 7, ideaX: 26, ideaStroke: 1.5, ideaDash: [3, 2.5], // LAYOUT.md §6 Signals, stops, stations, clashes.
    ideaNameX: 2, ideaNameY: 18, ideaNameSize: 11.5, // LAYOUT.md §6 Signals, stops, stations, clashes.
    uatX: 839, uatRadius: 7, uatStroke: 1.5, // LAYOUT.md §6 Signals, stops, stations, clashes.
    liveX: 912, liveRadius: 8, liveStroke: 2, liveDotRadius: 3.5, // LAYOUT.md §6 Signals, stops, stations, clashes.
    versionY: -16, versionSize: 11.5, // LAYOUT.md §6 Signals, stops, stations, clashes.
  },
  clash: {
    frontGap: 14, postYs: [-1, -22], postWidth: 2, // LAYOUT.md §6 Signals, stops, stations, clashes.
    crossHalfSize: 6, crossY: -29, crossWidth: 3, wordsY: 16, // LAYOUT.md §6 Signals, stops, stations, clashes.
    wordsAboveY: -41, // LAYOUT.md §6: on the siding the file's name stands above the cross (15 November).
  },
  line: {
    startX: 182, runY: 180, ownEndX: 82, ownEndY: -38, // LAYOUT.md §7 The lines.
    agentEndY: -1, carriageEndY: 4, // LAYOUT.md §7 The lines.
    underWidth: 1.5, overWidth: 1.5, dash: [5, 5], agentWidth: 1.1, // LAYOUT.md §7 The lines.
  },
  panel: {
    textEnd: 208, agentTextEnd: 200, agentSignalTextEnd: 180, // LAYOUT.md §15: words in the signal box that must fit.
    agentRows: 2, logGap: 8, // LAYOUT.md §15: recent agents and log clearance.
    x: 12, y: 12, width: 200, height: 62, radius: 10, // LAYOUT.md §8 The panel.
    countX: 24, countY: 37, countSize: 14.5, countWeight: 700, // LAYOUT.md §8 The panel.
    countsX: 24, countsY: 57, countsSize: 10.5, // LAYOUT.md §8 The panel.
    leverX: 146, leverStep: 12, leverY: 57, // LAYOUT.md §8 The panel.
    leverBaseX: -4, leverBaseWidth: 8, leverBaseHeight: 6, leverBaseRadius: 2, // LAYOUT.md §8 The panel.
    boxX: 12, boxY: 82, boxWidth: 200, boxHeight: 346, // LAYOUT.md §8 The panel.
    nameX: 24, nameY: 108, nameSize: 14.5, nameWeight: 700, ownLabelSize: 10.5, // LAYOUT.md §8 The panel.
    critterX: 30, critterY: 150, critterScale: 10, // LAYOUT.md §8 The panel.
    handX: 140, handY: 175, handWidth: 8, handHeight: 10, // LAYOUT.md §8 The panel.
    toolX: 148, toolY: 163, toolSize: 34, toolRadius: 8, // LAYOUT.md §8 The panel.
    iconX: 155, iconY: 170, iconSize: 20, // LAYOUT.md §8 The panel.
    floorY: 231, ruleXs: [24, 200], floorWidth: 1.5, // LAYOUT.md §8 The panel.
    doingX: 24, doingY: 249, doingSize: 11.5, onX: 24, onY: 264, onSize: 10.5, // LAYOUT.md §8 The panel.
    lampX: 19, lampStep: 21, lampY: 273, lampSize: 18, lampRadius: 5, // LAYOUT.md §8 The panel.
    lampIconSize: 14, lampIconInset: 2, barY: 294, barHeight: 2, barPerUse: 2, barMax: 18, // LAYOUT.md §8 The panel.
    ruleYs: [303, 375], agentX: 24, agentY: 311, agentStep: 32, agentScale: 2, // LAYOUT.md §8 The panel.
    agentWordsX: 54, agentWordsYs: [8, 21], agentWordsSize: 11.5, agentSignalX: 192, // LAYOUT.md §8 The panel.
    logY: 392, logStep: 15, logMarkX: 24, logWordsX: 38, logTimeX: 200, // LAYOUT.md §8 The panel.
  },
  state: {
    trainDash: [4, 3], trainStroke: 1.5, // LAYOUT.md §9 State to look.
    leverWidth: 2, stoppedLength: 25, waitingLength: 20, // LAYOUT.md §9 State to look.
    uprightAngle: 0, waitingAngle: 20, yesAngle: -34, // LAYOUT.md §9 State to look.
    stoppedRadius: 3.8, waitingRadius: 3.2, waitingStroke: 1.8, // LAYOUT.md §9 State to look.
    answeredRadius: 4, // LAYOUT.md §9: answered knob, independent of earlier state.
    toolStroke: 1.2, ownToolStroke: 1.5, // LAYOUT.md §9 State to look.
  },
  tolerance: {
    shape: 1, textX: 1, textY: 1, textWidth: 3, textWidthRatio: 0.03, pageTextY: 2, // LAYOUT.md §10 How close is close enough.
  },
  // A train with no room on the main rail stands on a siding above it, which runs down into the
  // main rail after its stage when nothing waits there (the stacked yard's join, at 960).
  // Uncommitted work's rail (15 November): a dashed join down to the main line, the siding's curve, and its words.
  pending: { run: 40, controlXs: [18, 22], dash: [3, 3], wordsX: 30, wordsY: 4 }, // LAYOUT.md §3 Track.
  siding: { startOffset: 46, joinX: 672, joinControlXs: [690, 694], joinEndX: 712 }, // LAYOUT.md §14 overflow, at 960.
  // Fitted height (15 November): with no sub-agent in it, the side box ends after its last row.
  // The header (15 November): one line per asking chat under the counts; what is under them moves down.
  need: { step: 15, size: 10.5, broadFirstY: 76, stackedFirstY: 138, stackedPad: 8 }, // LAYOUT.md §8 The panel.
  fit: { logY: 322, lastRowBelow: 14, lampsBottom: 304, bottomMargin: 12 }, // LAYOUT.md §15: an empty row of the signal box takes no room.
} as const

// LAYOUT.md §14: stacked geometry; unchanged properties inherit the broad yard.
export const stackedMetrics = {
  ...metrics,
  frame: { ...metrics.frame, width: 560, height: 672, // LAYOUT.md §14 picture.
    stageStarts: [36, 88, 252, 392, 446, 552], stageCenters: [62, 170, 322, 419, 493], // LAYOUT.md §14 stages; band end.
    headY: 208, railEnds: [36, 540], nodes: [88, 252, 392] }, // LAYOUT.md §14 heads, rails, nodes.
  lane: { ...metrics.lane, x: 24, width: 528, firstY: 216, tileX: 36, nameX: 51 }, // LAYOUT.md §14 bands and labels.
  train: { ...metrics.train, buildingOffset: 48, carriageX: 396, versionX: 419, // LAYOUT.md §14 train positions.
    carriageWheels: [406, 432] }, // LAYOUT.md §14 carriage; §4 wheel offsets preserved.
  station: { ...metrics.station, uatX: 419, liveX: 496 }, // LAYOUT.md §14 stations.
  paused: { ...metrics.paused, tileX: 36, nameX: 51, // LAYOUT.md §14 paused row.
    lineEnds: [118, 192], wordsX: 202 }, // LAYOUT.md §14: §2 paused row translated with its left edge.
  footer: { ...metrics.footer, leftX: 36, rightX: 540 }, // LAYOUT.md §14 footer.
  panel: { ...metrics.panel,
    textEnd: 368, // LAYOUT.md §15: name, doing and on end before the count.
    x: 24, y: 8, width: 528, height: 184, boxX: 24, boxY: 8, boxWidth: 528, boxHeight: 184, // LAYOUT.md §14 signal box.
    critterX: 36, critterY: 34, critterScale: 7, handX: 113, handY: 51, handWidth: 6, handHeight: 8, // LAYOUT.md §14 yardmaster.
    toolX: 119, toolY: 40, toolSize: 30, toolRadius: 7, iconX: 125, iconY: 46, iconSize: 18, // LAYOUT.md §14 tool.
    floorY: 92, nameX: 166, nameY: 44, doingX: 166, doingY: 62, onX: 166, onY: 78, // LAYOUT.md §14 name/doing/on.
    lampX: 166, lampY: 88, barY: 109, // LAYOUT.md §14 lamps, existing §8 spacing.
    countX: 380, countY: 44, countsX: 380, countsY: 60, leverX: 386, leverStep: 14, leverY: 100, // LAYOUT.md §14 counts/levers.
    ruleXs: [36, 540], ruleYs: [120, 164], agentX: 36, agentY: 130, agentWordsX: 66, // LAYOUT.md §14 rules and sub-agents.
    logY: 182, logMarkX: 36 }, // LAYOUT.md §14 log.
  stacked: {
    agentsRowHeight: 44, logRowHeight: 28, // LAYOUT.md §15: an empty row of the signal box takes no room.
    agentColumnWidth: 158, // LAYOUT.md §15: both sub-agent lines end inside their column.
    logColumnWidth: 158, logWordsOffset: 14, // LAYOUT.md §14: inside a log column.
    gutter: [8, 22], trunkX: 14, lineX: 134, lineY: 70, lineRunY: 114, laneGapY: 4, // LAYOUT.md §14 lines.
    floorXs: [36, 112], columns: [36, 206, 376], agentWordsOffset: 30, // LAYOUT.md §14 signal box.
    clashHeight: 142, railStartOffset: 46, joinX: 262, joinControlXs: [280, 284], joinEndX: 302, clashX: 316, // LAYOUT.md §14 overflow.
  },
} as const
