import type { Cue } from './playlist.ts'
import { pairs, MOVE_PATH, leapFrames, arrivalFrames, landingFrames, hopFrames, SEND } from './board-moves.ts'
import { playAction } from './poses.ts'
import { critterShadow, inkString, readInk, type Ink } from './cast.ts'
import { colors } from './looks.ts'
import { helperHop, moveTimes as t, posePhasePlaces, poseSecondMs, revisedLoopKeyPlaces } from '../words.ts'
import { roleArt } from './role-art.ts'

type Frame = { art:string; dx:number; dy:number; gone?:boolean; landed?:boolean; beat?:number }
type Roof = { x:number; y:number; w:number; feetX:number; px?:number }
export type MoveInk = { art:string; contact:number; away:number; feet:string; settled:string }
export const moveBegin = (elapsed:number) => `-${Math.max(.000001,elapsed/1000)}s`

/** Keep each one-shot's own offset, then transfer its frozen value to the painted element. */
export function seekOneShots(source: string, elapsed: number, select?: (attrs: Ink['attrs']) => boolean): string {
  if (!elapsed || !/<animate(?:Transform)?\b(?![^>]* repeatCount="indefinite")[^>]*>/.test(source)) return source
  const root = readInk(source)
  let changed = false
  const seconds = elapsed / poseSecondMs
  function seek(parent: Ink): boolean {
    let visible = true
    parent.children = parent.children.filter(node => {
      const { tag, attrs } = node
      if (tag !== 'animate' && tag !== 'animateTransform') return seek(node)
      if (attrs.repeatCount !== undefined || !attrs.dur?.endsWith('s') || select && !select(attrs)) return true
      const begin = attrs.begin ?? '0s'
      if (!/^-?[\d.]+s$/.test(begin)) return true
      const offset = begin === moveBegin(0) ? 0 : -parseFloat(begin)
      const phase = +(offset + seconds).toFixed(posePhasePlaces)
      const duration = parseFloat(attrs.dur) / (attrs.dur.endsWith('ms') ? poseSecondMs : 1)
      changed = true
      if (phase < duration) {
        attrs.begin = `${-phase}s`
        return true
      }
      if (attrs.fill === 'freeze') {
        const value = attrs.values?.split(';').at(-1) ?? attrs.to
        if (value !== undefined) {
          // An outgoing crossfade group carries only the old pose or tile.
          if (attrs.attributeName === 'opacity' && attrs.from === '1' && value === '0' &&
              parent.tag === 'g' && parent.attrs.opacity === '0' && Object.keys(parent.attrs).length === 1) visible = false
          parent.attrs[attrs.attributeName] = tag === 'animateTransform' ? `${attrs.type}(${value})` : value
        }
      }
      return false
    })
    return visible
  }
  seek(root)
  return changed ? root.children.map(inkString).join('') : source
}

/** Keep the authored keyframes and scale only their one-shot timing. */
export function shortenMove(art:string,ratio=1) {
  return ratio === 1 ? art : art.replace(/<animate(?:Transform|Motion)?\b[^>]*\bfill="freeze"[^>]*>/g, tag =>
    tag.replace(/\b(dur|begin)="(-?[\d.]+)s"/g, (_, name, seconds) =>
      `${name}="${(Number(seconds)*ratio).toFixed(9).replace(/\.?0+$/, '')}s"`))
}
const fraction = (value:number) => +value.toFixed(7)
const figure = (art:string,grid=1) => critterShadow(readInk(art).children,grid)+art
const stand = '<g transform="translate(-5.5 -8)"><use href="#cl-body"/><use href="#cl-arm-l"/><use href="#cl-arm-r"/><use href="#f-open"/></g>'
export const happy = '<use href="#cl-body"/><use href="#cl-arm-l-up"/><use href="#cl-arm-r-up"/><use href="#f-happy"/>'
export const answerCheer = () => figure(happy)
const offset = (x:number,y:number,body:string) => `<g transform="translate(${x} ${y})">${body}</g>`
export const heroArrival = (stand: { y: number; scale: number }): Frame[] =>
  arrivalFrames(pairs[0].landing, stand, 'straight', helperHop.heroFlightBeats)
export const heroLeap = (stand: { x: number; y: number; left: number; right: number; scale: number }, beats: number): Frame[] =>
  leapFrames(pairs[0].leap, stand, 'straight', beats)

export function leapAway(cue:Cue):number {
  const leap=pairs[cue.variant].leap
  if (MOVE_PATH[leap.name]==='side') return 0
  const away=leap.take.findIndex(frame=>frame.gone)
  return (away<0 ? leap.take.length : away)*t.beat
}

/** All gates start with the move, including drawings that appear several seconds later. */
export function windowInk(cue:Cue,now:number,start:number,end:number,body:string):string {
  if (!body || end<=start) return ''
  if (cue.ratio !== undefined) { start *= cue.ratio; end *= cue.ratio }
  const span=cue.end-cue.at, keys=[0], values=[start<=0?'inline':'none']
  if (start>0) { keys.push(fraction(start/span)); values.push('inline') }
  if (end<span) { keys.push(fraction(end/span)); values.push('none') }
  if (keys.length===1) return body
  return `<g display="${values[0]}"><animate attributeName="display" calcMode="discrete" values="${values.join(';')}" keyTimes="${keys.join(';')}" dur="${span/1000}s" begin="${moveBegin(now-cue.at)}" fill="freeze"/>${body}</g>`
}

/** End a roof visit in the actual car and rider. Its living loops have run on
 * the pane clock behind the flight, ready for the next mounted still. */
export const roofHandoff = (cue: Cue) => Math.max((cue.settle-cue.at)/(cue.ratio ?? 1),(cue.end-cue.at)/(cue.ratio ?? 1)-t.beat)
export function settledRoof(cue:Cue,now:number,travelling:string,settled:string) {
  return timedSwap(roofHandoff(cue)*(cue.ratio ?? 1),now-cue.at,travelling,settled)
}

/** Two paints in one mounted source. The change occurs even between host redraws. */
export function timedSwap(at:number,elapsed:number,before:string,after:string) {
  if (at <= 0 || elapsed >= at) return after
  const layer = (art:string,from:string,to:string) => art &&
    `<g display="${from}"><animate attributeName="display" values="${from};${to}" keyTimes="0;1" calcMode="discrete" dur="${at/1000}s" begin="${moveBegin(elapsed)}" fill="freeze"/>${art}</g>`
  return layer(before,'inline','none') + layer(after,'none','inline')
}

function geometry(car:Roof,column:number) {
  const scale=car.px ?? 2, floor=33*scale/2
  return { x:car.feetX,y:car.y-floor,left:car.x,right:car.x+car.w,scale,floor,
    roofLeft:car.x+19*scale/2,roofRight:car.x+car.w-36*scale/2,leftClear:car.x-column,strip:car.x+car.w+8 }
}

// Phase the authored tracks so the visible dispatch window opens at phase 0.
// Repetition keeps the begin negative before entry. Outside that one window
// the gate hides the tracks, so the visible flight still plays once.
function clockDispatch(art:string,elapsed:number) {
  return art.replace(/<animate(?:Transform)?\b[^>]*\/>/g,tag => {
    const duration=Number(/dur="([\d.]+)s"/.exec(tag)![1])*1000
    const phase=((elapsed%duration)+duration)%duration || duration
    return tag.replace(/begin="[^"]+"/,`begin="${moveBegin(phase)}"`)
      .replace('fill="freeze"','repeatCount="indefinite" data-send-clock=""')
  })
}

/** Draw one entire visit to a roof. bodyOf interns only static shapes in this SVG. */
export function roofMove(cue:Cue,now:number,car:Roof,column:number,old:Roof|undefined,
  refOf:(staticArt:string)=>string, cheer = true):MoveInk {
  if (cue.ratio !== undefined) {
    const {ratio,at} = cue
    const authored = (time:number) => at+(time-at)/ratio
    const move = roofMove({...cue,ratio:undefined,paneAt:authored(cue.paneAt),settle:authored(cue.settle),end:authored(cue.end)},
      authored(now),car,column,old,refOf,cheer)
    return {...move,art:shortenMove(move.art,ratio),feet:shortenMove(move.feet,ratio),settled:shortenMove(move.settled,ratio)}
  }
  const bodyOf=(art:string) => `<use href="#${refOf(art)}"/>`
  const g=geometry(car,column), span=cue.end-cue.at, delay=cue.paneAt-cue.at, finish=cue.settle-cue.at
  // r19 supplies an explicit scale only for the larger Yard stand. The Tickets
  // run and its two landing hops use the board's unscaled pixel heights.
  const boardStand={...g,scale:car.px===undefined || car.px===2 ? undefined : g.scale}
  const result:MoveInk={art:'',contact:span,away:0,feet:'',settled:''}
  const place=(art:string,dx=0,dy=0) => `<g transform="translate(${g.x+dx} ${g.y+dy}) scale(${g.scale})" fill="${colors.body}" shape-rendering="crispEdges">${art}</g>`
  const gate=(a:number,b:number,s:string,end=cue.end) => windowInk(end===cue.end ? cue : {...cue,end},now,a,b,s)
  const foot=(x:number) => `<ellipse cx="${x}" cy="${g.y+.25*g.scale}" rx="${8*g.scale}" ry="${1.4*g.scale}" fill="${colors.body}" opacity=".22"/>`
  let frames:Frame[]=[]
  switch (cue.move) {
    case 'sling': case 'tube': {
      const art=SEND.arrive(cue.move,{...g,x:g.x-5.5*g.scale},0)
      result.art=gate(delay,finish,clockDispatch(art,now-cue.paneAt))
      result.contact=delay+(cue.move==='sling'?600:700)
      break
    }
    case 'leap': {
      const mv=pairs[cue.variant].leap
      frames=leapFrames(mv,boardStand,MOVE_PATH[mv.name],Math.round((finish-delay)/t.beat))
      break
    }
    case 'landing': case 'drop': {
      const mv=pairs[cue.move==='drop'?2:cue.variant].landing
      frames=cue.move==='drop' ? landingFrames(mv,boardStand) : arrivalFrames(mv,boardStand,MOVE_PATH[mv.name],Math.min(12,mv.steps))
      break
    }
    case 'hero': {
      frames=[...heroLeap(g,15),...heroArrival(g)]
      break
    }
    case 'hop': {
      if (!old) return result
      const source=geometry(old,column)
      const point=(i:number)=>[(source.x-g.x)*(1-i/cue.hops),(source.y-g.y)*(1-i/cue.hops)]
      const positions:number[][]=[], scales:number[][]=[]
      for (let i=0;i<cue.hops;i++) {
        const from=point(i),to=point(i+1),leg=hopFrames([{from,to}],0,8*g.scale)
        const append=(target:number[][],samples:number[][]) => {
          for (const [at,x,y] of samples) {
            const sample=[fraction((i+at/leg.end)/cue.hops),fraction(x),fraction(y)]
            if (target.at(-1)?.[0]===sample[0]) target.pop()
            target.push(sample)
          }
        }
        append(positions,[[0,...from],...leg.pos,[leg.end,...to]])
        append(scales,leg.scale)
      }
      const track=(type:string,points:number[][])=>`<animateTransform attributeName="transform" type="${type}" calcMode="linear" values="${points.map(([,x,y])=>x+' '+y).join(';')}" keyTimes="${points.map(([at])=>at).join(';')}" dur="${span/1000}s" begin="${moveBegin(now-cue.at)}" fill="freeze"/>`
      result.art='<g>'+track('translate',positions)+place('<g>'+track('scale',scales)+bodyOf('<g>'+figure(stand)+'</g>')+'</g>')+'</g>'
      break
    }
    case 'guard': case 'medic': case 'launchmaster': case 'arriving': {
      const live=cue.move==='launchmaster' || cue.move==='arriving'
      const start=live ? cue.paneAt : cue.at
      const begin=live && now<start ? `${(start-now)/poseSecondMs}s` : moveBegin(now-start)
      const timing=`dur="${(live ? finish-delay : span)/1000}s" begin="${begin}" fill="freeze"`
      const art=cue.move==='arriving' ? figure(playAction(cue.move,{timing:()=> ' '+timing}).body)
        : roleOnce(roleArt[cue.move],refOf,timing)
      const drawing=place(offset(-5.5,-8,art))
      // The reveal ends on the roll boundary, so its last key is exactly 1.
      result.art=live && delay ? gate(delay,finish,drawing,cue.paneAt) : drawing
      result.contact=0
      break
    }
  }
  if (frames.length) {
    let cursor=delay, firstAway:number|undefined
    const shapes=new Map<string,string>()
    const keys:number[]=[] , positions:string[]=[]
    let layers=''
    if (delay) { keys.push(0); positions.push(`${frames[0].dx} ${frames[0].dy}`) }
    for (const [i,f] of frames.entries()) {
      const beat=f.beat===undefined ? cue.move==='landing' ? t.fastLanding : t.beat : Math.round(f.beat*1000)
      const end=Math.min(finish,cursor+beat)
      let ref=shapes.get(f.art)
      if (!ref) {
        // The board paints a single drawing at a time and reuses this clip name.
        // A pane contains all drawings together, so each distinct torso needs its own ID.
        const art=f.art.replaceAll('runTorso','runTorso'+shapes.size)
        ref=bodyOf('<g>'+figure(art)+'</g>'); shapes.set(f.art,ref)
      }
      keys.push(fraction(cursor/span)); positions.push(`${f.dx} ${f.dy}`)
      layers+=gate(cursor,end,place(ref))
      if (f.gone && firstAway===undefined) firstAway=cursor
      if (f.landed || cue.move==='drop' && !f.gone) result.contact=Math.min(result.contact,cursor)
      if ((f.landed || !f.gone) && f.dy>=0 && f.dy<=3 && g.x+f.dx>=g.roofLeft-.5 && g.x+f.dx<=g.roofRight+.5)
        result.feet+=gate(cursor,end,foot(g.x+f.dx))
      cursor=end
      if (i===frames.length-1) result.away=firstAway ?? 0
    }
    keys.push(fraction(finish/span)); positions.push(cue.move==='leap' ? positions.at(-1)! : '0 0')
    if (finish<span) { keys.push(1); positions.push(positions.at(-1)!) }
    result.art=`<g><animateTransform attributeName="transform" type="translate" calcMode="linear" values="${positions.join(';')}" keyTimes="${keys.join(';')}" dur="${span/1000}s" begin="${moveBegin(now-cue.at)}" fill="freeze"/>${layers}</g>`
  }
  if (cheer && cue.move!=='leap' && finish<span) {
    // The board switches from a crisp-edged flight drawing to its ordinary
    // rider viewport, whose face and arms use the renderer's default edges.
    const {x,y,scale}=g
    result.settled=gate(finish,span,`<svg x="${x-6.5*scale}" y="${y-10*scale}" width="${13*scale}" height="${10*scale}" viewBox="-1 -2 13 10" overflow="visible">${answerCheer()}</svg>`)
    result.feet+=gate(finish,span,foot(g.x))
  }
  return result
}

/** Frames that open with the same items share one part for them, built as a
 * prefix tree. Each part is only made where it is smaller than repeating it. */
function sharedFrames(seqs:string[][],refOf:(art:string)=>string) {
  const out:string[]=[]
  const compose=(parent:string|undefined,items:string[]) =>
    (!parent && items.length === 1 && /^<use href="#([^"]+)"\/>$/.exec(items[0])?.[1])
      || refOf('<g>'+(parent ? `<use href="#${parent}"/>` : '')+items.join('')+'</g>')
  const walk=(frames:number[],depth:number,parent:string|undefined) => {
    for (const f of frames) if (seqs[f].length===depth) out[f]=parent ?? refOf('<g></g>')
    const groups=new Map<string,number[]>()
    for (const f of frames) if (seqs[f].length>depth) groups.set(seqs[f][depth],[...groups.get(seqs[f][depth]) ?? [],f])
    for (const group of groups.values()) {
      const first=seqs[group[0]]
      let end=depth+1
      while (group.every(f=>seqs[f].length>end && seqs[f][end]===first[end])) end++
      const n=group.length, m=end-depth
      if (((n-1)*(m-1)-1)*18>20) walk(group,end,compose(parent,first.slice(depth,end)))
      else for (const f of group) out[f]=compose(parent,seqs[f].slice(depth))
    }
  }
  walk(seqs.map((_,i)=>i),0,undefined)
  return out
}

/** Reference shared static geometry once; the selector lives on the rider.
 * A role on a roof casts no shadow (T118: it cost a fifth
 * of the busy Yard picture and could not be seen at real size). */
function roleOnce(role:typeof roleArt.guard | typeof roleArt.medic | typeof roleArt.launchmaster,refOf:(art:string)=>string,timing:string) {
  const frames:string[][]=[], keys:number[]=[]
  if ('frames' in role) {
    const total = role.frames.reduce((sum, [, beats]) => sum + beats, 0)
    let at = 0
    for (const [drawing, beats] of role.frames) {
      const nodes = readInk(drawing).children
      frames.push((role.clip ? nodes[0].children : nodes).map(inkString))
      keys.push(+(at / total).toFixed(revisedLoopKeyPlaces))
      at += beats
    }
  } else {
    const { layers } = role
    const times=[...new Set(layers.flatMap(l=>l.times))].sort((a,b)=>a-b)
    for (const t of times) {
      frames.push(layers.filter(l=>l.values[l.times.findLastIndex(k=>k<=t)]).map(l=>`<use href="#${l.id}"${l.attrs}/>`))
      keys.push(fraction(Math.round(t*role.dur*10)/(role.dur*10)))
    }
  }
  const refs=sharedFrames(frames,refOf)
  const art=`<use href="#${refs[0]}"><animate attributeName="href" calcMode="discrete" values="${refs.map(r=>'#'+r).join(';')}" keyTimes="${keys.join(';')}" ${timing}/></use>`
  return role.clip ? `<g clip-path="${role.clip}">${art}</g>` : art
}

export function bump(cue:Cue,now:number,car:Roof,other:Roof) {
  const dx=other.feetX-car.feetX,dy=other.y-car.y,d=Math.hypot(dx,dy) || 1
  const toward=Math.round(dx*3/d)+' '+Math.round(dy*3/d)
  return `<animateTransform attributeName="transform" type="translate" calcMode="discrete" values="0 0;${toward};${toward};0 0" keyTimes="0;.25;.5;.75" dur="${t.bump/1000}s" begin="${moveBegin(now-cue.at)}" fill="freeze"/>`
}

export function liveRing(cue:Cue,now:number,car:Roof) {
  const s=(car.px ?? 2)/2
  const begin=now<cue.paneAt ? `${(cue.paneAt-now)/poseSecondMs}s` : moveBegin(now-cue.paneAt)
  return `<circle cx="${car.x+car.w-42*s}" cy="${car.y-35*s}" r="0" fill="none" stroke="#3DFFA2"><animate attributeName="r" from="0" to="${12*s}" dur="${cue.ratio ?? 1}s" begin="${begin}" fill="freeze"/><animate attributeName="opacity" from="1" to="0" dur="${cue.ratio ?? 1}s" begin="${begin}" fill="freeze"/></circle>`
}
