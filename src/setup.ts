import type { YardSetup } from '../types/yard.ts'
import type { TicketBy } from '../types/tickets.ts'
import { guidedWords, setupLaneLimit } from './words.ts'

export const setupSteps = ['steer', 'lanes', 'release'] as const
export type SetupStep = typeof setupSteps[number]
export type SetupChoice = { kind: 'default' } | { kind: 'skip' } | { kind: 'answer'; value: unknown }
export type SetupOwner = Pick<TicketBy, 'session' | 'name'> & { at: number; guided?: true; openedWithFiles?: boolean; carried?: GuideSettings }

export type GuideSettings = YardSetup & {
  guide?: 'Guide me' | 'Skip'; name?: string; path?: 'New' | 'Existing'
  folder?: 'Make one' | 'Pick one'; folderFrom?: string; moved?: true
  proposed?: string[]
}
type GuideAsk = 'guide' | 'role' | 'path' | 'folder' | 'git' | 'crew' | 'delivery'
export type GuideStep = GuideAsk | 'project' | 'name' | 'move' | 'init' | 'streams' | 'members' | 'tickets' | 'command'
export type GuidePlace = { cwd: string; hasGit: boolean; openedWithFiles: boolean; hasTicket: boolean }

function folderPath(cwd: string): string {
  const path = /^(?:[a-z]:[\\/]|[\\/]{2})/i.test(cwd) ? cwd.replace(/\\/g, '/').toLowerCase() : cwd
  return path.replace(/(.)\/+$/, '$1')
}

export function guideFolderChanged(s: GuideSettings, cwd: string, carried = false): boolean {
  return s.path === 'New' && !s.moved && !!cwd && (s.folderFrom === undefined ? carried : folderPath(s.folderFrom) !== folderPath(cwd))
}

export function guidedStep(s: GuideSettings, place: GuidePlace): GuideStep | undefined {
  // A completed guide from the previous release remains complete.
  if (s.guide === 'Skip' || s.delivery && s.release !== undefined) return
  if (!s.guide && !s.role) return 'guide'
  if (!s.role) return 'role'
  if (!s.project) return 'project'
  if (!s.name) return 'name'
  if (!place.openedWithFiles) {
    if (!s.path) return 'path'
    if (s.path === 'New' && !s.moved && !guideFolderChanged(s, place.cwd)) {
      if (!s.folder) return 'folder'
      if (s.folderFrom !== undefined) return 'move'
    }
    if (!place.cwd) return 'move'
  }
  if (!place.hasGit && !s.git) return 'git'
  if (!place.hasGit && s.git === guidedWords.git.options[0]) return 'init'
  if (!s.proposed?.length && !s.lanes?.length) return 'streams'
  if (!s.crew) return 'crew'
  if (!s.lanes?.length) return 'members'
  if (!place.hasTicket) return 'tickets'
  if (!s.delivery) return 'delivery'
  if (s.release === undefined) return 'command'
}

export function guidedAsk(step: GuideStep | undefined) {
  if (!step || !['guide', 'role', 'path', 'folder', 'git', 'crew', 'delivery'].includes(step)) return
  const key = step as GuideAsk
  const ask = guidedWords[key]
  return { step: key, id: `setup-${key}`, title: ask.title, options: [...ask.options],
    why: 'why' in ask ? ask.why : undefined, asks: 'answer', production: false,
    quiet: step === 'delivery' ? [guidedWords.delivery.options[0]] : false }
}

export function guidedChoice(step: GuideAsk, choice: string, settings: GuideSettings, cwd: string): GuideSettings | undefined {
  if (!(guidedWords[step].options as readonly string[]).includes(choice)) return
  return setupAnswer({ [step]: choice,
    ...(step === 'role' ? { steer: true } : {}),
    ...(step === 'path' && choice === guidedWords.path.options[0] ? { folderFrom: cwd } : {}),
    ...(step === 'folder' ? { folderFrom: settings.folderFrom ?? cwd } : {}),
    ...(step === 'crew' && choice === guidedWords.crew.options[0] ? { lanes: settings.proposed ?? settings.lanes } : {}),
    ...(step === 'delivery' && choice === guidedWords.delivery.options[0] ? { release: null } : {}) }, true)
}

export function guidedText(step: GuideStep | undefined, input: Record<string, unknown>): GuideSettings | undefined {
  const answer = setupAnswer(input, true)
  if (step === 'project' && answer.project) return { project: answer.project }
  if (step === 'name' && answer.name) return { name: answer.name }
  if (step === 'streams' && answer.lanes?.length) return { proposed: answer.lanes }
  if (step === 'members' && answer.lanes?.length) return { lanes: answer.lanes }
  if (step === 'command' && answer.release?.trim()) return { release: answer.release.trim() }
}

/** Git's NUL output leaves spaces, non-ASCII and newlines in path names intact. */
export function suggestedLanes(tracked: string): string[] {
  const counts = new Map<string, number>()
  for (const path of new Set(tracked.split('\0'))) {
    const slash = path.indexOf('/')
    if (slash <= 0) continue
    const folder = path.slice(0, slash)
    counts.set(folder, (counts.get(folder) ?? 0) + 1)
  }
  return [...counts].sort(([a, first], [b, second]) => second - first || (a < b ? -1 : 1))
    .slice(0, setupLaneLimit).map(([folder]) => folder)
}

export function setupAnswer(value: unknown, allLanes = false): GuideSettings {
  const raw = value as GuideSettings | null | undefined
  const lanes = Array.isArray(raw?.lanes) ? [...new Set(raw.lanes.filter(one => typeof one === 'string' && one.trim()).map(one => one.trim()))] : undefined
  return {
    ...Object.fromEntries((['guide', 'role', 'path', 'folder', 'git', 'crew', 'delivery'] as const).flatMap(key =>
      (guidedWords[key].options as readonly unknown[]).includes(raw?.[key]) ? [[key, raw![key]]] : [])),
    ...(typeof raw?.project === 'string' && raw.project.trim() ? { project: raw.project.trim() } : {}),
    ...(typeof raw?.name === 'string' && raw.name.trim() ? { name: raw.name.trim() } : {}),
    ...(raw?.moved === true ? { moved: true as const } : {}),
    ...(typeof raw?.folderFrom === 'string' ? { folderFrom: raw.folderFrom } : {}),
    ...(Array.isArray(raw?.proposed) ? { proposed: raw.proposed.filter((one): one is string => typeof one === 'string' && !!one.trim()) } : {}),
    ...(typeof raw?.steer === 'boolean' ? { steer: raw.steer } : {}),
    ...(lanes ? { lanes: allLanes || raw?.crew ? lanes : lanes.slice(0, setupLaneLimit) } : {}),
    ...(typeof raw?.release === 'string' || raw?.release === null ? { release: raw.release } : {}),
  }
}

export function answerSetup(step: SetupStep, choice: SetupChoice, suggestions: string[]): YardSetup {
  if (choice.kind === 'skip') return {}
  if (choice.kind === 'default') return setupAnswer({ [step]: { steer: true, lanes: suggestions, release: null }[step] })
  return setupAnswer({ [step]: choice.value })
}

type SetupLine = { at: number; answer: YardSetup; step?: SetupStep | 'guided' }
export function setupOf(files: readonly string[]): { settings?: GuideSettings; next?: SetupStep } {
  const entries = files.flatMap(file => file.split('\n').flatMap(line => {
    try {
      const value = JSON.parse(line) as Partial<SetupLine> | null
      return value && Number.isFinite(value.at) && value.answer && typeof value.answer === 'object'
        ? [{ at: value.at!, answer: setupAnswer(value.answer, value.step === 'guided'), step: value.step }] : []
    } catch { return [] }
  })).sort((a, b) => a.at - b.at)
  const next = entries.some(one => !one.step) ? undefined : setupSteps.find(step => !entries.some(one => one.step === step))
  return {
    ...(entries.length ? { settings: Object.assign({}, ...entries.map(one => one.answer)) } : {}),
    ...(next === undefined ? {} : { next }),
  }
}

export function setupOwnerOf(text: string | undefined): SetupOwner | undefined {
  try {
    const value = JSON.parse(text ?? '') as Partial<SetupOwner> | null
    if (!value || typeof value.session !== 'string' || !value.session || typeof value.at !== 'number' || !Number.isFinite(value.at)) return undefined
    return { session: value.session, at: value.at, ...(typeof value.openedWithFiles === 'boolean' ? { openedWithFiles: value.openedWithFiles } : {}),
      ...(value.carried ? { carried: setupAnswer(value.carried, true) } : {}), ...(value.guided === true ? { guided: true } : {}), ...(typeof value.name === 'string' ? { name: value.name } : {}) }
  } catch { return undefined }
}

export function setupStep(owner: SetupOwner | undefined, state: ReturnType<typeof setupOf>, session: string, hasTrackFile: boolean): SetupStep | undefined {
  return hasTrackFile || owner?.session !== session ? undefined : state.next
}
