import type { CodexPose } from '../codex-runs.ts'
import { codexRuns, poseSecondMs } from '../words.ts'
import { codexPetActions } from './codex-pet-art.ts'

export function codexPet(pose: Pick<CodexPose, 'action' | 'since'>, now: number, animated: boolean): string {
  const { action, since } = pose
  const { drawings, steps, beats } = codexPetActions[action]
  const once = action === 'done'
  const duration = beats * codexRuns.beatMs
  const elapsed = once ? Math.max(0, now - since) : ((now % duration) + duration) % duration
  const open = `<g data-codex-pose="${codexRuns.actions[action]}">`
  if (!animated || once && elapsed >= duration) {
    const [drawing] = animated ? steps.at(-1)! : steps[0]!
    return open + drawings[drawing] + '</g>'
  }
  const offset = (once ? elapsed : elapsed || duration) / poseSecondMs
  const timing = `dur="${duration / poseSecondMs}s" begin="-${offset}s"` + (once ? ' fill="freeze"' : ' repeatCount="indefinite"')
  const layers = Object.entries(drawings).map(([id, art]) => {
    const values = [Number(steps[0]![0] === id)], times = [0]
    let at = 0
    for (const [drawing, hold] of steps) {
      const value = Number(drawing === id)
      if (value !== values.at(-1)) {
        values.push(value)
        times.push(+(at / beats).toFixed(codexRuns.keyTimePlaces))
      }
      at += hold
    }
    values.push(values.at(-1)!)
    times.push(1)
    return `<g opacity="${values[0]}"><animate attributeName="opacity" calcMode="discrete" values="${values.join(';')}" keyTimes="${times.join(';')}" ${timing}/>${art}</g>`
  }).join('')
  return open + layers + '</g>'
}
