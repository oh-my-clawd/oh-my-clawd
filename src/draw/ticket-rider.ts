import type { FleetCar } from '../layout/tickets.ts'
import { metrics } from '../layout/metrics.ts'
import { leadHat, raceCar, ticketReplay as words } from '../words.ts'
import { playAsking } from './poses.ts'
import { moveBegin } from './moves.ts'
import { helperPose } from './helper.ts'

/** P1–P3. Reuse the job's drawings, sampling one of its poses when the rider stands still. */
export function ticketRiderArt(car: Pick<FleetCar, 'id' | 'rider' | 'feetX'>, y: number, now: number | undefined, animated: boolean,
  pack: (art: string) => string, seekLeadMs = 0): string {
  const rider = car.rider
  if (rider === undefined) return ''
  const actor = rider.worker.actor, codex = actor.codexPose
  const visit = rider.replay, leaving = visit?.leaveAt
  const isHopping = animated && now !== undefined && leaving !== undefined && now < leaving + words.hopMs
  const isDropping = codex?.action !== 'done' && animated && now !== undefined && visit !== undefined && now < visit.from + words.dropMs
  const director = rider.director === true
  const at = now ?? actor.moveSince ?? 0
  const held = actor.look === 'plain' ? undefined : actor.look
  const body = !codex && held && rider.askSince !== undefined ? playAsking(held,rider.askSince,at,director,undefined,animated).body
    : helperPose(actor,at+(animated && !codex ? seekLeadMs : 0),animated,false,director ? leadHat(held) : undefined)
  const scale = metrics.critter.agentScale
  const stand = `translate(${car.feetX-raceCar.riderWidth/2} ${y+raceCar.deckY-metrics.critter.gridHeight*scale}) scale(${scale})`
  const ink = pack(`<g><g display="none"/><g transform="${stand}">${body}</g></g>`)
  if (!isHopping && !isDropping) return ink
  const travelAt = isHopping ? leaving! : visit!.from
  const time = `dur="${(isHopping ? words.hopMs : words.dropMs)/1000}s" begin="${moveBegin(at-travelAt)}" fill="freeze"`
  const from = isHopping ? 0 : -words.dropPx, to = isHopping ? -words.hopY : 0
  const fade = isHopping ? 'from="1" to="0"' : 'from="0" to="1"'
  return `<g><animateTransform attributeName="transform" type="translate" from="0 ${from}" to="0 ${to}" ${time}/><animate attributeName="opacity" ${fade} ${time}/>${ink}</g>`
}
