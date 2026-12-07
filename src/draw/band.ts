import type { Decision, Yard, YardEvent, ToolFamily } from '../../types/yard.ts'
import type { Band, BandRow } from '../tickets.ts'
import { TOOL_FAMILIES, type Actor } from '../../types/yard.ts'
import { askedByActor, oldestAskSince, waitStopAt } from '../decisions.ts'
import { clipCastName, heldOf, isOrchestrator, type Held } from '../names.ts'
import { castDefinitions, castInk, critterShadow, inkString, partyHatTop, readInk, referencedDefinitions } from './cast.ts'
import { escapeNeon as esc } from './neon.ts'
import * as P from './poses.ts'
import { sourceBudget } from './index.ts'
import { metrics } from '../layout/metrics.ts'
import { critterAction } from '../activity.ts'
import { motionTimes } from './motion.ts'
import { pairs, ladderBy } from './board-moves.ts'
import { crossfade, living } from './life.ts'
import { helperPose } from './helper.ts'
import { profileMove } from '../profile.ts'
import { moveBegin, windowInk } from './moves.ts'
import { deployArt, type DeployPose } from './deploy-wait.ts'
import { bandArrivalAt, bandAscent, bandFlightHeight, startsAt, visibleStart, type Cue } from './playlist.ts'
import { moveTimes } from '../words.ts'
import { colors, fonts, neonInk, toolLooks } from './looks.ts'
import { bandCard, bandGauge, conductorMotion as cm, leadHat, thresholds, ticketBand, toolWords, waitIsRed, words } from '../words.ts'

// Band D, step 1: this chat's critter, a still, at the left of the band above the prompt (brief-band-d-step-1.md).
// Plain TypeScript: no engine call. The picture is built from the cast and has no ground of its own, so it
// stands on the band's own ground, #252525 (dark) or #F3F3F3 (light); the mod cannot tell which.

/** Asleep: nothing waits and this chat is idle. Working: this chat works (with its tool's tile, if it has one). Awake: something waits on the person. Asking (step 2): this chat is the one asking, one arm up. */
/** `busy`: working between tools, still at its last tool's work, so not thinking (T89); `label` is then what it last did. */
/** `held` is this chat's role profile (T116) and `cap` marks the orchestrator, the only chat that wears the Director's cap. */
/** `party` (T392): the party host, whose cap is drawn as the party hat. */
export type BandCritter = { state: 'asleep' | 'working' | 'awake' | 'asking'; tool?: ToolFamily; label?: string; busy?: true; held?: Held; cap?: true; askSince?: number; directorAction?: true; party?: true }

/** The picture's measures: 5.5 px a unit of the cast's grid, 16 × 11 units. The Clawd is 11 × 8, feet at y 8; the cap and a Z stand above, the tile to the right. */
export const bandMeasures = {
  unit: 5.5, width: 88, height: 61,
  /** Empty, see-through room at his left, so a later animation has space: the picture's box is 32 px wider than the art, and the words lose those 32 px. */
  room: 32, boxWidth: 88 + 32,
  // The view starts at -3.1 so the Z, half a unit higher, is not cut at the top; the feet (y 8) stay inside to within a hundredth of a unit.
  view: [-1 - 32 / 5.5, -3.1, 16 + 32 / 5.5, 61 / 5.5] as const,
  /** The working eyes look right, towards the tile at his hand: the face's own x values are moved, not a transform, so any renderer draws it. */
  lookRight: 0.8,
  zed: { x: 12.1, y: -2.7, scale: 0.5 },
  tile: { x: 11.4, y: 3, size: 16 / 5.5, radius: 4 / 5.5, stroke: 1.5 / 5.5, icon: 12 / 5.5, inset: 2 / 5.5 },
  /** Step 2: the small asker at a question's row: the picture is 33 x 32 px (every question row is 32 px: at 28 the real buttons touched row to row, so about 4 px of air more), the whole Clawd (11.3 x 9.8 units with the raised arm, 25 px high) at 2.5 px a unit stands centred in it; and its dashed outline's stroke, in units. */
  // T116 stage 2: 12 px wider to the left and 0.7 unit more room above, so a tool held out to the left or lifted (the flag, the lantern's rays, the brush tip) is whole.
  asker: { width: 45, height: 32, view: [-5.75, -4, 18, 12.8] as const, outline: 0.5, dash: '1 0.8' },
} as const


/** Who stands at a question's row: another chat (small, asking, grumpy after a while), this chat (nobody: the big one asks), a chat that is gone (a dashed outline), or nobody (a card waiting in the chat, or no asker at all). */
export type Asker = { kind: 'chat' | 'me' | 'gone' | 'none'; grumpy: boolean; minutes: number; name?: string; held?: Held; cap?: true; askSince?: number }

export function askerOf(yard: Yard, row: BandRow): Asker {
  const minutes = Math.max(0, Math.floor((yard.at - row.since) / thresholds.minuteMs))
  const name = row.askedByName
  const none = { kind: 'none', grumpy: false, minutes, ...(name === undefined ? {} : { name }) } as const
  if (row.inChat === true) return none
  // A chat filed it but no actor stands for it any more: gone. Git's own questions (a release, a merge with no driver) were never a chat's.
  const decision = yard.decisions.find(d => d.id === row.decision)
  const actor = yard.actors.find(one => one.id === row.askedBy || decision !== undefined && askedByActor(decision,one))
  if (actor === undefined) return row.askedBy === undefined && row.isGit === true ? none : { ...none, kind: 'gone' }
  const held = actor.look === 'plain' ? undefined : actor.look ?? heldOf(actor)
  return { ...none, ...(actor.moveSince === undefined ? {} : {name:actor.name}),
    kind: actor.kind === 'this-chat' ? 'me' : 'chat', grumpy: waitIsRed(yard.at,waitStopAt(decision,actor)),
    ...(held === undefined ? {} : { held, askSince: row.since }), ...(isOrchestrator(yard, actor) ? { cap: true as const } : {}) }
}

/** What the critter is doing, from the yard and the band. `noted`: a press is held or a note shows, so he stays awake for it. */
export function bandCritter(yard: Yard, band: Band, noted = false): BandCritter | undefined {
  const own = bandCritterState(yard, band, noted)
  const me = yard.actors.find(one => one.kind === 'this-chat'), held = me === undefined ? undefined : heldOf(me)
  // T116: this chat holds its role's thing; only the orchestrator wears the Director's cap.
  return own === undefined ? undefined : { ...own, ...(held === undefined ? {} : { held }), ...(me !== undefined && isOrchestrator(yard, me) ? { cap: true as const, ...(yard.party ? { party: true as const } : {}) } : {}) }
}
function bandCritterState(yard: Yard, band: Band, noted: boolean): BandCritter | undefined {
  if (band.kind === 'off') return undefined
  const me = yard.actors.find(one => one.kind === 'this-chat')
  const hand = me?.status === 'working' && me.doing !== undefined ? { tool: me.doing.tool, label: me.doing.label } : {}
  // Asking comes first (step 2 fix 3): while a question of his waits his arm stays up; a tool that runs adds its tile at his hand.
  if (band.kind === 'busy' && band.ownAsk !== undefined) {
    const askSince = me && heldOf(me) !== undefined ? oldestAskSince(yard.decisions, me) : undefined
    return { state: 'asking', ...hand, ...(askSince === undefined ? {} : { askSince }) }
  }
  if (me?.status === 'working') {
    const directorAction = isOrchestrator(yard, me) && critterAction('working', 0, me.doing, me.activity) === 'typing'
    return { state: 'working', ...hand, ...(directorAction ? { directorAction: true as const } : {}), ...(me.doing === undefined && me.activity !== undefined && me.activity !== 'thinking' ? { busy: true as const, ...(me.did === undefined ? {} : { label: me.did }) } : {}) }
  }
  return band.kind === 'busy' || me?.status === 'waiting-on-you' || noted ? { state: 'awake' } : { state: 'asleep' }
}

/**
 * Poses are held, because quick changes looked restless. Each pose the critter takes is shown for at least `holdMs`, and the next is cued after it,
 * so the changes still read as a sequence. At most `waiting` poses queue; past that the ones in between are dropped (the first and the newest stay),
 * so he is never more than about `holdMs` x `waiting` behind. A tool tile therefore stays for 2 s even when the call was quick.
 */
export const poseHold = bandCard.poseHold
export type Poses = { shown: BandCritter; since: number; waiting: BandCritter[] }
const poseKey = (c: BandCritter): string => `${c.state}:${c.tool ?? ''}${c.busy ? ':busy' : ''}`

/** The queue after `want` (what this chat is really doing) is seen at `now`; undefined where there is nothing to draw. A clock that went back starts the queue again. */
export function advancePoses(poses: Poses | undefined, want: BandCritter | undefined, now: number, noSleep = false): Poses | undefined {
  if (want === undefined) return undefined
  if (poses === undefined || now < poses.since) return { shown: want, since: now, waiting: [] }
  let { shown, since } = poses
  let waiting = [...poses.waiting]
  // No sleeping pose is shown or queued while a press is held or a note shows (step 2 fix 2): he wakes at once.
  if (noSleep) {
    waiting = waiting.filter(one => one.state !== 'asleep')
    if (shown.state === 'asleep') {
      shown = waiting.shift() ?? want
      since = now
    }
  }
  if (poseKey(waiting.at(-1) ?? shown) !== poseKey(want)) {
    waiting.push(want)
    if (waiting.length > poseHold.waiting) waiting.splice(1, waiting.length - poseHold.waiting)
  } else if (waiting.length > 0) waiting[waiting.length - 1] = want // the same pose with a fresher label
  else shown = want
  if (waiting.length > 0 && now - since >= poseHold.holdMs) {
    shown = waiting.shift()!
    since = now
  }
  return { shown, since, waiting }
}

/** When the next queued pose may play, or undefined with none waiting: the picture is drawn again then. */
export const nextPoseAt = (poses: Poses | undefined): number | undefined => (poses === undefined || poses.waiting.length === 0 ? undefined : poses.since + poseHold.holdMs)

/** The part of the cast with this id, as the cast writes it. */
function castPart(id: string): string {
  const part = castInk.get(id)
  if (part === undefined) throw new Error(`No such part in the cast: ${id}`)
  return inkString(part)
}

/** The picture's spoken name. */
export function bandAlt(c: BandCritter): string {
  return c.state === 'asleep' ? ticketBand.critter.asleep : c.state === 'working' ? ticketBand.critter.working(c.label) : c.state === 'asking' ? ticketBand.critter.asking : ticketBand.critter.awake
}

/** The small asker's spoken name. */
export const askerAlt = (a: Asker, inChat = false): string => a.kind === 'me' ? ticketBand.critter.asking : a.kind === 'none' ? (inChat ? ticketBand.inChat : ticketBand.asker.nobody) : a.kind === 'gone' ? ticketBand.asker.gone : a.grumpy ? ticketBand.asker.waited(a.name, a.minutes) : ticketBand.asker.asking(a.name)

/** The Clawd's outline with one arm up, for a chat that is gone: the body's path, both arms and the raised hand, as one closed shape. */
const OUTLINE = 'M1 0H10V-0.9H9.7V-1.8H11.3V-0.9H11V2.5H10V8H9V6H8V8H7V6H4V8H3V6H2V8H1V4H0V2H1Z'

/** The small asker's picture: the Clawd with one arm up and the asking face (grumpy face when grumpy), no cap; a dashed outline of it when the asker is gone; empty (the same size, so the words line up) for nobody. */
export function askerSource(a: Asker): string {
  const [vx, vy, vw, vh] = bandMeasures.asker.view
  const open = `<svg xmlns="http://www.w3.org/2000/svg" width="${bandMeasures.asker.width}" height="${bandMeasures.asker.height}" viewBox="${vx} ${vy} ${vw} ${vh}">`
  if (a.kind === 'gone') return `${open}<path d="${OUTLINE}" fill="none" stroke="${colors.bandMid}" stroke-width="${bandMeasures.asker.outline}" stroke-dasharray="${bandMeasures.asker.dash}" stroke-linejoin="round"/></svg>`
  // Nobody: a see-through 33 x 32 picture, so the row is 32 px high like the others and the words line up. An svg with nothing in it collapsed to nothing
  // in the real band, so it holds one rect over the whole view with `fill-opacity="0"`: markup that is not empty, and not one pixel painted. (0.9.9 to 0.9.10 drew it at 5 % grey, and three of them side by side showed as a dark grey strip.)
  if (a.kind !== 'chat' && a.kind !== 'me') return `${open}<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#808080" fill-opacity="0"/></svg>`
  const face = a.grumpy ? 'f-grump' : 'f-ask'
  // T116: a chat whose role holds something holds it, arm down; the raised arm stays for a role with no profile.
  const parts = ['cl-body', ...(a.cap ? [leadHat(a.held)] : []), 'cl-arm-l', a.held ? 'cl-arm-r' : 'cl-arm-r-up', face, ...(a.held ? [`p-${a.held}`] : [])]
  const defs = parts.map(id => KEEPS_INK.has(id) ? castPart(id) : castPart(id).replaceAll('#EAF0EE', colors.bandMid))
  return `${open}<defs>\n${defs.join('\n')}\n</defs>${parts.map(P.use).join('')}</svg>`
}

// The clapperboard keeps its drawn inks in the band; so do the Conductor's baton and dress (T237: copied like for like).
const KEEPS_INK = new Set(['p-director', 'p-conductor', 'h-conductor'])

/** The picture's SVG source: only the cast's parts it uses, no background, no floor. */
export function bandSource(c: BandCritter): string {
  // The cast's own choices for an idle and a working critter in the cap (`critterArt` in the layout), written here because draw may not import the layout.
  const asleep = c.state === 'asleep'
  const asking = c.state === 'asking'
  const look = { body: 'cl-body', leftArm: 'cl-arm-l', rightArm: asking && !c.held ? 'cl-arm-r-up' : 'cl-arm-r', face: asleep ? 'f-shut' : asking ? 'f-ask' : 'f-open', hat: c.party ? 'h-party' : c.cap ? leadHat(c.held) : undefined, held: c.held ? `p-${c.held}` : undefined, z: asleep }
  const tile = (c.state === 'working' || asking) && c.tool !== undefined
  const t = bandMeasures.tile
  // The cap's slate top and the Z's grey are drawn for the pane's dark ground and fade on a light one, so the band gives them a mid tone.
  const used = [look.body, look.leftArm, look.rightArm, look.face, ...(look.hat ? [look.hat] : []), ...(look.held ? [look.held] : []), ...(tile ? [`i-${c.tool}`] : []), ...(look.z ? ['zed'] : [])]
  const partOf = (part: string): string => part === 'f-open' && c.state === 'working' ? castPart(part).replace(/ x="([\d.]+)"/g, (_, x: string) => ` x="${+x + bandMeasures.lookRight}"`) : castPart(part)
  const defs = used.map(id => KEEPS_INK.has(id) ? partOf(id) :
    partOf(id).replaceAll('#3F545D', colors.bandMid).replaceAll('#93A3A0', colors.bandMid).replaceAll('#EAF0EE', colors.bandMid)).join('\n')
  const body = [look.body, look.hat, look.leftArm, look.rightArm, look.face, look.held].filter((id): id is string => !!id).map(P.use).join('')
  const z = look.z ? `<use href="#zed" transform="translate(${bandMeasures.zed.x} ${bandMeasures.zed.y}) scale(${bandMeasures.zed.scale})"/>` : ''
  const hand = !tile ? '' :
    `<g transform="translate(${t.x} ${t.y - t.size / 2})"><rect width="${t.size}" height="${t.size}" rx="${t.radius}" fill="${colors.toolRunning}" stroke="${colors.sky}" stroke-width="${t.stroke}"/>` +
    `<use href="#i-${c.tool}" x="${t.inset}" y="${t.inset}" width="${t.icon}" height="${t.icon}" stroke="${colors.sky}"/></g>`
  const [vx, vy, vw, vh] = bandMeasures.view
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${bandMeasures.boxWidth}" height="${bandMeasures.height}" viewBox="${vx} ${vy} ${vw} ${vh}"><defs>\n${defs}\n</defs>${body}${z}${hand}</svg>`
}

export type CardMode = 'card' | 'narrow' | 'compact'
export type CaptionRun = { text: string; ink: string; mono?: boolean }
export type CardPicture = { source: string; width: number; height: number; alt: string }
type StagePicture = CardPicture & { occupiedRight: number }

/** Keep a button row as tall as an asker row. The rect keeps the SVG from collapsing (B12). */
export function buttonRowSpacer(extra = 0, width: number = bandCard.spacerWidth): CardPicture {
  const height = bandMeasures.asker.height + extra
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill-opacity="0"/></svg>`
  return { source, width, height, alt: bandCard.spacerAlt }
}
/** `stay` (B10): a question is open or on its way, so the crew stays under the critter. */
export type BandClock = { now: number; origin: number; motion: boolean; cue?:Cue; arrivals?: readonly Cue[]; eventCount?: number; pending?:YardEvent; walkAt?:number; history?: BandHistory; first?: boolean; stay?: boolean; bridge?: boolean; decisions?: readonly Decision[] }
type OrdinaryCardPose = BandCritter['state'] | 'thinking' | 'nod' | 'off'
export type CardPose = OrdinaryCardPose | DeployPose

// The drawing's height before T233's drops, retained as a layout reference.
const beforeDropsHeight = bandCard.glassHeight - 2 * (bandCard.borderPx + bandCard.paddingPx)
const contentPx = (framePx: number) => framePx - 2 * bandCard.borderPx - bandCard.topPx - (bandCard.rowFootPx - bandCard.borderPx)
const cardHeight = contentPx(bandCard.glassHeight)
const beforeDropsCaption = beforeDropsHeight - bandCard.captionHeight
const captionTop = beforeDropsCaption + bandCard.rowDrop
const beforeDropsFeet = beforeDropsCaption - bandCard.helperGap
const helperFeet = beforeDropsFeet + bandCard.helperDrop
const helperTop = helperFeet - bandCard.helperHeight
const stripTile = bandCard.stripTile
// The main Clawd, its held tool and the tool strip keep their pre-drop positions.
const tileTop = beforeDropsFeet - bandCard.helperHeight - bandCard.helperGap - stripTile.size - stripTile.barGap - stripTile.barHeight
export const bandColumn = { height: cardHeight, captionTop, helperFeet, helperTop, tileTop, bigFeet: tileTop - 1, contentPx, beforeDropsHeight }
// The stage is the picture under the calm band's header row, which is as tall as its button-row spacer. Its left edge is one gap right of the card.
const stageTop = bandMeasures.asker.height
const stageX = bandCard.columnPx + bandCard.columnGap
const stripX = (i: number) => stripTile.left + i * stripTile.pitch
const dropX = (tool: ToolFamily) => stripX(TOOL_FAMILIES.indexOf(tool)) + stripTile.size / 2
const feedTool = (a: Actor): ToolFamily => {
  const tool = a.doing ? a.doing.tool ?? 'model' : 'agents'
  return TOOL_FAMILIES.includes(tool) ? tool : 'agents'
}
const toolDrops = (crew: Actor[]) => [...new Set(crew.filter(a => a.status === 'working').map(a => dropX(feedTool(a))))]

/** B9: the seats under the critter. With more crew than seats, the last seat gives way to "+N". */
const crewSeats = (n: number) => n > bandCard.helpers ? bandCard.helpers - 1 : bandCard.helpers
const usesTimedPose = (a: Actor) => a.moveSince !== undefined && a.status !== 'done' && (a.kind === 'agent' || a.status === 'working')
const workingStand = (a: Actor) => a.status === 'working' && a.codexPose === undefined && !usesTimedPose(a)
const seatOrigin = (slot: number, seats: number) => Math.min(slot,seats) * bandCard.slotPitch

function overflowX(places: Map<string, number>, seats: number) {
  const x = seats * bandCard.slotPitch
  return [...places.values()].includes(x) ? bandCard.helpers * bandCard.slotPitch : x
}

/**
 * B9, B10: where each drawn member's sprite begins, in the card's own px: a seat under the critter, or, when the crew may play
 * (`stage` is the stage's width), a spot on the stage right of the card. Only the working ones go out, in seat order, so nobody overtakes.
 * `wires` records the horizontal reach of the feed under the crew at home and at play.
 */
function crewPlaces(crew: Actor[], slots: (string | undefined)[], stage?: number, landings?: ReadonlySet<string>,
  before?: ReadonlyMap<string, number>, reserved?: ReadonlyMap<number, number>, sent?: Actor) {
  const places = new Map<string, number>(), seats = crewSeats(crew.length), pitch = bandCard.lineupPitch
  const returning = new Set<string>()
  let returnsAt: number | undefined
  const playing = stage === undefined ? [] : slots.flatMap((id,i) => crew.filter(a => {
    if (a.id !== id || landings?.has(a.id) || a.status !== 'working') return false
    const clearAt = before?.has(a.id) ? undefined : reserved?.get(seatOrigin(i,seats))
    if (clearAt === undefined) return true
    returning.add(a.id)
    returnsAt = Math.min(returnsAt ?? Infinity,clearAt)
    return false
  }))
  const room = (spare: number) => Math.max(0, Math.min(bandCard.lineupMax, Math.floor(((stage ?? 0) - bandCard.stageInset - spare) / pitch)))
  const spots = playing.length > room(0) ? room(bandCard.moreRoom) : room(0)
  const out = playing.map(a => a.id)
  const onStage = out.slice(0, spots)
  const stagedBefore = onStage.map(id => before?.get(id) ?? 0).filter(x => x >= bandCard.columnPx)
  // When reserved origins delay returns, use the crew's left-to-right positions and keep that order on later draws.
  if (returning.size || stagedBefore.some((x,i) => i > 0 && stagedBefore[i - 1] > x)) {
    const origin = (id: string) => before?.get(id) ?? seatOrigin(slots.indexOf(id),seats)
    out.splice(0, spots, ...onStage.sort((a,b) => origin(a) - origin(b)))
  }
  const stageSlot = (j: number) => stageX + bandCard.stageInset + j * pitch
  // The called helper can use a free stage slot directly, including a hole between
  // two occupied slots. Its home-to-stage walk would cross the standing crew.
  if (sent?.status === 'working' && playing.length < room(0)) {
    let free = 0
    while (stagedBefore.includes(stageSlot(free))) free++
    onStage.splice(free, 0, sent.id)
    out.splice(free, 0, sent.id)
  }
  onStage.forEach((id, j) => places.set(id, stageSlot(j)))
  // A landing seat stays occupied even when overflow would replace it with the count.
  const occupied = new Set<number>()
  const sit = (id: string, x: number) => { places.set(id, x); occupied.add(x) }
  for (const id of landings ?? []) {
    const x = before?.get(id)
    if (!places.has(id) && x !== undefined && x < bandCard.columnPx) sit(id, x)
  }
  slots.slice(0, seats).forEach((id, i) => {
    const x = i * bandCard.slotPitch
    if (id && !places.has(id) && !out.includes(id) && !occupied.has(x) && !returning.has(id)) sit(id, x)
  })
  if (stage !== undefined) {
    // Overflow newcomers can land in seats vacated by crew already on stage.
    const free = Array.from({ length: seats }, (_, i) => i * bandCard.slotPitch).filter(x => !occupied.has(x))
    for (const id of slots) if (id && landings?.has(id) && !places.has(id) && free.length) sit(id, free.shift()!)
  }
  return { places, out, wires: crewWires(crew, places, out, seats), returnsAt, returning }
}

function crewWires(crew: Actor[], places: Map<string, number>, out: string[], seats: number): CrewWires {
  // At home a working member past the seats stands for the "+N" place; at play one past the spots has no place.
  const working = crew.filter(a => a.status === 'working')
  const overflow = overflowX(places, seats)
  const home = working.filter(a => !out.includes(a.id)).map(a => places.get(a.id) ?? overflow)
  const play = working.flatMap(a => out.includes(a.id) && places.has(a.id) ? [places.get(a.id)!] : [])
  const end = (xs: number[], pick: (...xs: number[]) => number) => xs.length ? pick(...xs) + bandCard.slotFeedInset : undefined
  return { home: end(home, Math.min), homeRight: end(home, Math.max), stage: end(play, Math.max) }
}

type CrewWires = { home?: number; homeRight?: number; stage?: number }
type RailEnds = { left: number; right: number }
type CrewFeed = { wires: CrewWires; drops: number[]; ends?: RailEnds }
type HopFrame = [time: number, x: number, y: number]

export type BandHistory = {
  slots: (string | undefined)[]; actors: Actor[]; mode: CardMode; kind: Band['kind']; at: number
  handover?: {id: string; at: number}; report?: {id: string; at: number; tool: ToolFamily}
  queuedHandovers?: string[]
  handoverFromQueue?: true
  previous?: BandCritter; pose: BandCritter; changedAt?: number
  /** B9, B10: each drawn member's place (`crewPlaces`), who is out on the stage, and where the feed ends. */
  places: Map<string, number>; out: string[]; wires: CrewWires
  /** M4: one step out or back: when it began, the places and the feed's ends before it, and who has left the stage for good. */
  moved?: CrewFeed & { at: number; from: Map<string, number>; hops: Map<string, HopFrame[]>; hopStarts: Map<string, number>; gone: Actor[];
    withoutHandover?: CrewFeed & { id: string } }
  crewLeavesAt?: number
  /** T460: when this card first drew each seated started chat idle. */
  heardIdle?: Map<string, number>
  crewHeld?: boolean
  returnsAt?: number
  /** Who waits for a reserved origin to clear before returning to the stage; a burst keeps them waiting. */
  returning?: Set<string>
  /** Seat holds by newcomer, with the earliest expiry for the next band redraw. */
  landing?: { holds: Map<string, number>; until?: number }
  waitingForSeat?: Set<string>
  beforeActors?: Actor[]; actorsAt?: number
  event?: string
  deploy?: string
  eventCount?: number
  mountedAt?: number
  askers?: Map<string, AskerFrame>
}
export type AskerPose = { id: string; grumpy: boolean; crouch: boolean; wave: boolean }
export type AskerFrame = { pose: AskerPose; before?: AskerPose; at?: number }

const visibleCrew = (history: BandHistory, hiddenSeat?: string) => hiddenSeat === undefined && !history.queuedHandovers
  ? history.actors : history.actors.filter(a => a.id !== hiddenSeat && !history.queuedHandovers?.includes(a.id))

/** Only an actor that actually joined a visible slot gets a handover. `stage`: the stage's width when the crew may play there (B10). */
export function seatBand(previous: BandHistory | undefined, helpers: Actor[], stage: number | undefined, mode: CardMode,
  kind: Band['kind'], pose: BandCritter, now: number, moves: boolean, burst = false, sentSession?: string): BandHistory {
  const seats = crewSeats(helpers.length)
  const ids = new Set(helpers.map(a => a.id))
  const slots = (previous?.slots ?? []).map(id => id && ids.has(id) ? id : undefined)
  for (const actor of helpers) {
    if (slots.includes(actor.id)) continue
    const free = slots.indexOf(undefined)
    slots[free < 0 ? slots.length : free] = actor.id
  }
  // Once an on-screen slot is free, the oldest overflow actor may take it.
  for (let i = 0; i < seats && i < slots.length; i++) {
    if (slots[i]) continue
    const next = slots.findIndex((id, j) => j >= seats && id !== undefined)
    if (next >= 0) { slots[i] = slots[next]; slots[next] = undefined }
  }
  while (slots.length && slots.at(-1) === undefined) slots.pop()
  const actors = helpers.map(a => ({...a,doing:a.doing && {...a.doing}}))
  const current: BandHistory = { slots, actors, mode, kind, at: now, pose, places: new Map(), out: [], wires: {} }
  const reserved = new Map<number, number>()
  const placed = (landings?: ReadonlySet<string>, sent?: Actor) => Object.assign(current,
    crewPlaces(actors, slots, mode === 'card' ? stage : undefined, landings, previous?.places, reserved, sent))
  if (!previous || mode !== previous.mode || now < previous.at) return placed()
  const canMove = moves && now - previous.at <= moveTimes.drawnAgo
  const was = (id: string) => previous.actors.find(a => a.id === id)
  const standing = mode === 'card' ? slots.slice(0,seats).flatMap(id => helpers.filter(a => a.id === id)) : []
  const holds = new Map<string, number>()
  const queued = previous.queuedHandovers?.filter(id => actors.some(a => a.id === id && a.status !== 'done')) ?? []
  const last = previous.moved
  const reserve = (x: number | undefined, until: number) => {
    if (x !== undefined && x < bandCard.columnPx) reserved.set(x,Math.max(reserved.get(x) ?? until,until))
  }
  for (const a of actors) {
    const until = previous.landing?.holds.get(a.id)
    if (until !== undefined && (now < until || !canMove || queued.includes(a.id))) holds.set(a.id, until)
  }
  const deadlines = previous.landing?.holds, overflow = slots.slice(seats)
  const leader = canMove && stage !== undefined && deadlines ? overflow.find(id => id !== undefined && deadlines.has(id) &&
    !holds.has(id) && actors.some(a => a.id === id && a.status === 'working')) : undefined
  const followers = new Map<string, number>()
  // Staggered arrivals stay queued even if a late draw misses both deadlines.
  if (leader !== undefined && deadlines) {
    const firstDue = deadlines.get(leader)!
    for (const id of overflow.slice(overflow.indexOf(leader) + 1)) {
      if (id === undefined) continue
      const until = deadlines.get(id)
      if (until === undefined || (!holds.has(id) && until <= firstDue)) continue
      followers.set(id,until)
      holds.set(id,Math.max(until,now + bandCard.stepMs))
    }
  }
  const sentId = sentSession === undefined ? undefined : actors.find(a => a.session === sentSession)?.id
  const newcomers = mode === 'card' ? slots.flatMap((id, i) => helpers.filter(a => a.id === id &&
    (!was(a.id) || previous.waitingForSeat?.has(a.id)) &&
    a.status !== 'done' && (i < seats || (a.kind === 'agent' || a.id === sentId) && a.status === 'working'))) : []
  const sent = newcomers.find(a => a.id === sentId)
  const placeWithHolds = () => {
    reserved.clear()
    for (const a of actors) {
      const until = holds.get(a.id) ?? deadlines?.get(a.id)
      // A helper returning from overflow has no drawn place. Its fallback seat can still be in use by a newcomer.
      const x = previous.places.get(a.id)
      if (until !== undefined && (holds.has(a.id) || a.status === 'working'))
        reserve(x, until > now ? until : now + (holds.has(a.id) ? moveTimes.beat : bandCard.stepMs))
      if (last?.hops.has(a.id) && x !== undefined && x >= bandCard.columnPx) {
        const endsAt = (last.hopStarts.get(a.id) ?? last.at) + bandCard.stepMs
        if (now < endsAt) reserve(last.from.get(a.id),endsAt)
      }
    }
    // A burst draws no hops, so the returns still waiting for their origins queue for the next beat instead of snapping onto the stage.
    if (burst) slots.forEach((id,i) => { if (id && previous.returning?.has(id)) reserve(seatOrigin(i,seats),now + moveTimes.beat) })
    placed(new Set([...holds.keys(), ...newcomers.map(a => a.id)]), sent)
  }
  placeWithHolds()
  const blocked = leader !== undefined && (current.places.get(leader) ?? 0) < bandCard.columnPx
  if (blocked) {
    // A full stage leaves the queue seated. The follower's hop wait starts on departure.
    holds.set(leader,deadlines!.get(leader)!)
    for (const [id,until] of followers) holds.set(id,until)
    placeWithHolds()
  }
  const holdMs = bandCard.handoverMs + bandCard.peerChangeMs
  const waiting = new Set<string>()
  for (const { id } of newcomers) {
    if (id === sent?.id && (current.places.get(id) ?? 0) >= bandCard.columnPx) continue
    if (current.places.has(id)) holds.set(id, now + holdMs)
    else waiting.add(id)
  }
  if (waiting.size) current.waitingForSeat = waiting
  // A suppressed deadline gets another draw on the next beat. A full stage waits for a layout change.
  const withLandings = () => {
    if (holds.size) {
      const wakes = Array.from(holds).filter(([id,at]) => at > now || !blocked || id !== leader && !followers.has(id))
      current.landing = { holds, until: wakes.length ? Math.min(...wakes.map(([,at]) => at > now ? at : now + moveTimes.beat)) : undefined }
    }
    return current
  }
  const handover = previous.handover
  const active = handover && now - handover.at < bandCard.handoverMs && current.places.has(handover.id) &&
    actors.some(a => a.id === handover.id && a.status !== 'done') ? handover : undefined
  const keepActive = () => {
    if (!active) return
    current.handover = active
    current.handoverFromQueue = previous.handoverFromQueue
  }
  const keepQueue = () => {
    if (!queued.length) return
    current.queuedHandovers = queued
    current.wires = crewWires(visibleCrew(current), current.places, current.out, seats)
  }
  const arrived = newcomers.findLast(a => !was(a.id) && (current.places.get(a.id) ?? Infinity) < bandCard.columnPx)
  // Overflow arrivals wait behind the arc already in flight, including during a suppressed draw.
  if (arrived && (queued.length || active && (actors.length > bandCard.helpers || previous.handoverFromQueue))) queued.push(arrived.id)
  if (!canMove) {
    if (current.returnsAt !== undefined && last && now - last.at < bandCard.stepMs) current.moved = last
    if (queued.length || previous.handoverFromQueue) keepActive()
    keepQueue()
    return withLandings()
  }
  // A completed helper changes to happy in the report source itself.
  const changed = actors.some(a => a.status !== 'done' && was(a.id) && (was(a.id)!.status !== a.status || was(a.id)!.doing?.tool !== a.doing?.tool))
  if (changed) { current.beforeActors = previous.actors; current.actorsAt = now }
  else if (previous.actorsAt !== undefined && now - previous.actorsAt < bandCard.peerChangeMs) {
    current.beforeActors = previous.beforeActors; current.actorsAt = previous.actorsAt
  }
  if (poseKey(pose) !== poseKey(previous.pose)) { current.previous = previous.pose; current.changedAt = now }
  else if (previous.changedAt !== undefined && now - previous.changedAt < bandCard.peerChangeMs) {
    current.previous = previous.previous; current.changedAt = previous.changedAt
  }
  if (mode !== 'card') return current
  const farthestWorking = standing.findIndex(a => a.status === 'working')
  // If several helpers finish together, return from the farthest one on the wire.
  const done = standing.find((a,i) => {
    const status = was(a.id)?.status
    return a.status === 'done' && status !== undefined && status !== 'done' &&
      (status === 'working' || farthestWorking >= 0 && i >= farthestWorking)
  })
  if (active && (queued.length || previous.handoverFromQueue || !arrived && !done)) keepActive()
  else {
    const next = queued.shift()
    if (next !== undefined) {
      current.handover = { id: next, at: now }
      current.handoverFromQueue = true
      holds.set(next, now + holdMs)
    } else if (arrived) current.handover = { id: arrived.id, at: now }
  }
  keepQueue()
  if (queued.length) {
    // Reserve the queued seats until their arcs have time to land and rest.
    queued.forEach((id, i) => holds.set(id, current.handover!.at + (i + 1) * bandCard.handoverMs + holdMs))
  }
  if (done) current.report = { id: done.id, at: now, tool: feedTool(was(done.id)!) }
  else if (!arrived && previous.report && now - previous.report.at < bandCard.dotMs) current.report = previous.report
  // B10: a move is issued when someone's place on the stage changes: the step out, the step back, a newcomer, a gap that closes.
  const staged = (places: Map<string, number>) => [...places].filter(([, x]) => x >= bandCard.columnPx).join()
  if (staged(current.places) !== staged(previous.places)) {
    const from = new Map(previous.places)
    const progress = last ? (now - last.at) / bandCard.stepMs : 1
    const hops = new Map<string, HopFrame[]>(), hopStarts = new Map<string, number>()
    const pending: {id: string; x: number; dx: number; dy: number}[] = []
    for (const [id,x] of current.places) {
      // A newcomer starts from its seat; a recalled helper starts from its live arc position.
      if (id === sent?.id && !from.has(id) && x >= bandCard.columnPx) continue
      const start = from.get(id) ?? (x >= bandCard.columnPx ? seatOrigin(slots.indexOf(id),seats) : x)
      const frames = from.has(id) ? last?.hops.get(id) : undefined
      const at = last?.hopStarts.get(id) ?? last?.at ?? now
      const elapsed = (now - at) / bandCard.stepMs
      if (last && frames && elapsed < 1 && start === x) {
        hops.set(id,frames)
        hopStarts.set(id,at)
        const origin = last.from.get(id)
        if (origin === undefined) from.delete(id)
        else from.set(id,origin)
        continue
      }
      const [offset,dy] = frames && elapsed < 1 ? hopOffset(frames,elapsed) : [0,0]
      const dx = start + offset - x
      if (dx || dy) pending.push({id,x,dx,dy})
    }
    // Nobody overtakes: going right the rightmost leads, going left the leftmost.
    const queue = (right: boolean) => pending.filter(p => right ? p.dx < 0 : p.dx >= 0).sort((p,q) => right ? q.x - p.x : p.x - q.x)
    for (const list of [queue(true),queue(false)]) list.forEach(({id,dx,dy},i) => hops.set(id,hopFrames(dx,dy,i,list.length)))
    const drops = toolDrops(visibleCrew(previous))
    const ends = last && progress < 1 ? railEndsAt(previous.wires,drops,last,progress) : undefined
    current.moved = { at: now, from, wires: previous.wires, drops, ends, hops, hopStarts,
      gone: previous.actors.filter(a => (previous.places.get(a.id) ?? 0) >= bandCard.columnPx && !current.places.has(a.id)) }
    const hand = current.handover
    if (hand && hand === previous.handover) {
      // A hop during the hand-over also starts from the feed without the hidden newcomer.
      const visible = visibleCrew(previous, hand.id)
      const wires = crewWires(visible, previous.places, previous.out, crewSeats(previous.actors.length))
      const drops = toolDrops(visible)
      const feed = last?.withoutHandover?.id === hand.id ? last.withoutHandover : last
      current.moved.withoutHandover = { id: hand.id, drops, wires,
        ends: feed && progress < 1 ? railEndsAt(wires,drops,feed,progress) : undefined }
    }
  } else if (previous.moved && now - previous.moved.at < bandCard.stepMs) current.moved = previous.moved
  return withLandings()
}

// A change near a grid boundary cannot shorten an already displayed still.
export function bandSwapAt(last: number | undefined, now: number): number {
  return last === undefined || now < last ? now : Math.max(now, last + bandCard.swapMs)
}

export function captionFor(c: BandCritter, full = false): CaptionRun[] {
  if (c.state === 'asking') return [{ text: ticketBand.critter.asking, ink: colors.amber }]
  if (c.state === 'working' && !c.tool && c.busy) {
    const text = full && !c.label?.trim() ? bandCard.workingStatus : c.label ?? ''
    return [{ text, ink: colors.text, mono: true }]
  }
  const thinking = c.state === 'working' && !c.tool
  const family = thinking ? 'model' : c.tool
  return family ? [{ text: toolWords[family], ink: colors.sky }, { text: words.separator, ink: colors.muted },
    { text: thinking ? words.thinking : c.label ?? '', ink: colors.text, mono: true }] : [{ text: words.idle, ink: colors.muted }]
}

export function bandStatusPicture(caption: CaptionRun[], width: number, spoken: CaptionRun[]): CardPicture {
  const { height, baseline } = bandGauge
  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" overflow="hidden">`
    + `<text xml:space="preserve" x="0" y="${baseline}" font-size="${metrics.panel.doingSize}" font-family="${fonts.words}">`
    + caption.map(run => `<tspan fill="${run.ink}"${run.mono ? ` font-family="${fonts.git}"` : ''}>${esc(run.text)}</tspan>`).join('')
    + '</text></svg>'
  return { source, width, height, alt: spoken.map(run => run.text).join('') }
}

// T116 stage 2: the asking loops (ready, dip, lift, show) of a role's tool; no hat of their own, the Director's cap only where `cap` says.
const drawn = new Map<string, ReturnType<typeof P.poses>>()
const dressOf = (c?: BandCritter) => ({ hat: c?.cap ? leadHat(c.held) : null, held: c?.held ? `p-${c.held}` : null, ground: false, helper: false })
function drawsFor(dress: ReturnType<typeof dressOf>) {
  const key = `${dress.hat ?? ''}:${dress.held ?? ''}`
  if (!drawn.has(key)) drawn.set(key, P.poses(dress))
  return drawn.get(key)!
}
/** A critter whose look is an optional profile plays that profile's move in every state; idle and awake share move 1, working and thinking move 3. */
const PROFILE_ACTION: Partial<Record<OrdinaryCardPose, P.DrawnAction>> = { awake: 'sitting', nod: 'sitting', off: 'sitting', working: 'typing', thinking: 'typing', asleep: 'sleeping' }
function profileLoop(pose: OrdinaryCardPose, moving: boolean, c?: BandCritter) {
  const action = PROFILE_ACTION[pose], frames = profileMove(c?.held, action)
  if (!action || !frames) return undefined
  if (pose === 'nod') return P.fromFeet(1.1,.84,frames[0][0])
  return moving && pose !== 'off' ? P.playAction(action,{ held:`p-${c!.held}`, timing:P.readyTiming }).body : frames[0][0]
}
function loop(pose: OrdinaryCardPose, moving: boolean, now: number, c?: BandCritter) {
  const mine = profileLoop(pose,moving,c)
  if (mine !== undefined) return mine
  const dress = dressOf(c)
  const a = drawsFor(dress)
  switch (pose) {
    // T329: standing, a held thing that moves (the Foreman's parcel, the Scribe's quill) plays its own loop.
    case 'awake': return moving && P.playStanding({ ...dress, timing: P.readyTiming })?.body || a.front('f-open')
    case 'working': return c?.directorAction ? P.playDirectorAction(moving, P.readyTiming, c.held).body : moving ? a.frontC(P.fe(bandMeasures.lookRight))
      : a.play('', { look: a.frontC(P.fe(bandMeasures.lookRight)), blink: a.frontC(P.shutF) }, [['look',32],['blink',1],['look',16]]).body
    case 'asleep': return a.frontC(P.shutF) + P.zed(12.1,-2.7,.5)
    case 'asking': return c?.held ? P.playAsking(c.held, c.askSince, now, c.cap, undefined, moving).body : a.play('', a.waveSet, [['waveA',24],['waveB',2],['waveA',2],['waveB',2],['waveA',18]]).body
    case 'thinking': return a.play('', a.thinkSet, [['stand',4],['upL',5],['upR',5],...P.times(3,['chinA',2],['chinB',2]),['chinA',5],['idea',1],['got',6],['squint',1],['stand',10]],
      [[P.r(11.6,1.4,.7,.7,colors.muted), i => i >= 9 && i < 31], [P.r(12.6,-.2,1,1,colors.muted), i => i >= 14 && i < 31], [P.r(14,-2.4,1.5,1.5,colors.muted), i => i >= 20 && i < 31]]).body
    case 'nod': return P.fromFeet(1.1,.84,a.front('f-open'))
    case 'off': return a.frontC(P.use('f-happy'),'up','down')
  }
}

function tile(x: number, y: number, family: ToolFamily, state: keyof typeof toolLooks, size: number = stripTile.size, held = false) {
  const look = toolLooks[state]
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size/4}" fill="${look.fill}" stroke="${look.stroke}" stroke-width="${held ? 1.5 : 1}">`
    + (held ? `<animate attributeName="fill" calcMode="discrete" values="${look.fill};${colors.wireUnder}" dur="1s" repeatCount="indefinite"/>` : '') + '</rect>'
    + `<use href="#i-${family}" x="${x+2}" y="${y+2}" width="${size-4}" height="${size-4}" stroke="${look.icon}"/>`
}

// Only static silhouettes and cast parts go in defs. Every moving instance owns its clock.
const helperShadows = new Map<string,string>()
const helperStart = / begin="-[\d.]+s"/g

function helperFigure(art: string) {
  // Every track in a helper pose has the same start. Reuse the silhouette
  // across seeks and stamp the current start onto its tracks.
  const start = art.match(helperStart)?.[0] ?? ''
  const key = art.replace(helperStart,' begin="-0s"')
  let shadow = helperShadows.get(key)
  if (shadow === undefined) {
    shadow = critterShadow(readInk(key).children,0.25)
    if (helperShadows.size >= 256) helperShadows.clear()
    helperShadows.set(key,shadow)
  }
  return shadow.replaceAll(' begin="-0s"',start) + art
}

function bandWriter(clock: BandClock, party?: true) {
  // The board paints the band shadow in place. Its opacity layer covers the
  // same area as the pose sequence, including the gaps between silhouettes.
  // T392: the party host wears the party hat in the beret's own use, so it keeps the beret's place, layer and motion.
  // r6: swapped before the shadow too, or the beret's dark silhouette still shows under the hat.
  const dress = (art: string) => party ? art.replaceAll('href="#h-beret"', 'href="#h-party"') : art
  const figure = (art: string, step = 1) => { art = dress(art); return critterShadow(readInk(art).children,step) + art }
  const finish = (width: number, height: number, art: string, alt: string, view = `0 0 ${width} ${height}`): CardPicture => {
    art = dress(art)
    const parts = [...referencedDefinitions(art, castDefinitions)].map(id => castDefinitions.get(id)).join('')
    const elapsed = Math.max(0, clock.now - clock.origin) / 1000
    art = art.replace(/<animate(?:Motion|Transform)?\b[^>]*\/>/g, tag => {
      if (!clock.motion && !(clock.cue?.reduced && tag.includes(' begin='))) return ''
      // T136: loops with a fixed start need a phase from the band clock at every redraw.
      if (tag.includes('repeatCount="indefinite"')) tag = tag.replace(' begin="0s"', '')
      if (tag.includes(' begin=')) return tag.includes('repeatCount="indefinite"') ? tag : tag.replace(/begin="-?0s"/,'begin="-0.000001s"')
      const duration = /dur="([\d.]+)(ms|s)"/.exec(tag)
      const period = duration ? +duration[1] / (duration[2] === 'ms' ? 1000 : 1) : 1
      const phase = +(elapsed % period).toFixed(6) || period
      return tag.replace('/>', ` begin="-${phase}s"/>`)
    })
    const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${view}"><defs>${parts}</defs>${art}</svg>`
    if (source.length > sourceBudget) throw new RangeError('Band SVG exceeds the engine limit')
    return { width, height, source, alt }
  }
  return { figure, finish }
}

export function ownHelpers(yard: Yard, now: number) {
  const me = yard.actors.find(a => a.kind === 'this-chat')
  if (!me) return []
  const local = yard.actors.filter(a => a.kind === 'agent' && a.parent === me.id)
  const own = local.length ? local : yard.roster?.actors.filter(a => a.kind === 'agent' && me.session && a.parent === 'chat:' + me.session)
    .map(a => ({ ...a, id: a.id.replace('agent:' + me.session + ':','') })) ?? []
  return own.filter(a => a.status !== 'failed' && (a.status !== 'done' || now - (a.statusSince ?? a.seenAt) < bandCard.finishMs))
}

// T237: the Conductor's notes rise above the frame the clapperboard fits in, so its pictures grow upwards by whole pixels, the drawing unmoved.
const roomAbove = (held: Held | undefined, seatTop: number) => held === 'conductor' ? Math.max(0, Math.ceil(-seatTop)) : 0
// T392 r6: the party hat stands 4 units tall, so the small pictures grow for it the same way.
const headRoom = (c: BandCritter, seatY: number, scale: number) => c.party ? Math.max(0, Math.ceil(-(seatY + partyHatTop * scale))) : roomAbove(c.held, seatY + cm.top * scale)
const grown = ([width, height]: readonly [number, number], room: number): [number, number, string] =>
  [width, height + room, `0 ${-room} ${width} ${height + room}`]

/** The small asker's frame for a chat holding `held`: a baton holder's grows upwards so its raised note is not cut; the band fitter counts this height. */
export function askerFrame(held?: Held) {
  const { width, height, view: [vx, vy, vw, vh] } = bandMeasures.asker
  const unit = height / vh, room = roomAbove(held, (cm.askTop - vy) * unit)
  return { width, height: height + room, view: [vx, vy - room / unit, vw, vh + room / unit] }
}

export function askerPicture(a: Asker, inChat: boolean, wave: boolean, crouch: boolean, clock: BandClock, id = a.name ?? 'asker', transition?: AskerFrame): CardPicture {
  const { width, height, view } = askerFrame(a.held)
  const alt = askerAlt(a,inChat)
  if (a.kind !== 'chat' && a.kind !== 'me') {
    const source = askerSource(a)
    if (source.length > sourceBudget) throw new RangeError('Band SVG exceeds the engine limit')
    return { width,height,alt,source }
  }
  const writer = bandWriter(clock)
  const cue=clock.motion && clock.cue
  if (cue && cue.move==='landing' && clock.now<cue.paneAt-moveTimes.gap) {
    const frames=pairs[cue.variant].landing.cycle, depart=cue.paneAt-cue.at-moveTimes.gap
    const drop=ladderBy([12,3],bandFlightHeight(cue.bandRow)).slice(0,Math.round(depart/moveTimes.beat))
    const art=drop.map((dy,i)=>windowInk(cue,clock.now,i*moveTimes.beat,(i+1)*moveTimes.beat,
      `<g transform="translate(5.5 ${8+Math.round(dy*2.5/3)/2.5})" fill="${colors.body}" shape-rendering="crispEdges">${writer.figure(frames[i%frames.length].art)}</g>`)).join('')
    return writer.finish(width,height,art,alt,view.join(' '))
  }
  if (cue && cue.move==='leap') {
    const leap=pairs[cue.variant].leap, rise=[...bandAscent(cue.variant,cue.bandRow).reverse(),0]
    const start=bandArrivalAt(cue)-cue.at
    const art=rise.map((dy,i) => windowInk(cue,clock.now,start+i*moveTimes.beat,start+(i+1)*moveTimes.beat,
      `<g transform="translate(5.5 ${8+Math.round(dy*2.5/3)/2.5})" fill="${colors.body}" shape-rendering="crispEdges">${writer.figure(leap.cycle[(rise.length-i)%leap.cycle.length].art)}</g>`)).join('')
    return writer.finish(width,height,art,alt,view.join(' '))
  }
  const figure = (pose: AskerPose) => {
    // T116: holding its role's thing, the asker keeps its arm down and does not wave.
    const arm = a.held ? P.use('cl-arm-r') : pose.wave && clock.motion ? `<g><animateTransform attributeName="transform" type="rotate" values="0 10 2.5;15 10 2.5;0 10 2.5;0 10 2.5" keyTimes="0;.14;.3;1" dur="${bandCard.wavePeriodMs}ms" repeatCount="indefinite"/>${P.use('cl-arm-r-up')}</g>` : P.use('cl-arm-r-up')
    // T116 stage 2: an asker whose role holds a tool dips, lifts and shows it, face as ever (grumpy by the Yard's rule); it still crouches to leave.
    if (a.held && !pose.crouch) return writer.figure(P.playAsking(a.held, a.askSince, clock.now, a.cap, pose.grumpy ? 'f-grump' : 'f-ask', clock.motion).body)
    const rest = P.use('cl-body') + (a.cap ? P.use(leadHat(a.held)) : '') + P.use('cl-arm-l') + (a.held ? P.use(`p-${a.held}`) : '')
    return writer.figure(pose.crouch ? P.fromFeet(1.1,.84,rest + P.use('cl-arm-r') + P.use('f-happy')) : rest + arm + P.use(pose.grumpy ? 'f-grump' : 'f-ask'))
  }
  const ink = figure({id,grumpy:a.grumpy,wave,crouch})
  return writer.finish(width,height,clock.motion ? (a.held && !crouch && !transition?.before ? ink : living(ink,{id,now:clock.now,large:!a.held,phased:!!a.held,
    before:transition?.before && figure(transition.before),elapsed:clock.now-(transition?.at ?? clock.now),keepNewOpaque:true})) : ink,alt,view.join(' '))
}

function helperArt(helper: Actor) {
  const arm = (id: string) => id.endsWith('-up') ? `<g transform="translate(0 .2)">${P.use(id)}</g>` : P.use(id)
  const arms = (l: string, r: string, face = 'f-open') => P.use('cl-body') + arm(l) + arm(r) + P.use(face)
  const held = helper.look === undefined || helper.look === 'plain' ? '' : P.use(`p-${helper.look}`)
  if (helper.status === 'done') return (held ? arms('cl-arm-l','cl-arm-r','f-happy') : arms('cl-arm-l-up','cl-arm-r-up','f-happy')) + held
  if (helper.status === 'waiting-on-you') return (held ? arms('cl-arm-l','cl-arm-r','f-ask') : arms('cl-arm-l','cl-arm-r-up','f-ask')) + held
  return arms('cl-arm-l','cl-arm-r') + held
}

function helperTitle(a: Actor) {
  return `<title>${esc(clipCastName(a,bandCard.titleLimit))}${words.separator}${esc((a.status === 'done' ? bandCard.finished : a.doing?.label ?? words.thinking).slice(0,bandCard.titleLimit))}</title>`
}

/** B10: the free stage right of the card in the calm band, where the crew plays. It draws the card's own crew layer one gap to the right,
 * so a critter that hops over the card's edge leaves one picture as it enters the other.
 * Undefined while nobody is out there or on the way. */
export function stagePicture(yard: Yard, width: number, clock: BandClock, top = stageTop): StagePicture | undefined {
  const occupied = { right: stageX }
  const writer = bandWriter(clock), art = clock.history && crewArt(yard, clock.history, clock, writer, true, occupied)
  if (!art) return
  return { ...writer.finish(width, captionTop - top, `<g transform="translate(${-stageX} ${-top})">${art}</g>`, toolWords.agents),
    occupiedRight: Math.min(width, occupied.right - stageX) }
}

/** M4: one of the crew hops to its place, waiting for its turn only while on the floor. */
function hopFrames(dx: number, dy: number, turn: number, of: number): HopFrame[] {
  const { queue, frames: pieces, risePx } = bandCard.hop
  const queued = of > 1 && dy === 0
  const wait = queued ? queue * turn / (of - 1) : 0, span = queued ? 1 - queue : 1
  // Cosine progress and a squared-sine rise both ease to a stop at either end.
  const frames = Array.from({ length: pieces + 1 }, (_, i): HopFrame => {
    const u = i / pieces, remaining = (1 + Math.cos(Math.PI * u)) / 2
    return [+(wait + span * u).toFixed(4), +(dx * remaining).toFixed(2), +(dy * remaining - risePx * Math.sin(Math.PI * u) ** 2).toFixed(2)]
  })
  if (wait > 0) frames.unshift([0,frames[0][1],frames[0][2]])
  if (frames.at(-1)![0] < 1) frames.push([1,0,0])
  return frames
}

// Sample the same rounded keyframes SMIL interpolates when a new step interrupts this one.
function hopOffset(frames: HopFrame[], elapsed: number) {
  const next = frames.findIndex(([time]) => time > elapsed)
  if (next < 1) return [0,0]
  const [t0,x0,y0] = frames[next-1], [t1,x1,y1] = frames[next]
  const u = (elapsed - t0) / (t1 - t0)
  return [x0 + (x1 - x0) * u,y0 + (y1 - y0) * u]
}

function hop(frames: HopFrame[], timing: string) {
  return `<animateTransform attributeName="transform" type="translate" values="${frames.map(([,x,y]) => `${x} ${y}`).join(';')}" keyTimes="${frames.map(([time]) => time).join(';')}" ${timing}/>`
}

const helperBefore = (a: Actor, clock: BandClock) => clock.motion && a.status !== 'done'
  ? clock.history?.beforeActors?.find(b => b.id === a.id && (b.status !== a.status || b.doing?.tool !== a.doing?.tool))
  : undefined
const helperChangeElapsed = (clock: BandClock) => clock.now - (clock.history?.actorsAt ?? clock.now)

function smallFigure(actor: Actor, writer: ReturnType<typeof bandWriter>, clock: BandClock, hat?: string, seated = false) {
  const posed = (a: Actor) => {
    if (a.codexPose !== undefined) return helperPose(a,clock.now,clock.motion,true)
    if (!usesTimedPose(a)) return undefined
    const pose = a.move === 'asking' && a.moveSince === 0 ? { ...a, moveSince: clock.origin } : a
    return helperFigure(helperPose(pose,clock.now,clock.motion,true,hat))
  }
  // The role's held thing and tool share the same silhouette on the small grid.
  const sprite = (a: Actor) => {
    const held = a.look === 'plain' ? undefined : a.look
    // T116 stage 2: a waiting crew member plays the asking loop of its role's tool (ready alone while motion is off).
    if (held !== undefined && a.status === 'waiting-on-you') {
      const since = oldestAskSince(clock.decisions ?? [], a)
      return writer.figure(P.playAsking(held, since, clock.now, false, undefined, clock.motion).body, 0.25)
    }
    return writer.figure(helperArt(seated && workingStand(a) ? { ...a, look: 'plain' } : a), 0.25)
  }
  const pose = posed(actor)
  const before = (!pose || seated) ? helperBefore(actor, clock) : undefined
  const was = before ? (seated ? posed(before) : undefined) ?? sprite(before) : undefined
  const elapsed = helperChangeElapsed(clock)
  if (pose !== undefined) return was === undefined ? pose : crossfade(pose, was, elapsed, true)
  const art = sprite(actor)
  if (!clock.motion) return art
  return living(art, { id: actor.id, now: clock.now, large: true, preserveBegin: true, before: was, elapsed, keepNewOpaque: true })
}

const feedY = tileTop + stripTile.size
const crewTiming = (now: number, at: number, duration: number) => `dur="${duration}ms" begin="${moveBegin(now - at)}" fill="freeze"`
const launchOpacity = (timing: string, values = '0;1;1', keyTimes = '0;.2;1') =>
  `<animate attributeName="opacity" values="${values}" keyTimes="${keyTimes}" calcMode="discrete" ${timing}/>`

function railGeometry(wires: CrewWires, drops: number[], previousFeed?: CrewFeed, reportDrop?: number) {
  const rightmost = Math.max(...drops, reportDrop ?? -Infinity)
  const feedX = Number.isFinite(rightmost) ? rightmost : Math.max(dropX('you'),...(previousFeed?.drops ?? []))
  const leftmost = Math.min(feedX, ...drops, reportDrop ?? Infinity)
  const reach = (w: CrewWires, origins: number[] = []): RailEnds => ({
    left: Math.min(leftmost,w.home ?? leftmost,...origins),
    right: Math.max(feedX,w.homeRight ?? feedX,w.stage ?? feedX,...origins),
  })
  const ends = reach(wires)
  const before = previousFeed ? previousFeed.ends ?? reach(previousFeed.wires,previousFeed.drops) : ends
  const sweepLength = previousFeed && !drops.length && reportDrop === undefined
    ? Math.max(feedX - before.left,before.right - feedX) : 0
  // With no working drop left, the rail reaches the bend before the drops rise.
  const bend = sweepLength / (sweepLength + helperFeet - feedY)
  return { feedX, ends, before, bend }
}

function railEndsAt(wires: CrewWires, drops: number[], previousFeed: CrewFeed, progress: number): RailEnds {
  const { ends, before, bend } = railGeometry(wires,drops,previousFeed)
  const elapsed = Math.min(1,progress / (bend || 1))
  return { left: before.left + (ends.left - before.left) * elapsed, right: before.right + (ends.right - before.right) * elapsed }
}

function crewFeed(history: BandHistory, clock: BandClock, onStage: boolean, reportEnd?: number, hiddenSeat?: string, occupied?: { right: number }) {
  const { actors, places, out, report } = history
  const moved = clock.motion ? history.moved : undefined
  const previousFeed = hiddenSeat !== undefined && moved?.withoutHandover?.id === hiddenSeat ? moved.withoutHandover : moved
  const crew = visibleCrew(history, hiddenSeat)
  const wires = hiddenSeat === undefined ? history.wires : crewWires(crew, places, out, crewSeats(actors.length))
  const dropLength = helperFeet - feedY
  const reportTiming = report ? crewTiming(clock.now,report.at,bandCard.dotMs) : ''
  const step = moved ? crewTiming(clock.now,moved.at,bandCard.stepMs) : ''
  const line = metrics.line
  const reportDrop = reportEnd === undefined ? undefined : dropX(report!.tool)
  const drops = toolDrops(crew)
  const { feedX, ends, before: starts, bend } = railGeometry(wires,drops,previousFeed,reportDrop)
  const feed = (d: string, phase: number, change: string, running = false) => {
    const dashes = clock.motion && running ? `<animate attributeName="stroke-dashoffset" from="${phase}" to="${phase + motionTimes.dashRun}" dur="${motionTimes.agentDash}ms" repeatCount="indefinite"/>` : ''
    return `<path d="${d}" fill="none" stroke="${colors.sky}" stroke-width="${line.agentWidth}" stroke-dasharray="${line.dash.join(' ')}" stroke-dashoffset="${phase}">${dashes}${change}</path>`
  }
  // Both pictures clip the same rightward rail, with its dashes sought on the shared clock.
  const rail = (right: boolean, running: boolean) => {
    const end = right ? ends.right : ends.left, before = right ? starts.right : starts.left
    if (onStage && (!right || Math.max(end,before) <= stageX)) return ''
    const path = (x: number) => `M${feedX} ${helperFeet}H${x}`
    const extension = reportEnd !== undefined && (right ? reportEnd > end : reportEnd < end) ? reportEnd : undefined
    if (occupied && right) occupied.right = Math.max(occupied.right, end, before, extension ?? end)
    const sweep = bend ? [path(before),path(end),path(end)] : [path(before),path(end)]
    let change = before === end ? '' : `<animate attributeName="d" values="${sweep.join(';')}"${bend ? ` keyTimes="0;${bend};1"` : ''} ${step}/>`
    if (extension !== undefined && reportDrop !== undefined) {
      const fraction = Math.abs(extension - end) / (Math.abs(extension - reportDrop) + dropLength)
      change = `<animate attributeName="d" values="${path(extension)};${path(end)};${path(end)}" keyTimes="0;${fraction};1" ${reportTiming}/>`
    }
    return end !== feedX || change ? feed(path(end),right ? feedX - stageX : stageX - feedX,change,running) : ''
  }
  const rightRail = rail(true,true)
  let art = rail(false,!rightRail) + rightRail
  if (!onStage) {
    const drop = (x: number, retractFor?: 'step' | 'report', running = false) => {
      const vertical = (y: number) => `M${x} ${feedY}V${y}`
      const run = retractFor === 'report' ? Math.abs(reportEnd! - x) : 0
      const delay = retractFor === 'report' ? run / (run + dropLength) : bend
      const retract = delay ? [vertical(helperFeet),vertical(helperFeet),vertical(feedY)] : [vertical(helperFeet),vertical(feedY)]
      const change = retractFor ? `<animate attributeName="d" values="${retract.join(';')}"${delay ? ` keyTimes="0;${delay};1"` : ''} ${retractFor === 'report' ? reportTiming : step}/>` : ''
      const goesRight = x === feedX && (wires.stage !== undefined || previousFeed?.wires.stage !== undefined || (wires.homeRight ?? feedX) > feedX)
      return feed(vertical(helperFeet),(goesRight ? x - stageX : stageX - x) - dropLength,change,running)
    }
    if (art || wires.home !== undefined) for (const x of drops) art += drop(x,undefined,!art)
    for (const x of previousFeed?.drops ?? []) if (!drops.includes(x) && x !== reportDrop) art += drop(x,'step',!art)
    if (reportDrop !== undefined && !drops.includes(reportDrop)) art += drop(reportDrop,'report',!art)
  }
  return art
}

/** B9, B10: the crew (helpers and started chats alike) in the card's own px, as the card draws it or as the stage right of it does.
 * The dashed feed is behind the feet and runs on along the stage floor to whoever plays there. A critter is drawn in a picture when it
 * stands there or comes from there; it wears the drawing of the place it goes to, and at the end every one-shot transform is identity. */
function crewArt(yard: Yard, history: BandHistory, clock: BandClock, writer: ReturnType<typeof bandWriter>, onStage: boolean, occupied?: { right: number }) {
  const { actors: crew, places } = history
  const seats = crewSeats(crew.length), pitch = bandCard.slotPitch, y = helperFeet - 8 * bandCard.helperScale
  const staged = (x: number) => x >= bandCard.columnPx
  const wire = (tool: ToolFamily, x: number) => `M${dropX(tool)} ${feedY}V${helperFeet}H${x}`
  // A direct stage arrival follows its send clock through settle, including SVG remounts.
  const send = yard.party ? undefined : ownSend(clock, yard.actors.find(a => a.kind === 'this-chat')?.session)
  const sent = send && crew.find(a => a.session === send.event.session && staged(places.get(a.id) ?? 0))
  const hand = send && sent ? { id: sent.id, at: send.at } : clock.motion ? history.handover : undefined
  const report = history.report, moved = clock.motion ? history.moved : undefined
  const reportX = clock.motion && report ? places.get(report.id) : undefined
  const reportEnd = reportX !== undefined && !staged(reportX) ? reportX + bandCard.slotFeedInset : undefined
  const step = moved ? crewTiming(clock.now,moved.at,bandCard.stepMs) : ''
  const handX = hand && places.get(hand.id)
  const launch = hand && handX !== undefined && !moved?.hops.has(hand.id) ? hand : undefined
  const launchTiming = launch ? crewTiming(clock.now,launch.at,bandCard.handoverMs) : ''
  let art = crewFeed(history,clock,onStage,reportEnd,undefined,occupied)
  if (launch && crew.some(a => a.id === launch.id && a.status === 'working')) {
    // Connect the newcomer's feed when the arc reaches the seat.
    const before = crewFeed(history,clock,onStage,reportEnd,launch.id,occupied)
    const contactTimes = `0;${bandCard.handoverContact};1`
    if (art !== before) art = (art ? `<g opacity="0">${launchOpacity(launchTiming,'0;1;1',contactTimes)}${art}</g>` : '') +
      (before ? `<g>${launchOpacity(launchTiming,'1;0;0',contactTimes)}${before}</g>` : '')
  }
  let sprites = ''
  const inset = onStage ? bandCard.stageSeatInset : bandCard.seatInset
  const held = (a: Actor, x: number) => tile(x,16 - bandCard.crewTile - 1,a.doing ? feedTool(a) : 'model','running',bandCard.crewTile,true)
  const figure = (a: Actor) => {
    const profile = a.look ?? heldOf(a)
    const hat = leadHat(profile)
    const dressed = isOrchestrator(yard, a) && (profile === 'director' || a.move === 'reading' && hat === 'h-beret')
    return smallFigure(a, writer, clock, dressed ? hat : undefined, !onStage)
  }
  const reserve = (a: Actor, x: number, frames?: HopFrame[]) => {
    if (!occupied) return
    // A standing figure and its tile fit within the asker width. Give moving poses the full stage seat.
    const width = a.codexPose !== undefined || usesTimedPose(a) ? bandCard.lineupPitch : bandMeasures.asker.width
    occupied.right = Math.max(occupied.right, x + width + Math.max(0, ...(frames ?? []).map(([, dx]) => dx)))
  }
  for (const a of visibleCrew(history)) {
    const x = places.get(a.id)
    if (x === undefined) continue
    const frames = moved?.hops.get(a.id), from = x + (frames?.[0][1] ?? 0)
    if (staged(x) !== onStage && !(frames && (onStage ? from + pitch > stageX : from < stageX))) continue
    reserve(a, x, frames)
    let tool = ''
    if (onStage) {
      if (a.status === 'working' && a.codexPose === undefined) tool = held(a, bandCard.crewStageTileX)
    } else {
      const sign = (actor: Actor) => workingStand(actor) ? held(actor, bandCard.crewSeatTileX) : ''
      tool = sign(a)
      const before = helperBefore(a, clock)
      if (before) {
        const oldTool = sign(before)
        if (oldTool !== tool) tool = crossfade(tool, oldTool, helperChangeElapsed(clock), true)
      }
    }
    let sprite = `<g transform="translate(${inset} 0) scale(${bandCard.helperScale})">${figure(a)}</g>` + tool
    const launching = a.id === launch?.id
    if (launching) {
      // Lift inside the assigned seat. The strip and adjacent seats stay clear.
      sprite = `<g>${launchOpacity(launchTiming)}`
        + `<animateMotion path="M0 0L0 -${bandCard.helperGap}Q0 -${bandCard.helperGap} 0 0" keyPoints="0;0;.12;1;1" keyTimes="0;.2;.5;${bandCard.handoverContact};1" calcMode="linear" ${launchTiming}/>`
        + `<g transform="translate(0 16)"><g><animateTransform attributeName="transform" type="scale" values="1 1;1 1;1.08 .92;1 1" keyTimes="0;${bandCard.handoverContact};.94;1" ${launchTiming}/><g transform="translate(0 -16)">${sprite}</g></g></g></g>`
    }
    if (moved && frames) {
      const timing = crewTiming(clock.now,moved.hopStarts.get(a.id) ?? moved.at,bandCard.stepMs)
      sprite = `<g>${hop(frames,timing)}${!moved.from.has(a.id) ? `<animate attributeName="opacity" values="0;1;1" keyTimes="0;.2;1" ${timing}/>` : ''}${sprite}</g>`
    }
    sprites += `<g${staged(x) ? '' : ` data-slot="${x / pitch}"`} transform="translate(${x} ${y})">${helperTitle(a)}${sprite}</g>`
    const outbound = launching && a.status === 'working'
    if (outbound || !onStage && reportEnd !== undefined && a.id === report?.id) {
      const dotTiming = outbound ? launchTiming : crewTiming(clock.now,report!.at,bandCard.dotMs)
      const keyTimes = outbound ? '0;.5;1' : '0;1'
      sprites += `<circle r="${motionTimes.agentDotRadius}" fill="${colors.text}" opacity="0"><animate attributeName="opacity" values="${outbound ? '0;1;0' : '1;0'}" keyTimes="${keyTimes}" calcMode="discrete" ${dotTiming}/>`
        + `<animateMotion path="${wire(outbound ? feedTool(a) : report!.tool,x + bandCard.slotFeedInset)}" keyPoints="${outbound ? '0;0;1' : '1;0'}" keyTimes="${keyTimes}" calcMode="linear" ${dotTiming}/></circle>`
    }
  }
  // Whoever stops working out on the stage fades where it stood; nobody goes by a cut.
  if (onStage) for (const a of moved?.gone ?? []) {
    const x = moved!.from.get(a.id)!
    if (sent && x === places.get(sent.id)) continue
    reserve(a, x)
    sprites += `<g transform="translate(${x} ${y})"><g><animate attributeName="opacity" values="1;0;0" keyTimes="0;.4;1" ${step}/>`
      + `<g transform="translate(${inset} 0) scale(${bandCard.helperScale})">${figure(a)}</g></g></g>`
  }
  const waiting = crew.filter(a => !places.has(a.id))
  const away = waiting.filter(a => history.out.includes(a.id)).length
  const more = (x: number, n: number) => n ? `<text x="${x}" y="${helperFeet}" fill="${colors.muted}" font-family="${fonts.words}" font-size="11.5">${bandCard.more(n)}</text>` : ''
  const awayX = stageX + bandCard.stageInset + [...places.values()].filter(staged).length * bandCard.lineupPitch
  if (occupied && away) occupied.right = Math.max(occupied.right, awayX + bandCard.moreWidth(away))
  sprites += onStage ? more(awayX,away) : more(Math.min(overflowX(places,seats) + bandCard.helperGap,bandCard.columnPx - bandCard.moreWidth(waiting.length - away)),waiting.length - away)
  return onStage && !sprites ? '' : art + sprites
}

export function ownSend(clock: BandClock, session?: string) {
  const cue = clock.cue
  return clock.motion && session !== undefined && cue?.event.kind === 'newcomer' && cue.event.parent === session &&
    clock.now >= cue.at && clock.now < cue.end ? cue : undefined
}

// Keep the caption argument for existing callers of the standalone card renderer.
export function cardPicture(yard: Yard, band: Band, c: BandCritter, mode: CardMode, _caption: CaptionRun[], clock: BandClock, returnTile?: { tool: ToolFamily; at: number }, poseOverride?: CardPose): CardPicture {
  const writer = bandWriter(clock, c.party), me = yard.actors.find(a => a.kind === 'this-chat'), history = clock.history
  const poseOf = (c: BandCritter) => c.state === 'working' && !c.tool && !c.busy ? 'thinking' : c.state
  const full = mode === 'card', small = mode === 'compact'
  const deploy = typeof poseOverride === 'object' ? poseOverride : undefined
  const pose = typeof poseOverride === 'string' ? poseOverride : poseOf(c)
  const alt = !full ? bandAlt(c) : c.state === 'asking' ? ticketBand.critter.raisedHand : bandAlt({ ...c, label: undefined })
  const send = yard.party ? undefined : ownSend(clock, me?.session)
  const returning = !send && !deploy && !c.tool && returnTile && clock.motion && clock.now - returnTile.at < bandCard.liftMs ? returnTile : undefined
  const family = deploy ? undefined : c.tool ?? returning?.tool
  const elapsed = clock.now - (returning?.at ?? me?.doing?.since ?? 0)
  const tripStart = returning?.at ?? me?.doing?.since
  const travelling = !send && !clock.first && family && clock.motion && full && band.kind === 'calm' && tripStart !== undefined
    && (history?.mountedAt === undefined || tripStart > history.mountedAt) && elapsed >= 0 && elapsed < bandCard.liftMs
  const at = (p: OrdinaryCardPose, tool?: ToolFamily, critter = c) => {
    const body = loop(p,clock.motion,clock.now,critter)
    const hand = !small && tool ? `<g transform="scale(${1/5.5})">${tile(61.2,7,tool,'running',18,true)}</g>` : ''
    return writer.figure(body + hand, small ? 1 : .18)
  }
  const before = send || poseOverride === 'asking' ? undefined : history?.previous
  const actor = (tool?: ToolFamily) => {
    const art = at(pose, tool)
    const authored = pose === 'asking' && !!c.held || pose === 'working' && !!c.directorAction
    return clock.motion && (!authored || before) ? living(art, { id: me?.session ?? me?.id ?? 'this-chat', now: clock.now,
      large: !authored, phased: authored, sleep: pose === 'asleep', before: before && at(poseOf(before), before.tool, before),
      elapsed: clock.now - (history?.changedAt ?? clock.now), keepNewOpaque: true }) : art
  }
  const compact = bandCard.compactSeat
  const atCompactSeat = (ink: string) => `<g transform="translate(${compact.x} ${compact.y}) scale(${compact.scale})">${ink}</g>`
  if (small && !deploy) {
    const [width, height, view] = grown(bandCard.framePx.compact, headRoom(c, compact.y, compact.scale))
    return writer.finish(width,height,atCompactSeat(actor()),alt,view)
  }
  const y = full ? bandColumn.bigFeet - 44 : 17.05
  const begin = moveBegin(elapsed)
  const tripDuration = bandCard.liftMs / 1000
  const untilArrival = (inner: string, after = false) => `<g display="${after ? 'none' : 'inline'}"><animate attributeName="display" calcMode="discrete" values="${after ? 'none;inline' : 'inline;none'}" keyTimes="0;1" dur="${tripDuration}s" begin="${begin}" fill="freeze"/>${inner}</g>`
  let body = deploy ? '' : travelling && !returning ? untilArrival(actor()) + untilArrival(actor(family),true) : actor(travelling ? undefined : family)
  const handover = deploy ? undefined : history?.handover
  const sendAt = !deploy && send && poseOverride !== 'asking' ? send.at : handover?.at
  if (sendAt !== undefined && clock.motion && (full || send)) body = `<g><animateTransform attributeName="transform" type="rotate" values="0 5.5 8;0 5.5 8;-5 5.5 8;0 5.5 8;0 5.5 8" keyTimes="0;.2;.35;.5;1" dur="${bandCard.handoverMs}ms" begin="${moveBegin(clock.now-sendAt)}" fill="freeze"/>${body}</g>`
  let art = `<g transform="translate(37.5 ${y}) scale(5.5)">${body}</g>`
  if (deploy) {
    const scale = small ? compact.scale : full ? bandMeasures.unit : 3.2
    const bodyY = small ? compact.y : full ? y : bandCard.framePx.narrow[1] - 8 * scale - 1
    const index = yard.lanes.findIndex(one => one.id === deploy.lane)
    const stripe = yard.lanes[index]?.colour ?? (index < 0 ? colors.muted : neonInk.lanes[index % neonInk.lanes.length]!)
    const clawd = drawsFor({ ...dressOf(c), held: null })
    const cast = (body: string) => writer.figure(body, .18)
    const ink = deployArt(deploy, stripe, -bodyY / scale, scale, clock.motion, (eyes, armsUp) => {
      const arms = armsUp ? 'lift' : 'down'
      return cast(clawd.frontC(eyes, arms, arms))
    }, () => cast(loop('off', clock.motion, clock.now, c)), small)
    if (small) return writer.finish(...bandCard.framePx.compact,atCompactSeat(ink),alt)
    art = `<g transform="translate(37.5 ${bodyY}) scale(${scale})">${ink}</g>`
  }
  if (!full) {
    const [width, height, view] = grown(bandCard.framePx.narrow, deploy ? 0 : headRoom(c, y, bandMeasures.unit))
    return writer.finish(width,height,art,alt,view)
  }
  // The crew: this chat's helpers and the chats it started (B12), seated by `bandPictures`; drawn on its own, the card seats its helpers.
  const seated = history ?? seatBand(undefined,ownHelpers(yard,clock.now),undefined,mode,band.kind,c,clock.now,false)
  const helpers = seated.actors
  const fed = new Set(helpers.filter(a => a.status === 'working').map(feedTool))
  const lit = (deploy ? c.tool : family) ?? (pose === 'thinking' ? 'model' : undefined)
  const { size, barGap, barHeight, barStep } = stripTile
  TOOL_FAMILIES.forEach((f,i) => {
    const x = stripX(i), used = me?.uses?.[f] ?? 0
    const state = f === lit || fed.has(f) ? 'running' : used ? 'used' : 'unused'
    const slot = `<rect x="${x}" y="${tileTop}" width="${size}" height="${size}" rx="${size/4}" fill="none" stroke="${toolLooks.used.stroke}" stroke-dasharray="2 2"/>`
    if (f !== family || fed.has(f) || f === 'agents' && helpers.length) art += tile(x,tileTop,f,state)
    else if (returning && travelling) art += untilArrival(slot) + untilArrival(tile(x,tileTop,f,used ? 'used' : 'unused'),true)
    else art += slot
    if (f === 'agents' && sendAt !== undefined && clock.motion) art += `<rect x="${x}" y="${tileTop}" width="${size}" height="${size}" rx="${size/4}" fill="${colors.sky}" opacity="0"><animate attributeName="opacity" values=".7;0;0" keyTimes="0;.2;1" dur="${bandCard.handoverMs}ms" begin="${moveBegin(clock.now-sendAt)}" fill="freeze"/></rect>`
    if (used) art += `<rect x="${x}" y="${tileTop+size+barGap}" width="${Math.min(size,used*barStep)}" height="${barHeight}" fill="${toolLooks[state].bar}"/>`
  })
  if (travelling && family) {
    const slot = stripX(TOOL_FAMILIES.indexOf(family))
    const trip = bandCard.tileTrip
    const firstX = Math.round(slot + (trip.firstTargetX-slot)*trip.firstFraction)
    const stops = trip.risePx.map((rise,i) => `${i === 0 ? firstX : trip.handX} ${tileTop-rise}`)
    if (returning) stops.reverse()
    art += untilArrival(`<g><animateTransform attributeName="transform" type="translate" calcMode="discrete" values="${stops.join(';')}" keyTimes="${trip.keyTimes}" dur="${tripDuration}s" begin="${begin}" fill="freeze"/>${tile(0,0,family,'running')}</g>`)
  }
  art += crewArt(yard, seated, clock, writer, false)
  return writer.finish(bandCard.columnPx + (clock.bridge ? bandCard.columnGap : 0),cardHeight,art,alt)
}

export function startOnCard(yard:Yard,now:number) {
  const own=yard.actors.find(a => a.kind==='this-chat')?.session
  return own ? visibleStart(startsAt(yard.events ?? [],now).pending.get(own),now) : undefined
}

