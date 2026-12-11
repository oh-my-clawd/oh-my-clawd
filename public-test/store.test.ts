// F22: the decision log's merging and the words module's ages, with no engine. The public copy runs these.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mergeLogs } from '../src/decisions.ts'
import { age, ageAgo } from '../src/words.ts'

test('merging no logs gives no events', () => {
  assert.deepEqual(mergeLogs([]), [])
})

test('ages round down and never say just now ago', () => {
  assert.equal(age(0, 'short'), 'just now')
  assert.equal(age(60_000, 'short'), '1m')
  assert.equal(age(3_600_000, 'short'), '1h')
  assert.equal(age(86_400_000, 'long'), '1 day')
  assert.equal(ageAgo(0), 'just now')
  assert.equal(ageAgo(120_000), '2 min ago')
})
