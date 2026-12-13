import type { BoxProps, ButtonProps, ElementConstructor } from 'claude-code'
import { carSpotBox, carSpots, NBSP, smallCarSpots, spacesFor, ticketListSpots, ticketOverflowSpots, ticketSignalSpots, UNSEEN, type CarSpot, type Cell, type TicketSpot } from '../src/answering.ts'
import type { Box as PixelBox, Scene } from '../types/scene.ts'
import { pressNames } from '../src/words.ts'

export function ticketSelection() {
  let id: string | undefined
  let sheet: string | undefined
  let details = false
  let list: string | undefined
  let anchor: string | undefined
  return {
    get id() { return id },
    get details() { return details },
    get list() { return list },
    /** T400: the count whose list row picked the ticket; its card points there and the list stays open. */
    get anchor() { return id === undefined ? undefined : anchor },
    answering: (question?: string) => sheet !== undefined && sheet === question,
    select(ticket?: string, toggle = true, from?: string) {
      id = toggle && id === ticket ? undefined : ticket
      sheet = undefined
      details = false
      list = from
      anchor = from
    },
    openAnswer(question: string) {
      sheet = question
      details = false
      list = undefined
    },
    flipDetails() { details = !details; list = undefined },
    toggleList(key: string) {
      list = list === key ? undefined : key
      details = false
      sheet = undefined
    },
    closeList() { list = undefined },
  }
}

/** T492 (P49): an unseen press over a picture. It draws `blank` (spaces) and a screen reader says `name`; with no name, the blank is its label as before. */
export function unseen(Button: ElementConstructor<ButtonProps>, key: string, name: string | undefined, blank: string, onPress: () => void, more: Partial<ButtonProps> = {}) {
  return Button({ key, plain: true, ...(name ? { label: name, children: blank } : { label: blank }), onPress, ...more } as ButtonProps)
}

/** Use the engine's constructors so the rendered Buttons can be tested without JSX. */
export function ticketButtons(scene: Scene & { buttonScene?: Scene; buttonCover?: PixelBox }, cell: Cell, select: (id: string) => () => void,
  Box: ElementConstructor<BoxProps>, Button: ElementConstructor<ButtonProps>, covered: readonly string[] = [],
  openList?: (key: string, spot: TicketSpot) => (() => void) | undefined, nameOf: (ticket: string) => string = ticket => ticket) {
  const hits = scene.buttonScene ?? scene
  const targets = [...carSpots(hits, cell), ...ticketSignalSpots(hits, cell)]
  const counts: TicketSpot[] = openList ? ticketListSpots(hits, cell) : ticketOverflowSpots(hits, cell)
  const overflow = 'side' in hits && hits.side === true
    ? counts.flatMap(count => openSpot(count, targets, cell, hits.width)) : counts
  const cover = scene.buttonCover
  const siding = smallCarSpots(hits, cell).flatMap(spot => cover ? outsidePill(spot, cover, cell) : [spot])
  // The full-car buttons end inside their plates, and the count sits on a row above the siding.
  const shown = (spot: TicketSpot) => spot.ticket === undefined || !covered.includes(spot.ticket)
  const carPresses = [...siding, ...targets].filter(shown)
    .map(spot => ({ spot, press: select(spot.ticket), name: (spot.key.startsWith('signal:') ? pressNames.waits : pressNames.ticket)(nameOf(spot.ticket)) }))
  // Without a list, a waiting count picks its ticket and a plain count leaves the pointer to its title.
  const countPresses = overflow.filter(shown).flatMap(spot => {
    const press = openList?.(spot.key, spot)
    if (press) return [{ spot, press, name: pressNames.list }]
    if (spot.ticket === undefined) return []
    return [{ spot, press: select(spot.ticket), name: pressNames.ticket(nameOf(spot.ticket)) }]
  })
  return [...carPresses, ...countPresses].map(({ spot, press, name }) => Box({
    key: `at:${spot.key}`, position: 'absolute', top: spot.row, left: spot.column,
    children: unseen(Button, spot.key, name, NBSP.repeat(spot.spaces), press),
  }))
}

function outsidePill(spot: CarSpot, pill: PixelBox, cell: Cell): CarSpot[] {
  const { x, y, w, h } = carSpotBox(spot, cell)
  const right = x + w, pillRight = pill.x + pill.w
  if (right <= pill.x || x >= pillRight || y + h <= pill.y || y >= pill.y + pill.h) return [spot]
  const leftEnd = Math.floor(pill.x / cell.width) * cell.width
  const rightColumn = Math.ceil(pillRight / cell.width)
  const minimum = UNSEEN.base + UNSEEN.perSpace
  const leftRoom = leftEnd - x, rightRoom = right - rightColumn * cell.width
  const left = leftRoom >= minimum ? { ...spot, spaces: spacesFor(leftRoom) } : undefined
  const rest = rightRoom >= minimum ? { ...spot, key: left ? spot.key + ':clip' : spot.key,
    column: rightColumn, spaces: spacesFor(rightRoom) } : undefined
  return [left, rest].filter(piece => piece !== undefined)
}

/** Move a snapped press past the buttons it overlaps and trim it to the available room. */
function openSpot<S extends TicketSpot>(spot: S, targets: CarSpot[], cell: Cell, edge: number): S[] {
  const left = (spot: TicketSpot) => spot.column * cell.width
  const right = (spot: TicketSpot) => left(spot) + UNSEEN.base + spot.spaces * UNSEEN.perSpace
  const row = targets.filter(target => target.row === spot.row)
  const blocked = row.filter(target => left(target) < right(spot) && right(target) > left(spot))
  if (blocked.length === 0) return [spot]
  const column = Math.ceil(Math.max(...blocked.map(right)) / cell.width)
  const room = Math.min(edge, ...row.filter(target => target.column >= column).map(left)) - column * cell.width
  return room < UNSEEN.base + UNSEEN.perSpace ? [] : [{ ...spot, column, spaces: Math.min(spot.spaces, spacesFor(room)) }]
}
