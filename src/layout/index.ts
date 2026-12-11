import type { Actor, Lane, Stage, Work, Yard } from '../../types/yard.ts'
import { STAGES, TOOL_FAMILIES } from '../../types/yard.ts'
import type { PaneSize, Scene } from '../../types/scene.ts'
import { metrics as m, stackedMetrics } from './metrics.ts'
import { metricsAt } from './stretch.ts'
import type { Metrics, StackedMetrics } from './stretch.ts'
import { graphemes, textAdvance, textWidth } from './text-width.ts'
import { sceneBuilder } from './scene.ts'
import { critterAction, critterArt, leverGeometry } from './scene.ts'
import type { TrainState } from './scene.ts'
import * as w from '../words.ts'
import { oldestAskSince, shortName } from '../decisions.ts'
import { heldOf, isOrchestrator } from '../names.ts'

// Escape data components only; colons outside them delimit the part structure.
const partId = (id: string) => id.replaceAll('%', '%25').replaceAll(':', '%3A')

type Track = {id:string;r:number;x:number;end:number;d?:string;join?:boolean;pending?:boolean;main:number;riders:Placement[]}

type TextRun = {text:string;role?:string;size?:number;weight?:number;mono?:boolean;plain?:boolean}
// LAYOUT.md section 15: shorten only the designated run, retaining suffixes
// and family labels. Match richText's pen advances and runs' separate boxes.
function fitRuns(values: TextRun[], cut: number, available: number, rich = true, suffix = ''): TextRun[] {
  const width = () => {
    let pen = 0, end = 0
    for (const v of values) {
      const face=v.mono?'git':'words', weight=v.weight??m.detail.normalWeight, size=v.size??m.detail.defaultSize
      const advance=textAdvance(v.text,face,weight,size), box=textWidth(v.text,face,weight,size)
      end=Math.max(end,pen+box)
      pen+=rich?advance:Math.max(advance,box)
    }
    return Math.max(end,pen)
  }
  if(width()<=available)return values
  values=values.map(v=>({...v}))
  const chars=[...values[cut].text.slice(0,suffix ? -suffix.length : undefined)]
  do {
    chars.pop()
    values[cut].text=chars.join('')+w.ellipsis+suffix
  } while(chars.length && width()>available)
  return values
}

function fitText(value:string, available:number, size:number, weight:number=m.detail.normalWeight, mono=false):string {
  return fitRuns([{text:value,size,weight,mono}],0,available)[0].text
}

export function nameplateWidth(title: string, git = false): number {
  const advance = textAdvance(title,git ? 'git' : 'words',git ? m.detail.normalWeight : m.train.titleWeight,git ? m.train.gitTitleSize : m.train.titleSize)
  return Math.min(m.train.maxWidth,Math.max(m.train.minWidth,Math.ceil((advance+m.train.titlePadding)/m.train.widthMultiple)*m.train.widthMultiple))
}

// LAYOUT.md section 15: retain the original data for hover, shorten only the label.
function fitLabel(title: string, width: number, git: boolean): string {
  const advance = (s: string) => textAdvance(s,git?'git':'words',git?m.detail.normalWeight:m.train.titleWeight,git?m.train.gitTitleSize:m.train.titleSize)
  if (advance(title) <= width-m.train.titlePadding) return title
  const chars = graphemes(title)
  let lo=0, hi=chars.length
  while (lo<hi) {
    const mid=Math.ceil((lo+hi)/2)
    if (advance(chars.slice(0,mid).join('')+w.ellipsis)<=width-m.train.titlePadding) lo=mid
    else hi=mid-1
  }
  return chars.slice(0,lo).join('')+w.ellipsis
}

// LAYOUT.md section 4: the bottom branch leads at the right, carrying the nose.
// Each branch built on it follows to its left: [top][middle][bottom>]. Reverse
// the model's bottom-first list for any stack length; train x is the leftmost plate x.
export function carriageOrder(work: Work) { return [...work.branches].reverse() }

type Placement = { work: Work; x: number; cabX?: number; upper?: boolean; r: number; widths: number[]; labels: string[]; end: number; detached: boolean; state: TrainState }
type Builder = ReturnType<typeof sceneBuilder>

function castParts(b:Builder,look:ReturnType<typeof critterArt>,state:TrainState,x:number,y:number,scale:number) {
  const beret = w.isLeadHat(look.hat) ? look.hat : null
  for (const id of [look.body,beret,look.leftArm,look.rightArm,look.face,beret ? null : look.hat,look.held]) if (id) {
    const faceX=id===look.face && state==='working' ? m.critter.workingEyesX : 0
    const p=b.use(id,faceX,0,undefined,undefined,'cast',{transform:`translate(${x} ${y}) scale(${scale})`})
    p.box={x:x+faceX*scale,y,w:m.critter.gridWidth*scale,h:m.critter.gridHeight*scale}
  }
  if (look.z) for (const [dx,dy] of m.critter.zPositions) b.use('zed',x+dx,y+dy)
  if (look.grumble) b.path(m.detail.grumblePath,{x:x+m.critter.grumbleX,y:y+m.critter.grumbleY,w:0,h:0},'grumble',{transform:`translate(${x} ${y})`})
}
function actorState(actor?: Actor): TrainState {
  if (!actor) return 'none'
  if (actor.status === 'failed') return 'none'
  return actor.status === 'waiting-on-you' ? 'stopped' : actor.status
}

export { countWords } from '../words.ts'

/** LAYOUT §13: draw each composition at its own size, without scaling. */
export function chooseLayout(width: number): 'narrow' | 'stacked' | 'broad' {
  return width < stackedMetrics.frame.width ? 'narrow' : width < m.frame.width ? 'stacked' : 'broad'
}

export function narrowText(yard: Yard): string[] {
  const { count, line } = w.countWords(yard)
  return [count, line, w.narrowHint]
}

export function layout(yard: Yard, size: PaneSize, now = yard.at): Scene | string[] {
  const choice = chooseLayout(size.width)
  if (choice === 'narrow') return narrowText(yard)
  const stacked = choice === 'stacked'
  const m = metricsAt(size.width) as Metrics & StackedMetrics
  const sm = m.stacked ?? stackedMetrics.stacked
  const b = sceneBuilder(size.width,size.height)
  const {group,rect,circle,line,path,use,text,runs,richText} = b
  const actors = new Map(yard.actors.map(a => [a.id,a]))
  const works = new Map(yard.work.map(a => [a.id,a]))
  const decisionOn = (d: Yard['decisions'][number]) => ({lane:d.on.lane ?? works.get(d.on.work ?? '')?.lane, stage:d.on.stage ?? works.get(d.on.work ?? '')?.stage})
  const decisions=[...yard.decisions].sort((a,b)=>Number(b.answer?.wasBlocking??b.isBlocking)-Number(a.answer?.wasBlocking??a.isBlocking) || a.since-b.since)
  const holding = (t: Work) => decisions.filter(d => !d.settledAt && (d.on.work === t.id || (!d.on.work && decisionOn(d).lane === t.lane && decisionOn(d).stage === t.stage)))
  const heldBy = (t: Work) => holding(t).find(d=>d.isBlocking) ?? holding(t)[0]
  const signalDecision = (ds: Yard['decisions']) => ds.find(d=>!d.answer) ?? [...ds].sort((a,b)=>b.answer!.at-a.answer!.at)[0]
  const nothingCommitted = (t: Work) => t.branches.some(branch=>branch.uncommitted>0) && !t.branches.some(branch=>branch.ahead>0)
  // The main checkout (15 November): the trunk itself with changes in it, not a piece of work.
  // It is named for what it is and has no nose: it stands in the yard, it is not going anywhere.
  const isCheckout = (t: Work) => t.branches.length === 1 && t.branches[0].name === yard.repo.trunk
  const nameOf = (t: Work) => isCheckout(t) ? w.checkoutName(yard.repo.trunk) : t.title
  const own = yard.actors.find(a => a.kind === 'this-chat')
  const helper = yard.actors.find(a => a.parent === own?.id && a.beside && a.status !== 'failed')
  const placements = new Map<string,Placement>()
  // A clash never vanishes (15 November): it is drawn when both trains are in the yard,
  // whether each found room as a train, as a small wagon, or only in the "+N more" count.
  const inYard = (id: string) => {
    const t = works.get(id)
    return t && !t.isStale && t.stage !== 'live' && yard.lanes.some(l => l.id === t.lane && !l.isParked) ? t : undefined
  }
  const conflicts = yard.clashes.filter(c => c.level === 'conflict' && c.files.length > 0 && inYard(c.a) && inYard(c.b))
  const clashLane = (c: Yard['clashes'][number]) => works.get(c.a)!.lane
  // A quiet yard: in the stacked signal box a row with nothing in it takes no room,
  // and everything under the box moves up by what was left out.
  const noAgents = stacked && !yard.actors.some(a => a.kind === 'agent' && a.parent === own?.id)
  // The log's row stays with its "no answers yet today" while sub-agents stand above it; alone, it goes too.
  const noLog = noAgents && !yard.answers.length
  // The header: one line per asking chat. At the side the lever panel grows and the box under it
  // moves down; stacked, the lines take a full-width row under the top of the box.
  const needs = w.needLines(yard), needShown = needs.slice(0, w.needLinesShown)
  const needRows = needShown.length + (needs.length > needShown.length ? 1 : 0)
  const needDrop = !needRows ? 0 : stacked ? needRows*m.need.step+m.need.stackedPad : needRows*m.need.step
  if (needDrop) {
    const p = m.panel
    if (stacked) { p.agentY += needDrop; p.logY += needDrop; p.ruleYs[1] += needDrop }
    else {
      p.height += needDrop
      for (const k of ['boxY','nameY','critterY','handY','toolY','iconY','floorY','doingY','onY','lampY','barY','agentY','logY'] as const) p[k] += needDrop
      p.ruleYs = p.ruleYs.map(v => v+needDrop)
      m.fit.logY += needDrop; m.fit.lampsBottom += needDrop; m.detail.emptyLogY += needDrop; m.line.runY += needDrop
    }
  }
  const liftAgents = noAgents ? sm.agentsRowHeight : 0, lift = liftAgents + (noLog ? sm.logRowHeight : 0) - (stacked ? needDrop : 0)
  let top: number = m.lane.firstY - lift
  const lanes = yard.lanes.filter(l => !l.isParked).map(lane => {
    const work = yard.work.filter(t => t.lane === lane.id && !t.isStale)
    let two = work.some(nothingCommitted)
    // A lane with no work and no decision is a thin row: its name, its rail and its stations.
    const empty = !work.some(t => t.stage !== 'live') && !yard.decisions.some(d => !d.settledAt && decisionOn(d).lane === lane.id)
    const thin = lane.live?.version ? {height: m.lane.emptyVersionHeight, railY: m.lane.emptyVersionRailY} : {height: m.lane.emptyHeight, railY: m.lane.emptyRailY}
    let height = empty ? thin.height : two ? m.lane.doubleHeight : m.lane.singleHeight
    let r = top + (empty ? thin.railY : two ? m.lane.mainRailY : m.lane.singleRailY)
    const upper = top + m.lane.upperRailY
    const omitted: Work[] = []
    const parked: {work: Work; x: number; state: TrainState}[] = []
    const result = {lane,work,top,height,r,upper,two,omitted,parked}
    const next = new Map<string,number>()
    const full = new Set<string>()
    const priority = (t: Work) => heldBy(t) ? 0 : t.isYours ? 1 : actors.has(t.driver ?? '') && actors.get(t.driver!)?.status !== 'failed' ? 2 : 3
    const ordered = [...work].sort((a,b)=>priority(a)-priority(b))
    if (stacked) {
      // §14: pack both rails, retaining §15 priority for inclusion. A blank
      // carriage belongs to the footprint, while the rider sits on the lead.
      const railNext = new Map<string, number>()
      for (const t of ordered) {
        if (t.stage === 'live') continue
        const detached = nothingCommitted(t), stack = t.branches.length > 1 && t.stage !== 'uat'
        const bottomLabel = stack ? w.branchName(t.branches[0].name) : t.stage === 'uat' && t.branches.length ? t.id : nameOf(t)
        const labels = stack ? [t.branches.length > 2 ? w.carriageCount(t.branches.length-1) : '', bottomLabel] : [bottomLabel]
        const widths = stack ? [m.train.blankWidth, nameplateWidth(bottomLabel,true)] : [t.stage === 'uat' ? m.train.carriageWidth : nameplateWidth(bottomLabel)]
        const tail = stack ? m.train.blankWidth+m.train.stackGap : 0
        const firstX = t.stage === 'ready' ? m.frame.stageStarts[2]+m.train.readyOffset : m.frame.stageStarts[1]+m.train.buildingOffset
        let x = t.stage === 'idea' ? m.frame.stageStarts[0]+m.station.ideaX : t.stage === 'uat' ? m.train.carriageX : firstX-tail
        let up = detached
        const isTrainStage = t.stage === 'building' || t.stage === 'ready'
        if (isTrainStage) {
          const naturalWidth = widths.at(-1)!
          let fitted = false
          for (const upperRail of detached ? [true] : [false,true]) {
            const limit = m.frame.stageStarts[STAGES.indexOf(t.stage)+1]-(upperRail?0:m.train.stageClearance)
            widths[widths.length-1] = Math.min(naturalWidth,limit-firstX-m.train.noseRun)
            const length = widths.reduce((sum,v)=>sum+v,0)+(widths.length-1)*m.train.stackGap+m.train.noseRun
            const key = `${t.stage}:${upperRail}`
            const candidate = railNext.get(key) ?? firstX-tail
            if (candidate+length>limit) continue
            x=candidate; up=upperRail; fitted=true
            railNext.set(key,x+length+m.train.nextGap)
            break
          }
          if (!fitted) { omitted.push(t); continue }
          labels[labels.length-1]=fitLabel(bottomLabel,widths.at(-1)!,stack)
        }
        const decision=heldBy(t)
        const state: TrainState=decision ? decision.isBlocking?'stopped':'waiting' : t.stage==='uat'?'done':actorState(actors.get(t.driver??''))
        const end=x+widths.reduce((sum,v)=>sum+v,0)+(widths.length-1)*m.train.stackGap+(t.stage==='uat'?0:m.train.noseRun)
        placements.set(t.id,{work:t,x,cabX:x+tail,r,upper:up,widths,labels,end,detached,state})
      }
      // §14: this chat goes up; otherwise the newer train. Compare known last
      // change times only; tied/unknown ages retain §15's stable data ordering.
      for (const stage of ['building','ready']) {
        const ps=[...placements.values()].filter(p=>p.work.lane===lane.id&&p.work.stage===stage)
        const main=ps.filter(p=>!p.upper), upperPs=ps.filter(p=>p.upper)
        const newest=(p:Placement)=>Math.max(...p.work.branches.map(b=>b.updatedAt??b.cutAt??-Infinity))
        if(main.length===1&&upperPs.length===1&&!upperPs[0].detached) {
          const a=main[0],b=upperPs[0]
          if(a.work.isYours || (!b.work.isYours && newest(a)>newest(b))) {
            a.upper=true;b.upper=false
            for(const p of [a,b]) {
              const stack=p.work.branches.length>1
              const label=stack?w.branchName(p.work.branches[0].name):nameOf(p.work)
              const limit=m.frame.stageStarts[STAGES.indexOf(p.work.stage)+1]-(p.upper?0:m.train.stageClearance)
              p.widths[p.widths.length-1]=Math.min(nameplateWidth(label,stack),limit-p.cabX!-m.train.noseRun)
              p.labels[p.labels.length-1]=fitLabel(label,p.widths.at(-1)!,stack)
              p.end=p.cabX!+p.widths.at(-1)!+m.train.noseRun
            }
          }
        }
      }
      two=[...placements.values()].some(p=>p.work.lane===lane.id&&p.upper)
      const clash=conflicts.some(c=>clashLane(c)===lane.id)
      height=empty ? thin.height : two ? clash?sm.clashHeight:m.lane.doubleHeight : m.lane.singleHeight
      r=top+(empty?thin.railY:two?m.lane.mainRailY:m.lane.singleRailY)
      Object.assign(result,{two,height,r})
      for(const p of placements.values()) if(p.work.lane===lane.id) p.r=p.upper?upper:r
    } else {
      for (const t of ordered) {
        if (t.stage === 'live') continue
        const detached = nothingCommitted(t)
        const stack = t.branches.length > 1
        const isTrainStage = t.stage === 'building' || t.stage === 'ready'
        // A wider pane never shows less (15 November): a train with no room on the main rail
        // stands on the siding above it, as the stacked yard packs both rails.
        let placed = false
        for (const upperRail of detached ? [true] : isTrainStage ? [false,true] : [false]) {
          const key = `${t.stage}:${upperRail}`
          if (full.has(key)) continue
          const labels = stack ? carriageOrder(t).map(branch => w.branchName(branch.name)) : [t.stage === 'uat' && t.branches.length ? fitText(w.branchName(t.id),m.frame.stageStarts[4]-m.frame.stageStarts[3]-m.train.stageClearance,m.train.titleSize,m.detail.normalWeight,true) : nameOf(t)] // UAT shows the branch's last part, fitted to its stage
          const widths = labels.map(label => t.stage === 'uat' ? m.train.carriageWidth : nameplateWidth(label,stack))
          const x = t.stage === 'idea' ? m.frame.stageStarts[0]+m.station.ideaX : t.stage === 'uat' ? m.train.carriageX
            : next.get(key) ?? (t.stage === 'ready' ? m.frame.stageStarts[2]+m.train.readyOffset : m.frame.stageStarts[1]+m.train.buildingOffset)
          const trainEnd = () => x + widths.reduce((sum,v) => sum+v,0) + (widths.length-1)*m.train.stackGap + (t.stage === 'uat' ? 0 : m.train.noseRun)
          if (isTrainStage) {
            const limit = m.frame.stageStarts[STAGES.indexOf(t.stage)+1]-m.train.stageClearance
            // LAYOUT.md section 15: blank the topmost named branches, bottom last.
            for (let i=0; i<widths.length-1 && trainEnd()>limit; i++) {
              widths[i]=m.train.blankWidth; labels[i]=''
            }
            if (stack && trainEnd()>limit) {
              widths.splice(0,widths.length-1,m.train.blankWidth)
              labels.splice(0,labels.length-1,w.carriageCount(t.branches.length-1))
            }
            // A first train's long bottom title is cut to its stage (round 9 ruling).
            if (!next.has(key) && trainEnd()>limit) widths[widths.length-1]-=trainEnd()-limit
            if (trainEnd()>limit) { full.add(key); continue }
            labels.forEach((label,i) => {
              if (widths[i]!==m.train.blankWidth) labels[i]=fitLabel(label,widths[i],stack)
            })
          }
          const end = trainEnd()
          const decision = heldBy(t)
          const state = decision ? decision.isBlocking ? 'stopped' : 'waiting' : t.stage === 'uat' ? 'done' : actorState(actors.get(t.driver ?? ''))
          placements.set(t.id,{work:t,x,r,upper:upperRail,widths,labels,end,detached,state})
          next.set(key,end+m.train.nextGap)
          placed = true
          break
        }
        if (!placed) omitted.push(t)
      }
      two = [...placements.values()].some(p=>p.work.lane===lane.id&&p.upper)
      height = empty ? thin.height : two ? m.lane.doubleHeight : m.lane.singleHeight
      r = top+(empty?thin.railY:two?m.lane.mainRailY:m.lane.singleRailY)
      Object.assign(result,{two,height,r})
      for (const p of placements.values()) if (p.work.lane===lane.id) p.r=p.upper?upper:r
    }
    // Small wagons (LAYOUT.md section 15, A quiet yard): a train with no room is drawn as a
    // short unnamed wagon on the main rail, behind the first train of its stage. What still
    // does not fit stays in the "+N more" count.
    for (const stage of ['building','ready'] as const) {
      const waiting = omitted.filter(t => t.stage === stage)
      if (!waiting.length) continue
      const at = STAGES.indexOf(stage)
      const ahead = [...placements.values()].filter(p => p.work.lane === lane.id && p.work.stage === stage && p.r === r)
        .map(p => p.x + (yard.actors.some(h => h.beside === p.work.id && h.status !== 'failed') ? m.handcar.x : 0))
      const end = Math.min(m.frame.stageStarts[at+1]-m.train.stageClearance, ...ahead)-m.wagon.gap
      const start = m.frame.stageStarts[at]+m.wagon.inset
      const count = Math.max(0, Math.min(waiting.length, Math.floor((end-start+m.wagon.gap)/(m.wagon.width+m.wagon.gap))))
      waiting.slice(0,count).forEach((t,i) => {
        const decision = heldBy(t)
        parked.push({work:t, x:end-(count-i)*(m.wagon.width+m.wagon.gap)+m.wagon.gap,
          state: decision ? decision.isBlocking ? 'stopped' : 'waiting' : actorState(actors.get(t.driver ?? ''))})
        omitted.splice(omitted.indexOf(t),1)
      })
    }
    top += height+m.lane.gap
    return result
  })
  const bottom = top-m.lane.gap
  const paused = yard.lanes.filter(l => l.isParked)
  const footerY = bottom + (paused.length ? m.paused.tileY+(paused.length-1)*m.paused.rowStep+m.paused.footerBelowTile : m.footerFlow.belowBand)
  const unread = w.knownUnread(yard.unknowns)
  const helperPlacement = (a: Actor) => {
    const p = placements.get(a.beside ?? '')
    return p && p.work.stage !== 'idea' && !(p.work.stage === 'uat' && !p.work.branches.length) ? p : undefined
  }
  const panelAgents=yard.actors.filter(a=>a.kind==='agent'&&a.parent===own?.id&&(stacked||a.status==='failed'||!helperPlacement(a)&&![...placements.values()].some(p=>p.work.driver===a.id)))
  // Fitted height (15 November): the picture ends where the yard ends. At the side, a box with
  // no sub-agent in it ends after its last row, and with no answer either, after its lamps.
  const fitBox = !stacked && !panelAgents.length
  const quietAgents = stacked ? noAgents : fitBox, quietLog = stacked ? noLog : fitBox && !yard.answers.length
  const logLift = stacked ? liftAgents : fitBox ? m.panel.logY-m.fit.logY : 0
  const logRows = Math.min(w.thresholds.logRows, yard.answers.length)
  const boxBottom = !fitBox ? m.panel.boxY+m.panel.boxHeight : quietLog ? m.fit.lampsBottom : m.fit.logY+(logRows-1)*m.panel.logStep+m.fit.lastRowBelow
  const yardBottom = footerY+(unread.length?m.footerFlow.unreadStep:0)+m.footerFlow.bottomPadding
  const height = stacked ? yardBottom : Math.max(yardBottom, boxBottom+m.fit.bottomMargin)
  b.scene.height = height
  const buffer = (x:number,r:number,state:string) => rect(x,r+m.track.bufferY,m.track.bufferWidth,m.track.bufferHeight,m.track.bufferRadius,'buffer',{state})
  rect(0,0,size.width,height,0,'canvas')
  rect(0,0,size.width,height,0,'dots')
  for (const l of lanes) {
    const band=rect(m.lane.x,l.top,m.lane.width,l.height,m.lane.radius,'lane-band')
    band.id=`lane:${partId(l.lane.id)}`; band.kind='lane'; band.state='active'
  }
  group('stages','stage-head','',undefined,() => STAGES.forEach((stage,i) => {
    const head=text(w.stageWords[stage],m.frame.stageCenters[i],m.frame.headY-lift,'secondary',m.frame.headSize,m.detail.normalWeight,false,'middle',{'letter-spacing':m.frame.headSpacing})
    head.id=`stage:${stage}`; head.kind='stage-head'
  }))
  const tracks = lanes.flatMap(l => {
    const list: Track[] = [{id:partId(l.lane.id),r:l.r,x:m.frame.railEnds[0] as number,end:m.frame.railEnds[1] as number,main:l.r,riders:[]}]
    const ups=[...placements.values()].filter(p=>p.work.lane===l.lane.id&&p.upper)
    if (stacked || !ups.every(p=>p.detached)) {
      const sd=stacked?{startOffset:sm.railStartOffset,joinX:sm.joinX,joinControlXs:sm.joinControlXs,joinEndX:sm.joinEndX}:m.siding
      for (const stage of ['building','ready']) {
        const ps=ups.filter(p=>p.work.stage===stage)
        if(!ps.length) continue
        const detached=ps.every(p=>p.detached)
        const x=Math.min(...ps.map(p=>p.x))+(detached?m.track.detachedStart:-sd.startOffset)
        const join=!detached&&stage==='building'&&![...placements.values()].some(p=>p.work.lane===l.lane.id&&p.work.stage==='ready'&&!p.upper)
        const end=join?sd.joinEndX:Math.max(...ps.map(p=>p.end))+m.track.detachedEnd
        const d=join?`M${x} ${l.upper}H${sd.joinX}C${sd.joinControlXs[0]} ${l.upper} ${sd.joinControlXs[1]} ${l.r} ${end} ${l.r}`:undefined
        list.push({id:`${partId(l.lane.id)}:${stage}:detached`,r:l.upper,x,end,d,join,pending:detached&&!join,main:l.r,riders:ps})
      }
      const rest=ups.filter(p=>p.work.stage!=='building'&&p.work.stage!=='ready')
      if (!stacked && rest.length) list.push({id:`${partId(l.lane.id)}:detached`,r:l.upper,x:Math.min(...rest.map(p => p.x))+m.track.detachedStart,end:Math.max(...rest.map(p => p.end))+m.track.detachedEnd,pending:rest.every(p=>p.detached),main:l.r,riders:rest})
      return list
    }
    const detached = ups
    if (detached.length) list.push({id:`${partId(l.lane.id)}:detached`,r:l.upper,x:Math.min(...detached.map(p => p.x))+m.track.detachedStart,end:Math.max(...detached.map(p => p.end))+m.track.detachedEnd,pending:true,main:l.r,riders:detached})
    return list
  })
  // Board source order: all sleepers, all beds, all rails, then nodes and buffers.
  for (const layer of ['sleepers','bed','rail'] as const) group(`tracks:${layer}`,'track',layer,undefined,() => { for (const t of tracks) {
    const railBottom=t.join?lanes.find(l=>t.id.startsWith(`${partId(l.lane.id)}:`))!.r:t.r
    path(t.d??`M${t.x} ${t.r}H${t.end}`,{x:t.x,y:t.r,w:t.end-t.x,h:railBottom-t.r},'track',{state:layer})
  } })
  group('tracks:nodes','node','',undefined,() => {
    for (const l of lanes) for (const x of m.frame.nodes) circle(x,l.r,m.track.nodeRadius,'track-node')
  })
  for (const t of tracks.filter(t => t.id.endsWith(':detached'))) { buffer(t.x-m.track.bufferWidth,t.r,'detached'); if(!t.join&&!t.pending)buffer(t.end,t.r,'detached') }
  // Uncommitted work: its rail is not a dead end. A dashed join runs down to
  // the main line where it will meet it once the work is committed, and says so when there is room.
  for (const t of tracks.filter(t => t.pending)) group(`join:${t.id}`,'track','pending',w.pendingJoinTitle,() => {
    const j=m.pending, x=t.end
    path(`M${x} ${t.r}C${x+j.controlXs[0]} ${t.r} ${x+j.controlXs[1]} ${t.main} ${x+j.run} ${t.main}`,{x,y:t.r,w:j.run,h:t.main-t.r},'pending-join')
    // Nothing stands in front of these trains: no signal, no clash cross.
    if (t.riders.some(p=>heldBy(p.work)||conflicts.some(c=>c.a===p.work.id||c.b===p.work.id))) return
    const tx=x+j.wordsX
    const ahead=[...placements.values()].filter(p=>p.r===t.r&&p.x>x&&p.work.lane===t.riders[0]?.work.lane).map(p=>p.x)
    const room=Math.min(m.frame.railEnds[1],...ahead)-m.train.stageClearance-tx
    if (textWidth(w.words.notCommitted,'words',m.detail.normalWeight,m.detail.defaultSize)<=room) text(w.words.notCommitted,tx,t.r+j.wordsY,'secondary')
  })
  for (const l of lanes) if (l.lane.staleBranchCount) group(`stale:${partId(l.lane.id)}`,'track','stale',w.staleTitle(l.lane.staleBranchCount,yard.repo.trunk),() => {
    if(stacked)text(w.stale(l.lane.staleBranchCount!),m.footer.rightX,l.top+m.lane.nameY,'detail',m.detail.defaultSize,m.detail.normalWeight,false,'end')
    else {
      line(m.track.staleEnds[0],l.r,m.track.staleEnds[1],l.r,'stale-track')
      buffer(m.track.staleBufferX,l.r,'stale'); text(w.stale(l.lane.staleBranchCount!),m.track.staleWordsX,l.r+m.track.staleWordsY)
    }
  })

  function wire(id:string,x:number,y:number,title:string,agent=false,laneTop?:number) {
    group(id,'line','working',title,() => {
      const d = stacked ? `M${sm.lineX} ${sm.lineY}V${sm.lineRunY}H${sm.trunkX}V${laneTop!-sm.laneGapY}H${x}V${y}` : `M${m.line.startX} ${m.line.runY}H${x}V${y}`
      const box = stacked ? {x:sm.trunkX,y:sm.lineY,w:Math.max(sm.lineX,x)-sm.trunkX,h:y-sm.lineY} : {x:m.line.startX,y:Math.min(y,m.line.runY),w:x-m.line.startX,h:Math.abs(y-m.line.runY)}
      path(d,box,'wire-under'); path(d,box,'wire',{agent})
    })
  }
  // LAYOUT.md §14: stacked lines go only to this chat's work, never a handcar.
  if (!stacked) for (const a of yard.actors.filter(a => a.kind === 'agent' && a.parent === own?.id && a.status !== 'failed' && a.doing && a.beside)) {
    const p = helperPlacement(a)
    if (!p) continue
    wire(`line:${partId(a.id)}`,p.x+m.handcar.x+m.handcar.critterX+m.critter.gridWidth*m.critter.agentScale/2,p.r+m.handcar.critterY+m.line.agentEndY,w.helperLineTitle(a.name),true,lanes.find(l=>l.lane.id===p.work.lane)!.top)
  }
  if (own?.doing) for (const id of own.touches ?? []) {
    const p = placements.get(id)
    if (p) wire(`line:${partId(own.id)}:${partId(id)}`,p.work.stage === 'uat' ? m.station.uatX : (p.cabX??p.x)+m.line.ownEndX,
      p.r+(p.work.stage === 'uat' ? m.line.carriageEndY : m.line.ownEndY),p.work.stage === 'uat' ? w.releaseLineTitle(lanes.find(l => l.lane.id === p.work.lane)!.lane.name) : w.ownLineTitle(p.work.title),false,lanes.find(l=>l.lane.id===p.work.lane)!.top)
  }
  for (const l of lanes) group(`lane-label:${partId(l.lane.id)}`,'label','',undefined,() => {
    rect(m.lane.tileX,l.top+m.lane.tileY,m.lane.tileSize,m.lane.tileSize,m.lane.tileRadius,'lane-tile',{...(l.lane.colour == null ? {} : {identity:l.lane.colour}),laneIndex:yard.lanes.indexOf(l.lane)})
    text(l.lane.name,m.lane.nameX,l.top+m.lane.nameY,'primary',m.lane.nameSize,m.lane.nameWeight)
    if (l.omitted.length) group(`overflow:${partId(l.lane.id)}`,'label','',w.overflowTitle(l.omitted.map(t=>t.title)),()=>{
      // Stacked: an upper train's cab stands beside the lane's name, so the count goes to the right end of the row, before the stale words.
      if(stacked)text(w.overflowCount(l.omitted.length),m.footer.rightX-(l.lane.staleBranchCount?textWidth(w.stale(l.lane.staleBranchCount),'words',m.detail.normalWeight,m.detail.defaultSize)+m.lane.overflowGap:0),l.top+m.lane.nameY,'detail',m.detail.defaultSize,m.detail.normalWeight,false,'end')
      else text(w.overflowCount(l.omitted.length),m.lane.nameX+textAdvance(l.lane.name,'words',m.lane.nameWeight,m.lane.nameSize)+m.lane.overflowGap,l.top+m.lane.nameY)
    })
  })
  for (const [i,lane] of paused.entries()) group(`lane:${partId(lane.id)}`,'lane','paused',w.pausedTitle(lane.name,lane.parkedBranchCount ?? 0),() => {
    const rowBottom=bottom+i*m.paused.rowStep
    rect(m.paused.tileX,rowBottom+m.paused.tileY,m.lane.tileSize,m.lane.tileSize,m.lane.tileRadius,'lane-tile',{...(lane.colour == null ? {} : {identity:lane.colour}),laneIndex:yard.lanes.indexOf(lane)})
    text(lane.name,m.paused.nameX,rowBottom+m.paused.nameY,'primary',m.paused.nameSize)
    line(m.paused.lineEnds[0],rowBottom+m.paused.lineY,m.paused.lineEnds[1],rowBottom+m.paused.lineY,'paused-track')
    text(w.paused(lane.parkedBranchCount ?? 0),m.paused.wordsX,rowBottom+m.paused.wordsY)
  })
  group('footer:remote','footer','',undefined,() => text(yard.repo.hasRemote === false?w.noRemote:yard.repo.fetchedAt !== undefined?w.remoteAge(now-yard.repo.fetchedAt):w.remoteNotFetched,m.footer.leftX,footerY))
  if (yard.repo.localBehindRemote>0) group('footer:behind','footer','',undefined,() => text(w.behindRemote(yard.repo.trunk,yard.repo.localBehindRemote),m.footer.rightX,footerY,'detail',m.detail.defaultSize,m.detail.normalWeight,false,'end'))
  if (unread.length) group('footer:unknowns','footer','',w.unreadTitle(unread),() => text(w.unreadSummary(unread),m.footer.leftX,footerY+m.footerFlow.unreadStep))

  function plate(p:Placement, title?:string) {
    const {work:t,x,r,widths,labels,state} = p, carriage = t.stage === 'uat'
    const cabX=p.cabX??x
    group(`train:${partId(t.id)}`,'train',state,title,() => {
      if (!carriage && !isCheckout(t)) path(`M${p.end-m.train.noseRun} ${r+m.train.noseY}l${m.train.noseRun} ${m.train.noseDrop}v${m.train.noseVertical}h${-m.train.noseRun}z`,{x:p.end-m.train.noseRun,y:r+m.train.noseY,w:m.train.noseRun,h:m.train.noseDrop+m.train.noseVertical},'train-nose',{state,uncommitted:p.detached})
      let xx = x
      widths.forEach((width,i) => {
        const plate=rect(xx,r+m.train.plateY,width,m.train.plateHeight,m.train.plateRadius,'train-plate',{state,uncommitted:p.detached})
        plate.id=`nameplate:${partId(t.id)}:${i}`; plate.kind='nameplate'; plate.state=state
        xx += width+m.train.stackGap
      })
      xx=x
      widths.slice(0,-1).forEach(width => { line(xx+width,r+m.train.couplingY,xx+width+m.train.stackGap,r+m.train.couplingY,'coupling'); xx+=width+m.train.stackGap })
      xx=x
      for (const width of widths) {
        const xs = carriage ? t.branches.length ? m.detail.mergedWheelInsets.map(v => x+v) : [...m.train.carriageWheels] : width===m.train.blankWidth ? m.train.blankWheelXs.map(v=>xx+v) : [xx+m.train.wheelInset,xx+width-m.train.wheelInset]
        xs.forEach(wx => circle(wx,r+m.train.wheelY,m.train.wheelRadius,'wheel',{state,yours:Boolean(t.isYours)})); xx+=width+m.train.stackGap
      }
      xx=x
      labels.forEach((label,i) => {
        if (label && widths[i]===m.train.blankWidth) text(label,xx+widths[i]/2,r+m.train.titleY,'carriage-count',m.train.countSize,m.detail.normalWeight,false,'middle')
        else if (label) text(label,carriage ? m.train.versionX : xx+(widths.length>1 ? m.train.gitTitleX : m.train.titleX),r+m.train.titleY,'primary',widths.length>1 ? m.train.gitTitleSize : m.train.titleSize,carriage || widths.length>1 ? m.detail.normalWeight : m.train.titleWeight,carriage || widths.length>1,carriage ? 'middle' : 'start')
        xx+=widths[i]+m.train.stackGap
      })
      // The empty outline in the cab is for a chat that failed. A train nobody drives has no cab drawn:
      // on a real repository that is most trains, and its grey outline already says so.
      if (actors.get(t.driver ?? '')?.status === 'failed' && !carriage) {
        const cab=use('cl-none',0,0,undefined,undefined,'cast',{transform:`translate(${cabX+m.critter.riderX} ${r+m.critter.riderY}) scale(${m.critter.chatScale})`})
        cab.box={x:cabX+m.critter.riderX,y:r+m.critter.riderY,w:m.critter.gridWidth*m.critter.chatScale,h:m.critter.gridHeight*m.critter.chatScale}
      }
      if (t.isYours) {
        const px=cabX+m.ownTrain.poleX,py=r+m.ownTrain.poleY-m.ownTrain.poleHeight
        line(px,r+m.ownTrain.poleY,px,py,'flag-pole')
        path(`M${px} ${py}h${m.ownTrain.flagWidth}l${-m.detail.flagNotch} ${m.ownTrain.flagHeight/2} ${m.detail.flagNotch} ${m.ownTrain.flagHeight/2}h${-m.ownTrain.flagWidth}z`,{x:px,y:py,w:m.ownTrain.flagWidth,h:m.ownTrain.flagHeight},'flag')
        text(w.words.thisChat,cabX+m.ownTrain.wordsX,r+m.ownTrain.wordsY,'yours')
        if (own?.doing) tool(`tool:${partId(t.id)}`,cabX+m.ownTrain.toolX,r+m.ownTrain.toolY,own.doing.tool,Boolean(own.touches?.includes(t.id)))
      }
    })
  }
  for (const l of lanes) {
    if (l.lane.uat) group(`station:${partId(l.lane.id)}:uat`,'station','uat',l.lane.uat.holds === l.lane.live?.version ? w.emptyUatTitle(l.lane.name) : w.stationTitle(l.lane.name,'uat'),() => {
      const held = [...placements.values()].find(p => p.work.lane === l.lane.id && p.work.stage === 'uat')
      if (held && !held.work.branches.length) plate(held)
      else if (!held) circle(m.station.uatX,l.r,m.station.uatRadius,'uat-ring')
    })
    if (l.lane.live) {
      const live=l.lane.live
      const title=!l.lane.uat && live.checks && live.checks !== 'unknown' && live.since !== undefined ? w.actionsTitle(l.lane.name,w.age(now-live.since,'long'),live.checks)
        : live.isObserved && live.version && live.since !== undefined && (l.lane.uat || !live.checks) ? w.deployedTitle(l.lane.name,live.version,w.age(now-live.since,'long')) : w.stationTitle(l.lane.name,'live')
      group(`station:${partId(l.lane.id)}:live`,'station','live',title,() => {
        circle(m.station.liveX,l.r,m.station.liveRadius,'live-ring')
        if (live.isObserved) circle(m.station.liveX,l.r,m.station.liveDotRadius,'live-dot')
        if (live.version) text(live.version,m.station.liveX,l.r+m.station.versionY,'primary',m.station.versionSize,m.detail.normalWeight,true,'middle')
      })
    }
  }

  function tool(id:string,x:number,y:number,family?:string,running=true,large=false) {
      // The board retains the blue roof tile during a release, with no icon.
      const size=large?m.panel.toolSize:m.critter.toolSize
      const tile=rect(x,y,size,size,large?m.panel.toolRadius:m.critter.toolRadius,'roof-tool',{large,state:running?'running':'used'})
      tile.id=id; tile.kind='tool'; tile.state=running?'running':'used'
      if (family && running) use(`i-${family}`,large?m.panel.iconX:x+m.critter.iconInset,large?m.panel.iconY:y+m.critter.iconInset,large?m.panel.iconSize:m.critter.iconSize,large?m.panel.iconSize:m.critter.iconSize,'tool-icon',{state:'running'})
  }
  for (const l of lanes) for (const k of l.parked) group(`train:${partId(k.work.id)}`,'train',k.state,w.parkedTitle(w.trainTitle(k.work,actors.get(k.work.driver ?? ''),now)),() => {
    rect(k.x,l.r+m.train.plateY+m.train.plateHeight-m.wagon.height,m.wagon.width,m.wagon.height,m.wagon.radius,'wagon',{state:k.state})
    for (const wx of m.wagon.wheelXs) circle(k.x+wx,l.r+m.wagon.wheelY,m.wagon.wheelRadius,'wagon-wheel',{state:k.state})
  })
  // One cross where the clashes meet: in front of a train at 960, at the lane's one post
  // when stacked. More than one conflict there is counted, and listed on hover.
  // On the siding, the file's name goes above the cross, clear of the main rail's captions.
  function cross(list: Yard['clashes'], cx: number, r: number, above = false) {
    const clash=list[0], cy=r+m.clash.crossY, s=m.clash.crossHalfSize
    const title=list.map(c=>w.conflictTitle(works.get(c.a)!.title,works.get(c.b)!.title,c.files[0])).join(' ')
    group(`clash:${partId(clash.a)}:${partId(clash.b)}`,'clash',clash.level,w.press.clash(title),() => { // a press copies it (backlog 13)
      line(cx,r+m.clash.postYs[0],cx,r+m.clash.postYs[1],'clash-post')
      line(cx-s,cy-s,cx+s,cy+s,'clash-cross'); line(cx+s,cy-s,cx-s,cy+s,'clash-cross')
      text(w.clashWords(clash.files[0],list.length-1),cx,r+(above?m.clash.wordsAboveY:m.clash.wordsY),'stopped',m.detail.defaultSize,m.detail.normalWeight,true,'middle')
    })
  }
  // At 960 the cross stands in front of the first train of the pair that has room, preferring one
  // with no caption over it (the cross would cut the caption short); when both are small
  // wagons, in front of the train they wait behind.
  const captioned = (id: string) => {
    const d=actors.get(works.get(id)?.driver ?? '')
    return Boolean(d && d.kind!=='this-chat' && (d.status==='working' || d.status==='waiting-on-you'))
  }
  const anchor = (c: Yard['clashes'][number]) => {
    const placed=[c.a,c.b].filter(id=>placements.has(id))
    if (placed.length) return placed.find(id=>!captioned(id)) ?? placed[0]
    const lane=lanes.find(l=>l.parked.some(k=>k.work.id===c.a||k.work.id===c.b))
    const k=lane?.parked.find(k=>k.work.id===c.a||k.work.id===c.b)
    const ahead=[...placements.values()].filter(p=>lane&&k&&p.work.lane===lane.lane.id&&p.work.stage===k.work.stage&&!p.upper).sort((a,b)=>a.x-b.x)
    return ahead[0]?.work.id
  }
  for (const l of lanes) {
  const laneConflicts=stacked?conflicts.filter(c=>clashLane(c)===l.lane.id):[]
  for (const t of l.work) {
    const p=placements.get(t.id)
    if (!p || (t.stage === 'uat' && !t.branches.length)) continue
    const a=actors.get(t.driver ?? ''), branch=t.branches[0]
    if (t.stage === 'idea') {
      group(`idea:${partId(t.id)}`,'station',a?'working':'waiting',w.ideaTitle(t.title),() => {
        circle(p.x,p.r,m.station.ideaRadius,'idea-ring',{state:a?'working':'waiting'})
        // An idea's name comes from a branch now and can be long: it ends before Ready starts.
        text(fitText(t.title,m.frame.stageStarts[2]-m.train.stageClearance-(m.frame.stageStarts[0]+m.station.ideaNameX),m.station.ideaNameSize),m.frame.stageStarts[0]+m.station.ideaNameX,p.r+m.station.ideaNameY,'primary',m.station.ideaNameSize)
      })
      continue
    }
    for (const h of yard.actors.filter(h => h.beside === t.id && h.status !== 'failed')) {
      const hx=p.x+m.handcar.x,r=p.r
      group(`handcar:${partId(h.id)}`,'train',actorState(h),h.doing?w.helperTitle(h.name,t.title,h.doing.tool,h.doing.label):w.agentTitle(h.name),() => {
        rect(hx,r+m.handcar.deckY,m.handcar.width,m.handcar.height,m.handcar.radius,'handcar')
        m.handcar.wheelXs.forEach(v=>circle(hx+v,r+m.handcar.wheelY,m.handcar.wheelRadius,'handcar-wheel'))
        line(hx+m.handcar.postX,r+m.handcar.postYs[0],hx+m.handcar.postX,r+m.handcar.postYs[1],'handcar-rod')
        line(hx+m.handcar.leverXs[0],r+m.handcar.leverY,hx+m.handcar.leverXs[1],r+m.handcar.leverY,'handcar-lever')
        line(hx+m.handcar.width,r+m.handcar.tetherY,p.x,r+m.handcar.tetherY,'handcar-rod')
        // LAYOUT.md section 15: at 960 the handcar names its agent instead of the panel.
        if(!stacked) {
          text(h.name,hx+m.handcar.wordsX,r+m.handcar.wordsYs[0],'primary',m.detail.defaultSize,m.detail.normalWeight,false,'end')
          if(h.doing) text(h.doing.label,hx+m.handcar.wordsX,r+m.handcar.wordsYs[1],'working',m.detail.defaultSize,m.detail.normalWeight,true,'end')
        }
      })
    }
    const title=w.trainTitle(isCheckout(t)?{...t,title:w.checkoutOpener(yard.repo.trunk)}:t,a,now)
    plate(p,title)
    if (stacked) { if (laneConflicts[0]?.a===t.id) cross(laneConflicts,sm.clashX,l.r) }
    else {
      const here=conflicts.filter(c=>anchor(c)===t.id)
      if (here.length) cross(here,p.end+m.clash.frontGap,p.r,p.upper)
    }
  }
  // Stacked: the lane's post stands even when the first clash's train found no room.
  if (laneConflicts.length && !placements.has(laneConflicts[0].a)) cross(laneConflicts,sm.clashX,l.r)
  }

  function signal(id:string,x:number,r:number,state:'stopped'|'waiting'|'answered',label?:string,beside=false,headOnly=false,title?:string,left=false) {
    // Keep the primary signal identity; a second view is qualified by surface.
    const signalId = headOnly && b.scene.parts.some(p=>p.id===`signal:${partId(id)}`) ? `signal:panel:${partId(id)}` : `signal:${partId(id)}`
    // DESIGN §6 rule 7: an open signal's hover says what a press does.
    group(signalId,'signal',state,title&&state!=='answered'?w.press.signal(title):title,() => {
      if (!headOnly) line(x,r+m.signal.postYs[1],x,r+m.signal.postYs[0],'signal-post')
      use('sig-head',x,r+m.signal.postYs[0])
      circle(x,r+m.signal.lampYs[0],m.signal.lampRadius,'signal-upper',{state}); circle(x,r+m.signal.lampYs[1],m.signal.lampRadius,'signal-lower',{state})
      if(label) text(label,x+(beside?(left?-1:1)*m.signal.besideX:0),r+(beside?m.signal.besideY:m.signal.aboveY),`signal-${state}`,m.signal.questionSize,m.signal.questionWeight,false,beside?(left?'end':'start'):'middle')
    })
  }
  // Source order is lane then stage, independent of the decision array order.
  for (const l of lanes) for (const stage of STAGES) for (const d of yard.decisions.filter(d=>decisionOn(d).lane===l.lane.id && decisionOn(d).stage===stage && !d.settledAt)) {
    const p=d.on.work ? placements.get(d.on.work) : [...placements.values()].find(p=>p.work.lane===l.lane.id && p.work.stage===stage)
    const held=p?holding(p.work):[d]
    if (p && signalDecision(held)!==d) continue
    const stationRelease=!d.on.work && stage==='uat' && d.asks==='release'
    if (!p && !stationRelease) continue
    const x=stage==='uat'?m.frame.stageStarts[4]+m.signal.nextStageOffset:stage==='idea'?p!.x+m.station.ideaRadius+m.signal.frontGap:p!.end+m.signal.frontGap
    signal(d.id,x,p?.r??l.r,d.answer?'answered':d.isBlocking?'stopped':'waiting',w.heldSignalWords(d,held.length),!l.two,false,held.map(d=>d.title).join(w.words.separator),stage==='uat') // a release's words stand left of the post, clear of Live's version
  }

  function critter(a:Actor,x:number,y:number,scale:number,title?:string,withTool=false,panel=false,toolOnRight=false,roof=false) {
    const state=actorState(a)
    if (state==='none'||state==='waiting') return
    const age=(now-(a.statusSince??now))/w.thresholds.minuteMs
    const shared = a.moveSince !== undefined && (a.kind === 'agent' || a.kind === 'chat' && state === 'working')
    const role = a.look === 'plain' ? undefined : a.look ?? (a.kind === 'agent' ? undefined : heldOf(a))
    const director = isOrchestrator(yard,a)
    const askSince = !shared && state === 'stopped' && role !== undefined ? oldestAskSince(yard.decisions,a) : undefined
    const look=critterArt(state,age,director || (a.kind==='this-chat' && 'legacy'),shared || askSince !== undefined ? role : undefined,role)
    const action=shared ? a.move : a.kind === 'agent' ? undefined : critterAction(state,age,a.doing,a.activity)
    const id=panel && b.scene.parts.some(p=>p.id===`critter:${partId(a.id)}`) ? `critter:panel:${partId(a.id)}` : `critter:${partId(a.id)}`
    const g=group(id,'critter',state,title,() => {
      castParts(b,look,state,x,y,scale)
      if(withTool&&a.doing) tool(`tool:${partId(a.id)}`,x+m.critter.toolX,y+m.critter.toolY,a.doing.tool)
      if(a.kind==='this-chat'&&a.doing) { // no tool in hand, no tile
        rect(m.panel.handX,m.panel.handY,m.panel.handWidth,m.panel.handHeight,0,'hand')
        tool(`tool:${partId(a.id)}`,m.panel.toolX,m.panel.toolY,a.doing?.tool,Boolean(a.doing),true)
      }
    })
    // The drawn-pose action motion plays in place of the still; arriving plays once, from when it arrived.
    // The main chat's critter has no room on its left in the panel, so it turns to the tool tile on its right.
    if (shared) Object.assign(g.data!, { action:action ?? undefined, moveSince:a.moveSince, roof })
    else if(action&&!(action==='arriving'&&a.statusSince===undefined)) Object.assign(g.data!,{action,...(action==='arriving'?{actionStart:a.statusSince}:{}),...(toolOnRight?{faces:'right'}:{})})
    if (askSince !== undefined) Object.assign(g.data!,{askSince,askHeld:role})
  }
  for(const a of yard.actors.filter(a=>a.kind!=='this-chat')) {
    const p=a.beside?helperPlacement(a):[...placements.values()].find(p=>p.work.driver===a.id)
    if(!p) continue
    const idea=p.work.stage==='idea', h=Boolean(a.beside)
    const x=idea?m.frame.stageStarts[0]+m.detail.ideaRiderX:h?p.x+m.handcar.x+m.handcar.critterX:(p.cabX??p.x)+m.critter.riderX
    const y=p.r+(idea?m.detail.ideaRiderY:h?m.handcar.critterY:m.critter.riderY)
    const title=h?undefined:w.chatTitle(a,now)
    critter(a,x,y,h?m.critter.agentScale:m.critter.chatScale,title,!h,false,false,true)
    if(!h && (a.status==='working'||a.status==='waiting-on-you')) group(`caption:${partId(a.id)}`,'label',actorState(a),undefined,() => {
      const tx=idea?m.frame.stageStarts[0]+m.detail.ideaWordsX:x+(a.doing?m.critter.wordsWithToolX:m.critter.wordsX)
      // A caption ends before the next rider on its rail or the end of the rails; its second line, level
      // with a clash's cross, also ends before the cross. The whole of both is in the hover.
      const ahead=[...placements.values()].filter(q=>q!==p&&q.work.lane===p.work.lane&&q.r===p.r&&q.x>p.x).map(q=>(q.cabX??q.x)+m.critter.riderX)
      const crossX=stacked?(p.upper||!conflicts.some(c=>clashLane(c)===p.work.lane)?Infinity:sm.clashX):conflicts.some(c=>anchor(c)===p.work.id)?p.end+m.clash.frontGap:Infinity
      const room=Math.min(m.frame.railEnds[1],...ahead)-m.train.stageClearance-tx
      const lower=Math.min(room,crossX-m.clash.crossHalfSize-m.train.stageClearance-tx)
      // The short name before the colon, as the ticket names the asker; the whole sidebar title is the critter's hover.
      text(fitText(shortName(a.name),room,m.detail.defaultSize),tx,idea?p.r+m.detail.ideaWordsYs[0]:y+m.critter.wordsY[0])
      // A working chat between tools has no tool in hand: it is not stopped (F2), so it says nothing more.
      if(a.doing||a.status==='waiting-on-you') text(fitText(a.doing?.label ?? w.stopped(w.ageSince(a.statusSince,now,'short')),lower,m.detail.defaultSize,m.detail.normalWeight,Boolean(a.doing)&&!idea),tx,idea?p.r+m.detail.ideaWordsYs[1]:y+m.critter.wordsY[1],a.doing?'working':'stopped',m.detail.defaultSize,m.detail.normalWeight,Boolean(a.doing)&&!idea)
    })
  }

  const leverPanel=rect(m.panel.x,m.panel.y,m.panel.width,m.panel.height-lift,m.panel.radius,'panel')
  leverPanel.id=stacked?'panel:box':'panel:levers'; leverPanel.kind='panel'
  // LAYOUT.md section 8: one lever per decision, stopped (answer.wasBlocking
  // after answering) first, then oldest. An answer changes its look, never its slot.
  decisions.forEach((d,i)=>group(`lever:${partId(d.id)}`,'lever',d.answer?'answered':d.isBlocking?'stopped':'waiting',d.answer?undefined:w.press.lever(d.title),()=>{
    const x=m.panel.leverX+i*m.panel.leverStep,y=m.panel.leverY
    const look=leverGeometry(d.answer?.wasBlocking??d.isBlocking,d.answer?['deny','no','drop'].includes(d.answer.is)?'no':'yes':undefined)
    rect(x+m.panel.leverBaseX,y,m.panel.leverBaseWidth,m.panel.leverBaseHeight,m.panel.leverBaseRadius,'lever-base')
    const transform=`rotate(${look.angle} ${x} ${y})`
    group(`lever:${partId(d.id)}:arm`,'panel','',undefined,()=>{
      line(x,y,x,y-look.length,'lever-arm',{transform})
      circle(x,y-look.length-m.detail.knobBeyondArm,look.radius,'lever-knob',{transform,state:look.state})
    })
  }))
  if(!stacked) {
    const boxPanel=rect(m.panel.boxX,m.panel.boxY,m.panel.boxWidth,boxBottom-m.panel.boxY,m.panel.radius,'panel')
    boxPanel.id='panel:box'; boxPanel.kind='panel'
  }
  if(own) {
    richText(fitRuns([{text:own.name+' ',role:'primary',size:m.panel.nameSize,weight:m.panel.nameWeight},{text:w.words.thisChat}],0,m.panel.textEnd-m.panel.nameX,true,' '),m.panel.nameX,m.panel.nameY)
    line(stacked?sm.floorXs[0]:m.panel.ruleXs[0],m.panel.floorY,stacked?sm.floorXs[1]:m.panel.ruleXs[1],m.panel.floorY,'floor')
    critter(own,m.panel.critterX,m.panel.critterY,m.panel.critterScale,w.yardmasterTitle(own.name,own.model,own.contextPercent),false,false,true)
    // NorthStar: one group, each tile followed by its icon and optional use bar.
    group('panel:lamps','panel','',undefined,()=>TOOL_FAMILIES.forEach((family,i)=>{
      const used=own.uses?.[family]??0, running=own.doing?.tool===family || family==='agents'&&Boolean(helper?.doing)
      const state=running?'running':used?'used':'unused',x=m.panel.lampX+i*m.panel.lampStep
      const tile=rect(x,m.panel.lampY,m.panel.lampSize,m.panel.lampSize,m.panel.lampRadius,'lamp-tile',{state})
      tile.id=`lamp:${family}`; tile.kind='lamp'; tile.state=running?'running':used?'used':'unused'
      use(`i-${family}`,x+m.panel.lampIconInset,m.panel.lampY+m.panel.lampIconInset,m.panel.lampIconSize,m.panel.lampIconSize,'tool-icon',{state})
      if(used&&state!=='unused')rect(x,m.panel.barY,Math.min(m.panel.barMax,used*m.panel.barPerUse),m.panel.barHeight,0,'lamp-bar',{state})
    }))
  }
  const agentsRuleY=m.panel.ruleYs[0]+(stacked?needDrop:0)
  if(!(quietAgents&&quietLog))line(m.panel.ruleXs[0],agentsRuleY,m.panel.ruleXs[1],agentsRuleY,'panel-rule')
  const recentAgents=new Set([...panelAgents].sort((a,b)=>b.seenAt-a.seenAt).slice(0,stacked?sm.columns.length:m.panel.agentRows))
  panelAgents.filter(a=>recentAgents.has(a)).forEach((a,i)=>{
    const decisions=yard.decisions.filter(d=>d.askedBy===a.id).sort((a,b)=>b.since-a.since)
    const y=m.panel.agentY+(stacked?0:i*m.panel.agentStep),d=decisions.find(d=>!d.answer&&d.settledAt===undefined)??decisions[0]
    const ax=stacked?sm.columns[i]:m.panel.agentX
    const withTool=!stacked&&a.status==='working'&&Boolean(a.doing)
    const wordsX=stacked?ax+sm.agentWordsOffset:withTool?ax+m.critter.wordsWithToolX:m.panel.agentWordsX
    const working=a.status==='working',denied=working&&!a.doing&&d?.answer?.is==='deny'
    const hasSignal=!stacked&&d&&!d.answer&&d.settledAt===undefined&&(!d.on.work||placements.has(d.on.work))
    const end=stacked?ax+sm.agentColumnWidth:hasSignal?m.panel.agentSignalTextEnd:m.panel.agentTextEnd
    critter(a,ax,y,m.panel.agentScale,a.status==='done'&&a.filesChanged!==undefined?w.doneAgentTitle(a.name,a.filesChanged):w.agentTitle(a.name),withTool,stacked)
    if(working&&!denied) {
      text(fitText(a.name,end-wordsX,m.panel.agentWordsSize),wordsX,y+m.panel.agentWordsYs[0],'primary',m.panel.agentWordsSize)
      text(fitText(a.doing?.label??w.words.thinking,end-wordsX,m.detail.defaultSize,m.detail.normalWeight,Boolean(a.doing)),wordsX,y+m.panel.agentWordsYs[1],'working',m.detail.defaultSize,m.detail.normalWeight,Boolean(a.doing))
    } else {
      const stopped=a.status==='waiting-on-you'
      const label=a.status==='done'?w.words.done:denied?w.words.denied:stopped?w.stopped(w.ageSince(a.statusSince,now,'short')):a.status==='idle'?[w.words.idle,w.ageSince(a.statusSince,now,'short')].filter(Boolean).join(' '):w.words.failed
      richText(fitRuns([{text:a.name+' ',role:'primary',size:m.panel.agentWordsSize},{text:label,role:a.status==='done'?'done':stopped?'stopped':'detail'}],0,end-wordsX,true,' '),wordsX,y+m.panel.agentWordsYs[0])
      const second=a.status==='done'?(a.filesChanged===undefined?'':w.filesChanged(a.filesChanged)):denied?w.words.carriesOn:stopped&&d?w.panelQuestion(d):''
      if(second)text(fitText(second,end-wordsX,stopped?m.panel.agentWordsSize:m.detail.defaultSize,stopped?m.signal.questionWeight:m.detail.normalWeight),wordsX,y+m.panel.agentWordsYs[1],stopped?'stopped':'detail',stopped?m.panel.agentWordsSize:m.detail.defaultSize,stopped?m.signal.questionWeight:m.detail.normalWeight)
    }
    if(hasSignal)signal(d!.id,m.panel.agentSignalX,y-m.signal.headY,'stopped',undefined,false,true,d!.title)
  })
  if(!quietAgents&&!quietLog)line(m.panel.ruleXs[0],m.panel.ruleYs[1],m.panel.ruleXs[1],m.panel.ruleYs[1],'panel-rule')
  if(!yard.answers.length&&!quietLog)text(w.words.emptyLog,m.panel.logMarkX,stacked?m.panel.logY:m.detail.emptyLogY)
  yard.answers.slice(0,w.thresholds.logRows).forEach((answer,i)=>group(`log:${i}`,'log-row',answer.is,undefined,()=>{
    const y=m.panel.logY-logLift+(stacked?0:i*m.panel.logStep),yes=!['deny','no','drop'].includes(answer.is)
    // One readable answer (15 November): fewer than three answers share the row between them.
    const share=(m.panel.ruleXs[1]-sm.columns[0])/logRows
    const markX=!stacked?m.panel.logMarkX:logRows<sm.columns.length?Math.round(sm.columns[0]+i*share):sm.columns[i]
    const wordsX=stacked?markX+sm.logWordsOffset:m.panel.logWordsX
    const timeX=!stacked?m.panel.logTimeX:logRows<sm.columns.length?Math.round(sm.columns[0]+(i+1)*share)-(i+1<logRows?sm.columns[1]-sm.columns[0]-sm.logColumnWidth:m.panel.ruleXs[1]-sm.columns[2]-sm.logColumnWidth):markX+sm.logColumnWidth
    path(yes?m.detail.logYes:m.detail.logNo,{x:markX,y,w:0,h:0},'log-mark',{transform:`translate(${markX} ${y})`,state:yes?'answered-yes':'answered-no'})
    const age=w.age(now-answer.at,'short'), answerWord=w.logAnswer(answer.is)
    const width=(value:string)=>Math.max(textAdvance(value,'words',m.detail.normalWeight,m.detail.defaultSize),textWidth(value,'words',m.detail.normalWeight,m.detail.defaultSize))
    const available=timeX-width(age)-m.panel.logGap-wordsX-width(answerWord)-textAdvance(' ','words',m.detail.normalWeight,m.detail.defaultSize)
    let subject=w.logSubject(answer)
    if (width(subject)>available) {
      const chars=[...subject]
      while(chars.length && width(chars.join('')+w.ellipsis)>available) chars.pop()
      subject=chars.join('')+w.ellipsis
    }
    runs([{text:subject,role:'primary'},{text:' ',spacing:true},{text:answerWord,role:yes?'done':'detail'}],wordsX,y)
    text(age,timeX,y,'detail',m.detail.defaultSize,m.detail.normalWeight,false,'end')
  }))
  const count=w.countWords(yard), clear=count.count===w.words.allClear
  const stoppedWords=count.stopped, waitWords=count.wait
  text(count.count,m.panel.countX,m.panel.countY,'primary',m.panel.countSize,m.panel.countWeight)
  const panelText=stacked?richText:runs
  panelText([{text:stoppedWords,role:'stopped'},{text:stoppedWords&&waitWords?w.words.separator:'',plain:true},{text:waitWords,role:'waiting'},{text:clear?count.line:'',role:'done'}],m.panel.countsX,m.panel.countsY,{role:'detail'})
  if(needRows) {
    // Stacked, the row has its own rule above it, as the sub-agents' row does.
    const firstY=stacked?m.need.stackedFirstY:m.need.broadFirstY, x=stacked?m.panel.ruleXs[0]:m.panel.countsX, end=m.panel.ruleXs[1]
    if(stacked)line(m.panel.ruleXs[0],m.panel.ruleYs[0],m.panel.ruleXs[1],m.panel.ruleYs[0],'panel-rule')
    needShown.forEach((n,i)=>group(`need:${partId(n.decision)}`,'label',n.isBlocking?'stopped':'waiting',w.needTitle(n),()=>{
      richText(fitRuns([{text:n.who,role:'primary',size:m.need.size,weight:m.panel.countWeight},{text:n.what,role:n.isBlocking?'stopped':'waiting',size:m.need.size}],1,end-x),x,firstY+i*m.need.step,{role:'detail',size:m.need.size})
    }))
    if(needs.length>needShown.length)text(w.needMore(needs.length-needShown.length),x,firstY+needShown.length*m.need.step,'detail',m.need.size)
  }
  if(own?.doing) {
    panelText(fitRuns([{text:w.toolWords[own.doing.tool],role:'working',size:m.panel.doingSize},{text:w.words.separator,size:m.panel.doingSize,plain:true},{text:own.doing.label,role:'primary',size:m.panel.doingSize,mono:true}],2,m.panel.textEnd-m.panel.doingX,stacked),m.panel.doingX,m.panel.doingY,{role:'detail',size:m.panel.doingSize})
    const active=works.get(own.touches?.[0]??'')
    if(active && placements.has(active.id))text(fitText(active.stage==='uat'?w.onRelease(active.title,lanes.find(l=>l.lane.id===active.lane)!.lane.name,helper?.name??''):w.onWork(active.title,helper?.name??''),m.panel.textEnd-m.panel.onX,m.panel.onSize),m.panel.onX,m.panel.onY,'yours',m.panel.onSize)
  }
  if(stacked) {
    // The band must be behind the lines, which remain behind the trains.
    const firstLine=b.scene.parts.findIndex(p=>p.kind==='line')
    if(firstLine>=0) {
      b.scene.parts.splice(b.scene.parts.indexOf(leverPanel),1)
      b.scene.parts.splice(firstLine,0,leverPanel)
    }
  }
  return b.scene
}
