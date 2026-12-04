import type { Actor } from '../../types/yard.ts'
import { isLeadHat, posePhasePlaces, poseSecondMs } from '../words.ts'
import { inkString, readInk, stillFrames } from './cast.ts'
import { playAction, playAsking, playStanding, poses } from './poses.ts'
import { roleArt } from './role-art.ts'
import { sweep } from './sweep.ts'
import { codexPet } from './codex-pet.ts'
import { profileMove } from '../profile.ts'

export function playHelperMove(move: Actor['move'], options: Parameters<typeof playAction>[1] = {}) {
  if (!move || move === 'asking') return undefined
  return move === 'sweep' ? sweep(options) : playAction(move, options)
}

const phaseStart = ' begin="-0s"'
const loops = new Map<string, { body: string; duration: number; frames?: ReturnType<typeof readInk>['children'] }>()

/** The same pose clock runs on the floor and on either kind of roof. */
export function helperPose(actor: Pick<Actor, 'look' | 'move' | 'moveSince' | 'codexPose'>, now: number, animated: boolean, ground: boolean, hat?: string) {
  if (actor.codexPose !== undefined) return codexPet(actor.codexPose, now, animated)
  const { look, move, moveSince } = actor
  if (move === 'asking' && look && look !== 'plain') return playAsking(look,moveSince ?? 0,now,isLeadHat(hat),undefined,animated).body
  const key = [look,move,ground,hat].join(':')
  let loop = loops.get(key)
  if (!loop) {
    const held = !look || look === 'plain' ? undefined : `p-${look}`
    let duration = 0
    const timing = (dur: number) => {
      duration = dur
      return ` dur="${dur}s"${phaseStart} repeatCount="indefinite"`
    }
    const options = { ground, held, hat, helper:false, timing }
    // T329: standing, a held thing that moves (the Foreman's parcel, the Scribe's quill) plays its own loop.
    const played = playHelperMove(move,options) ?? (move ? undefined : playStanding(options))
    loop ={ body:played?.body ?? poses(options).front('f-open'), duration }
    loops.set(key,loop)
  }
  const { body, duration } = loop
  if (!duration) return body
  const elapsed = Math.max(0, now - (moveSince ?? 0)) / poseSecondMs
  const offset = +(elapsed % duration).toFixed(posePhasePlaces) % duration
  if (animated) return body.replaceAll(phaseStart,` begin="-${offset || duration}s"`)
  loop.frames ??= readInk(body).children
  // With motion off the steering chat holds the first drawing of its typing move.
  const first = profileMove(look, move) !== undefined || move && Object.hasOwn(roleArt, move) && 'frames' in roleArt[move as keyof typeof roleArt]
    || move === 'typing' && isLeadHat(hat) || !move
  return stillFrames(loop.frames, first ? 0 : offset/duration).map(inkString).join('')
}
