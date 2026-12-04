import { CELL } from '../answering.ts'
import { captionLines, loopTime, replayCaption, replayPictureDuration, replaySteps, replayTicketScene, replayYardScene,
  type ReplayControl, type ReplayCrop, type ReplayPicture, type ReplayStep, type ReplayVisit } from '../replay.ts'
import { paintTicketCard } from '../ticket-details.ts'
import { glassPill } from '../caption.ts'
import { captionLimits, deployTotalMs, deployWait, moveTimes, paneRowPx, poseSecondMs, replayLayout as sizing,
  replayWords as words, ticketCard } from '../words.ts'
import { deployArt } from './deploy-wait.ts'
import { draw, ticketWriter } from './index.ts'
import { living } from './life.ts'
import { colors, fonts, neonInk } from './looks.ts'
import { answerCheer, timedSwap } from './moves.ts'
import { escapeNeon, neonWriter } from './neon.ts'
import { playAction, playAskingLoop, playDirectorAction, playProfile, poses } from './poses.ts'
import { sweep } from './sweep.ts'
import { yardMapWriter } from './yardmap.ts'

type Scene = { source: string; crop: ReplayCrop }
type Move = ReplayStep['move']
const controls = Object.keys(words.buttons) as ReplayControl[]

const seconds = (ms: number) => ms / poseSecondMs
const timingAt = (elapsed: number) => (duration: number) =>
  ` dur="${duration}s" begin="${-(seconds(elapsed) % duration)}s" repeatCount="indefinite"`

function figure(body: string, crop: ReplayCrop = sizing.actor): Scene {
  const writer = neonWriter('full', true)
  return { source: writer.finish(`<svg xmlns="http://www.w3.org/2000/svg"><defs/>${body}</svg>`), crop }
}

type Person = Exclude<Move, { kind: 'picture' }>
function person(move: Person, start: number, now: number) {
  const elapsed = now - start
  const timing = timingAt(elapsed)
  switch (move.kind) {
    case 'standing': {
      const { role } = move
      const body = poses({ held: role && `p-${role}`, hat: role === 'director' ? 'h-beret' : undefined }).front('f-open')
      return { scene: figure(living(body, { id: '', now: elapsed, large: true, phase: 0 }), sizing.standing) }
    }
    case 'action': return { scene: figure(playAction(move.action, { timing }).body) }
    case 'asking': return { scene: figure(playAskingLoop(move.role, move.role === 'director', timing).body, sizing.asking) }
    case 'director': return { scene: figure(playDirectorAction(true, timing).body, sizing.asking) }
    case 'profile': return { scene: figure(playProfile(move.name, { timing })!.body) }
    case 'sweep': return { scene: figure(sweep({ timing }).body) }
    case 'cheer': {
      const { at, nextAt } = loopTime(start, now, moveTimes.happy)
      const phase = now - at
      const stand = poses().front('f-open')
      return { nextAt, scene: figure(phase < moveTimes.happy ?
        timedSwap(moveTimes.happy, phase, answerCheer(), stand) : stand, sizing.standing) }
    }
  }
}

function ticketMove(move: Parameters<typeof replayTicketScene>[0], start: number, now: number) {
  const { scene, clock, nextAt, card } = replayTicketScene(move, start, now)
  const [rendered] = ticketWriter(scene, clock, undefined, undefined, false, false, card?.lane.index).pictures()
  if (!card) return { nextAt, source: rendered.source }
  const { plan, picture } = card
  const painted = paintTicketCard({ ...picture, ...rendered }, plan, CELL)
  const line = plan.words.parts.map(({ text, color, bold, gap }) =>
    `<tspan fill="${color}" font-weight="${bold ? 'bold' : 'normal'}">${escapeNeon((gap ? ' ' : '') + text)}</tspan>`).join('')
  const nativeLine = `<text x="${plan.column * CELL.width}" y="${(plan.row + .5) * CELL.height}" dominant-baseline="central" xml:space="preserve" font-size="${ticketCard.stillFont}">${line}</text>`
  const source = painted.source.replace(/<\/svg>\s*$/, () => nativeLine + '</svg>')
  return { nextAt, source }
}

function yardMove(move: Parameters<typeof replayYardScene>[0], start: number, now: number) {
  const { map, clock, nextAt } = replayYardScene(move, start, now)
  const [picture] = yardMapWriter(map, draw, clock).pictures()
  // The arriving train can start outside the ordinary Yard viewport.
  return { nextAt, source: picture.source.replace('overflow="hidden"', 'overflow="visible"') }
}

function deploy(move: 'deployCrate' | 'deployTick', start: number, now: number) {
  const box = sizing.deploy
  const liftMs = deployWait.raiseMs + deployWait.riseMs
  const crate = move === 'deployCrate'
  const round = loopTime(start, now, replayPictureDuration(move))
  const liftEnd = round.at + liftMs
  const beat = crate ? now < liftEnd ? 'lift' : 'wait' : 'landed'
  const phase = now - (beat === 'wait' ? liftEnd : round.at)
  const writer = neonWriter('full')
  const clawd = poses({ hat: 'h-beret' })
  const ink = !crate && phase >= deployTotalMs ? clawd.frontC('<use href="#f-happy"/>', 'up', 'down') :
    deployArt({ beat, elapsed: phase }, neonInk.lanes[0], box.top, box.artScale, true, (eyes, up) => {
      const arms = up ? 'lift' : 'down'
      return clawd.frontC(eyes, arms, arms)
    }, () => clawd.frontC('<use href="#f-happy"/>', 'up', 'down'), false)
  const embarked = beat !== 'wait' ? ink : ink.replace(/<animate\w*\b[^>]*repeatCount="indefinite"[^>]*>/g, tag => {
    const duration = /dur="([\d.]+)ms"/.exec(tag)
    return duration ? tag.replace(/\/>$/, ` begin="${-seconds(phase % Number(duration[1]))}s"/>`) : tag
  })
  const source = writer.finish(`<svg xmlns="http://www.w3.org/2000/svg"><defs/>${embarked}</svg>`)
  return { nextAt: beat === 'lift' ? liftEnd : round.nextAt, source }
}

function picture(move: ReplayPicture, start: number, now: number) {
  switch (move) {
    case 'drive': case 'helperIn': case 'helperOut': case 'compact': case 'full': case 'card':
      return ticketMove(move, start, now)
    case 'deployCrate': case 'deployTick': return deploy(move, start, now)
    default: return yardMove(move, start, now)
  }
}

export type ReplayFrame = {
  visit: ReplayVisit; now: number; width: number; height: number; nextAt?: number; source: string; alt: string;
  pills: { action: ReplayControl; x: number; w: number }[]; pillY: number;
}

export function drawReplay(visit: ReplayVisit, now: number, width: number, height: number, prior?: ReplayFrame): ReplayFrame {
  if (prior?.visit === visit && prior.width === width && prior.height === height &&
    now >= prior.now && now < (prior.nextAt ?? Infinity)) return prior
  const { move } = replaySteps[visit.index]
  now = Math.max(now, visit.at)
  let frame: { nextAt?: number; scene: Scene }
  if (move.kind === 'picture') {
    const { nextAt, source } = picture(move.picture, visit.at, now)
    const { picturePad: pad, pictureBounds } = sizing
    const [left, top, right, bottom] = pictureBounds[move.picture]
    frame = { nextAt, scene: { source, crop: { x: left - pad, y: top - pad, w: right - left + 2 * pad, h: bottom - top + 2 * pad } } }
  } else frame = person(move, visit.at, now)
  const { source, crop } = frame.scene
  const { margin, gap, font, lineHeight } = sizing
  const { description, count } = replayCaption(visit.index)
  const roomWidth = Math.max(0, width - 2 * margin)
  const lines = [...captionLines(description, roomWidth), count]
  const pillY = Math.floor((height - margin - captionLimits.pillHeight) / paneRowPx) * paneRowPx
  const captionY = pillY - gap - lineHeight * lines.length
  const roomHeight = Math.max(0, captionY - margin - gap)
  const fit = Math.min(roomWidth / crop.w, roomHeight / crop.h)
  const { bar, side, deployBar, deploySide } = sizing.pictureCap
  const deployStep = move.kind === 'picture' && (move.picture === 'deployCrate' || move.picture === 'deployTick')
  const cap = deployStep ? (width < height ? deploySide : deployBar) : (width < height ? side : bar)
  const scale = move.kind === 'picture' ? Math.min(fit, cap) : Math.floor(fit)
  const artWidth = crop.w * scale, artHeight = crop.h * scale
  const artX = Math.max(margin, Math.floor((width - artWidth) / 2))
  const artY = Math.max(margin, margin + Math.floor((roomHeight - artHeight) / 2))
  const art = scale <= 0 ? '' : source.replace(/^<svg\b[^>]*>/, root =>
    root.replace(/\s(?:x|y|width|height|viewBox)="[^"]*"/g, '').slice(0, -1) +
    ` x="${artX}" y="${artY}" width="${artWidth}" height="${artHeight}" viewBox="${crop.x} ${crop.y} ${crop.w} ${crop.h}">`)
  const label = lines.map((line, i) =>
    `<text x="${width / 2}" y="${captionY + (i + .5) * lineHeight}" dominant-baseline="central" text-anchor="middle" fill="${i === lines.length - 1 ? colors.muted : colors.text}">${escapeNeon(line)}</text>`).join('')
  const pillWidth = Math.max(0, Math.min(captionLimits.pillWidth, Math.floor((roomWidth - gap * (controls.length - 1)) / controls.length)))
  const left = Math.floor((width - controls.length * pillWidth - gap * (controls.length - 1)) / 2)
  const pills = controls.map((action, i) => ({ action, x: left + i * (pillWidth + gap), w: pillWidth }))
  const buttons = pills.map(({ action, x, w }) => glassPill(x, pillY, w, words.buttons[action])).join('')
  const alt = `${description} ${count}`
  return { visit, now, width, height, nextAt: frame.nextAt, alt,
    pills, pillY,
    source: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${fonts.words}" font-size="${font}"><rect width="${width}" height="${height}" fill="${colors.canvas}"/>${art}${label}${buttons}</svg>` }
}
