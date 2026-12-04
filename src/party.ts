// T392 party mode: a made-up repository the normal pane draws for about a minute.
// Pure: the same elapsed time, seed and now give the same Yard. The pane's own moves do the dancing;
// this only changes the facts (stages, riders, waits, branches) at the times the show script gives.

import type { Branch, Decision, Work, Yard, YardEvent } from '../types/yard.ts'
import { TICKET_STAGES, type Ticket, type TicketRider, type TicketStage } from '../types/tickets.ts'
import type { Activity } from './activity.ts'
import { playHelperMove } from './draw/helper.ts'
import { rosterActor } from './roster.ts'
import { partyWords, poseSecondMs } from './words.ts'

// Tickets in the words' order, two to a lane: One more round, Blow up the balloons | Feed, Fix | Logo, Semicolon (index 0-5 is P1-P6).
// P7 is Blow up the balloons again: it takes the Dance floor's second car once the first has gone Live and left.
const RELEASE = 1, DIRECTOR = 0, AGAIN = 6
// The host (lead 0) owns the balloons and never asks, so each lane's other lead asks: Designer, Engineer, then Artist or Coder.
const OWNER = [3, 0, 1, 1, 2, 4, 0]
const LANE = [0, 0, 1, 1, 2, 2, 0]

/** The show script (round 5), in ms from the start. Every time sits on the 500 ms clock. */
export const show = {
  // The moving part ends at `held`; the picture then holds until `length`.
  length: 62_000, held: 61_000,
  // Choruses: every helper waves and one lead a lane asks; the answers land lane by lane, `cascade` apart, from `chorusMs`.
  // The last one is the curtain call: all cars full, everyone waving to the end.
  choruses: [8_000, 18_000, 28_000, 38_000, 51_000], chorusMs: 3_500, cascade: 500, beat: 4_500,
  asks: [[0, 2, 4], [0, 2, 4], [0, 2, 5], [0, 3, 5], [0, 3, 4]],
  // The Yard, one arrival or merge at a time, 2 s apart, never more than four trains out: [ticket, arrives, merges].
  trains: [[0, 0, 3_000], [2, 0, 7_000], [4, 0, 11_000], [1, 0, 15_000], [3, 5_000, 21_500], [5, 9_000, 25_000], [0, 13_000, 31_500],
    [4, 19_500, 37_500], [2, 23_500, 41_500], [5, 26_500, 29_500], [3, 33_500, 45_500], [5, 35_500, 53_000], [6, 39_500, 54_500],
    [4, 43_500, 58_500], [2, 51_500, Infinity], [0, 56_500, Infinity]],
  // Each release has the Yard to itself for `releaseAlone`.
  releaseAt: [16_000, 48_000], releaseAlone: 2_000,
  commitAfter: [3_000, 6_000, 9_000],
  // Solos, each on a car with nothing else on it: the four leads come in, then two come back.
  newcomers: [[1_000, 2, 0], [2_500, 4, 1], [4_000, 0, 0], [5_500, 5, 1], [23_000, 5, 0], [44_500, 4, 1]],
  clashes: [[16_500, 3, 5], [27_500, 4, 2]], guards: [[10_000, 3], [42_000, 6]], medics: [[29_000, 4], [53_000, 5]],
  // The balloons go Live, leave after their Live move, and come back as P7 at Idea.
  liveAt: 24_500, againAt: 30_500, allClearAt: 60_000,
  // Seats: [time, car]. A car with a rider sends it to the bench; an empty one takes the bench's longest waiting helper.
  // Between two choruses one helper crosses each way, on a car that chorus does not ask; P7 gets its rider before 42 s.
  hops: [[8_500, 5], [14_000, 5], [18_500, 3], [24_000, 3], [30_500, AGAIN], [31_500, 4], [34_000, 4], [41_500, 2], [47_000, 2]],
  roleSolos: [[12_500, 0], [22_500, 1], [32_500, 2], [42_500, 6]],
  // Stage drives, [time, car], each clear of that car's own moves; the two cars of a lane never share a column.
  drives: [[2_000, 5], [4_000, 3], [6_000, 2], [9_000, 5], [16_000, 0], [16_000, 3], [17_000, 4], [20_500, 3], [26_000, 0], [26_500, 2],
    [37_000, 2], [46_000, 0], [48_500, 4], [50_000, AGAIN], [56_000, AGAIN]],
  // The pane check: a pane that is placed but not shown for this many ticks in a row ends the show, once the grace is over.
  hiddenAfter: 5_000, hiddenTicks: 4,
} as const
export const PARTY_MS = show.length

/** How many ticks in a row no open pane has been shown; the show ends when this reaches `show.hiddenTicks`. */
export const hiddenMisses = (panes: readonly { isShown?: boolean }[] | undefined, misses: number) =>
  panes && panes.length > 0 && !panes.some(pane => pane.isShown) ? misses + 1 : 0

const rng = (seed: number) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const choose = <T>(from: readonly T[], next: () => number): T => from[Math.floor(next() * from.length)]!

const first: readonly TicketStage[] = ['idea', 'review', 'idea', 'mock-up', 'idea', 'approved', 'idea']
const WAYS = ['answer', 'mock-up', 'build'] as const
// Lively loops that fit between a beat and the next chorus (5.5 s); the entrance has room for searching too.
const LIVELY: readonly Activity[] = ['typing', 'testing', 'tapping']
const ENTRANCE: readonly Activity[] = [...LIVELY, 'searching', 'waving']
const loopMs = (move: Activity) => Math.round(playHelperMove(move)!.dur * poseSecondMs)
const sessionOf = (lead: number) => `party-lead-${lead}`
const idOf = (ticket: number) => `P${ticket + 1}`
const laneOf = (ticket: number) => partyWords.lanes[LANE[ticket]!]!.id
const titleOf = (ticket: number) => ticket === AGAIN ? partyWords.again(partyWords.tickets[RELEASE], 2) : partyWords.tickets[ticket]!
/** The cars on the board: the balloons until they have left, then P7 in their place. */
const carsAt = (elapsedMs: number) => [0, elapsedMs < show.againAt ? RELEASE : AGAIN, 2, 3, 4, 5]
/** When each lane's answer lands: left lane first. */
export const answerAt = (chorus: number, lane: number) => chorus + show.chorusMs + lane * show.cascade

type Train = { lead: number; ticket: number; name: string; from: number; to: number; lane: string }
type Mood = { at: number; since: number; activity?: Activity }

/** The trains in arrival order; a lead's later train takes a number. */
function partyTrains(): Train[] {
  const seen = new Map<number, number>()
  return show.trains.map(([ticket, from, to]) => {
    const lead = OWNER[ticket]!, count = (seen.get(lead) ?? 0) + 1, base = partyWords.branches[lead]!
    seen.set(lead, count)
    return { lead, ticket, name: count === 1 ? base : partyWords.again(base, count), from, to, lane: laneOf(ticket) }
  })
}

export function partyYard(elapsedMs: number, seed: number, now: number): Yard {
  const start = now - elapsedMs, at = (t: number) => start + t
  const seater = rng(seed), moods = rng(seed ^ 0x9e3779b9), asker = rng(seed ^ 0x85ebca6b)

  const stage = first.map(one => TICKET_STAGES.indexOf(one)), since = first.map(() => start)
  since[AGAIN] = at(show.againAt)
  for (const [t, i] of show.drives) if (t <= elapsedMs) { stage[i] = stage[i]! + 1; since[i] = at(t) }
  if (elapsedMs >= show.liveAt) { stage[RELEASE] = TICKET_STAGES.indexOf('live'); since[RELEASE] = at(show.liveAt) }

  // Seats: five helpers ride the five cars that are not the host's, two wait on the bench. Only the hops depend on elapsedMs.
  const order = partyWords.helpers.map((_, h) => h)
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(seater() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!] }
  const firstCars = [0, 2, 3, 4, 5]
  const seat: (number | undefined)[] = [], seatedAt: number[] = [], last: number[] = []
  order.forEach((h, i) => { seat[h] = firstCars[i]; seatedAt[h] = 0; last[h] = firstCars[i] ?? RELEASE })
  const bench = order.slice(firstCars.length)
  for (const [t, car] of show.hops) {
    if (t > elapsedMs) break
    const rider = seat.indexOf(car)
    if (rider >= 0) { seat[rider] = undefined; bench.push(rider); continue }
    const h = bench.shift()!
    seat[h] = car; seatedAt[h] = t; last[h] = car
  }
  const riderOf = (ticket: number) => seat.indexOf(ticket)

  // Beats: every helper waves at each chorus and takes a lively loop 4.5 s later, except after the last; a loop never changes before its round ends.
  const beats = show.choruses.flatMap((c, k) => [c, ...(show.choruses[k + 1] !== undefined && show.choruses[k + 1]! - c >= 2 * show.beat ? [c + show.beat] : [])])
  const mood: Mood[][] = partyWords.helpers.map((_, h) => {
    const entrance = choose(ENTRANCE, moods)
    // The entrance loop is already playing at 0 s and finishes a round exactly on the first chorus.
    const row: Mood[] = [{ at: 0, since: beats[0]! - 2 * loopMs(entrance), activity: entrance }]
    for (const t of beats) {
      const solo = show.roleSolos.some(([s, who]) => s === t && who === h)
      const chorus = (show.choruses as readonly number[]).includes(t)
      row.push({ at: t, since: t, ...(chorus ? { activity: 'waving' as const } : solo ? {} : { activity: choose(LIVELY, moods) }) })
    }
    return row
  })

  const trains = partyTrains()
  const releasedAt = (t: Train) => show.releaseAt.find(r => r >= t.to) ?? Infinity
  const alive = (t: number) => trains.filter(one => one.from <= t && t < one.to)
  const newest = (t: number, pick: (one: Train) => boolean) => alive(t).filter(pick).at(-1)
  // Commits move the trains on the Yard without a Guard visit; only the Guard solos stamp. None lands on a chorus,
  // an answer or a release, so no instant holds more cues than the pane plays at once.
  const busy = (t: number) => show.choruses.some((c, k) => t === c || show.asks[k]!.some((_, j) => t === answerAt(c, j)))
    || show.releaseAt.some(r => t >= r - 500 && t < r + show.releaseAlone) || show.guards.some(([g]) => g === t)
  // The pane plays at most three events of one instant; a commit only takes a place that is still free.
  const load = new Map<number, number>(), take = (t: number) => load.set(t, (load.get(t) ?? 0) + 1)
  for (const one of trains) { if (one.from > 0) take(one.from); if (one.to < Infinity) take(one.to) }
  for (const [t] of [...show.newcomers, ...show.medics, ...show.clashes]) take(t)
  for (const [t] of show.newcomers) take(t - 500)
  const commits: { at: number; train: Train; stamp?: false }[] = trains.flatMap(train => show.commitAfter.map(d => train.from + d)
    .filter(t => t + 1_000 <= train.to && t < show.held && !busy(t) && (load.get(t) ?? 0) < 3 && !!take(t)).map(t => ({ at: t, train, stamp: false as const })))
  for (const [t, ticket] of show.guards) commits.push({ at: t, train: newest(t, one => one.ticket === ticket)! })
  const work = alive(elapsedMs).map((train): Work => {
    const mine = commits.filter(c => c.train === train && c.at <= elapsedMs)
    const { name, lead, ticket } = train, ahead = 1 + mine.length, tip = Math.max(train.from, ...mine.map(c => c.at))
    const branch: Branch = { name, sha: `${name}-${ahead}`, subject: titleOf(ticket), ahead, behind: 0, updatedAt: at(tip), cutAt: at(train.from), uncommitted: 0, merge: 'clean' }
    return { id: name, title: titleOf(ticket), lane: train.lane, stage: 'building', branches: [branch], driver: `chat:${sessionOf(lead)}`, helpers: [], isYours: false }
  })
  const unreleased = trains.filter(one => one.to <= elapsedMs && elapsedMs < releasedAt(one))
    .map(one => ({ branch: one.name, sha: `${one.name}-merged`, at: at(one.to), lane: one.lane }))
  const lanes = partyWords.lanes.map(lane => {
    const k = trains.filter(one => one.lane === lane.id && releasedAt(one) <= elapsedMs).map(releasedAt)
    const version = new Set(k).size
    return version ? { ...lane, live: { version: `0.${version}.0`, since: at(Math.max(...k)), isObserved: true } } : { ...lane }
  })

  const leads = partyWords.leads.map((name, i) => rosterActor({
    id: i === DIRECTOR ? 'this-chat' : `chat:${sessionOf(i)}`, kind: i === DIRECTOR ? 'this-chat' : 'chat', name, session: sessionOf(i),
    branch: newest(elapsedMs, one => one.lead === i)?.name ?? partyWords.branches[i]!, status: 'working', seenAt: now, startedAt: start, statusSince: start,
  }, now))
  // The host runs the party: it is the orchestrator, so the band's main Clawd wears the party hat and the count line has no "no orchestrator".
  const orchestrator = { session: sessionOf(DIRECTOR), name: partyWords.leads[DIRECTOR], since: start }

  // Each chorus: one lead a lane asks about its car at the start; the answers land lane by lane, left first.
  const asks = show.choruses.flatMap((c, k) => show.asks[k]!.map((ticket, j) => ({ at: c, answered: answerAt(c, j), lead: OWNER[ticket]!, ticket, asks: choose(WAYS, asker), move: k % 2 })))
  const decisions: Decision[] = asks.map((one, n) => ({ one, n })).filter(({ one }) => one.at <= elapsedMs).map(({ one, n }): Decision => ({
    id: `party-q${n}`, ticket: idOf(one.ticket), asks: one.asks, title: titleOf(one.ticket), on: {}, options: ['Go', 'Later'],
    askedBy: leads[one.lead]!.id, askedByName: leads[one.lead]!.name, since: at(one.at), isBlocking: false, source: 'filed',
    session: sessionOf(one.lead),
    ...(one.answered <= elapsedMs ? { answer: { is: 'go' as const, at: at(one.answered) } } : {}),
  }))
  const waiting = new Set(decisions.filter(one => one.answer === undefined).map(one => one.askedBy))
  for (const lead of leads) if (waiting.has(lead.id)) Object.assign(lead, { status: 'waiting-on-you' })

  const helpers = partyWords.helpers.map((name, h) => {
    const m = mood[h]!.filter(one => one.at <= elapsedMs).at(-1)!
    const ticket = seat[h]
    return rosterActor({
      id: `agent:party:${h}`, kind: 'agent', name, parent: leads[OWNER[last[h]!]!]!.id, ...(ticket === undefined ? {} : { ticket: idOf(ticket) }),
      status: 'working', seenAt: now, startedAt: start, statusSince: at(m.since), ...(m.activity ? { activity: m.activity } : {}),
    }, now)
  })

  const list: Ticket[] = carsAt(elapsedMs).map(i => {
    const h = riderOf(i), live = stage[i] === TICKET_STAGES.indexOf('live')
    const rider: TicketRider | undefined = h < 0 || live ? undefined : { actor: helpers[h]!, arrivedAt: at(seatedAt[h]!) }
    const wait = decisions.find(one => one.ticket === idOf(i) && one.answer === undefined)
    const owner = leads[OWNER[i]!]!
    const train = live ? undefined : newest(elapsedMs, one => one.ticket === i)
    return {
      id: idOf(i), title: titleOf(i), lane: laneOf(i), addedAt: i === AGAIN ? at(show.againAt) : start, addedBy: { session: sessionOf(DIRECTOR) },
      ...(train ? { branch: train.name } : {}),
      owner: { session: owner.session!, name: owner.name, since: start },
      stage: TICKET_STAGES[stage[i]!]!, stageSince: since[i]!, state: 'open', faults: [],
      ...(wait === undefined ? {} : { waitsOn: { decision: wait.id, title: wait.title, since: wait.since, askedBy: wait.askedBy, askedByName: wait.askedByName, options: ['Go', 'Later'], asks: wait.asks } }),
      workers: { ...(live ? {} : { lead: owner }), ...(rider === undefined ? {} : { rider }), waiting: [] },
    }
  })

  // Fixed order, so an id means the same event whatever the elapsed time. The pane's own moves play each one.
  const director = sessionOf(DIRECTOR)
  const workAt = (t: number, ticket: number) => newest(t, one => one.ticket === ticket)!.name
  const all: Omit<YardEvent, 'id'>[] = [
    ...trains.filter(one => one.from > 0).map(one => ({ kind: 'arrival' as const, at: at(one.from), branch: one.name, ticket: idOf(one.ticket), count: 1 })),
    ...commits.map(c => ({ kind: 'commit' as const, at: at(c.at), branch: c.train.name, ticket: idOf(c.train.ticket), count: 1, ...(c.stamp === false ? { stamp: false as const } : {}) })),
    ...asks.flatMap((one, n) => [
      { kind: 'question' as const, at: at(one.at), session: sessionOf(one.lead), decision: `party-q${n}`, ticket: idOf(one.ticket), move: one.move },
      { kind: 'press' as const, at: at(one.answered), session: sessionOf(one.lead), decision: `party-q${n}`, choice: 'Go' },
    ]),
    // A newcomer only plays when its parent's start is on record first (startsAt in the playlist), so each one has a start-card before it.
    ...show.newcomers.flatMap(([t, ticket, move]) => [
      { kind: 'start-card' as const, at: at(t - 500), session: director },
      { kind: 'newcomer' as const, at: at(t), session: sessionOf(OWNER[ticket]!), parent: director, name: partyWords.leads[OWNER[ticket]!]!, move },
    ]),
    ...show.medics.map(([t, ticket]) => ({ kind: 'medic' as const, at: at(t), session: sessionOf(OWNER[ticket]!), ticket: idOf(ticket) })),
    // The bump draws between the two cars whose trains the name pairs.
    ...show.clashes.map(([t, a, b]) => ({ kind: 'clash' as const, at: at(t), session: sessionOf(OWNER[a]!), name: [workAt(t, a), workAt(t, b)].sort().join('|') })),
    ...trains.filter(one => one.to < Infinity).map(one => ({ kind: 'merge' as const, at: at(one.to), branch: one.name, lane: one.lane })),
    ...show.releaseAt.flatMap(r => [...new Set(trains.filter(one => releasedAt(one) === r).map(one => one.lane))].map(lane => ({ kind: 'release' as const, at: at(r), lane }))),
    { kind: 'live', at: at(show.liveAt), session: director, ticket: idOf(RELEASE), name: titleOf(RELEASE), lane: laneOf(RELEASE), move: 0 },
    { kind: 'all-clear', at: at(show.allClearAt), session: director },
  ]
  const events = all.sort((a, b) => a.at - b.at).map((one, n): YardEvent => ({ ...one, id: `party:${n}` })).filter(one => one.at <= now)

  const actors = [...leads, ...helpers]
  return {
    at: now, repo: { name: partyWords.repo, trunk: 'main', localBehindRemote: 0, hasRemote: false },
    lanes, work, unreleased, actors,
    decisions, answers: decisions.filter(one => one.answer !== undefined).map(one => ({ decision: one.id, subject: one.title, is: 'go' as const, at: one.answer!.at })).reverse(),
    clashes: [], unknowns: [], janitor: { entries: [] }, events, party: true,
    tickets: { isOn: true, list, withoutTicket: 0, orchestrator },
    roster: { actors, strays: [], sharedTicket: [], orchestrator },
  }
}
