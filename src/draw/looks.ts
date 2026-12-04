import { metrics } from '../layout/metrics.ts'

/** LAYOUT.md §§1–9, DESIGN.md §3. Identity colours are separate from states. */
export const colors = {
  sky: '#7DD3FC', amber: '#E9B44C', red: '#F87171', green: '#6EE7A0',
  copper: '#D4976A', body: '#D97757', hand: '#B9623D', bodyShade: '#C4683F', bodyLight: '#E8906E',
  canvas: '#081013', band: '#0B161A', bandStroke: '#16242A', panel: '#0F191D',
  line: '#22323A', text: '#EAF0EE', muted: '#93A3A0', faint: '#71817F',
  sleepers: '#14222A', bed: '#1D2E36', rail: '#4E646E', siding: '#4A5C63',
  absent: '#5B6C70', handcar: '#3A4E57', wireUnder: '#1B4A5E', rule: '#1A272D',
  toolRunning: '#0C2A36', toolRest: '#0B151A', usedIcon: '#B4C1BE',
  bandMid: '#8A9096', // Band D: a mid tone that reads on both of the band's grounds (#252525 and #F3F3F3).
} as const

// LAYOUT.md §11: position in the track file, never lane identity.
export const laneColors = ['#A5B4FC', '#F0ABFC', '#5EEAD4', '#FCD34D', '#C4B5FD', '#94A3B8'] as const

// DESIGN.md §3; NorthStar.dc.html .ns svg text and .ns .m.
export const fonts = {
  words: "'Segoe UI', system-ui, sans-serif",
  git: "Consolas, 'Cascadia Mono', monospace",
} as const

// LAYOUT.md §9: no opacity is used to communicate state.
export const trainStrokes = {
  working: colors.sky, stopped: colors.red, waiting: colors.amber,
  idle: colors.muted, none: colors.absent, done: colors.green,
} as const
export type TrainState = keyof typeof trainStrokes

export function trainLook(state: TrainState, uncommitted = false) {
  return {
    fill: colors.panel, stroke: trainStrokes[state], 'stroke-width': metrics.state.trainStroke,
    ...(uncommitted ? { 'stroke-dasharray': metrics.state.trainDash.join(' ') } : {}),
  }
}

export function wheelLook(state: TrainState, yours = false) {
  return { fill: colors.canvas, stroke: yours ? colors.copper : trainStrokes[state], 'stroke-width': metrics.train.wheelStroke }
}

export const signalLooks = {
  stopped: { upper: colors.red, lower: colors.line, question: colors.red },
  waiting: { upper: colors.line, lower: colors.amber, question: colors.amber },
  answered: { upper: colors.line, lower: colors.green, question: colors.green },
} as const

export const toolLooks = {
  running: { fill: colors.toolRunning, stroke: colors.sky, icon: colors.sky, bar: colors.sky },
  used: { fill: colors.toolRest, stroke: colors.line, icon: colors.usedIcon, bar: colors.siding },
  unused: { fill: colors.toolRest, stroke: colors.line, icon: colors.absent, bar: null },
} as const

/** Appearance recipes only. Geometry and semantic state arrive with the part. */
export function partLook(role: string, state: string | undefined, data: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  const m = metrics, c = colors
  const stroke = (color: string, width: number) => ({stroke:color,'stroke-width':width})
  const toolState = state as keyof typeof toolLooks
  switch (role) {
    case 'canvas': return {fill:c.canvas}
    case 'dots': return {fill:'url(#dots)'}
    case 'lane-band': return {fill:c.band,...stroke(c.bandStroke,m.detail.hairline)}
    case 'lane-tile': return {fill:data.identity ?? laneColors[Number(data.laneIndex)%laneColors.length]}
    case 'track': return {...stroke(c[state as 'sleepers'|'bed'|'rail'],state==='sleepers'?m.track.sleeperWidth:state==='bed'?m.track.bedWidth:m.track.railWidth),
      ...(state==='sleepers'?{'stroke-dasharray':m.track.sleeperDash.join(' ')}:{'stroke-linecap':'round'})}
    case 'track-node': return {fill:c.canvas,...stroke(c.rail,m.track.nodeStroke)}
    case 'buffer': return {fill:state==='stale'?c.siding:c.rail}
    case 'pending-join': return {...stroke(c.rail,m.track.railWidth),'stroke-dasharray':m.pending.dash.join(' ')}
    case 'stale-track': return {...stroke(c.siding,m.track.staleWidth),'stroke-dasharray':m.track.staleDash.join(' ')}
    case 'paused-track': return {...stroke(c.siding,m.paused.lineWidth),'stroke-dasharray':m.paused.dash.join(' ')}
    case 'wire-under': return stroke(c.wireUnder,m.line.underWidth)
    case 'wire': return {...stroke(c.sky,data.agent?m.line.agentWidth:m.line.overWidth),'stroke-dasharray':m.line.dash.join(' ')}
    case 'train-nose': return {...trainLook(state as TrainState,Boolean(data.uncommitted)),'stroke-linejoin':'round'}
    case 'train-plate': return trainLook(state as TrainState,Boolean(data.uncommitted))
    // The Tickets tab's car: today's plate with its lane's colour on the edge; dashed while it has no branch (the one meaning of a dash).
    // Pressed (0.9.4): a solid bright outline, never a thicker dash.
    case 'car-plate': return state==='selected'
      ? {fill:c.panel,stroke:c.text,'stroke-width':m.state.trainStroke*2}
      : {fill:c.panel,stroke:data.identity ?? laneColors[Number(data.laneIndex)%laneColors.length],'stroke-width':m.state.trainStroke,
        ...(data.uncommitted ? {'stroke-dasharray':m.state.trainDash.join(' ')} : {})}
    case 'wheel': return wheelLook(state as TrainState,Boolean(data.yours))
    case 'wagon': return {...trainLook(state as TrainState),'stroke-width':m.wagon.stroke}
    case 'stuck-mark': return {fill:c.amber}
    // Band D, step 2: the dashed outline an asker leaves on its car while its question stands in the band. No fill, 1 px, the muted tone.
    case 'asker-outline': return {fill:'none',...stroke(c.muted,1),'stroke-dasharray':m.state.trainDash.join(' ')}
    case 'wagon-wheel': return {fill:c.canvas,...stroke(trainStrokes[state as TrainState],m.wagon.wheelStroke)}
    case 'coupling': return stroke(c.absent,m.train.couplingWidth)
    case 'flag-pole': return stroke(c.muted,m.ownTrain.poleWidth)
    case 'flag': return {fill:c.copper}
    case 'uat-ring': return {fill:c.canvas,...stroke(c.absent,m.station.uatStroke)}
    case 'live-ring': return {fill:c.canvas,...stroke(c.green,m.station.liveStroke)}
    case 'live-dot': return {fill:c.green}
    // Preserve the board's blue roof tile even when no call is running.
    case 'roof-tool': return {fill:toolLooks.running.fill,...stroke(toolLooks.running.stroke,data.large?m.state.ownToolStroke:m.state.toolStroke)}
    case 'tool-icon': return {stroke:toolLooks[toolState].icon}
    case 'idea-ring': return {fill:c.canvas,...stroke(state==='working'?c.sky:c.amber,m.station.ideaStroke),'stroke-dasharray':m.station.ideaDash.join(' ')}
    case 'handcar': return {fill:c.handcar}
    case 'handcar-wheel': return {fill:c.canvas,...stroke(c.faint,m.handcar.wheelStroke)}
    case 'handcar-rod': return stroke(c.faint,m.track.railWidth)
    case 'handcar-lever': return {...stroke(c.muted,m.detail.handcarLeverStroke),'stroke-linecap':'round'}
    case 'clash-post': return stroke(c.siding,m.clash.postWidth)
    case 'clash-cross': return {...stroke(c.red,m.clash.crossWidth),'stroke-linecap':'round'}
    case 'signal-post': return stroke(c.siding,m.signal.postWidth)
    case 'signal-upper': return {fill:signalLooks[state as keyof typeof signalLooks].upper}
    case 'signal-lower': return {fill:signalLooks[state as keyof typeof signalLooks].lower}
    case 'grumble': return {...stroke(c.red,m.detail.grumbleStroke),'stroke-linecap':'round'}
    case 'hand': return {fill:c.hand}
    case 'panel': return {fill:c.panel,...stroke(c.line,m.detail.hairline)}
    case 'lever-base': return {fill:c.line}
    case 'lever-arm': return stroke(c.muted,m.state.leverWidth)
    case 'lever-knob': return {fill:state==='answered-yes'?c.green:state==='answered-no'?c.faint:state==='stopped'?c.red:c.panel,
      ...(state==='waiting'?stroke(c.amber,m.state.waitingStroke):{})}
    case 'floor': return stroke(c.line,m.panel.floorWidth)
    case 'lamp-tile': return {fill:toolLooks[toolState].fill,...stroke(toolLooks[toolState].stroke,m.detail.hairline)}
    case 'lamp-bar': return {fill:toolLooks[toolState].bar!}
    case 'panel-rule': return stroke(c.rule,m.detail.hairline)
    case 'log-mark': return {...stroke(state==='answered-yes'?c.green:c.faint,m.detail.logStroke),'stroke-linecap':'round','stroke-linejoin':'round'}
    case 'cast': return {}
    default: throw new Error(`Unknown part role: ${role}`)
  }
}

export function textLook(role: string): string {
  switch (role) {
    case 'carriage-count': return colors.muted // LAYOUT.md section 15: +N, #93A3A0.
    case 'detail': return colors.muted
    case 'secondary': return colors.faint
    case 'primary': return colors.text
    case 'working': return colors.sky
    case 'stopped': return colors.red
    case 'waiting': return colors.amber
    case 'done': return colors.green
    case 'yours': return colors.copper
    case 'signal-stopped': return signalLooks.stopped.question
    case 'signal-waiting': return signalLooks.waiting.question
    case 'signal-answered': return signalLooks.answered.question
    default: throw new Error(`Unknown text role: ${role}`)
  }
}

/** The r19 Today glass. Lane identity cycles independently of signal colours. */
export const neonInk = {
  lanes: ['#8C9EFF', '#F47BFF', '#2CF0D0', '#5CC8FF', '#B58CFF', '#FF8FC7'],
  wait:'#FFB224', stop:'#FF4D5E', live:'#3DFFA2', cool:'#7FA6B5',
}

export const neonLaneColor = (lane: number) => neonInk.lanes[lane % neonInk.lanes.length]!

/** N14: the Yard branch map's own inks (rails, levers, buffer stop, legend and key). */
export const yardLooks = {
  railShadow: '#16252c', railBed: '#34464e', returnRail: '#546970', returnBed: '#243238',
  behind: '#ffbc50', behindBed: '#6e542a',
  mainShadow: '#213e40', mainBed: '#537776', mainRail: '#aae2d3', mainLabel: '#b8ebdc',
  leverBase: '#738984', leverLit: '#b9eada', leverGlow: '#3dffa2', leverKnob: '#65ffac',
  bufferFrame: '#a74d58', clash: '#ff666e',
  legend: '#cedad9', key: '#adbbbe', keyRail: '#81969e',
} as const
