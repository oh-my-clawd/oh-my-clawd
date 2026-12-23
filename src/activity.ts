import type { PoseAction } from '../types/scene.ts'
import type { ToolFamily } from '../types/yard.ts'
import { checkoffTools, lookCommands, pointsCommands, proseExtensions, pruneCommands, quotedText, scriptFlags, sedInPlace, spannerCommands, testCommands, thresholds, writeCommands } from './words.ts'

export const ACTIVITIES = ['waving', 'tapping', 'sitting', 'sleeping', 'thinking', 'gardener', 'scribe', 'typing', 'reading',
  'searching', 'tester', 'testing', 'sending', 'fetching', 'points', 'spanner', 'clipboard'] as const
export type Activity = typeof ACTIVITIES[number]
export type ActivityCall = { tool: string; input: Readonly<Record<string, unknown>> }
export const isMemoryPath = (path: string): boolean => /(?:^|[\\/])memory[\\/]|MEMORY\.md$/i.test(path)
type ActivityChat = { status: string; name: string; now: number; statusSince?: number; testRuns?: number }

/** A helper that ended, well or not. */
export const isFinished = ({ status }: { status: string }): boolean => status === 'done' || status === 'failed'

/** The same name and prior event count always choose the same move. */
export function pick(name: string, count: number, n: number): number {
  let sum = count
  for (let i = 0; i < name.length; i += 1) sum += name.charCodeAt(i)
  return sum % n
}

/** The first command after folder changes and environment assignments. */
export function commandHead(command: string, words = 3): string {
  const segments: string[] = []
  let start = 0
  for (const token of command.matchAll(/"(?:\\.|`.|[^"\\`])*"|'(?:[^']|'')*'|\\[;&|"'\\]|`.|&&|\|\||[;|]/g)) {
    if (token[0] !== '&&' && token[0] !== '||' && token[0] !== ';' && token[0] !== '|') continue
    segments.push(command.slice(start, token.index))
    start = token.index + token[0].length
  }
  segments.push(command.slice(start))
  for (const raw of segments) {
    const part = raw.trim()
    if (part === '' || /^(?:cd|set-location|pushd)(?:\s|$)/i.test(part)) continue
    if (/^(?:\$[\w:]+\s*=|(?:export\s+|set\s+)?\w+=)/i.test(part)) {
      if (/^\$|^set\s/i.test(part) || /^(?:export\s+)?\w+=(?:"[^"]*"|'[^']*'|\S*)$/.test(part)) continue
    }
    const commandPart = part.replace(/^(?:\w+=(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s"'])*(?:\s+|$))+/, '')
    if (commandPart) return commandPart.toLowerCase().split(/\s+/).slice(0, words).join(' ')
  }
  return ''
}

const matches = (head: string, commands: readonly string[]): boolean => commands.some(word => head === word.toLowerCase() || head.startsWith(`${word.toLowerCase()} `))
export const isTestCall = (call: ActivityCall): boolean => ['Bash', 'PowerShell', 'Monitor'].includes(call.tool) && typeof call.input.command === 'string' && matches(commandHead(call.input.command), testCommands)
export const isEditCall = (tool: string): boolean => ['Edit', 'Write', 'MultiEdit'].includes(tool)

const lines = (value: unknown): number => typeof value === 'string' && value !== '' ? value.split(/\r?\n/).length : 0

export function activityOf(call: ActivityCall | undefined, chat: ActivityChat): Activity {
  if (chat.status === 'waiting-on-you') {
    const age = chat.now - (chat.statusSince ?? chat.now)
    if (age < thresholds.tapMinutes * thresholds.minuteMs) return 'waving'
    return age <= thresholds.grumbleMinutes * thresholds.minuteMs ? 'tapping' : 'sitting'
  }
  if (chat.status !== 'working') return 'sleeping'
  if (call === undefined) return 'thinking'
  const { tool, input } = call
  if (tool === 'Edit' || tool === 'MultiEdit') {
    const edits: unknown[] = Array.isArray(input.edits) ? input.edits : [input]
    const removed = edits.reduce<number>((sum, edit) => {
      const one = edit as { old_string?: unknown; new_string?: unknown } | null
      return sum + lines(one?.old_string) - lines(one?.new_string)
    }, 0)
    if (removed > 0) return 'gardener'
  }
  if (isEditCall(tool) || tool === 'NotebookEdit') {
    const path = String(input.file_path ?? input.notebook_path ?? '')
    return isMemoryPath(path) || proseExtensions.some(ext => path.toLowerCase().endsWith(ext)) ? 'scribe' : 'typing'
  }
  if (checkoffTools.includes(tool)) return 'clipboard'
  if (tool === 'mcp__oh-my-clawd__close' || /memory/i.test(tool)) return 'scribe'
  if (['Read', 'Skill', 'ToolSearch'].includes(tool)) return 'reading'
  if (['Grep', 'Glob'].includes(tool)) return 'searching'
  if (['Bash', 'PowerShell', 'Monitor'].includes(tool)) {
    const head = commandHead(String(input.command ?? ''), Infinity)
    if (matches(head, testCommands)) return pick(chat.name, chat.testRuns ?? 0, 2) === 0 ? 'tester' : 'testing'
    if (matches(head, pruneCommands) || /^git branch (?:-\w*d\w*|--delete)\b/.test(head)) return 'gardener'
    if (matches(head, writeCommands) || sedInPlace.test(head.replace(quotedText, 'Q'))) return 'typing'
    const looking = matches(head, lookCommands)
    if (!looking && matches(head, pointsCommands)) return 'points'
    if (!looking && (matches(head, spannerCommands) || scriptFlags.test(head))) return 'spanner'
    return looking ? 'searching' : 'testing'
  }
  if (['SendMessage', 'mcp__ccd_session_mgmt__send_message', 'mcp__oh-my-clawd__tell', 'Agent', 'Task', 'Workflow'].includes(tool)) return 'sending'
  if (['WebFetch', 'WebSearch', 'Artifact'].includes(tool) || /browser|chrome|playwright|computer/i.test(tool) || tool.startsWith('mcp__')) return 'fetching'
  return 'thinking'
}

/** Which drawn-pose action a critter plays (src/draw/poses.ts), or null for none. */
export function critterAction(state: 'working' | 'stopped' | 'idle' | 'done' | 'yes' | 'no', ageMinutes: number, doing?: { tool: ToolFamily; label: string; activity?: Activity }, activity?: Activity): PoseAction | null {
  if (state === 'working' && (activity ?? doing?.activity)) return (activity ?? doing?.activity)!
  if (state === 'stopped') return activityOf(undefined,{ name:'',status:'waiting-on-you',now:ageMinutes*thresholds.minuteMs,statusSince:0 })
  if (state === 'working') {
    if (!doing) return 'thinking'
    if (doing.tool === 'files') {
      const name = doing.label.split(/\s/, 1)[0]
      return ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(name) ? 'typing' : ['Grep', 'Glob'].includes(name) ? 'searching' : 'reading'
    }
    return doing.tool === 'shell' ? 'testing' : doing.tool === 'model' ? 'thinking' : doing.tool === 'agents' ? 'sending'
      : doing.tool === 'network' || doing.tool === 'browser' ? 'fetching' : null
  }
  return state === 'idle' ? 'sleeping' : state === 'done' ? 'arriving' : null
}
