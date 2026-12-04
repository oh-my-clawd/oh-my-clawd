import type { Yard } from '../../types/yard.ts'
import { yardSide } from '../words.ts'
import { layoutYardMap, sideYardMap, type SidingOrder, type YardMap } from './yardmap.ts'

/** The pane's Yard map. The shared wait deadline (R2) is applied inside the layout itself.
 * T96: under the side width main runs down; `room` is the height the pane shows, and the side form keeps to it. */
export const yardPaneLayout = (yard: Yard, width: number, height: number, before?: YardMap, order?: SidingOrder, room?: number): YardMap =>
  width < yardSide.maxWidth ? sideYardMap(yard, width, room, before, order) : layoutYardMap(yard, width, height, before, order)
