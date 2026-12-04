import { raceCar, ticketSignal } from './words.ts'
import type { Box } from '../types/scene.ts'

export const ticketPartId = (id: string) => id.replaceAll('%', '%25').replaceAll(':', '%3A')
// T227: the No-lane row keeps the empty id; a track lane may be called "none".
export const ticketLanePartId = (id: string) => 'lane:' + ticketPartId(id)

/** The signal's centreline and foot in the car's own coordinates. */
export function raceSignalPose(onNose: boolean) {
  const half = raceCar.signalReserve / 2
  const tileRight = raceCar.riderLeft + raceCar.riderWidth + raceCar.tileGap + raceCar.tileSize
  const headEdge = ticketSignal.headRadius + ticketSignal.headStroke / 2
  const clear = ticketSignal.tileClearance / raceCar.tileMinScale
  const x = onNose ? Math.max(raceCar.length - half, tileRight + headEdge + clear) : raceCar.length + half
  const halo = ticketSignal.haloStrokes[0]
  // Keep the head clear of the tile and fit the widest painted stroke inside the nose.
  const haloScale = onNose ? Math.min(1, 2 * (raceCar.length - x - headEdge) / halo) : 1
  return { x, foot: onNose ? ticketSignal.bonnetY : 0, haloScale, headReach: headEdge + halo * haloScale / 2 }
}

export function raceSignalBox(x: number, y: number, scale: number, onNose: boolean): Box {
  const pose = raceSignalPose(onNose), { targetRise } = ticketSignal
  const w = raceCar.signalReserve * scale
  return { x: x + pose.x * scale - w / 2, y: y + (pose.foot - targetRise) * scale, w, h: targetRise * scale }
}

/** Head displacement within the translating car, before the resize settles. */
export function raceSignalShift(oldNose: boolean, oldScale: number, newNose: boolean, newScale: number): [number, number] {
  const from = raceSignalPose(oldNose), to = raceSignalPose(newNose)
  return [from.x * oldScale - to.x * newScale,
    (from.foot - ticketSignal.headRise) * oldScale - (to.foot - ticketSignal.headRise) * newScale]
}

/** A slice starts at its lane, except that the first slice also owns the header. */
export function ticketSlice(scene: { height:number; lanes:readonly { index:number; top:number }[] }, index: number) {
  const i = scene.lanes.findIndex(row => row.index === index)
  const first = i === 0, last = i === scene.lanes.length-1
  const offset = first ? 0 : scene.lanes[i].top
  return { offset, height:(scene.lanes[i+1]?.top ?? scene.height)-offset, first, last }
}
