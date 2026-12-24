import { allInk, castDefinitions, critterShadow, inkString, readInk, referencedDefinitions, silhouette, softPlate, stillFrames, tilePlate, type Ink } from './cast.ts'
import { colors, fonts, neonInk, neonLaneColor, toolLooks } from './looks.ts'
import { neonLimits, raceCar, ticketLane, ticketReplay, ticketSignal, ticketStage } from '../words.ts'
import type { Scene } from '../../types/scene.ts'
import type { FleetCar, TicketScene, TicketWelcomeLayout } from '../layout/tickets.ts'
import { raceSignalPose } from '../ticket-geometry.ts'

export type NeonClock = { seconds: number; animate: boolean }
export type Glow = 'full' | 'lean'
type NeonState = 'idea' | 'wait' | 'stop' | 'live' | 'work' | 'idle'
export type NeonCar = { id: string; title: string; stage: string; reserveSignal: boolean; px?: number; work?:string;
  hullWidth?:number; laneName?:string;
  titleWidth: number; titleX: number; lane: number; x: number; y: number; w: number; narrow: boolean;
  rearLight?: number; frontLight?: number; beam?: number; signalOffset?: number; signalOnNose?: boolean; color?: string;
  lettering?: { text: string; length?: number; idX: number; idY?: number; tag: string; size?: number }
  rollingTitle?: { text: string; length?: number }
  /** T105: the Tickets race car. `scale` shrinks the whole car in a shared cell; the title stands at (`titleX`, `titleY`) in board pixels from the car's rail start (no title where `titleY` is absent). */
  race?: { scale: number; titleX: number; titleY?: number; doorWord?: string; tool?: { family: string; running: boolean } }
  leadMark?: FleetCar['leadMark']; lastSeen?: string; cardLabels?: boolean }
/** Input consumed by the writer. Layout supplies measured geometry, including text advances. */
export type TicketDrawing = Scene & { native: Scene; left: number; pitch: number; at?:number; folded?:boolean; noPill?:boolean; side?:boolean; noFoot?:boolean; welcome?:TicketWelcomeLayout;
  headers: TicketScene['headers'];
  legend?: {x:number; name:string; index:number}[]; columns?: {x:number; w:number}[]; clashes?: readonly {a:string;b:string}[]; lanes: {
  id: string; index: number; top: number; height: number; railOffset?: number; name: string; counts: number[];
  chips: TicketScene['lanes'][number]['chips'];
  cars: (NeonCar & { state: NeonState; trailWorking?: boolean; partId: string; titleText: string; signalId?: string; signalTitle?: string;
    selected: boolean; answered: boolean; held: boolean; unsure: string; stopAt?: number;
    feetX: number; rider?: FleetCar['rider']; next?: FleetCar['next'] })[]
}[] }
type Level = number | number[]
type Coord = number | string
type PaintSpan = (x: Coord, level: Level) => string
type CarOptions = { state: NeonState; clock: NeonClock; room?: number; trail?: boolean; rider?: string;
  travel?: { elapsed:number; duration:number; delay?:number }
  lettering?: string; idAnimation?: string; titleSwap?: (travel: string, parked: string) => string
  titleHalo?: number; separateTitle?: boolean; versionLamp?: string
  trailFade?: { to: number; animation: string }
  feet?: boolean | { x: number; y: number; wrap?: (ink: string) => string }; framed?: boolean; signalTitle?: string; answered?: boolean; signal?: boolean;
  resize?: { hull: string; rider: string; signal: string } }

const runnerInk = neonInk
const runnerKey = new Map<string,string>([
  ...neonInk.lanes.map((col,i): [string,string] => [col,'l' + i]),
  [neonInk.wait,'am'], [neonInk.stop,'rd'], [neonInk.live,'gr'], [neonInk.cool,'co'],
])
const GIT = fonts.git
export const escapeNeon = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const esc = escapeNeon
const runnerN = (v: number) => Math.round(v * 100) / 100
const runnerMix = (hex: string, t: number) => '#' + [1,3,5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + 255 * t).toString(16).padStart(2, '0')).join('')
const runnerScale = (job: NeonCar) => (job.px ?? 2) / 2


export function neonWriter(glow: Glow, sharePosePaths = false) {
  // Each picture has its own fragment IDs. Store exact geometry or a whole
  // painted part once; <use> retains the layer order and inherited paint.
  const runnerParts = new Map<string,string>()
  const frames = new Map<string,string>(), shadows = new Map<string,string>()
  function runnerRef(markup: string): string {
    if (!runnerParts.has(markup)) runnerParts.set(markup, 'p' + runnerParts.size.toString(36))
    return runnerParts.get(markup)!
  }
  function runnerPart(markup: string, attrs = '') {
    return `<use href="#${runnerRef(markup)}"${attrs}/>`
  }
  // A viewport without a viewBox resolves 100% to the supplied width while
  // keeping every stroke, corner and coordinate in the original car pixels.
  function runnerSpan(width: number, draw: (x: Coord) => string, attrs = '', animated = false) {
    // Fractional viewport widths snap to layout units. Draw a fractional Yard
    // coordinate directly, so its antialias coverage is the original one.
    // A seek updates the actual painted element. Edge can leave a <use>
    // instance of an animated definition on its previous sample.
    return !animated && Number.isInteger(width * 64)
      ? runnerPart(`<svg overflow="visible">${draw('100%')}</svg>`, ` width="${width}"${attrs}`)
      : `<g${attrs}>${draw(width)}</g>`
  }
  // Only the selector moves. The three distinct painted brightness levels have
  // identical geometry on every amber car and can safely be cloned and shared.
  function runnerBreath(width: number, draw: PaintSpan, k: Level, clock: NeonClock, attrs = '') {
    if (!clock.animate || !Array.isArray(k)) return runnerSpan(width, x => draw(x,k), attrs)
    const useViewport = Number.isInteger(width * 64)
    const values = k.map(level => '#' + runnerRef(useViewport
      ? `<svg overflow="visible">${draw('100%',level)}</svg>` : `<g>${draw(width,level)}</g>`))
    return runnerSteps('use' + (useViewport ? ` width="${width}"` : '') + attrs, 'href', values, 3, clock)
  }
  function runnerDefinitions() {
    return [...runnerParts].map(([markup,id]) => markup.replace(/^<([a-z]+)/i, `<$1 id="${id}"`)).join('')
  }
  function tightRunnerSVG(markup: string) {
    let packed = packDefinitions(markup, runnerDefinitions() + runnerDefs(), frames, shadows, sharePosePaths)
    if (glow==='lean' && packed.includes('href="#role-')) packed=compactRoleInk(packed)
    // In a busy column equal car widths sometimes repeat an entire light stack.
    // Keep the first painted instance in place and reference it on later cars.
    const stacks = /<g fill="none" stroke="[^"]+" stroke-linecap="round" stroke-linejoin="round">(?:<use\b[^>]*\/>)+<\/g>/g
    const repeated = new Map()
    for (const [stack] of packed.matchAll(stacks)) repeated.set(stack, (repeated.get(stack) ?? 0) + 1)
    const ids = new Map()
    const shared = packed.replace(stacks, stack => {
      if (repeated.get(stack) === 1) return stack
      if (ids.has(stack)) return `<use href="#${ids.get(stack)}"/>`
      const id = 'L' + ids.size.toString(36)
      ids.set(stack,id)
      return stack.replace('<g ', `<g id="${id}" `)
    })
    // Numeric SVG attributes can omit the zero before a decimal. Space before
    // a minus sign is likewise optional in a path. Leave all titles/text alone.
    const numeric = /\b(d|opacity|fill-opacity|stroke-opacity|stroke-width|stroke-dashoffset|values|keyTimes|width|height|x|y|r|rx|ry|cx|cy|font-size)="([^"]+)"/g
    return shared.replace(/<animate(?:Transform|Motion)?\b[^>]*>/g, tag => tag.replace('begin="-0s"', () => {
      const period = /dur="([\d.]+s)"/.exec(tag)?.[1]
      return `begin="-${tag.includes('repeatCount="indefinite"') && period ? period : '0.000001s'}"`
    })).replace(/<(?:[^<>"']|"[^"]*"|'[^']*')+>/g, tag => tag.replace(numeric,
      (_match, key: string, value: string) => {
        // Yard widths in thirds can expand to 15 decimals. Keep the shortest
        // spelling that gives the SVG geometry parser the identical float.
        const rounded = /^(d|width|height|x|y|r|rx|ry|cx|cy)$/.test(key) ? value.replace(/\d+\.\d{7,}/g, number => {
          const n = Number(number), f = Math.fround(n)
          for (let places = 0; places < 15; places++) {
            const candidate = n.toFixed(places)
            if (Math.fround(Number(candidate)) === f) return candidate
          }
          return number
        }) : value
        const compact = rounded.replace(/(^|[^.\d])0\.(?=\d)/g, '$1.')
        return key + '="' + (key === 'd' ? compact.replace(/ -/g,'-') : compact) + '"'
      }))
  }

  function runnerDefs() {
    let s = '<linearGradient id="Gs" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".13"/><stop offset=".55" stop-color="#fff" stop-opacity="0"/></linearGradient>'
    for (const [col, key] of runnerKey) {
      s += `<radialGradient id="Gf${key}"><stop offset="0" stop-color="${col}" stop-opacity=".55"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient>`
        + `<linearGradient id="Gt${key}"><stop offset="0" stop-color="${col}" stop-opacity="0"/><stop offset="1" stop-color="${col}" stop-opacity=".95"/></linearGradient>`
        + `<linearGradient id="Gb${key}"><stop offset="0" stop-color="${col}" stop-opacity=".34"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient>`
    }
    return s
  }

  // Each loop samples one board clock. The still and the first SMIL frame carry
  // the same attribute. The extra whole cycle at zero keeps every begin negative.
  function runnerSteps(shape: string, attr: string, values: (string | number)[], beatsPerStep: number, clock: NeonClock, contents = '') {
    const beat = Math.floor(clock.seconds * 10 + 1e-7)
    const step = Math.floor(beat / beatsPerStep)
    const i = ((step % values.length) + values.length) % values.length
    const translate = attr === 'transform'
    const value = translate ? `translate(${values[i]})` : values[i]
    const open = `<${shape}` + (attr === 'stroke-opacity' && values.length === 1 && values[0] === 1 ? '' : ` ${attr}="${value}"`)
    if (!clock.animate || values.every(v => v === values[0])) return contents ? open + '>' + contents + '</' + shape.split(' ')[0] + '>' : open + '/>'
    const duration = runnerN(beatsPerStep * values.length / 10)
    const phase = (clock.seconds % duration) + 2 * duration
    const animation = translate ? 'animateTransform type="translate"' : 'animate'
    return open + `><${animation} attributeName="${attr}" values="${values.join(';')}" dur="${duration}s" begin="-${+phase.toFixed(6)}s" calcMode="discrete" repeatCount="indefinite"/>${contents}</${shape.split(' ')[0]}>`
  }

  // The reference changes the opacity of each individual layer as amber breathes.
  // A single opacity on the finished group would change the highlights and tint.
  function runnerLevel(shape: string, attr: string, k: Level, clock: NeonClock, opacity: (k: number) => number, contents = '') {
    const values = (Array.isArray(k) ? k : [k]).map(level => runnerN(opacity(level)))
    return runnerSteps(shape, attr, values, 3, clock, contents)
  }

  function runnerL(shape: string, col: string, w: number, k: Level = 1, clock = { seconds:0, animate:false }, contents = '', haloScale = 1) {
    // The packing budget can change from one tick to the next. It may change
    // how these layers are stored, but their painted light belongs to this car.
    const opacity = [.04, .075, .15, .28]
    const id = runnerRef(contents ? `<${shape}>${contents}</${shape}>` : `<${shape}/>`)
    const line = (ink: string, width: number, value: (g: number) => number) => runnerLevel(`use href="#${id}"${ink} stroke-width="${runnerN(width)}"`, 'stroke-opacity', k, clock, value)
    return `<g fill="none" stroke="${col}" stroke-linecap="round" stroke-linejoin="round">`
      + ticketSignal.haloStrokes.map((spread, i) => line('', w + spread * haloScale, g => Math.min(1, opacity[i] * g))).join('')
      + line('', w, g => Math.min(1, .55 + .45 * g))
      + line(' stroke="#fff"', Math.max(.5, w * .42), g => Math.min(.9, .62 * g)) + '</g>'
  }

  function runnerWheel(cx: number, cy: number, r: number, k: number, spoke: number, working: boolean, dashed: boolean, clock: NeonClock, travel?:CarOptions['travel']) {
    const circle = (x: Coord) => `circle cx="${x}" cy="${cy}"`
    const c = 2 * Math.PI * r
    const start = dashed ? 0 : runnerN(-spoke*c/8)
    const delay = travel?.delay ?? 0, end = delay+(travel?.duration ?? 0)
    const moving = clock.animate && travel && travel.elapsed < end
    const timing = moving ? `dur="${end/1000}s" begin="-${Math.max(.000001,travel.elapsed/1000)}s"` : ''
    // One revolution during the same translation as the car. Removing the
    // animation restores exactly the parked spoke, even on a late redraw.
    const turn = moving ? `<animate attributeName="stroke-dashoffset" values="${delay ? start+';' : ''}${start};${runnerN(start-(dashed ? 6 : c))}" keyTimes="${delay ? '0;'+delay/end : '0'};1" ${timing}/>` : ''
    if (dashed) return runnerSpan(cx, x => `<${circle(x)} r="${r}" fill="none" stroke="currentColor" stroke-opacity=".6" stroke-width="1.2" stroke-dasharray="3 3"` + (turn ? '>'+turn+'</circle>' : '/>'), '', clock.animate)
    const wheel: PaintSpan = (x,level) => `<${circle(x)} r="${r + 2.4}" fill="#0B161A"/>` + runnerL(`${circle(x)} r="${r}"`, 'currentColor', 2, level, clock)
      + `<${circle(x)} r="${runnerN(r - 2.4)}" fill="#04080A"/><${circle(x)} r="1" fill="currentColor" opacity=".7"/>`
    let s = runnerBreath(cx, wheel, k, clock)
    if (working || moving) {
      const light = !working ? `<animate attributeName="opacity" values="${delay ? '0;1' : '1'};0" keyTimes="${delay ? '0;'+delay/end : '0'};1" calcMode="discrete" ${timing}/>` : ''
      const spark = (x: Coord) => `<${circle(x)} r="${r}" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="${runnerN(c/7)} ${runnerN(c*6/7)}" stroke-dashoffset="${start}"${working ? '' : ' opacity="0"'}` + (turn ? '>'+turn+light+'</circle>' : '/>')
      s += runnerSpan(cx, spark, '', clock.animate)
    }
    return s
  }

  function runnerId(job: NeonCar, state: NeonState, lane: string) {
    const narrow = !!job.narrow, idea = state === 'idea'
    const idX = job.lettering?.idX ?? (narrow ? 14 : job.reserveSignal ? 12 : 10)
    const idY = job.lettering?.idY ?? (narrow ? neonLimits.roofTagBase : neonLimits.titleBase)
    const tag = job.lettering?.tag ?? job.id
    return tag ? `<text x="${runnerN(idX)}" y="${runnerN(idY)}" font-family="${GIT}"${narrow ? ` font-size="${neonLimits.roofTagSize}"` : ''} fill="${idea ? lane : runnerMix(lane, .3)}"${idea && !narrow ? ' fill-opacity=".8"' : ''}>${esc(tag)}</text>` : ''
  }
  function runnerTitle(job: NeonCar, state: NeonState, {titleSwap, titleHalo}: Pick<CarOptions, 'titleSwap' | 'titleHalo'>) {
    const idea = state === 'idea'
    const paint = (text: string, length?: number) => {
      if (!text) return ''
      const fit = length === undefined ? '' : ` textLength="${runnerN(length)}" lengthAdjust="spacingAndGlyphs"`
      const start = `<text x="${runnerN(job.titleX)}" y="${neonLimits.titleBase}" font-size="${neonLimits.titleSize}" font-weight="${neonLimits.titleWeight}"`
      const end = `>${esc(text)}</text>`
      const halo = titleHalo === undefined ? '' : `${start} fill="none" stroke="${colors.canvas}" stroke-width="${titleHalo}" stroke-linejoin="round" aria-hidden="true" pointer-events="none"${fit}${end}`
      return halo + `${start} fill="${idea ? '#93A3A0' : '#F1F6F5'}"${state === 'live' ? ' fill-opacity=".8"' : ''}${fit}${end}`
    }
    const parked = paint(job.lettering?.text ?? job.title, job.lettering?.length)
    const travelling = job.rollingTitle && paint(job.rollingTitle.text, job.rollingTitle.length)
    return titleSwap && travelling !== undefined && travelling !== parked ? titleSwap(travelling, parked) : parked
  }
  function runnerWords(job: NeonCar, state: NeonState, lane: string,
    options: Pick<CarOptions, 'idAnimation' | 'titleSwap' | 'titleHalo' | 'separateTitle'>) {
    const {idAnimation, separateTitle} = options
    const id = runnerId(job,state,lane)
    return (id && idAnimation ? `<g>${idAnimation}${id}</g>` : id) +
      (separateTitle ? '' : runnerTitle(job,state,options))
  }

  function runnerTrail(len: number, key: string) {
    if (len <= 0) return ''
    let s = `<path d="M${-len} .5L17 -6V5Z" fill="url(#Gt${key})" opacity=".22"/>`
      + `<path d="M${-len} .5L17 -1.5V2.5Z" fill="url(#Gt${key})"/>`
      + `<path d="M${runnerN(-len * .45)} .5L17 0V1Z" fill="#fff" opacity=".7"/>`
    // The trail marks a working ticket, including between moves.
    for (let i = 0; i < 4; i++) {
      const x = -(16 + i * 38)
      if (-x <= len-30) s += runnerPart(`<rect x="${x}" y="-.5" width="${8-i}" height="2" rx="1" fill="#fff" opacity="${runnerN(.9-i*.22)}"/>`)
    }
    return s
  }

  // T105: the tool tile beside the rider, on the deck, with the soft shadow plate the band gives its tiles.
  function raceTile(family: string, running: boolean) {
    const R = raceCar, x = R.riderLeft + R.riderWidth + R.tileGap, y = R.deckY - R.tileSize, size = R.tileSize, look = toolLooks[running ? 'running' : 'used']
    return tilePlate(x, y, size, 4)
      + `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="4" fill="${look.fill}" stroke="${look.stroke}" stroke-width="1.2"/>`
      + `<use href="#i-${family}" x="${x + 2}" y="${y + 2}" width="${size - 4}" height="${size - 4}" stroke="${look.icon}"/>`
  }
  // T105: the number rests on the wing, the job word on the body, the title one line above the car. Scaled with the car, they keep board text size.
  function raceWords(job: NeonCar, state: NeonState, lane: string, idAnimation?: string) {
    const R = raceCar, f = job.race?.scale ?? 1, idea = state === 'idea', letters = job.lettering
    const tag = letters?.tag ?? job.id
    // A dashed idea outline runs through the number: give it a backing in the lane's colour.
    const label = (part: 'number' | 'title' | 'lead') => job.cardLabels ? `data-card-label="${esc(job.id)}:${part}" ` : ''
    const { padX, top, extraHeight } = R.idBacking, glyphRatio = letters?.glyphRatio ?? R.idBacking.glyphRatio
    const size = letters?.size ?? R.idSize
    const backing = idea && tag ? `<rect ${label('number')}x="${runnerN(R.idRight - tag.length * size * glyphRatio - padX)}" y="${runnerN(R.idBase - size + top)}" width="${runnerN(tag.length * size * glyphRatio + 2 * padX)}" height="${runnerN(size + extraHeight)}" rx="2" fill="${colors.band}"/>` : ''
    const id = backing + (tag ? `<text ${label('number')}x="${R.idRight}" y="${R.idBase}" text-anchor="end" font-family="${GIT}" font-size="${size}" font-weight="600" fill="${lane}"${idea ? ' fill-opacity=".8"' : ''}>${esc(tag)}</text>` : '')
    const role = job.race?.doorWord ? `<text x="${runnerN(R.length / 2)}" y="${R.roleBase}" text-anchor="middle" font-size="${R.roleSize}" font-weight="${R.roleWeight}" fill="#E6F1F1">${esc(job.race.doorWord)}</text>` : ''
    const text = letters?.text ?? job.title, y = job.race?.titleY
    const title = y === undefined || !text ? '' : `<text ${label('title')}${/^\s|\s$|\s\s/.test(text) ? 'xml:space="preserve" ' : ''}x="${runnerN(job.race!.titleX / f)}" y="${runnerN(y / f)}" font-size="${runnerN(R.titleSize / f)}" font-weight="${R.titleWeight}" fill="${idea ? '#93A3A0' : '#F1F6F5'}"${state === 'live' ? ' fill-opacity=".8"' : ''}>${esc(text)}</text>`
    const mark = job.leadMark
    const dim = job.lastSeen ? ` opacity="${ticketReplay.quietMarkOpacity}"` : ''
    const flag = mark ? `<use ${label('lead')}href="#${mark.id}" transform="translate(${mark.x.toFixed(3)} ${runnerN(mark.y)}) scale(${mark.scale})"${dim}/>` : ''
    return (id && idAnimation ? `<g>${idAnimation}${id}${flag}</g>` : id + flag) + title + role
  }

  function runnerCar(job: NeonCar, options: CarOptions) {
    const { state, clock, room = 0, trail = true, rider = '', feet = false, framed = false, signalTitle = '', resize } = options
    const scale = runnerScale(job), w = (job.hullWidth ?? job.w) / scale
    const lane = job.color ?? neonLaneColor(job.lane), col = state === 'wait' || state === 'stop' ? runnerInk[state] : lane, key = runnerKey.get(col)!
    const k = state === 'wait' ? .8 : state === 'live' ? .42 : state === 'idle' ? .75 : state === 'stop' ? 1.1 : 1
    const work = state === 'work', idea = state === 'idea'
    const race = job.race, f = race?.scale ?? 1, R = raceCar
    const top = -33, bot = -5, r = race ? R.wheel : 6.5, wx1 = race ? R.wheelRear : 17, wx2 = race ? w - R.wheelFront : w - 31, wy = race ? -.5 - R.wheel : -7
    const front = `H${w - 26}C${w - 12} ${top} ${w - 4} ${bot - 12} ${w} ${bot - 3}`
    // T105: the open-wheel racer, nose to the right, drawn for a 108 px body: the side, then the trim lines (long rear wing, number plate, sidepod, front wing).
    // T119: 126 long: the roof's flat top runs 30 to 86 (raceCar.roofLeft/roofRight), one straight slope down to the wing's inner end (x 22); one small wing plate on one strut.
    const racer = 'M4 -14l18 -5 8 -14H86l14 10 18 5 7 3v3H110l-9 -5 -7 7H30l-9 -7H6Z'
    const outline = race ? racer : `M0 ${top - 4}L9 ${top}${front}V${bot}H0Z`
    const roofline = race ? racer + 'M0 -25h22v3H0ZM11 -22v6M109 -9h17v3H109Z' :`M0 ${top + 11}V${top - 4}L9 ${top}${front}`
    const hullScale = race ? (f === 1 ? '' : ` scale(${f})`) : job.hullWidth ? ` scale(${runnerN(job.w/job.hullWidth)} 1)` : scale === 1 ? '' : ` scale(${scale})`
    const transform = `transform="translate(${job.x} ${job.y})${hullScale}"`
    let s = `<g><g ${transform} color="${col}">`
    if (resize?.hull) s += '<g>'+resize.hull
    function workingTrail() {
      if (!trail || !work && !options.trailFade) return ''
      // The trail changes only when work starts or stops.
      const art = runnerTrail(Math.min(170,room/scale),runnerKey.get(lane)!)
      return art && options.trailFade ? `<g opacity="${options.trailFade.to}">${options.trailFade.animation}${art}</g>` : art
    }
    if (idea) {
      s += workingTrail() + `<path d="${race ? roofline : outline}" fill="none" stroke="${col}" stroke-opacity=".6" stroke-width="1.2" stroke-dasharray="4 4"/>`
    } else {
      // T117: a still part is one shared drawing referenced where it stands; only a breathing one stays inline.
      for (const cx of [wx1, wx2]) {
        const glow = runnerLevel(`ellipse cy="2" rx="17" ry="4.5" fill="url(#Gf${key})"`, 'opacity', k, clock, g => Math.min(1, .8 * g))
        s += glow.includes('<animate') ? glow.replace('<ellipse ', `<ellipse cx="${cx}" `) : runnerPart(glow, ` x="${cx}"`)
      }
      const rearLight = job.rearLight ?? 8, frontLight = job.frontLight ?? 8
      s += runnerBreath(w + (rearLight + frontLight), (width,level) =>
        runnerLevel(`rect x="-${rearLight}" y="-2" width="${width}" height="5"`, 'opacity', level, clock, g => .07 * g)
        + runnerLevel(`rect x="-${rearLight}" width="${width}" height="1.5"`, 'opacity', level, clock, g => Math.min(1, .6 * g)), k, clock, ` fill="${col}"`)
      s += workingTrail()
      if (work && !race) {
        s += `<path d="M${w + 1} ${bot - 12}L${w + (job.beam ?? 46)} ${bot - 21}V1L${w + 1} ${bot - 3}Z" fill="url(#Gb${key})"/>`
      }
      const hull = `use href="#${runnerRef(`<path d="${outline}"/>`)}"`
      // T105, rule D1: a race car's body is filled with the panel colour under its outline.
      const body = `<${hull} fill="${colors.panel}"/>`
        + runnerLevel(`${hull} fill="${col}"`, 'opacity', k, clock, g => .14 * Math.min(1.4, g + .4))
        + `<${hull} fill="url(#Gs)"/><${hull} fill="none" stroke="${col}" stroke-opacity=".38"/>`
      s += body.includes('<animate') ? body : runnerPart(`<g>${body}</g>`)
      s += ''
        + runnerL(`path d="${roofline}"`, 'currentColor', 1.8, k, clock)
        + runnerBreath(wx2 - r - 6, (end,level) => runnerL(`line x1="${wx1 + r + 6}" y1="${bot - 2.5}" x2="${end}" y2="${bot - 2.5}"`, 'currentColor', 1.2, level, clock), k * .8, clock)
      if (!race && (state === 'wait' || state === 'stop')) s += `<rect x="2" y="${top + 5}" width="6" height="18" rx="2" fill="${lane}" opacity=".18"/><rect x="4" y="${top + 5}" width="2.2" height="18" rx="1.1" fill="${lane}"/>`
      if (work) s += `<circle cx="${w - 3}" cy="${bot - 7}" r="4.5" fill="${col}" opacity=".25"/><circle cx="${w - 3}" cy="${bot - 7}" r="1.7" fill="#fff"/>`
      if (state === 'live') {
        const bx = race ? w - 6 : w - 42, lamp = race ? -17 : top
        s += `<path d="M${bx} ${lamp}v-5" stroke="#4A5C63" stroke-width="1.2"/><circle cx="${bx}" cy="${lamp - 6}" r="6" fill="${runnerInk.live}" opacity=".12"/><circle cx="${bx}" cy="${lamp - 6}" r="3.6" fill="${runnerInk.live}" opacity=".3"/><circle cx="${bx}" cy="${lamp - 6}" r="1.9" fill="${runnerInk.live}"/>`
      }
    }
    const label = race ? raceWords(job,state,lane,options.idAnimation) : runnerWords(job,state,lane,options)
    if (race?.tool) s += runnerPart(`<g>${raceTile(race.tool.family, race.tool.running)}</g>`)
    s += runnerWheel(wx1, wy, r, k, 0, work, idea, clock, options.travel) + runnerWheel(wx2, wy, r, k, 3, work, idea, clock, options.travel)
      + (options.versionLamp ?? '')
      + (options.lettering ? '<g>'+options.lettering+label+'</g>' : label) + '</g>'
    if (resize?.hull) s += '</g>'
    if (resize?.rider) s += '<g>'+resize.rider
    // A scaled race car carries its rider with it: the rider stands, scaled, on the scaled deck.
    const carried = race && f !== 1 && (feet || rider)
    if (carried) {
      const fx = job.x + (R.riderLeft + R.riderWidth / 2) * f, fy = job.y + R.deckY
      s += `<g transform="translate(${runnerN(fx)} ${runnerN(job.y + R.deckY * f)}) scale(${runnerN(f)}) translate(${runnerN(-fx)} ${runnerN(-fy)})">`
    }
    if (feet) {
      const stand = feet === true ? { x:job.x + job.w/2, y:job.y-33*scale } : feet
      const pool = `<ellipse cx="${stand.x}" cy="${stand.y + .5 * scale}" rx="${16 * scale}" ry="${2.8 * scale}" fill="#D97757" opacity=".22"/>`
      s += feet === true ? pool : feet.wrap?.(pool) ?? pool
    }
    s += rider
    if (carried) s += '</g>'
    if (resize?.rider) s += '</g>'
    if (options.signal !== false && (state === 'wait' || state === 'stop' || options.answered)) {
      const signalInk = options.answered ? runnerInk.live : col
      const { x:sx, foot, haloScale } = race ? raceSignalPose(!!job.signalOnNose) : { x:w+(job.signalOffset ?? 11), foot:0, haloScale:1 }
      const { headRise, lowerRise, stemRise, headRadius, headStroke, frame } = ticketSignal
      const signal: PaintSpan = (x,level) => `<line x1="${x}" x2="${x}"${foot ? ` y1="${foot}"` : ''} y2="${foot-stemRise}" stroke="#4A5C63" stroke-width="1.6"/><circle cx="${x}" cy="${foot-lowerRise}" r="2.6" fill="#0B161A" stroke="#2A3C44" stroke-width="1.2"/>`
        + runnerL(`circle cx="${x}" cy="${foot-headRise}" r="${headRadius}"`, signalInk, headStroke, level, clock, '', haloScale)
        + `<circle cx="${x}" cy="${foot-headRise}" r="2" fill="${runnerMix(signalInk, .45)}"/>`
      if (resize?.signal) s += '<g>'+resize.signal
      s += `<g ${transform}>${signalTitle}` + runnerBreath(sx, signal, state === 'wait' && !options.answered ? [.8,1.05,1.35,1.05] : k, clock)
      if (framed) {
        const left = sx - frame.width / 2
        const width = race && job.signalOnNose ? Math.min(frame.width, R.length - left - frame.stroke / 2) : frame.width
        s += `<rect x="${left}" y="${foot-frame.rise}" width="${width}" height="${frame.height}" rx="${frame.radius}" fill="none" stroke="#7DD3FC" stroke-width="${frame.stroke}"/>`
      }
      s += '</g>'
      if (resize?.signal) s += '</g>'
    }
    return s + '</g>'
  }

  const runnerIcons: Record<string,string> = {
    idea:'<circle cx="8" cy="6.3" r="4"/><path d="M6.4 12.4h3.2M7 14.6h2"/>',
    'mock-up':'<path d="M3 13l.9-3.2L11 2.7l2.3 2.3-7.1 7.1z"/>',
    approved:'<path d="M2.8 8.6l3.6 3.6L13.4 4"/>',
    building:'<path d="M9 2.6l4.4 4.4-1.7 1.7-4.4-4.4zM9.4 6.6l-6 6"/>',
    review:'<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2l3.4 3.4"/>',
    live:'<path d="M4 14.4V2.4M4 3h8.2l-2.1 2.8 2.1 2.8H4"/>'
  }
  function runnerStage({ stage, label, total, x }: TicketScene['headers'][number], y: number) {
    const live = stage === 'live', col = live ? runnerInk.live : runnerInk.cool
    const icon = runnerIcons[stage]
    const count = total ? `<tspan dx="${ticketStage.countGap}" letter-spacing="0" font-family="${GIT}" fill="#93A3A0">${total}</tspan>` : ''
    return `<g transform="translate(${x} ${y})">`
      + runnerL('g', col, ticketStage.iconStroke, live ? .9 : .5, {seconds:0, animate:false}, icon)
      + `<text x="${ticketStage.labelX}" y="12.5" letter-spacing="${ticketStage.letterSpacing}" fill="${live ? runnerMix(col, .25) : '#B4C6C8'}">${esc(label)}${count}</text></g>`
  }

  function runnerRail(x: number, right: number, y: number) {
    let s = `<path d="M${x} ${y + .75}H${right}" stroke="#2A3C44" stroke-width="1.5"/>`
    const ticks = Math.ceil((right - 4 - x - 10) / 21)
    const tie = `h2v${ticketLane.sleeperHeight}h-2z`
    const squares = 'M0 0' + tie + ('m21 0' + tie).repeat(Math.max(0, ticks - 1))
    return s + runnerPart(`<path d="${squares}" fill="${runnerInk.cool}" opacity=".22"/>`, ` x="${x + 10}" y="${y + ticketLane.sleeperY}"`)
  }

  return { car: runnerCar, id:runnerId, words:runnerWords, title:runnerTitle, rail: runnerRail, light:runnerL, stage: runnerStage, finish: tightRunnerSVG, ref:runnerRef,
    rider: (art: string, grid=2, animateHref=true) => packRider(art,frames,shadows,grid,animateHref),
    ticketRider: (art: string) => packTicketRider(art,frames,shadows) }
}

// The exported roles repeat the same pixel shapes. In lean glow the local IDs and the shared shapes are
// scoped to this copy of the SVG. A rectangle stays a rectangle: as a path it antialiases differently,
// and a move's last frame must match its still to the pixel.
function compactRoleInk(svg:string) {
  const names=new Map<string,string>()
  const compact=svg.replace(/<[^>]+>/g,tag=>{
    tag=tag.replace(/(id="|href="#|url\(#|values="#|;#)(role-[\w-]+)/g,(_,prefix,id)=>{
      if (!names.has(id)) names.set(id,'u'+names.size.toString(36))
      return prefix+names.get(id)
    })
    return tag
  })
  const path=/<path d="[^"]+"(?: fill="[^"]+")?\/>/g, counts=new Map<string,number>(), shared=new Map<string,string>()
  for (const [shape] of compact.matchAll(path)) counts.set(shape,(counts.get(shape) ?? 0)+1)
  return sameFill(compact.replace(path,shape=>{
    if ((counts.get(shape)!-1)*(shape.length-20)<=10) return shape
    const prior=shared.get(shape)
    if (prior) return `<use href="#${prior}"/>`
    const id='rp'+shared.size.toString(36)
    shared.set(shape,id)
    return shape.replace('<path ',`<path id="${id}" `)
  }).replace(/ ?rotate\(0 [-\d. ]+\)/g,'').replace(' transform=""',''))
}

/** Neighbouring rectangles of one colour take it from a group (only where that is shorter). */
function sameFill(svg:string) {
  // A rectangle with an id may be used elsewhere, so it keeps its own fill.
  const fillOf=(rect:string) => / id=/.test(rect) ? undefined : / fill="[^"]+"\/>$/.exec(rect)?.[0].slice(0,-2)
  return svg.replace(/(?:<rect [^>]*\/>)+/g,run => {
    const rects=run.match(/<rect [^>]*?\/>/g)!, out:string[]=[]
    for (let i=0;i<rects.length;) {
      const fill=fillOf(rects[i])
      let j=i+1
      while (fill && j<rects.length && fillOf(rects[j])===fill) j++
      if (fill && (j-i)*fill.length>`<g${fill}></g>`.length) out.push(`<g${fill}>${rects.slice(i,j).map(r=>r.slice(0,-fill.length-2)+'/>').join('')}</g>`)
      else out.push(...rects.slice(i,j))
      i=j
    }
    return out.join('')
  })
}

function intern(table: Map<string,string>, prefix: string, art: string): string {
  let id = table.get(art)
  if (id === undefined) { id = prefix + table.size.toString(36); table.set(art,id) }
  return id
}

const ticketShadows = new Map<string,{ shape?: string; ring: string; core: string }>()
const ticketShadowRef = '#ticket-shadow'

function ticketShadow(drawing: string, visible: Ink[], frames: Map<string,string>) {
  let shadow = ticketShadows.get(drawing)
  if (!shadow) {
    let shape: string | undefined
    const plate = softPlate(critterShadow(visible,1,ink => {
      shape = ink
      return ticketShadowRef.slice(1)
    },false))
    const layers = readInk(plate).children
    const core = layers.pop()
    shadow = { shape, ring:layers.map(inkString).join(''), core:core ? inkString(core) : '' }
    if (ticketShadows.size >= 256) ticketShadows.clear()
    ticketShadows.set(drawing,shadow)
  }
  if (shadow.shape === undefined) return shadow
  const ref = '#' + intern(frames,'nf',shadow.shape)
  return { ring:shadow.ring.replaceAll(ticketShadowRef,ref), core:shadow.core.replaceAll(ticketShadowRef,ref) }
}

/** Ticket jobs share one clock across their drawings and props. Put each
 * pose and its matching shadow behind one local opacity track. */
function packTicketRider(art: string, frames: Map<string,string>, shadows: Map<string,string>): string {
  const root = readInk(art).children[0]
  const loop = root.children[1]
  if (loop.children[0]?.attrs['data-codex-pose']) return inkString(loop)
  const nodes = loop.children
  const tracks = nodes.flatMap(allInk).filter(e => e.tag === 'animate')
  if (!tracks.length) return packRider(art,frames,shadows,1,false)
  const phases = [...new Set(tracks.flatMap(e => e.attrs.keyTimes.split(';').map(Number)))].sort((a,b) => a-b)
  const samples = phases.map(phase => stillFrames(nodes,phase))
  const drawings = samples.map(sample => sample.map(inkString))
  const count = new Map<string,number>()
  for (const frame of drawings) for (const drawing of frame) count.set(drawing,(count.get(drawing) ?? 0)+1)
  const shared = new Map<string,string>()
  for (const [drawing,uses] of count) {
    const id = frames.get(drawing) ?? 'nf' + frames.size.toString(36)
    const ref = `<use href="#${id}"/>`
    if (uses * (drawing.length - ref.length) <= `<g id="${id}">${drawing}</g>`.length) continue
    shared.set(drawing,ref)
    frames.set(drawing,id)
  }
  const track = tracks[0]
  let ring = ''
  const refs = samples.map((visible,i) => {
    const shade = ticketShadow(drawings[i].join(''),visible,frames)
    if (i === 0) ring = shade.ring
    const frame = shade.core + drawings[i].map(drawing => shared.get(drawing) ?? drawing).join('')
    return '#' + intern(frames,'nf',frame)
  })
  const ink = [...new Set(refs)].map(ref => {
    const visible = refs.map(id => Number(id === ref))
    const switches = visible.flatMap((value,i) => i === 0 || value !== visible[i-1] ? [i] : [])
    if (switches.length === 1) return `<use href="${ref}"/>`
    const clock = { ...track, attrs:{ ...track.attrs, keyTimes:switches.map(i => phases[i]).join(';'), values:switches.map(i => visible[i]).join(';') } }
    return `<g opacity="${visible[0]}">${inkString(clock)}<use href="${ref}"/></g>`
  }).join('')
  return `<g transform="${loop.attrs.transform}">${ring}${ink}</g>`
}

// Replace the mutually exclusive suffix of a native pose loop with one href
// selector. Independent meter lamps and dust ahead of it retain their clocks.
function packRider(art: string, frames: Map<string,string>, shadows: Map<string,string>, grid:number, animateHref:boolean): string {
  const root = readInk(art).children[0]
  const children = root.children
  const anchor = children.findIndex(e => e.attrs.display === 'none')
  const loop = anchor < 0 ? undefined : children[anchor+1]
  if (loop?.children[0]?.attrs['data-codex-pose']) return inkString(loop)
  const nodes = loop?.children ?? children.filter(e => e.tag === 'g' || e.tag === 'use' && /^#(cl-|f-|h-)/.test(e.attrs.href))
  // Switch working Tickets frames with the opacity tracks used in 0.9.15.
  // Both the rider and its shadow keep fixed references to shared drawings.
  const shade = softPlate(critterShadow(nodes, loop ? 1 : grid, ink => intern(shadows,'cs',ink), animateHref))
  // T116: the held thing of a role is its own layer with its own small plate, so the rider's frames and shadows stay shared by every role.
  const heldUses = children.filter(e => e.tag === 'use' && /^#p-/.test(e.attrs.href))
  // (its plate is the core only: a held thing is small, and the faint ring would cost a group for each rider)
  // T116 fix: one plate drawing per role, placed by the held thing's own transform; a plate drawn at each rider's place pushed a busy 2115 Yard move past the size budget.
  // A held thing that stands right after a playing loop at the loop's own place goes inside it: same paint order, no second transform.
  const inside = new Set(heldUses.filter(e => loop !== undefined && anchor === 0 && children[2] === e && e.attrs.transform === loop.attrs.transform))
  const plates = heldUses.map(e => {
    const { transform, ...attrs } = e.attrs
    for (const k of ['x','y']) if (attrs[k] === '0') { delete attrs[k]; delete e.attrs[k] }
    const step = (loop ? 1 : grid) / Number(/scale\(([\d.]+)\)/.exec(transform ?? '')?.[1] ?? 1)
    const core = `<g transform="translate(${step} ${step})" fill="#000" opacity=".6" shape-rendering="crispEdges">${silhouette([{ ...e, attrs }])}</g>`
    return `<use href="#${intern(shadows,'cs',core)}"${transform && !inside.has(e) ? ` transform="${transform}"` : ''}/>`
  })
  const heldShade = plates.filter((_,i) => !inside.has(heldUses[i])).join('')
  if (!loop) return '<g>' + shade + heldShade + children.map(inkString).join('') + '</g>'
  for (const e of inside) { children.splice(children.indexOf(e),1); delete e.attrs.transform }
  children.splice(anchor,1)
  const run: Ink[] = []
  for (const g of [...loop.children].reverse()) {
    const a = g.children[0], timing = a?.attrs
    if (g.tag !== 'g' || Object.keys(g.attrs).length !== 1 || g.attrs.opacity === undefined ||
      a?.tag !== 'animate' || timing.attributeName !== 'opacity' || timing.calcMode !== 'discrete' ||
      timing.repeatCount !== 'indefinite' || !timing.keyTimes || !/^[01](;[01])*$/.test(timing.values)) break
    if (run.length && ['dur','begin'].some(k => run[0].children[0].attrs[k] !== timing[k])) break
    run.unshift(g)
  }
  while (run.length > 1) {
    const tables = run.map(g => ({ times:g.children[0].attrs.keyTimes.split(';').map(Number), values:g.children[0].attrs.values.split(';') }))
    const times = [...new Set(tables.flatMap(t => t.times))].sort((a,b) => a-b)
    const selected = times.map(t => run.filter((_,i) => tables[i].values[tables[i].times.findLastIndex(v => v <= t)] === '1'))
    if (selected.every(on => on.length === 1)) {
      const ids = new Map(run.map(g => [g,'#' + intern(frames,'nf',g.children.slice(1).map(inkString).join(''))]))
      if (!animateHref) {
        for (const g of run) g.children.splice(1,g.children.length-1,{ tag:'use', attrs:{href:ids.get(g)!}, children:[], text:'' })
        break
      }
      const refs = selected.map(([g]) => ids.get(g)!)
      const a = run[0].children[0]
      const selector = { ...a, attrs:{ ...a.attrs, attributeName:'href', values:refs.join(';'), keyTimes:times.join(';').replace(/\b0\./g,'.') } }
      loop.children.splice(loop.children.length-run.length,run.length,{ tag:'use', attrs:{href:refs[0]}, children:[selector], text:'' })
      break
    }
    run.shift()
  }
  // T117: what a role holds beside the rider and never moves (its leading still shapes) is the same for every rider of that role: one shared drawing.
  let still = 0
  while (still < loop.children.length - run.length && !allInk(loop.children[still]).some(e => e.tag.startsWith('animate'))) still++
  const held = loop.children.slice(0,still).map(inkString).join('')
  if (still > 1 && held.length > 60) loop.children.splice(0,still,{ tag:'use', attrs:{href:'#'+intern(frames,'nf',held)}, children:[], text:'' })
  loop.children.unshift(...readInk(shade).children)
  for (const e of inside) { loop.children.unshift(...readInk(plates[heldUses.indexOf(e)]).children); loop.children.push(e) }
  if (heldShade) children.unshift(...readInk(heldShade).children)
  return inkString(root)
}

const packedFrames = new Map<string,string>()

function frameDefinitions(drawings: string[], sharePosePaths: boolean): string {
  // Frame IDs depend on insertion order. The poses' clocks live in the
  // picture body, so a new seek can reuse this same ordered set of drawings.
  const key = [Number(sharePosePaths),drawings.length,...drawings].join('\0')
  const cached = packedFrames.get(key)
  if (cached !== undefined) return cached
  const patterns = new Map<string,number>()
  const shapes = sharePosePaths ? /(?:<(?:rect|use|path)\b[^<>]*\/>)+/g : /(?:<(?:rect|use)\b[^<>]*\/>)+/g
  for (const art of drawings) {
    for (const [run] of art.matchAll(shapes)) {
      const atoms = run.match(/<[^<>]+>/g)!
      for (let start = 0; start < atoms.length; start++) {
        let key = ''
        for (let end = start; end < atoms.length; end++) {
          key += atoms[end]
          patterns.set(key, (patterns.get(key) ?? 0) + 1)
        }
      }
    }
  }
  const gain = (key: string,count: number) => (key.length - 19) * count - key.length - 18
  const repeats = [...patterns].filter(([k,n]) => gain(k,n) > 0)
    .sort(([a,n],[b,m]) => gain(b,m) - gain(a,n))
  let fragments = '', index = 0
  for (const [key] of repeats) {
    const id = 'nr' + index.toString(36), ref = `<use href="#${id}"/>`, def = `<g id="${id}">${key}</g>`
    let count = 0
    for (const art of drawings) if (art.includes(key)) count += art.split(key).length - 1
    if ((key.length - ref.length) * count <= def.length) continue
    for (let i = 0; i < drawings.length; i++) drawings[i] = drawings[i].replaceAll(key, ref)
    fragments += def
    index++
  }
  const definitions = fragments + drawings.map((art,i) => `<g id="nf${i.toString(36)}">${art}</g>`).join('')
  if (packedFrames.size >= 64) packedFrames.clear()
  packedFrames.set(key,definitions)
  return definitions
}

function packDefinitions(body: string, parts: string, frames: Map<string,string>, shadows: Map<string,string>, sharePosePaths: boolean): string {
  const candidates = new Map(castDefinitions)
  const extra = parts + frameDefinitions([...frames.keys()],sharePosePaths)
    + [...shadows].map(([art,id]) => `<g id="${id}">${art}</g>`).join('')
  for (const e of readInk(extra).children) candidates.set(e.attrs.id,inkString(e))
  const keep = referencedDefinitions(body, candidates)
  return body.replace('<defs/>', () => '<defs>' + [...candidates].filter(([id]) => keep.has(id)).map(([,art]) => art).join('') + '</defs>')
}

export const vacant='M1 0H10V-.9H9.7V-1.8H11.3V-.9H11V2.5H10V8H9V6H8V8H7V6H4V8H3V6H2V8H1V4H0V2H1Z'
