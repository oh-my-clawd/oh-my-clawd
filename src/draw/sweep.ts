// T174. The approved broom stroke from yard-mockups/t174-workers/source/build.mjs.
import { dust, fe, poses, puff, type PoseOptions } from './poses.ts'

export function sweep(options: PoseOptions = {}) {
  const kit = poses(options.held === 'p-janitor' ? { ...options, held: null } : options)
  const focused = fe(-0.15, 0.3, 1)
  const broomAt = (x: number, y: number, angle: number) =>
    `<use href="#p-janitor" transform="translate(${x} ${y}) rotate(${angle}) scale(1.5) translate(.85 0)"/>`
  const sweepWith = (arm: string, x: number, y: number, angle: number, lean = '') =>
    `<g${lean}>${kit.frontC(focused, arm)}</g>` + broomAt(x, y, angle)
  const finish = sweepWith('down', 0.25, 3.65, 62)
  const drawings = {
    wind: sweepWith('out', -1.2, -0.8, -42),
    push: sweepWith('wrist', 2.25, 4, 53),
    pull: sweepWith('down', 0.35, 3.35, 47),
    flick: finish + (options.ground === false ? '' : `<g transform="translate(-3.8 2.8) scale(.44)">${dust}</g>`),
    drift: finish + (options.ground === false ? '' : `<g opacity=".65" transform="translate(-14.2 3.5) scale(.85)">${puff}</g>`),
    lean: sweepWith('hip', -1.15, 2.15, -6, ' transform="rotate(-8 2 8)"'),
  }
  const stroke: [string, number][] = [['wind', 2], ['push', 2], ['pull', 2], ['flick', 1], ['drift', 1], ['lean', 5]]
  return kit.play('', drawings, [...stroke, ...stroke, ...stroke, ...stroke, ['lean', 3]])
}
