import { approvalLevels, type YardSetup } from '../types/yard.ts'
import type { TicketBy } from '../types/tickets.ts'
import { guidedWords, setupLaneLimit } from './words.ts'

export const setupSteps = ['steer', 'lanes', 'release', 'approvals'] as const
export type SetupStep = typeof setupSteps[number]
export type SetupChoice = { kind: 'default' } | { kind: 'skip' } | { kind: 'answer'; value: unknown }
export const approvalChoices = [
  ...approvalLevels.map((value, index) => ({
    label: guidedWords.approvals.options[index]!, value, key: index ? value : 'default',
    choice: index ? { kind: 'answer', value } as const : { kind: 'default' } as const,
  })),
  { label: guidedWords.approvals.options[3], value: undefined, key: 'skip', choice: { kind: 'skip' } as const },
]
export type SetupOwner = Pick<TicketBy, 'session' | 'name'> & { at: number; guided?: true; openedWithFiles?: boolean; carried?: GuideSettings }

export type GuideSettings = YardSetup & {
  guide?: 'Guide me' | 'Skip'; name?: string; path?: 'New' | 'Existing'
  folder?: 'Make one' | 'Pick one'; folderFrom?: string; moved?: true
  proposed?: string[]
}
type GuideAsk = 'guide' | 'role' | 'path' | 'folder' | 'git' | 'crew' | 'delivery' | 'approvals'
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
  if (s.guide === 'Skip') return
  // An older guide may have finished before some of today's earlier fields existed.
  if (s.delivery && s.release !== undefined) return s.approvals && approvalLevels.includes(s.approvals) ? undefined : 'approvals'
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
  if (!step || !['guide', 'role', 'path', 'folder', 'git', 'crew', 'delivery', 'approvals'].includes(step)) return
  const key = step as GuideAsk
  const ask = guidedWords[key]
  return { step: key, id: `setup-${key}`, title: ask.title, options: [...ask.options],
    why: 'why' in ask ? ask.why : undefined, asks: 'answer', production: false,
    quiet: step === 'delivery' ? [guidedWords.delivery.options[0]] : false }
}

export function guidedChoice(step: GuideAsk, choice: string, settings: GuideSettings, cwd: string): GuideSettings | undefined {
  if (!(guidedWords[step].options as readonly string[]).includes(choice)) return
  if (step === 'approvals') return answerSetup(step, approvalChoices.find(one => one.label === choice)!.choice, [])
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

export function setupLanes(setup?: YardSetup) {
  return (setup?.lanes ?? []).map((name, i) => ({ id: setup?.laneIds?.[i] ?? `setup-${i + 1}`, name, hasNoUat: true }))
}

export function setupLaneIds(lanes: string[], { settings, lastLaneNumber }: ReturnType<typeof setupOf>): string[] {
  const ids = new Map(setupLanes(settings).map(one => [one.name, one.id]))
  return lanes.map(name => ids.get(name) ?? `setup-${++lastLaneNumber}`)
}

export function setupAnswer(value: unknown, allLanes = false): GuideSettings {
  const raw = value as GuideSettings | null | undefined
  const names = Array.isArray(raw?.lanes) ? [...new Set(raw.lanes.filter(one => typeof one === 'string' && one.trim()).map(one => one.trim()))] : undefined
  const lanes = allLanes || raw?.crew ? names : names?.slice(0, setupLaneLimit)
  const ids = raw?.laneIds
  const laneIds = lanes && Array.isArray(ids) && ids.length === raw?.lanes?.length && ids.length === names?.length
    && ids.every(id => typeof id === 'string' && /^setup-[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id.slice(6))))
    && new Set(ids).size === ids.length ? ids.slice(0, lanes.length) : undefined
  return {
    ...Object.fromEntries((['guide', 'role', 'path', 'folder', 'git', 'crew', 'delivery'] as const).flatMap(key =>
      (guidedWords[key].options as readonly unknown[]).includes(raw?.[key]) ? [[key, raw![key]]] : [])),
    ...(typeof raw?.project === 'string' && raw.project.trim() ? { project: raw.project.trim() } : {}),
    ...(typeof raw?.name === 'string' && raw.name.trim() ? { name: raw.name.trim() } : {}),
    ...(raw?.moved === true ? { moved: true as const } : {}),
    ...(typeof raw?.folderFrom === 'string' ? { folderFrom: raw.folderFrom } : {}),
    ...(Array.isArray(raw?.proposed) ? { proposed: raw.proposed.filter((one): one is string => typeof one === 'string' && !!one.trim()) } : {}),
    ...(typeof raw?.steer === 'boolean' ? { steer: raw.steer } : {}),
    ...(lanes ? { lanes } : {}),
    ...(laneIds ? { laneIds } : {}),
    ...(typeof raw?.release === 'string' || raw?.release === null ? { release: raw.release } : {}),
    ...(raw?.approvals && approvalLevels.includes(raw.approvals) ? { approvals: raw.approvals } : {}),
  }
}

export function answerSetup(step: SetupStep, choice: SetupChoice, suggestions: string[]): YardSetup {
  if (choice.kind === 'skip') return {}
  if (choice.kind === 'default') return setupAnswer({ [step]: { steer: true, lanes: suggestions, release: null, approvals: approvalLevels[0] }[step] })
  return setupAnswer({ [step]: choice.value })
}

type SetupLine = { at: number; answer: YardSetup; step?: SetupStep | 'guided' }
export function setupOf(files: readonly string[], carried?: GuideSettings): { settings?: GuideSettings; next?: SetupStep; lastLaneNumber: number } {
  const entries = files.flatMap(file => file.split('\n').flatMap(line => {
    try {
      const value = JSON.parse(line) as Partial<SetupLine> | null
      if (!value || !Number.isFinite(value.at) || !value.answer || typeof value.answer !== 'object') return []
      const answer = setupAnswer(value.answer, value.step === 'guided')
      // Only an empty answer means Skip. Don't silently finish on an unknown level.
      if (value.step === 'approvals' && !answer.approvals && Object.keys(value.answer).length) return []
      return [{ at: value.at!, answer, step: value.step }]
    } catch { return [] }
  })).sort((a, b) => a.at - b.at)
  // Removed lanes can still have tickets. Reserve their numbers across saves and restarts.
  const settings: GuideSettings = {}
  let lastLaneNumber = 0
  for (const answer of [carried, ...entries.map(one => one.answer)]) {
    if (!answer) continue
    if (answer.lanes) {
      // An older chat can write names without ids after a newer chat's save.
      delete settings.laneIds
      for (const { id } of setupLanes(answer)) lastLaneNumber = Math.max(lastLaneNumber, Number(id.slice(6)))
    }
    Object.assign(settings, answer)
  }
  // Crew edits used to finish the first three steps. Preserve that progress,
  // but only an approval choice or an explicit Skip finishes the new step.
  const previousDone = entries.some(one => !one.step) || (settings.delivery && settings.release !== undefined)
  const next = setupSteps.find(step => {
    if (step === 'approvals' ? settings.approvals : previousDone) return false
    return !entries.some(one => one.step === step)
  })
  return {
    lastLaneNumber,
    ...(carried || entries.length ? { settings } : {}),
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
