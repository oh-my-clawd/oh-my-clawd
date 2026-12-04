import type { Box, Part, PartKind, Scene } from '../../types/scene.ts'
import { metrics as m } from './metrics.ts'
import { textAdvance, textWidth } from './text-width.ts'
import { leadHat, thresholds, waitIsRed, waitRedAt } from '../words.ts'
import type { ToolFamily, Yard } from '../../types/yard.ts'
import type { PoseAction } from '../../types/scene.ts'
import { activityOf, type Activity } from '../activity.ts'

export type TrainState = 'working' | 'stopped' | 'waiting' | 'idle' | 'none' | 'done'
export type NeonState = 'idea' | 'work' | 'idle' | 'wait' | 'stop' | 'live'

export function neonState(stage: string, state: TrainState, waitingMs?: number): NeonState {
  if (stage === 'live' || state === 'done') return 'live'
  if (waitingMs !== undefined) return waitIsRed(waitingMs,waitRedAt(0)) ? 'stop' : 'wait'
  if (stage === 'idea') return 'idea'
  return state === 'working' ? 'work' : 'idle'
}

export type Attributes = Record<string, string | number | boolean>
/**
 * Each part carries stable identity, kind, box, parent, words and title.
 * data contains geometry (including text measurements), a semantic role, and
 * state qualifiers. It never contains SVG paint, stroke or font attributes.
 * tag describes the geometric primitive; draw owns its SVG representation.
 */
export function sceneBuilder(width: number, height: number) {
  const scene: Scene = { width, height, parts: [] }
  let parent: string | undefined
  const sequences = new Map<string,number>()
  function add(tag: string, box: Box, attrs: Attributes, words?: string[], id?: string, kind: PartKind = 'label') {
    // SVG rotates about the supplied pivot. Circles keep their radius;
    // lines rotate their endpoints, and rectangular bounds their corners.
    const rotation = String(attrs.transform ?? '').match(/^rotate\(([-\d.]+) ([-\d.]+) ([-\d.]+)\)$/)
    if (rotation) {
      const [, angle, px, py] = rotation.map(Number)
      const radians = angle * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians)
      const rotate = (x: number,y: number) => ({x:px+(x-px)*c-(y-py)*s,y:py+(x-px)*s+(y-py)*c})
      if (tag === 'circle') {
        const centre=rotate(Number(attrs.cx),Number(attrs.cy)),r=Number(attrs.r)
        box={x:centre.x-r,y:centre.y-r,w:r*2,h:r*2}
      } else {
        const points=tag==='line'
          ? [rotate(Number(attrs.x1),Number(attrs.y1)),rotate(Number(attrs.x2),Number(attrs.y2))]
          : [rotate(box.x,box.y),rotate(box.x+box.w,box.y),rotate(box.x,box.y+box.h),rotate(box.x+box.w,box.y+box.h)]
        const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y))
        box={x,y,w:Math.max(...points.map(p=>p.x))-x,h:Math.max(...points.map(p=>p.y))-y}
      }
    }
    const key = `${parent ?? 'frame'}:${tag}`
    const sequence = sequences.get(key) ?? 0
    sequences.set(key,sequence+1)
    const part: Part = { id: id ?? `${key}:${sequence}`, kind, box, parent, words, data: { tag, ...attrs } }
    if (attrs.state !== undefined) { part.state = String(attrs.state); delete part.data!.state }
    scene.parts.push(part)
    return part
  }
  function group(id: string, kind: PartKind, state: string, title: string | undefined, body: () => void) {
    const previous = parent
    const p = add('g', { x: 0, y: 0, w: 0, h: 0 }, {}, undefined, id, kind)
    p.state = state; p.title = title
    parent = id; body(); parent = previous
    const children = scene.parts.filter(child => child.parent === id)
    if (!children.length && kind === 'station') scene.parts.splice(scene.parts.indexOf(p),1)
    if (children.length) {
      const x = Math.min(...children.map(p => p.box.x)), y = Math.min(...children.map(p => p.box.y))
      p.box = { x, y, w: Math.max(...children.map(p => p.box.x + p.box.w)) - x, h: Math.max(...children.map(p => p.box.y + p.box.h)) - y }
      p.words = children.flatMap(p => p.words ?? [])
    }
    return p
  }
  function rect(x: number, y: number, w: number, h: number, rx: number, role: string, attrs: Attributes = {}) {
    return add('rect', { x, y, w, h }, { x, y, width: w, height: h, rx, role, ...attrs })
  }
  function circle(x: number, y: number, r: number, role: string, attrs: Attributes = {}) {
    return add('circle', { x: x-r, y: y-r, w: r*2, h: r*2 }, { cx: x, cy: y, r, role, ...attrs })
  }
  function line(x1: number, y1: number, x2: number, y2: number, role: string, attrs: Attributes = {}) {
    return add('line', { x: Math.min(x1,x2), y: Math.min(y1,y2), w: Math.abs(x2-x1), h: Math.abs(y2-y1) }, { x1,y1,x2,y2,role,...attrs })
  }
  function path(d: string, box: Box, role: string, attrs: Attributes = {}) { return add('path', box, { d, role, ...attrs }) }
  function use(href: string, x: number, y: number, w?: number, h?: number, role = 'cast', attrs: Attributes = {}) {
    const box = href === 'sig-head' ? {x:x+m.signal.headX,y:y-m.signal.headHeight,w:m.signal.headWidth,h:m.signal.headHeight} : { x,y,w:w ?? (href==='zed'?m.critter.zSize:0),h:h ?? (href==='zed'?m.critter.zSize:0) }
    return add('use', box, { href:`#${href}`,x,y,...(w === undefined ? {} : {width:w,height:h!}),role,...attrs })
  }
  function text(value: string, x: number, y: number, role: string = 'detail', size: number = m.detail.defaultSize,
    weight: number = m.detail.normalWeight, mono = false, anchor = 'start', attrs: Attributes = {}) {
    const face = mono ? 'git' : 'words'
    const w = textWidth(value,face,weight,size)
    return add('text', {x:x-(anchor === 'middle' ? w/2 : anchor === 'end' ? w : 0),y:y-size,w,h:size},
      {x,y,role:'text',state:role,'font-size':size,'font-weight':weight,mono,'text-anchor':anchor,...attrs},[value])
  }
  // Separately measured runs reproduce the board's coloured HTML spans and SVG tspans.
  function runs(values: {text:string;role?:string;size?:number;weight?:number;mono?:boolean;spacing?:boolean;plain?:boolean}[], x:number,y:number, base?: {role?:string;size?:number}) {
    for (const v of values) {
      const size = v.size ?? m.detail.defaultSize, weight = v.weight ?? m.detail.normalWeight
      const face = v.mono ? 'git' : 'words'
      // HTML whitespace between spans advances the pen without belonging to either box.
      if (v.spacing) { x += textAdvance(v.text,face,weight,size); continue }
      const run=text(v.text,x,y,v.role,size,weight,v.mono)
      // Independent text boxes must reserve endpoint overhang as well as pen
      // advance. Otherwise the next run's leading space overlaps the last glyph.
      // This is a run-layout rule; nameplate sizing still uses advance alone.
      x += Math.max(textAdvance(v.text,face,weight,size),run.box.w)
    }
  }
  // Board SVG names use a single text element with differently styled tspans.
  function richText(values: {text:string;role?:string;size?:number;weight?:number;mono?:boolean;plain?:boolean}[],x:number,y:number,base?: {role?:string;size?:number}) {
    const first=values[0], p=text('',x,y,base?.role??first.role,base?.size??first.size,first.weight)
    const previous=parent; parent=p.id
    let width=0
    for(const v of values) {
      if(base && !v.text)continue
      const size=v.size??m.detail.defaultSize,weight=v.weight??m.detail.normalWeight
      const advance=textAdvance(v.text,v.mono?'git':'words',weight,size)
      add('tspan',{x:x+width,y:y-size,w:advance,h:size},{role:'text',state:v.role??'detail','font-size':size,'font-weight':weight,...(v.mono?{mono:true}:{}),...(v.plain?{plain:true}:{})},[v.text])
      width+=advance
    }
    p.words=values.map(v=>v.text);p.box.w=width;parent=previous
  }
  return {scene,group,rect,circle,line,path,use,text,runs,richText}
}

// Cast selection affects geometry and is independent of paint.
/** The Director wears the beret, a steering Conductor its dress (`lead`: the steering chat's held kind). The legacy panel can still give this chat a conductor cap. */
export function critterArt(state: 'working' | 'stopped' | 'idle' | 'done' | 'yes' | 'no', ageMinutes: number, yours: boolean | 'legacy' = false, held?: string, lead = held) {
  const grumpy = state === 'stopped' && waitIsRed(ageMinutes*thresholds.minuteMs,waitRedAt(0))
  return {
    body: 'cl-body',
    face: state === 'stopped' ? grumpy ? 'f-grump' : 'f-ask'
      : state === 'idle' ? 'f-shut' : state === 'done' ? 'f-shades'
        : state === 'yes' ? 'f-happy' : state === 'no' ? 'f-grump' : 'f-open',
    leftArm: state === 'yes' ? 'cl-arm-l-up' : 'cl-arm-l',
    rightArm: (state === 'yes' || state === 'stopped') && !held ? 'cl-arm-r-up' : 'cl-arm-r',
    held: held ? `p-${held}` : null,
    hat: yours === 'legacy' ? 'h-cap' : yours ? leadHat(lead) : state === 'idle' && ageMinutes >= thresholds.nightcapMinutes ? 'h-night' : null,
    z: state === 'idle', grumble: grumpy,
  }
}

/** The first moment in (now, until] at which a waiting critter's look changes with its age (it starts tapping, or turns grumpy),
 * so a move that spans it can swap the rider there and end on the still drawn after it. */
export function lookTurn(yard: Pick<Yard, 'actors' | 'decisions'>, now: number, until: number): number | undefined {
  const since = [...yard.actors.filter(a => a.status === 'waiting-on-you').map(a => a.statusSince), ...yard.decisions.filter(d => !d.answer).map(d => d.since)]
  const turns = since.flatMap(s => s === undefined ? [] : [s + thresholds.tapMinutes * thresholds.minuteMs, waitRedAt(s)]).filter(t => t > now && t <= until)
  return turns.length ? Math.min(...turns) : undefined
}

export { critterAction } from '../activity.ts'

/** LAYOUT section 9: answers keep their ask-time arm length. */
export function leverGeometry(blocking: boolean, answer?: 'yes' | 'no') {
  return {
    length: blocking ? m.state.stoppedLength : m.state.waitingLength,
    angle: answer === 'yes' ? m.state.yesAngle : answer === 'no' || blocking
      ? m.state.uprightAngle : m.state.waitingAngle,
    radius: answer ? m.state.answeredRadius : blocking ? m.state.stoppedRadius : m.state.waitingRadius,
    state: answer ? `answered-${answer}` : blocking ? 'stopped' : 'waiting',
  }
}
