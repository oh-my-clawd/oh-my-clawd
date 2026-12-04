import { conductorArt, directorArt } from '../words.ts'

// T329: the Foreman's small box, after the guard loop's box (dark face, sky edge, lid, tape, label; the side has the slot; the front gets the tick).
// Round 2: no stamp on it, which read as a plunger; the stamp stays in the guard loop. The box rotates as it does there,
// with a quarter view between each face: a narrow side beside a narrowed face. It is on the Clawd's left: Crew and a car's roof keep its right
// for the tool, the name and the number.
const boxFrame = (x: number, w: number, fill: string) => `<rect x="${x}" y="1.65" width="${w}" height="2.5" fill="${fill}" stroke="#7DD3FC" stroke-width="0.5"/><rect x="${+(x + .25).toFixed(2)}" y="1.9" width="${+(w - .5).toFixed(2)}" height="0.5" fill="#22323A"/>`
const DARK = '#0F191D', SLATE = '#3A4E57'
const boxSlot = (x: number) => `<rect x="${x}" y="2.8" width="0.5" height="0.5" fill="#081013"/>`
/** The tick on the narrowed front; `x` is the left of the front's inside. */
const boxTick = (x: number) => `<rect x="${+(x + .1).toFixed(2)}" y="2.5" width="0.95" height="1.3" fill="#EAF0EE"/><path d="M${+(x + .25).toFixed(2)} 3.15l.25 .3 .4 -.6" fill="none" stroke="#38A8D8" stroke-width="0.5" stroke-linecap="square"/>`
/** A quarter view. The face coming into view is on the left; the narrowed back shows its lid only. */
const boxQuarter = (sideLeft: boolean, front: boolean) => sideLeft
  ? boxFrame(-3.55, 1.2, SLATE) + boxSlot(-3.2) + boxFrame(-2.1, 1.65, DARK) + (front ? boxTick(-1.85) : '')
  : boxFrame(-3.55, 1.65, DARK) + (front ? boxTick(-3.3) : '') + boxFrame(-1.4, 1.2, SLATE) + boxSlot(-1.05)
const foremanArt = {
  front: boxFrame(-3.55, 3.1, DARK) + '<rect x="-2.95" y="2.5" width="1.9" height="1.3" fill="#EAF0EE"/><path d="M-2.55 3.15l.45 .45 .8 -.95" fill="none" stroke="#38A8D8" stroke-width="0.5" stroke-linecap="square"/>',
  back: boxFrame(-3.55, 3.1, DARK) + '<rect x="-2.3" y="1.9" width="0.6" height="2" fill="#7DD3FC"/><rect x="-3.1" y="2.8" width="0.7" height="0.8" fill="#EAF0EE"/>',
  edge: boxFrame(-2.75, 1.5, SLATE) + '<rect x="-2.45" y="2.8" width="0.9" height="0.5" fill="#081013"/>',
}
// T329: the scribe loop's own quill, stood upright in the hand.
const scribeQuill = '<g transform="translate(-0.5 -0.4) rotate(20 -0.5 3.5)"><path d="M-3 0L-2.5 -1L-1.5 -0.5L-1 0.5L-1 1.5L-1.5 1.5L-1.5 2L-2.5 2L-3 1Z" fill="#EAF0EE"/><path d="M-2.5 0.5L-0.5 3.5" fill="none" stroke="#93A3A0" stroke-width="0.5"/><path d="M-1 3L-0.5 4L0 3.5Z" fill="#5B6C70"/></g>'

// Art from docs/design/northstar/reference/cast.svg, with the role props updated in T194 and T213.
export const cast = `<defs>
<pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse"><rect x="0" y="0" width="1" height="1" fill="#15242B"/></pattern>
<g id="cl-body"><path fill="#D97757" d="M1 0H10V8H9V6H8V8H7V6H4V8H3V6H2V8H1Z"/><rect x="1" y="5.2" width="9" height="0.8" fill="#C4683F"/><rect x="3" y="6" width="1" height="2" fill="#B9623D"/><rect x="7" y="6" width="1" height="2" fill="#B9623D"/></g>
<rect id="cl-arm-l" x="0" y="2" width="1" height="2" fill="#D97757"/>
<rect id="cl-arm-r" x="10" y="2" width="1" height="2" fill="#D97757"/>
<g id="cl-arm-l-up"><rect x="0" y="-1" width="1" height="3.5" fill="#D97757"/><rect x="-0.3" y="-1.8" width="1.6" height="0.9" fill="#E8906E"/></g>
<g id="cl-arm-r-up"><rect x="10" y="-1" width="1" height="3.5" fill="#D97757"/><rect x="9.7" y="-1.8" width="1.6" height="0.9" fill="#E8906E"/></g>
<path id="cl-none" fill="none" stroke="#71817F" stroke-width="0.34" stroke-dasharray="0.9 0.7" d="M1 0H10V2H11V4H10V8H9V6H8V8H7V6H4V8H3V6H2V8H1V4H0V2H1Z"/>
<g id="f-open" fill="#081013"><rect x="2.2" y="1.6" width="1" height="1.4"/><rect x="7.8" y="1.6" width="1" height="1.4"/></g>
<g id="f-ask" fill="#081013"><rect x="2.2" y="1.2" width="1" height="2.2"/><rect x="7.8" y="1.2" width="1" height="2.2"/><rect x="5" y="4" width="1" height="1"/></g>
<g id="f-shut" fill="#081013"><rect x="1.9" y="2.4" width="1.6" height="0.5"/><rect x="7.5" y="2.4" width="1.6" height="0.5"/></g>
<g id="f-happy" fill="#081013"><path d="M1.9 2.9l.8-.9.8.9M7.5 2.9l.8-.9.8.9" fill="none" stroke="#081013" stroke-width="0.5" stroke-linecap="square"/><rect x="4.6" y="4.1" width="1.8" height="0.5"/><rect x="4.1" y="3.6" width="0.5" height="0.5"/><rect x="6.4" y="3.6" width="0.5" height="0.5"/></g>
<g id="f-shades" fill="#081013"><rect x="1.4" y="1.5" width="8.2" height="0.7"/><rect x="1.8" y="1.5" width="2.8" height="1.8"/><rect x="6.4" y="1.5" width="2.8" height="1.8"/><rect x="4.6" y="4.3" width="1.8" height="0.5"/><rect x="6.4" y="3.8" width="0.5" height="0.5"/></g>
<g id="f-grump" fill="#081013"><rect x="2.2" y="2" width="1" height="1"/><rect x="7.8" y="2" width="1" height="1"/><path d="M1.6 1l2.1.8M9.4 1l-2.1.8" fill="none" stroke="#081013" stroke-width="0.5" stroke-linecap="square"/><rect x="4.6" y="4.2" width="1.8" height="0.5"/><rect x="4.1" y="4.7" width="0.5" height="0.5"/><rect x="6.4" y="4.7" width="0.5" height="0.5"/></g>
<g id="h-cap"><rect x="2" y="-1.4" width="7" height="1" fill="#3F545D"/><rect x="2" y="-0.4" width="7" height="0.4" fill="#D4976A"/><rect x="9" y="-0.4" width="2.4" height="0.4" fill="#3F545D"/><rect x="5.1" y="-1.1" width="0.8" height="0.5" fill="#EAF0EE"/></g>
${directorArt.beret}
${conductorArt.dress}
<g id="h-night"><rect x="3" y="-0.8" width="5" height="0.8" fill="#71817F"/><rect x="5" y="-1.5" width="3.4" height="0.7" fill="#71817F"/><rect x="7.2" y="-2.1" width="2.2" height="0.6" fill="#71817F"/><rect x="9.2" y="-2.4" width="0.9" height="0.9" fill="#EAF0EE"/></g>
${directorArt.shut}
${conductorArt.baton}
<g id="p-lead"><rect x="-1" y="-0.6" width="0.5" height="4.2" fill="#93A3A0"/><rect x="-1.15" y="-1.2" width="0.8" height="0.6" fill="#EAF0EE"/><path d="M-1 -.6H-3.1V-.1H-2.6V.4H-3.1V.9H-1Z" fill="#7DD3FC"/><rect x="-3.1" y="0.4" width="2.1" height="0.5" fill="#38A8D8"/></g>
<g id="p-developer"><rect x="-3.5" y="1.25" width="3.6" height="2.65" fill="#40565F"/><rect x="-3.1" y="1.65" width="2.8" height="1.9" fill="#12262E"/><rect x="-2.9" y="1.8" width="1.6" height="0.5" fill="#7DD3FC"/><rect x="-2.9" y="2.4" width="0.8" height="0.5" fill="#F0ABFC"/><rect x="-2" y="2.4" width="1.4" height="0.5" fill="#EAF0EE"/><rect x="-2.9" y="3" width="1" height="0.5" fill="#EAF0EE"/><rect x="-1.8" y="3" width="0.6" height="0.5" fill="#7DD3FC"/><rect x="-3.8" y="3.9" width="4.2" height="0.5" fill="#93A3A0"/><rect x="-0.1" y="3.9" width="0.5" height="0.5" fill="#7DD3FC"/></g>
<g id="p-designer"><rect x="-0.95" y="1.3" width="0.6" height="2.3" fill="#E2B988"/><rect x="-1.2" y="0.7" width="1.1" height="0.6" fill="#93A3A0"/><path d="M-1.2 .7V-.4H-.9V-.9H-.4V-.4H-.1V.7Z" fill="#EAF0EE"/><path d="M-1.2 .1V-.4H-.9V-.9H-.4V-.4H-.1V.1Z" fill="#F0ABFC"/></g>
<g id="p-review"><circle cx="-1.6" cy="1.6" r="1.2" fill="#7DD3FC" fill-opacity=".25" stroke="#EAF0EE" stroke-width="0.5"/><rect x="-2.3" y="0.9" width="0.5" height="0.5" fill="#EAF0EE"/><path d="M-.8 2.5L-.3 3" fill="none" stroke="#93A3A0" stroke-width="0.6"/><path d="M-.45 2.85L.2 3.5" fill="none" stroke="#E2B988" stroke-width="0.9"/></g>
<g id="p-explore"><rect x="-1.3" y="0.2" width="0.6" height="0.6" fill="#93A3A0"/><rect x="-2" y="0.8" width="2" height="0.5" fill="#93A3A0"/><rect x="-1.8" y="1.3" width="1.6" height="1.9" fill="#40565F"/><rect x="-1.5" y="1.5" width="1" height="1.4" fill="#F3DFA2"/><rect x="-1.25" y="1.9" width="0.5" height="0.8" fill="#E9B44C"/><rect x="-2" y="3.2" width="2" height="0.5" fill="#93A3A0"/></g>
<g id="p-janitor"><rect x="-1.1" y="-1.4" width="0.5" height="4.4" fill="#E2B988"/><rect x="-1.9" y="3" width="2.2" height="0.5" fill="#EAF0EE"/><rect x="-2.1" y="3.5" width="2.6" height="0.9" fill="#E9B44C"/><rect x="-1.6" y="3.9" width="0.5" height="0.5" fill="#C98F2B"/><rect x="-0.5" y="3.9" width="0.5" height="0.5" fill="#C98F2B"/></g>
<g id="p-foreman">${foremanArt.front}</g>
<g id="p-foreman-edge">${foremanArt.edge}</g>
<g id="p-foreman-back">${foremanArt.back}</g>
<g id="p-foreman-side-front">${boxQuarter(true, true)}</g>
<g id="p-foreman-back-side">${boxQuarter(false, false)}</g>
<g id="p-foreman-side-back">${boxQuarter(true, false)}</g>
<g id="p-foreman-front-side">${boxQuarter(false, true)}</g>
<g id="t-box-ticked">${foremanArt.front}</g>
<g id="p-scribe">${scribeQuill}</g>
<g id="t-quill-up">${scribeQuill}<rect x="-2.9" y="2.5" width="0.5" height="0.5" fill="#7DD3FC"/><rect x="-2.4" y="3.4" width="0.5" height="0.5" fill="#7DD3FC"/></g>
${directorArt.open}
${conductorArt.up}
<g id="t-flag-wave"><rect x="-1" y="-0.6" width="0.5" height="4.2" fill="#93A3A0"/><rect x="-1.15" y="-1.2" width="0.8" height="0.6" fill="#EAF0EE"/><rect x="-2" y="-0.6" width="1" height="1.5" fill="#7DD3FC"/><rect x="-2" y="0.4" width="1" height="0.5" fill="#38A8D8"/><path d="M-2 -.1H-3V.4H-2.5V.9H-3V1.4H-2Z" fill="#7DD3FC"/><rect x="-3" y="0.9" width="1" height="0.5" fill="#38A8D8"/></g>
<g id="t-laptop-ask"><rect x="-3.4" y="0.95" width="3.6" height="2.65" fill="#40565F"/><rect x="-3" y="1.35" width="2.8" height="1.85" fill="#7DD3FC"/><rect x="-2.7" y="1.65" width="0.7" height="1.2" fill="#081013"/><rect x="-1.7" y="2.3" width="0.5" height="0.5" fill="#081013"/><rect x="-0.9" y="2.3" width="0.5" height="0.5" fill="#081013"/><rect x="-3.7" y="3.6" width="4.2" height="0.5" fill="#93A3A0"/></g>
<g id="t-brush-dab"><rect x="-0.95" y="1.3" width="0.6" height="2.3" fill="#E2B988"/><rect x="-1.2" y="0.7" width="1.1" height="0.6" fill="#93A3A0"/><path d="M-1.2 .7V-.4H-.9V-.9H-.4V-.4H-.1V.7Z" fill="#EAF0EE"/><path d="M-1.2 .1V-.4H-.9V-.9H-.4V-.4H-.1V.1Z" fill="#F0ABFC"/><rect x="-2.4" y="-0.5" width="0.7" height="0.7" fill="#F0ABFC"/><rect x="-2.9" y="0.6" width="0.5" height="0.5" fill="#F0ABFC"/></g>
<g id="t-glass-eye"><path d="M1.5 3.6L.9 4.2" fill="none" stroke="#93A3A0" stroke-width="0.6"/><path d="M1.05 4.05L.2 4.9" fill="none" stroke="#E2B988" stroke-width="0.9"/><circle cx="2.7" cy="2.3" r="1.7" fill="#E8906E" stroke="#EAF0EE" stroke-width="0.5"/><rect x="2" y="1.2" width="1.4" height="2.2" fill="#081013"/><rect x="3.2" y="1.1" width="0.5" height="0.5" fill="#EAF0EE"/></g>
<g id="t-lantern-lit"><rect x="-1.3" y="0.2" width="0.6" height="0.6" fill="#93A3A0"/><rect x="-2" y="0.8" width="2" height="0.5" fill="#93A3A0"/><rect x="-1.8" y="1.3" width="1.6" height="1.9" fill="#40565F"/><rect x="-1.5" y="1.5" width="1" height="1.4" fill="#E9B44C"/><rect x="-1.25" y="1.9" width="0.5" height="0.8" fill="#EAF0EE"/><rect x="-2" y="3.2" width="2" height="0.5" fill="#93A3A0"/><rect x="-2.9" y="1.8" width="0.6" height="0.6" fill="#E9B44C"/><rect x="-2.6" y="0.2" width="0.6" height="0.6" fill="#E9B44C"/><rect x="-0.1" y="0.2" width="0.6" height="0.6" fill="#E9B44C"/></g>
<g id="t-broom-up"><rect x="-1.05" y="-1.5" width="0.5" height="4.4" fill="#E2B988"/><rect x="-1.9" y="-2" width="2.2" height="0.5" fill="#EAF0EE"/><rect x="-2.1" y="-2.9" width="2.6" height="0.9" fill="#E9B44C"/><rect x="-1.6" y="-2.9" width="0.5" height="0.5" fill="#C98F2B"/><rect x="-0.5" y="-2.9" width="0.5" height="0.5" fill="#C98F2B"/></g>
<path id="zed" d="M0 0h4l-4 4h4" fill="none" stroke="#93A3A0" stroke-width="1.1"/>
<symbol id="i-you" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="5.5" r="2.5"/><path d="M3.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4"/></g></symbol>
<symbol id="i-skills" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2 4.5 9H8l-1 5 4.5-7H8z"/></g></symbol>
<symbol id="i-memory" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="8" cy="4.5" rx="4.5" ry="2"/><path d="M3.5 4.5v7c0 1.1 2 2 4.5 2s4.5-.9 4.5-2v-7M3.5 8c0 1.1 2 2 4.5 2s4.5-.9 4.5-2"/></g></symbol>
<symbol id="i-model" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="4.5" width="7" height="7" rx="1"/><path d="M6.5 2v2.5M9.5 2v2.5M6.5 11.5V14M9.5 11.5V14M2 6.5h2.5M2 9.5h2.5M11.5 6.5H14M11.5 9.5H14"/></g></symbol>
<symbol id="i-files" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 2h5l3 3v9h-8zM9.5 2v3h3"/></g></symbol>
<symbol id="i-shell" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 5l3 3-3 3M8.5 11.5h4"/></g></symbol>
<symbol id="i-network" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11"/><ellipse cx="8" cy="8" rx="2.5" ry="5.5"/></g></symbol>
<symbol id="i-browser" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="3.5" width="11" height="9" rx="1.5"/><path d="M2.5 6.5h11"/></g></symbol>
<symbol id="i-agents" viewBox="0 0 16 16"><g fill="none" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="4" r="1.6"/><circle cx="4" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><path d="M8 5.6V8M8 8l-3 2.7M8 8l3 2.7"/></g></symbol>
<g id="sig-head"><rect x="-5" y="-20" width="10" height="20" rx="3" fill="#0F191D" stroke="#4A5C63"/></g>
</defs>`

// Only our own generated fragments enter this reader. Attribute values and text
// remain XML-escaped throughout. No browser, entity resolver or external I/O.
export type Ink = { tag: string; attrs: Record<string,string>; children: Ink[]; text: string }
export function readInk(source: string): Ink {
  const root: Ink = { tag:'g', attrs:{}, children:[], text:'' }
  const stack = [root]
  for (const [token] of source.matchAll(/<[^>]+>|[^<]+/g)) {
    const parent = stack.at(-1)!
    if (!token.startsWith('<')) { if (token.trim()) parent.text += token; continue }
    if (token.startsWith('</')) { stack.pop(); continue }
    const tag = /^<([\w:-]+)/.exec(token)![1]
    const attrs = Object.fromEntries([...token.matchAll(/ ([\w:-]+)="([^"]*)"/g)].map(m => [m[1],m[2]]))
    const item = { tag, attrs, children:[], text:'' }
    parent.children.push(item)
    if (!token.endsWith('/>')) stack.push(item)
  }
  return root
}
export function inkString(e: Ink): string {
  const head = '<' + e.tag + Object.entries(e.attrs).map(([k,v]) => ` ${k}="${v}"`).join('')
  return e.text || e.children.length ? head + '>' + e.text + e.children.map(inkString).join('') + '</' + e.tag + '>' : head + '/>'
}
export function allInk(e: Ink): Ink[] { return [e,...e.children.flatMap(allInk)] }
import { roleArt } from './role-art.ts'
import { codexPetParts } from './codex-pet-art.ts'
import { neonInk, neonLaneColor } from './looks.ts'
export const castInk = new Map(readInk(cast).children[0].children.map(e => [e.attrs.id,e]))
for (const role of Object.values(roleArt)) {
  for (const part of readInk(role.defs).children) castInk.set(part.attrs.id,part)
}
for (const part of readInk(codexPetParts).children) castInk.set(part.attrs.id,part)
// T392 round 6: the party host's hat, 1-unit pixels, top row first, centred on the head (x 1-10) with its base row resting on the head's top (y 0).
// Y the car amber, P the Snack bar lane, V the Dance floor lane. Only party mode swaps it in for the beret; no other state draws it.
const partyPixels = ['..Y..', '..P..', '.PVP.', 'PVPVP']
export const partyHatTop = -partyPixels.length
const partyInk = { Y: neonInk.wait, P: neonLaneColor(1), V: neonLaneColor(0) } as Record<string, string>
const partyHat = '<g id="h-party">' + partyPixels.flatMap((row, y) => [...row].map((p, x) => p === '.' ? ''
  : `<rect x="${3 + x}" y="${y - partyPixels.length}" width="1" height="1" fill="${partyInk[p]}"/>`)).join('') + '</g>'
for (const part of readInk(partyHat).children) castInk.set(part.attrs.id,part)

export const castDefinitions = new Map([...castInk].map(([id, part]) => [id, inkString(part)]))

/** Follow references through the cast parts and any definitions generated for this drawing. */
export function referencedDefinitions(body: string, candidates: ReadonlyMap<string, string>): Set<string> {
  const keep = new Set<string>()
  function need(source: string) {
    for (const [tag] of source.matchAll(/<[^>]+>/g)) {
      for (const [,refs,paint] of tag.matchAll(/\b(?:href|values)="(#[\w.-]+(?:;#[\w.-]+)*)"|url\(#([\w.-]+)\)/g)) {
        for (const id of paint ? [paint] : refs.split(';').map(s => s.slice(1))) {
          if (keep.has(id) || !candidates.has(id)) continue
          keep.add(id)
          need(candidates.get(id)!)
        }
      }
    }
  }
  need(body)
  return keep
}

/** The native drawing needs the nested references of Codex parts. */
export function codexCastUsed(source: string): string {
  const used = new Map<string, string>()
  function collect(art: string) {
    for (const [, id] of art.matchAll(/href="#(cp[\da-z]+)"/g)) {
      if (used.has(id)) continue
      const shape = inkString(castInk.get(id)!)
      used.set(id, shape)
      collect(shape)
    }
  }
  collect(source)
  return [...used.values()].join('')
}

function pixelUnion(rects: number[][]) {
  const ys = [...new Set(rects.flatMap(r => [r[1],r[3]]))].sort((a,b) => a-b)
  const merged: number[][] = [], last = new Map<string, number[]>(), num = (n: number) => +n.toFixed(7)
  for (let i = 1; i < ys.length; i++) {
    const y = ys[i-1], intervals = rects.filter(r => r[1] <= y && r[3] >= ys[i]).sort((a,b) => a[0]-b[0])
    for (let j = 0; j < intervals.length; j++) {
      const x = intervals[j][0]
      let right = intervals[j][2]
      while (j+1 < intervals.length && intervals[j+1][0] <= right) right = Math.max(right,intervals[++j][2])
      const key = x + ' ' + right, previous = last.get(key)
      if (previous?.[3] === y) previous[3] = ys[i]
      else { const r = [x,y,right,ys[i]]; merged.push(r); last.set(key,r) }
    }
  }
  return merged.length ? '<path d="' + merged.map(([x,y,r,b]) => `M${num(x)} ${num(y)}h${num(r-x)}v${num(b-y)}H${num(x)}Z`).join('') + '"/>' : ''
}

// Read the very same artwork used for the foreground. This also resolves the
// explicitly coloured cast parts; changing fill on a <use> cannot recolour them.
export function silhouette(nodes: Ink[], phase?: number): string {
  const rects: number[][] = [], shapes: string[] = []
  const placedCast = new Map<string, Ink[]>()
  function paint(e: Ink) {
    const tag = e.tag, attr = (n: string) => e.attrs[n]
    if (['title','defs','clipPath'].includes(tag) || attr('display') === 'none') return
    if (tag.startsWith('animate')) {
      if (tag === 'animateTransform' || (attr('attributeName') === 'opacity' && phase === undefined))
        shapes.push(inkString(e).replace(/ xmlns="[^"]*"/g,''))
      return
    }
    const a = [...e.children].find(c => c.tag === 'animate' && c.attrs.attributeName === 'opacity')
    if (a && phase !== undefined) {
      const times = a.attrs.keyTimes.split(';').map(Number)
      if (a.attrs.values.split(';')[times.findLastIndex(t => t <= phase)] === '0') return
    } else if (!a && attr('opacity') === '0') return
    const transform = attr('transform'), clip = attr('clip-path')
    const wrap = (body: string, tr = transform) => {
      if (!body) return
      const opacity = a && phase === undefined ? ` opacity="${attr('opacity') ?? 1}"` : ''
      const attrs = (tr ? ` transform="${tr}"` : '') + (clip ? ` clip-path="${clip}"` : '') + opacity
      shapes.push(attrs ? `<g${attrs}>${body}</g>` : body)
    }
    if (tag === 'g' || tag === 'svg') {
      if (!transform && !clip && ![...e.children].some(c => c.tag.startsWith('animate') && phase === undefined)) {
        for (const c of e.children) paint(c)
      } else {
        const body = silhouette([...e.children],phase)
        // An animateTransform targets its parent, even without static attributes.
        if (!transform && !clip && !a) shapes.push(`<g>${body}</g>`)
        else wrap(body)
      }
      return
    }
    if (tag === 'use') {
      const id = attr('href')?.slice(1)
      // Zs and dashed vacancy markers are independent stage art. Tool icons
      // are entirely inside the tile silhouette; its stroked rim defines it.
      if (!id || id === 'zed' || id === 'cl-none' || id.startsWith('i-')) return
      const part = castInk.get(id)
      if (!part) return
      const dx = Number(attr('x') ?? 0), dy = Number(attr('y') ?? 0)
      if (!transform && !dx && !dy) paint(part)
      else {
        const at = [transform,dx || dy ? `translate(${dx} ${dy})` : ''].filter(Boolean).join(' ')
        if (!placedCast.has(at)) placedCast.set(at,[])
        placedCast.get(at)!.push(part)
      }
      return
    }
    if (attr('fill-opacity') === '0' && !attr('stroke')) return
    // The native cast's orthogonal body path can participate in the same
    // union as its highlights, eyes and arms, so blinks reuse one silhouette.
    if (tag === 'path' && !transform && !clip && !attr('stroke') && attr('fill') !== 'none' && /^M[-\d.]+ [-\d.]+(?:[HV][-\d.]+)+Z$/.test(attr('d'))) {
      const [,mx,my] = /^M([-\d.]+) ([-\d.]+)/.exec(attr('d'))!
      const edges: number[][] = [], vertex = [+mx,+my]
      const edgeTo = (y: number) => { if (y !== vertex[1]) edges.push([vertex[0],Math.min(y,vertex[1]),Math.max(y,vertex[1])]); vertex[1] = y }
      for (const [,axis,n] of attr('d').matchAll(/([HV])([-\d.]+)/g)) {
        if (axis === 'H') vertex[0] = +n
        else edgeTo(+n)
      }
      edgeTo(+my)
      const ys = [...new Set(edges.flatMap(([,a,b]) => [a,b]))].sort((a,b) => a-b)
      for (let i=1; i < ys.length; i++) {
        const xs = edges.filter(([,a,b]) => a <= ys[i-1] && b >= ys[i]).map(([x]) => x).sort((a,b) => a-b)
        for (let j=0; j+1<xs.length; j+=2) rects.push([xs[j],ys[i-1],xs[j+1],ys[i]])
      }
    } else if (tag === 'rect' && !transform && !clip && !attr('rx') && !attr('ry') && !attr('stroke') && attr('fill') !== 'none' && !e.children.length) {
      // An archived entrance cell has an invalid y on a mouth pixel. SVG
      // paints that at the default y of zero. Keep valid decimal coordinates.
      const x = Number(attr('x')) || 0, y = Number(attr('y')) || 0
      rects.push([x,y,x + +attr('width'),y + +attr('height')])
    } else {
      const geometry = Object.entries(e.attrs).filter(([name]) => !['fill','id','stroke','opacity','color','fill-opacity','stroke-opacity','xmlns'].includes(name)).map(([k,v]) => ` ${k}="${v}"`).join('')
      const fill = attr('fill') === 'none' ? ' fill="none"' : ''
      const stroke = attr('stroke') && attr('stroke') !== 'none' ? ' stroke="#000"' : ''
      const motion = silhouette([...e.children],phase)
      shapes.push(`<${tag}${geometry}${fill}${stroke}${motion ? '>' + motion + '</' + tag + '>' : '/>'}`)
    }
  }
  for (const node of nodes) paint(node)
  for (const [at,parts] of placedCast) shapes.push(`<g transform="${at}">${silhouette(parts,phase)}</g>`)
  return shapes.join('') + pixelUnion(rects)
}

/** Take the visible drawings from a discrete pose loop at a normalized time. */
export function stillFrames(nodes: Ink[], phase: number): Ink[] {
  return nodes.flatMap(node => {
    const track = node.children[0]
    if (track?.tag === 'animate' && track.attrs.attributeName === 'opacity' && track.attrs.calcMode === 'discrete') {
      const index = track.attrs.keyTimes.split(';').findLastIndex(key => Number(key) <= phase)
      if (track.attrs.values.split(';')[index] !== '1') return []
      const { opacity: _, ...attrs } = node.attrs
      return [{ ...node, attrs, children: stillFrames(node.children.slice(1), phase) }]
    }
    return [{ ...node, children: stillFrames(node.children, phase) }]
  })
}

// When a role has independently switching props, take the union at the join
// of their time tables. Only the static silhouette is interned. Its clock is
// attached to the actual rider and can be sought without a <use> shadow tree.
export function critterShadow(nodes: Ink[], step: number, intern?: (art: string) => string, animateHref = true): string {
  const animations = nodes.flatMap(allInk).filter(e => e.tag.startsWith('animate'))
  const first = animations[0]
  const timed = first && animations.every(a => a.tag === 'animate' && a.attrs.attributeName === 'opacity'
    && a.attrs.calcMode === 'discrete' && a.attrs.keyTimes && /^[01](;[01])*$/.test(a.attrs.values)
    && ['begin','dur','repeatCount'].every(k => a.attrs[k] === first.attrs[k]))
  let ink: string
  if (intern && timed) {
    const times = [...new Set(animations.flatMap(a => a.attrs.keyTimes.split(';').map(Number)))].sort((a,b) => a-b)
    const keys: number[] = [], refs: string[] = []
    for (const phase of times) {
      const ref = '#' + intern(silhouette(nodes,phase))
      if (refs.at(-1) !== ref) { keys.push(phase); refs.push(ref) }
    }
    if (refs.length === 1) ink = `<use href="${refs[0]}"/>`
    else if (animateHref) {
      const clock = { ...first, attrs: { ...first.attrs, attributeName:'href', keyTimes:keys.join(';'), values:refs.join(';') } }
      ink = `<use href="${refs[0]}">${inkString(clock)}</use>`
    } else {
      ink = [...new Set(refs)].map(ref => {
        const changes = refs.map(selected => Number(selected === ref))
        const switches = changes.flatMap((value,i) => i === 0 || value !== changes[i-1] ? [i] : [])
        const clock = { ...first, attrs: { ...first.attrs, keyTimes:switches.map(i => keys[i]).join(';'), values:switches.map(i => changes[i]).join(';') } }
        return `<g opacity="${changes[0]}">${inkString(clock)}<use href="${ref}"/></g>`
      }).join('')
    }
  } else {
    ink = silhouette(nodes)
    if (intern && ink && !ink.includes('<animate')) ink = `<use href="#${intern(ink)}"/>`
  }
  return ink ? `<g transform="translate(${step} ${step})" fill="#000" opacity=".55" shape-rendering="crispEdges">${ink}</g>` : ''
}

/**
 * D1 (T104): the plate a rider or a tool tile stands on, with a soft edge. No filter may be used and a second copy of every pose frame is too dear, so the
 * edge is one extra faint ring drawn from the plate's first silhouette (a shared `use`) about 2 px wide, under the plate itself at 60 %. `plate` is
 * critterShadow's own group; the band keeps its hard plate.
 */
export function softPlate(plate: string): string {
  const m = /^<g (transform="[^"]+") fill="#000" opacity="\.55" shape-rendering="crispEdges">([\s\S]*)<\/g>$/.exec(plate)
  if (!m) return plate
  const first = /<use href="(#[\w.-]+)"/.exec(m[2])?.[1]
  const ring = first ? `<use href="${first}"/>` : m[2].length < 600 && !m[2].includes('<animate') ? m[2] : ''
  return (ring ? `<g ${m[1]} fill="#000" stroke="#000" stroke-width="1" stroke-linejoin="round" opacity=".22">${ring}</g>` : '')
    + `<g ${m[1]} fill="#000" opacity=".6" shape-rendering="crispEdges">${m[2]}</g>`
}
export const tilePlate = (x: number, y: number, size: number, radius: number, step = 1): string => {
  const layer = (stroke: number, opacity: number) => `<rect x="${x + step}" y="${y + step}" width="${size}" height="${size}" rx="${radius}" fill="#000" opacity="${opacity}"${stroke ? ` stroke="#000" stroke-width="${stroke}"` : ''}/>`
  return layer(2, .22) + layer(0, .6)
}
