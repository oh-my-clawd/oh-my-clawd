import { bandCard, deployLandedMs, deployTotalMs, deployWait } from '../words.ts'
import { colors } from './looks.ts'
import { moveBegin } from './moves.ts'
import { fe, r } from './poses.ts'

export type DeployPose = { beat: 'held' | 'lift' | 'wait' | 'calm' | 'landed'; lane?: string; elapsed: number }

const crateX = 5.5, aboveHead = -3.8, inBeam = aboveHead - 3.4
const armInk = '#B79CFF', suckerInk = '#E6DBFF'
const groupAt = (x: number, y: number, art: string) => `<g transform="translate(${x} ${y})">${art}</g>`

function crate(stripe: string, x: number, y: number, turning = false) {
  const turn = turning ? `<animateTransform attributeName="transform" type="scale" calcMode="discrete" values="1 1;.75 1;.2 1;.75 1;.75 1" keyTimes="${deployWait.turnAtMs.map(at => at / deployWait.turnMs).join(';')}" dur="${deployWait.turnMs}ms" repeatCount="indefinite"/>` : ''
  const wood = r(-1.5, 0, 3, 2, '#C8A064') + r(-1.5, .7, 3, .5, stripe)
    + r(-1.5, 0, 3, .3, '#E3C690') + r(-.3, 1.5, .6, .5, '#8A6A3A')
  return groupAt(x, y, `<g>${turn}${wood}</g>`)
}

function beam(top: number, opacity: number) {
  return `<path d="M4.1 ${top}H6.9L7.8 -.9H3.2Z" fill="url(#deploy-light)" opacity="${opacity}"/>`
}

function squares(top: number) {
  const beats = deployWait.squaresMs / deployWait.beatMs
  return [4.5, 5.35, 6.2].map((x, i) => {
    const values = Array.from({ length: beats }, (_, j) => (j + Math.round(beats * i / 3)) % beats)
    const height = values.map(step => `0 ${((top + .5 - aboveHead) * step / beats).toFixed(3)}`).join(';')
    const alpha = values.map(step => Math.min(1, step / deployWait.squareFadeInBeats, (beats - step) / deployWait.squareFadeOutBeats)).join(';')
    const timing = `calcMode="discrete" dur="${deployWait.squaresMs}ms" repeatCount="indefinite"`
    return `<g><animateTransform attributeName="transform" type="translate" values="${height}" ${timing}/>${r(x, aboveHead, .5, .5, colors.sky).replace('/>', `><animate attributeName="opacity" values="${alpha}" ${timing}/></rect>`)}</g>`
  }).join('')
}

function tentacle(top: number, tip: number) {
  const { armStroke, suckerRadius } = deployWait
  const y = (at: number) => Math.max(top + armStroke / 2, at)
  return `<path d="M5.4 ${y(top)}C5.4 ${y(tip - 4)} 3 ${y(tip - 3)} 3.75 ${y(tip - 1.2)}Q4.2 ${y(tip + .25)} ${crateX - 1.5} ${y(tip)}" fill="none" stroke="url(#deploy-arm)" stroke-width="${armStroke}" stroke-linecap="round"/>`
    + [[4.7, -3], [3.9, -1.95], [4.2, -.7]].map(([x, offset]) => `<circle cx="${x}" cy="${Math.max(top + suckerRadius, tip + offset)}" r="${suckerRadius}" fill="${suckerInk}"/>`).join('')
}

/** A one-off made of cast-grid drawings. Its base drawing is the frame at this reading. */
function once(duration: number, elapsed: number, draw: (at: number) => string, holdLast = true) {
  const count = duration / deployWait.beatMs
  return Array.from({ length: count }, (_, i) => {
    const start = i / count, end = (i + 1) / count
    const stops = i === 0 ? [0, end, 1] : i === count - 1 ? [0, start, 1] : [0, start, end, 1]
    const values = i === 0 ? 'inline;none;none' : i === count - 1 ? `none;inline;${holdLast ? 'inline' : 'none'}` : 'none;inline;none;none'
    const display = i === Math.floor(elapsed / deployWait.beatMs) ? 'inline' : 'none'
    return `<g display="${display}"><animate attributeName="display" calcMode="discrete" values="${values}" keyTimes="${stops.join(';')}" dur="${duration}ms" begin="${moveBegin(elapsed)}" fill="freeze"/>${draw(i * deployWait.beatMs)}</g>`
  }).join('')
}

function landedArt(stripe: string, top: number, scale: number, elapsed: number, motion: boolean, actor: string, happy: string, compact: boolean) {
  const { tickMs, reachMs, pullMs, beatMs, fadeMs, tick } = deployWait
  const crateY = Math.max(inBeam, top + Math.max(...tick.popPx) / (2 * scale))
  const draw = (at: number) => {
    const pull = Math.max(0, at - tickMs - reachMs) / pullMs
    const y = crateY + (top - crateY) * pull
    const armY = at < tickMs + reachMs ? top + (crateY - top) * (at - tickMs) / reachMs : y
    return (at >= tickMs ? tentacle(top, armY) : '') + crate(stripe, crateX, y)
  }
  const timing = `begin="${moveBegin(elapsed)}" fill="freeze"`
  const done = elapsed >= deployLandedMs
  const fadeAt = deployTotalMs - fadeMs
  const opacity = motion ? Math.min(1, (deployTotalMs - elapsed) / fadeMs) : 1
  const fade = (ink: string) => motion
    ? `<g opacity="${opacity}"><animate attributeName="opacity" values="1;1;0" keyTimes="0;${fadeAt / deployTotalMs};1" dur="${deployTotalMs}ms" ${timing}/>${ink}</g>`
    : ink
  const untilHappy = (ink: string, after: boolean) => `<g display="${done === after ? 'inline' : 'none'}"><animate attributeName="display" calcMode="discrete" values="${after ? 'none;inline' : 'inline;none'}" keyTimes="0;1" dur="${deployLandedMs}ms" ${timing}/>${ink}</g>`
  const outerRadius = tick.radius + tick.ringStroke / 2
  const popPx = compact ? deployWait.compact.tickPopPx : tick.popPx
  const tickScales = popPx.map(px => px / (scale * 2 * outerRadius))
  const tickFrame = motion ? Math.min(Math.floor(elapsed / beatMs), tickScales.length - 1) : tickScales.length - 1
  const pop = motion ? `<animateTransform attributeName="transform" type="scale" calcMode="discrete" values="${tickScales.join(';')}" keyTimes="0;.5;1" dur="${beatMs * (tickScales.length - 1)}ms" ${timing}/>` : ''
  const mark = `<circle r="${tick.radius}" fill="${colors.canvas}" stroke="${colors.green}" stroke-width="${tick.ringStroke}"/><path d="M-.42 0l.31 .31 .56-.63" fill="none" stroke="${colors.green}" stroke-width="${tick.checkStroke}" stroke-linecap="square"/>`
  const { x, y } = bandCard.compactSeat, { tickInsetPx } = deployWait.compact
  const tickX = compact ? (bandCard.framePx.compact[0] - tickInsetPx - x) / scale : crateX + 1.5
  const tickY = compact ? (tickInsetPx - y) / scale : crateY
  // Scale about the Compact tick's top-right edge so the inset stays fixed during the pop.
  const check = groupAt(tickX, tickY, `<g transform="scale(${tickScales[tickFrame]})">${pop}${compact ? groupAt(-outerRadius, outerRadius, mark) : mark}</g>`)
  const figures = motion
    ? untilHappy(actor, false) + untilHappy(happy, true)
    : done ? happy : actor
  if (compact) return figures + fade(check)
  const delivery = motion ? once(deployLandedMs, elapsed, draw, false) : done ? '' : draw(0)
  return fade(beam(top, 1)) + figures + delivery + fade(check)
}

export function deployArt(pose: DeployPose, stripe: string, top: number, scale: number, motion: boolean,
  actor: (eyes: string, armsUp?: boolean) => string, happy: () => string, compact: boolean) {
  const { beat, elapsed } = pose
  const eyesUp = fe(0, -.9)
  const surprise = eyesUp + r(5, 4, 1, 1, colors.canvas)
  if (beat === 'held') return crate(stripe, -1.5, 2) + actor(fe())
  const light = beat === 'landed' ? colors.green : colors.sky
  const { beamFade, armFadeUnits } = deployWait
  const landingTop = top + deployWait.landingTopPx / scale
  const armGradient = !compact && beat === 'landed' && motion
    ? `<linearGradient id="deploy-arm" gradientUnits="userSpaceOnUse" x1="0" y1="${landingTop}" x2="0" y2="${landingTop + armFadeUnits}"><stop offset="0" stop-color="${armInk}" stop-opacity="0"/><stop offset="1" stop-color="${armInk}"/></linearGradient>` : ''
  const gradient = compact ? '' : `<defs><linearGradient id="deploy-light" x1="0" y1="0" x2="0" y2="1"><stop offset="${beamFade.start}" stop-color="${light}" stop-opacity="${beamFade.start}"/><stop offset="${beamFade.knee}" stop-color="${light}" stop-opacity="${beamFade.bright}"/><stop offset="${beamFade.end}" stop-color="${light}" stop-opacity="${beamFade.dim}"/></linearGradient>${armGradient}</defs>`
  if (beat === 'lift') {
    if (!motion) return actor(eyesUp, true) + crate(stripe, crateX, aboveHead)
    return gradient + once(deployWait.raiseMs + deployWait.riseMs, elapsed, at => {
      if (at < deployWait.raiseMs) {
        const raised = at / deployWait.raiseMs
        return actor(raised ? eyesUp : fe(), raised > 0) + crate(stripe, -1.5 + 7 * raised, 2 + (aboveHead - 2) * raised)
      }
      const rise = at - deployWait.raiseMs
      return beam(top, rise === deployWait.beatMs ? .35 : 1) + actor(surprise, true) + crate(stripe, crateX, aboveHead + (inBeam - aboveHead) * rise / deployWait.riseMs)
    })
  }
  if (beat === 'landed') return gradient + landedArt(stripe, landingTop, scale, elapsed, motion, actor(eyesUp), happy(), compact)
  const moving = motion && beat === 'wait'
  const glanceAt = (deployWait.glanceEveryMs - deployWait.glanceMs) / deployWait.glanceEveryMs
  const eyes = moving ? `<g><animateTransform attributeName="transform" type="translate" calcMode="discrete" values="0 -.9;0 0;0 0" keyTimes="0;${glanceAt};1" dur="${deployWait.glanceEveryMs}ms" repeatCount="indefinite"/>${fe()}</g>` : eyesUp
  return gradient + beam(top, beat === 'calm' ? .45 : 1) + (moving ? squares(top) : '') + actor(eyes) + crate(stripe, crateX, inBeam, moving)
}
