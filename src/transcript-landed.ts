import { StringDecoder } from 'node:string_decoder'
import { transcriptLimits as limits } from './words.ts'

type Scope = 'record' | 'message' | 'content' | 'part' | 'origin' | 'skip'
type Value = string | true | undefined
type Field = 'type' | 'timestamp' | 'content' | 'text' | 'message' | 'customTitle' | 'agentName' | 'origin' | 'kind'
type Selection = { kind: 'titles' } | { kind: 'typed' } | { kind: 'landed'; text: string; since: number }
type Frame = {
  close: '}' | ']'
  scope: Scope
  state: 'first' | 'key' | 'colon' | 'value' | 'more'
  key?: Field
} & Partial<Record<Field, Value>>

/** Validate the JSON and project only the fields needed by the scan. */
export function oversizedRecord(selection: Selection) {
  const decoder = new StringDecoder('utf8')
  // A JSON string can spell each UTF-16 code unit as a Unicode escape.
  const escapeLength = '\\u0000'.length
  const stringLimit = selection.kind === 'landed' ? Math.max(limits.chunkBytes, selection.text.length * escapeLength) : limits.recordBytes
  const fields: Record<Scope, readonly Field[]> = {
    record: selection.kind === 'titles' ? ['type', 'customTitle', 'agentName']
      : selection.kind === 'typed' ? ['type', 'timestamp', 'origin'] : ['type', 'timestamp', 'message'],
    message: ['content'], content: [], part: ['type', 'text'], origin: ['kind'], skip: [],
  }
  const outside = /[ \t\r]+|[{}\[\]:,"]|[^ \t\r{}\[\]:,"]+/y
  const inside = /[^"\\\u0000-\u001f]+|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})|"/y
  const scalar = /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)(?![\s\S])/
  const stack: Frame[] = []
  let invalid = false, complete = false, depthLimited = false
  let projected: Value
  let quoted = false, raw: string | null = '', atom = '', escape = ''

  function recordValue(frame: Frame): Value {
    if (selection.kind === 'titles') {
      if (frame.type === 'custom-title' || frame.type === 'agent-name') {
        return JSON.stringify({ type: frame.type, customTitle: frame.customTitle, agentName: frame.agentName })
      }
    } else if (selection.kind === 'typed') {
      if (frame.type === 'user' && frame.origin === true && typeof frame.timestamp === 'string') {
        return JSON.stringify({ type: frame.type, origin: { kind: 'human' }, timestamp: frame.timestamp })
      }
    } else if (frame.type === 'user' && typeof frame.timestamp === 'string' &&
               Date.parse(frame.timestamp) >= selection.since && frame.message === true) return true
  }

  function accept(value: Value) {
    const frame = stack.at(-1)
    if (!frame) {
      complete = true
      projected = value
      return
    }
    frame.state = 'more'
    const key = frame.key
    if (key !== undefined) frame[key] = value
    if (frame.scope === 'content' && value === true) frame.content = true
  }

  function token(mark: string, value?: string): boolean {
    const frame = stack.at(-1)
    if (complete) return false
    if (frame && mark === frame.close && (frame.state === 'first' || frame.state === 'more')) {
      stack.pop()
      let result: Value
      switch (frame.scope) {
        case 'record':
          result = recordValue(frame)
          break
        case 'message':
          if (frame.content === true || selection.kind === 'landed' && frame.content === selection.text) result = true
          break
        case 'content':
          result = frame.content
          break
        case 'part':
          if (selection.kind === 'landed' && frame.type === 'text' && frame.text === selection.text) result = true
          break
        case 'origin':
          if (frame.kind === 'human') result = true
          break
      }
      accept(result)
      return true
    }
    if (frame?.state === 'more') {
      if (mark !== ',') return false
      frame.state = frame.close === '}' ? 'key' : 'value'
      return true
    }
    if (frame?.state === 'colon') {
      if (mark !== ':') return false
      frame.state = 'value'
      return true
    }
    if (frame?.state === 'key' || frame?.state === 'first' && frame.close === '}') {
      if (mark !== '"') return false
      frame.key = fields[frame.scope].find(field => field === value)
      frame.state = 'colon'
      return true
    }
    if (mark === '{' || mark === '[') {
      if (stack.length >= limits.jsonDepth) {
        depthLimited = true
        return false
      }
      if (!frame && mark !== '{') return false
      let scope: Scope = 'skip'
      if (!frame) scope = 'record'
      else if (mark === '{' && frame.scope === 'record' && frame.key === 'message') scope = 'message'
      else if (mark === '{' && frame.scope === 'record' && frame.key === 'origin') scope = 'origin'
      else if (mark === '[' && frame.scope === 'message' && frame.key === 'content') scope = 'content'
      else if (mark === '{' && frame.scope === 'content') scope = 'part'
      stack.push({ close: mark === '{' ? '}' : ']', scope, state: 'first' })
      return true
    }
    if (!frame || mark !== '"' && mark !== 'scalar') return false
    accept(value)
    return true
  }

  function keepString(): boolean {
    const frame = stack.at(-1)
    if (frame === undefined) return false
    if (frame.state === 'key' || frame.state === 'first' && frame.close === '}') return fields[frame.scope].length > 0
    return frame.state === 'value' && frame.key !== undefined
  }

  function finishAtom() {
    if (atom) invalid = !scalar.test(atom) || !token('scalar')
    atom = ''
  }

  function consume(chunk: string) {
    chunk = escape + chunk
    escape = ''
    for (let at = 0; at < chunk.length && !invalid;) {
      const pattern = quoted ? inside : outside
      pattern.lastIndex = at
      const piece = pattern.exec(chunk)?.[0]
      if (piece === undefined) {
        if (chunk[at] === '\\' && chunk.length - at < escapeLength) escape = chunk.slice(at)
        else invalid = true
        return
      }
      at = pattern.lastIndex
      if (quoted) {
        if (piece === '"') {
          invalid = !token('"', raw === null ? undefined : JSON.parse(`"${raw}"`) as string)
          quoted = false
        } else if (raw !== null) raw = raw.length + piece.length <= stringLimit ? raw + piece : null
      } else if (/^[ \t\r{}\[\]:,"]/.test(piece)) {
        finishAtom()
        if (invalid) return
        if (piece === '"') { quoted = true; raw = keepString() ? '' : null }
        else if (piece.trim()) invalid = !token(piece)
      } else {
        // Two digits preserve number syntax, including invalid leading zeroes.
        atom = (atom + piece).replace(/[0-9]{3,}/g, digits => digits.slice(0, 2))
        if (atom.length > limits.chunkBytes) invalid = true
      }
    }
  }

  return {
    write(bytes: Buffer) { if (!invalid) consume(decoder.write(bytes)) },
    result() {
      if (!invalid) consume(decoder.end())
      if (!invalid) finishAtom()
      if (depthLimited) return null
      if (!invalid && complete && !quoted) return projected
    },
  }
}
