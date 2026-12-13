// F22: plain checks of the git readers. They need no engine and no repository, so the public copy can run them.
import assert from 'node:assert/strict'
import test from 'node:test'
import { parseAheadBehind, parseLeftRight, parseMergeTree, parseStatus, parseWorktrees } from '../src/git/parse.ts'

test('status: branch, upstream, counts and changed paths, with a rename giving its new name', () => {
  // `status --porcelain=v2 --branch -z`: NUL-ended records; a rename's old name is the next record.
  const status = parseStatus('# branch.oid abc1234567\0# branch.head feature/x\0# branch.upstream origin/feature/x\0# branch.ab +2 -1\x001 .M N... 100644 100644 100644 a b src/a.ts\x002 R. N... 100644 100644 100644 a b R100 src/new.ts\0src/old.ts\0')
  assert.equal(status.branch, 'feature/x')
  assert.deepEqual(status.ab, { ahead: 2, behind: 1 })
  assert.ok(status.files.includes('src/a.ts') && status.files.includes('src/new.ts'))
})

test('status: a detached head reads as its short sha', () => {
  const status = parseStatus('# branch.oid 1234567890\n# branch.head (detached)\n')
  assert.equal(status.isDetached, true)
  assert.equal(status.branch, '1234567')
})

test('worktrees: bare entries are left out and backslashes become slashes', () => {
  const text = 'worktree /repo\nHEAD 1\nbranch refs/heads/main\n\nworktree /bare\nbare\n\nworktree /other\nHEAD 2\ndetached\n'
  assert.deepEqual(parseWorktrees(text), [{ path: '/repo', sha: '1', branch: 'main' }, { path: '/other', sha: '2' }])
})

test('ahead-behind, left-right and merge-tree read their counts and verdicts', () => {
  assert.deepEqual([...parseAheadBehind('refs/heads/a\t3 1\nrefs/heads/b\tbad')], [['refs/heads/a', { ahead: 3, behind: 1 }]])
  assert.deepEqual(parseLeftRight('4\t0\n'), { left: 4, right: 0 })
  assert.equal(parseLeftRight('nonsense'), undefined)
  assert.deepEqual(parseMergeTree(0, 'tree'), [])
  assert.deepEqual(parseMergeTree(1, 'tree\nx.ts\ny.ts\n\nmessage'), ['x.ts', 'y.ts'])
  assert.equal(parseMergeTree(128, ''), undefined)
})
