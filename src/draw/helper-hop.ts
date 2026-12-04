import type { HelperHopFrame } from '../helper-hops.ts'
import { metrics } from '../layout/metrics.ts'
import { helperHop, moveTimes, poseSecondMs, raceCar } from '../words.ts'
import { arrivalFrames, hopFrames, MOVE_PATH, pairs } from './board-moves.ts'
import { colors } from './looks.ts'
import { happy, heroArrival, heroLeap, moveBegin, timedSwap } from './moves.ts'
import { escapeNeon } from './neon.ts'

const { gridWidth, gridHeight } = metrics.critter
type HopSeat = { x: number; y: number; scale: number }
type HopBox = { width: number; height: number; caption?: { right: number; bottom: number }; pill?: number }

/** T350 r3: B180's Hero landing beside a Tickets car, the car rebuilt from its seat as roofMove's press landing builds it. */
function sideTrip({ x, y, scale }: HopSeat) {
  const s = scale / metrics.critter.agentScale, left = x - (raceCar.riderLeft + raceCar.riderWidth / 2) * s
  const { landing } = pairs[0]
  // leftClear 0 keeps the landing on the car's right; an unscaled car uses the board's own pixel heights, as roofMove's boardStand.
  return arrivalFrames(landing, { x, y, left, right: left + raceCar.length * s, floor: -raceCar.deckY * s,
    roofRight: left + raceCar.roofRight * s, leftClear: 0, scale: s === 1 ? undefined : scale }, MOVE_PATH[landing.name], Math.min(12, landing.steps))
}

export function helperFlight(frame: HelperHopFrame, picture: 'bar' | 'crew', seat: HopSeat,
  { width, height, caption, pill }: HopBox, now: number, ref: (ink: string) => string) {
  const { active, phase } = frame
  if (!active || !phase || phase === 'gap' || (phase === 'out') === (active.to === picture)) return ''
  const { x, y, scale } = seat
  const place = (art: string) => `<g transform="translate(${x} ${y}) scale(${scale})" fill="${colors.body}" shape-rendering="crispEdges">${art}</g>`
  const normal = (art: string) => `<g transform="translate(${-gridWidth / 2} ${-gridHeight})">${art}</g>`
  const actor = active.actor
  const prop = !actor.look || actor.look === 'plain' ? '' : normal(`<use href="#p-${actor.look}"/>`)
  const offset = (point: number[]) => point.map(n => +n.toFixed(4)).join(' ')
  const timing = (keys: number[], duration: number, elapsed: number) =>
    `keyTimes="${keys.map(k => +k.toFixed(7)).join(';')}" dur="${duration / poseSecondMs}s" begin="${moveBegin(elapsed)}" fill="freeze"`
  const track = (points: number[][], duration: number, elapsed: number, ink: string) =>
    `<g transform="translate(${offset(points[0].slice(1))})"><animateTransform attributeName="transform" type="translate" calcMode="linear" values="${points.map(([, ...point]) => offset(point)).join(';')}" ${timing(points.map(([key]) => key), duration, elapsed)}/>${ink}</g>`
  const drawings = (frames: { art: string }[], keys: number[], duration: number, elapsed: number) => {
    // The writer assigns the ID to the first element. The group owns every pixel of the pose.
    const refs = frames.map(f => '#' + ref('<g>' + f.art + '</g>'))
    return place(`<use href="${refs[0]}"><animate attributeName="href" calcMode="discrete" values="${refs.join(';')}" ${timing(keys, duration, elapsed)}/></use>` + prop)
  }
  const clear = gridWidth * scale
  // T350 r3: a Tickets arrival plays the whole side trip where its picture has room above the seat and beside the car,
  // inside the pane and left of the Full/Small pill. Elsewhere it keeps the level hop from the nearer side.
  const trip = picture === 'bar' && phase !== 'out' && y > helperHop.heroHeadroom * scale ? sideTrip(seat) : []
  const room = trip.length > 0 && x + Math.max(...trip.map(f => f.dx)) + gridWidth / 2 * scale <= (pill ?? width)
  let art: string
  if (picture === 'crew' && phase !== 'out') {
    const duration = active.settle - active.paneAt, elapsed = now - active.paneAt
    const settled = place(normal(happy) + prop)
    if (phase === 'landed') art = settled
    else {
      const headroom = helperHop.heroHeadroom * scale
      // Rebase the authored drop so its first pose touches the top with the whole body inside.
      const [first] = heroArrival({ y: 0, scale })
      const frames = heroArrival({ y: y - headroom + first.dy, scale })
      const length = frames.length * moveTimes.beat
      const keys = frames.map((_, i) => i / frames.length)
      const entry = caption ? Math.max(0, Math.min(width - clear, caption.right + clear) - x) : 0
      const turn = caption ? Math.min(-1, caption.bottom + headroom - y) : 0
      const points = frames.flatMap(({ dx, dy }, i) => {
        const point = [keys[i], dx + (entry ? entry * Math.min(1, Math.max(0, dy / turn)) : 0), dy]
        const previous = frames[i - 1]
        if (!entry || !previous || previous.dy >= turn || dy <= turn) return [point]
        // Keep the complete cast to the right until it is below the caption.
        const share = (turn - previous.dy) / (dy - previous.dy)
        return [[keys[i - 1] + (keys[i] - keys[i - 1]) * share, entry, turn], point]
      })
      const arrival = track([...points, [1, 0, 0]], length, elapsed, drawings(frames, keys, length, elapsed))
      art = timedSwap(duration, elapsed, arrival, settled)
    }
  } else if (room) {
    // Each drawing keeps its own beat, as roofMove plays the landing; the last one stands on the seat until the hand-over.
    const beats = trip.map(f => f.beat ? Math.round(f.beat * 1000) : moveTimes.fastLanding)
    const length = beats.reduce((sum, beat) => sum + beat, 0), elapsed = now - active.paneAt
    let start = 0
    const keys = beats.map(beat => (start += beat, (start - beat) / length))
    art = track([...trip.map(({ dx, dy }, i) => [keys[i], dx, dy]), [1, 0, 0]], length, elapsed, drawings(trip, keys, length, elapsed))
  } else if (picture === 'bar' && phase === 'out') {
    const edge = frame.barEdge(x < width - x ? 'left' : 'right') === 'left' ? clear : width - helperHop.leapReach * scale
    const beats = moveTimes.hop / moveTimes.beat
    // The extra point is the exit at the end of the last beat, with no extra drawing.
    const frames = heroLeap({ x, y: y - helperHop.heroTopClear - helperHop.leapHeadroom * scale, left: 0, right: width, scale }, beats + 1)
    const lift = frames.findIndex(f => f.gone)
    const points = frames.map(({ dy }, i) => [i / beats, (edge - x) * Math.max(0, i - lift) / (beats - lift), dy])
    const elapsed = now - active.at
    art = track(points, moveTimes.hop, elapsed, drawings(frames.slice(0, beats), points.slice(0, beats).map(([key]) => key), moveTimes.hop, elapsed))
  } else {
    // These legs travel through the pane's own viewport boundary.
    const edge = picture === 'crew' ? [0, height - y + clear]
      : [frame.barEdge(x < width - x ? 'left' : 'right') === 'left' ? -x - clear : width - x + clear, 0]
    const home = [0, 0]
    const from = phase === 'out' ? home : edge, to = phase === 'out' ? edge : home
    const leg = hopFrames([{ from, to }], 0, gridHeight * scale)
    const points = [[0, ...from], ...leg.pos.map(([at, dx, dy]) => [at / leg.end, dx, dy]), [1, ...to]]
    const elapsed = now - (phase === 'out' ? active.at : active.paneAt)
    const { leap, landing } = pairs[0]
    const early = phase === 'out' ? leap.take.filter(f => !f.gone) : landing.cycle
    const late = phase === 'out' ? leap.cycle : landing.take.filter(f => !f.gone)
    const change = (phase === 'out' ? leg.pos[0][0] : leg.landed) / leg.end
    const keys = [...early.map((_, i) => change * i / early.length),
      ...late.map((_, i) => change + (1 - change) * i / late.length)]
    // P60: a hop already over is drawn as its end state, a still, never as a past one-shot animation.
    art = phase !== 'out' && elapsed >= moveTimes.hop
      ? `<g transform="translate(0 0)">${place(`<use href="#${ref('<g>' + late[late.length - 1].art + '</g>')}"/>` + prop)}</g>`
      : track(points, moveTimes.hop, elapsed, drawings([...early, ...late], keys, moveTimes.hop, elapsed))
  }
  const end = phase === 'out' ? active.at + moveTimes.hop : active.end
  return `<g data-helper-crossing="${escapeNeon(actor.id)}" pointer-events="none">${timedSwap(end - active.at, now - active.at, art, '')}</g>`
}
