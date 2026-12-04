import { metrics, stackedMetrics } from './metrics.ts'

type Mutable<T> = { -readonly [K in keyof T]: T[K] extends readonly unknown[] ? number[] : T[K] extends object ? Mutable<T[K]> : number }
export type Metrics = Mutable<typeof metrics>
export type StackedMetrics = Mutable<typeof stackedMetrics>

/** Each stage's share of the extra width: Idea, Building, Ready, UAT, Live (15 November, the bottom bar). */
const SHARES = [0.08, 0.42, 0.24, 0.12, 0.14]

const mid = (a: number, b: number) => Math.round((a + b) / 2)
const plus = (values: readonly number[], extra: number) => values.map(v => v + extra)
export function metricsAt(width: number): Metrics | StackedMetrics {
  const stacked = width < metrics.frame.width
  const base = structuredClone(stacked ? stackedMetrics : metrics) as Metrics & StackedMetrics
  const extra = Math.max(0, Math.round(width - base.frame.width))
  if (!extra) return base
  const shift = [0]
  for (const share of SHARES) shift.push(shift.at(-1)! + Math.round(extra * share))
  shift[5] = extra
  const building = shift[2], uat = Math.round((shift[3] + shift[4]) / 2), live = Math.round((shift[4] + shift[5]) / 2)
  const f = base.frame, s = f.stageStarts
  const starts = s.map((v, i) => v + shift[i])
  Object.assign(f, { width: f.width + extra, stageStarts: starts,
    stageCenters: [mid(starts[0], starts[1]), mid(starts[1], starts[2]), mid(starts[2], starts[3]), f.stageCenters[3] + uat, f.stageCenters[4] + live],
    tracks: [f.tracks[0], f.tracks[1] + extra], railEnds: [f.railEnds[0], f.railEnds[1] + extra], nodes: [starts[1], starts[2], starts[3]] })
  base.lane.width += extra
  Object.assign(base.train, { carriageX: base.train.carriageX + uat, versionX: base.train.versionX + uat, carriageWheels: plus(base.train.carriageWheels, uat) })
  Object.assign(base.station, { uatX: base.station.uatX + uat, liveX: base.station.liveX + live })
  base.footer.rightX += extra
  const sd = base.siding
  Object.assign(sd, { joinX: sd.joinX + building, joinControlXs: plus(sd.joinControlXs, building), joinEndX: sd.joinEndX + building })
  if (stacked) {
    const p = base.panel, st = base.stacked
    Object.assign(p, { width: p.width + extra, boxWidth: p.boxWidth + extra, textEnd: p.textEnd + extra, countX: p.countX + extra,
      countsX: p.countsX + extra, leverX: p.leverX + extra, ruleXs: [p.ruleXs[0], p.ruleXs[1] + extra] })
    const third = Math.round(extra / 3)
    Object.assign(st, { joinX: st.joinX + building, joinControlXs: plus(st.joinControlXs, building), joinEndX: st.joinEndX + building, clashX: st.clashX + building,
      columns: [st.columns[0], st.columns[1] + third, st.columns[2] + 2 * third], agentColumnWidth: st.agentColumnWidth + third, logColumnWidth: st.logColumnWidth + third })
  }
  return base
}
