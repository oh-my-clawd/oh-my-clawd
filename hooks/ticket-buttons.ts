import type { BoxProps, ButtonProps, ElementConstructor } from 'claude-code'
import { carSpotBox, carSpots, NBSP, spacesFor, spotKey, spotRows, ticketListSpots, ticketSignalSpots, UNSEEN, type CarSpot, type Cell, type TicketSpot } from '../src/answering.ts'
import type { Box as PixelBox, Scene } from '../types/scene.ts'
import type { ListPage } from '../src/ticket-details.ts'
import { pressNames } from '../src/words.ts'

export function ticketSelection() {
  let id: string | undefined
  let sheet: string | undefined
  let details = false
  let list: string | undefined
  let anchor: string | undefined
  let page: ListPage | undefined
  const setList = (key?: string) => {
    if (key !== list) page = undefined
    list = key
  }
  return {
    get id() { return id },
    get details() { return details },
    get list() { return list },
    /** T558: where the open list's shown page starts; undefined is its first page. */
    get page() { return page },
    /** T400: the count whose list row picked the ticket; its card points there and the list stays open. */
    get anchor() { return id === undefined ? undefined : anchor },
    answering: (question?: string) => sheet !== undefined && sheet === question,
    select(ticket?: string, toggle = true, from?: string) {
      id = toggle && id === ticket ? undefined : ticket
      sheet = undefined
      details = false
      setList(from)
      anchor = from
    },
    openAnswer(question: string) {
      sheet = question
      details = false
      setList()
    },
    flipDetails() { details = !details; setList() },
    toggleList(key: string) {
      setList(list === key ? undefined : key)
      details = false
      sheet = undefined
    },
    closeList() { setList() },
    pageList(key: string, next?: ListPage) { if (list === key) page = next },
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
  const counts = ticketListSpots(hits, cell)
  const isSide = 'side' in hits && hits.side === true
  const cover = scene.buttonCover
  const shown = (spot: TicketSpot) => spot.ticket === undefined || !covered.includes(spot.ticket)
  const carPresses = targets.filter(shown)
    .map(spot => ({ spot, press: select(spot.ticket), name: (spot.key.startsWith('signal:') ? pressNames.waits : pressNames.ticket)(nameOf(spot.ticket)) }))
  // Without a list, a waiting count picks its ticket and a plain count leaves the pointer to its title.
  const countPresses = (isTiny: boolean) => counts.filter(spot => (!isSide && spot.rows !== undefined) === isTiny && shown(spot)).flatMap(count => {
    const list = openList?.(count.key, count)
    const press = list ?? (count.ticket === undefined ? undefined : select(count.ticket))
    if (!press) return []
    const name = list || count.ticket === undefined ? pressNames.list : pressNames.ticket(nameOf(count.ticket))
    // The first row left beside the card or a car keeps the count's own key, so the same press opens and closes the list.
    return spotRows(count).flatMap(spot => isSide ? openSpot(spot, targets, cell, hits.width) : isTiny && cover ? outsidePill(spot, cover, cell) : [spot])
      .map((spot, i) => ({ spot: { ...spot, key: spotKey(count.key, i) }, press, name }))
  })
  // The tiny car's press fills its whole cells, so it lies under the cars' and the signals' own.
  return [...countPresses(true), ...carPresses, ...countPresses(false)].map(({ spot, press, name }) => Box({
    key: `at:${spot.key}`, position: 'absolute', top: spot.row, left: spot.column,
    children: unseen(Button, spot.key, name, NBSP.repeat(spot.spaces), press),
  }))
}

function outsidePill(spot: TicketSpot, pill: PixelBox, cell: Cell): TicketSpot[] {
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
