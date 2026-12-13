// F22: the ticket log's reading and merging, with no engine. The public copy runs these.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeTicketLogs, nextTicketId, parseTicketEvent } from '../src/tickets.ts'

const by = { session: 'one' }
const line = (event: object): string => JSON.stringify({ by, ...event })

test('a good line parses and half a line is skipped', () => {
  assert.equal(parseTicketEvent(line({ kind: 'added', id: 'T1', at: 1, title: 'First' }))?.kind, 'added')
  assert.equal(parseTicketEvent('{"kind":"added","id":"T1"'), undefined)
  assert.equal(parseTicketEvent(line({ kind: 'added', id: 'T1', at: 1, title: '' })), undefined)
  assert.equal(parseTicketEvent(line({ kind: 'nonsense', id: 'T1', at: 1 })), undefined)
})

test('the files of every session merge oldest first, and the same moment keeps file order', () => {
  const a = [line({ kind: 'added', id: 'T1', at: 5, title: 'A' }), 'garbage'].join('\n')
  const b = [line({ kind: 'added', id: 'T2', at: 1, title: 'B' }), line({ kind: 'taken', id: 'T2', at: 5 })].join('\n')
  assert.deepEqual(mergeTicketLogs([a, b]).map(one => `${one.kind}:${one.id}`), ['added:T2', 'added:T1', 'taken:T2'])
})

test('the next id is one past the highest added', () => {
  assert.equal(nextTicketId([]), 'T1')
  assert.equal(nextTicketId(mergeTicketLogs([line({ kind: 'added', id: 'T9', at: 1, title: 'x' }), line({ kind: 'added', id: 'T3', at: 2, title: 'y' })])), 'T10')
})
