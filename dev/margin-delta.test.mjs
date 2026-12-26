import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  appendDelta, checkedData, dataDigest, decodeLog, digest, emptyData, memory, openReviewDevice, replay, task,
} from './sync-fixtures.mjs'
import { edit, edits, sample } from './delta-fixtures.mjs'

const copy = data => ({ data: checkedData(data), revision: 1 })
const first = copy({ ...emptyData(), tasks: [task('a'), task('b')] })
async function append(previous, next, log = []) {
  return appendDelta(log, previous, next, await dataDigest(previous.data), await dataDigest(next))
}

test('10種類を順番に再生し、途中の版からも同じ結果になる。16回目は全体保存', async () => {
  const start = copy(sample(1))
  let current = start
  let middle
  let log = []
  for (let i = 0; i < edits.length; i++) {
    const data = edit(current.data, i)
    const delta = await append(current, data, log)
    if (i === 15) {
      assert.equal(delta, null)
      break
    }
    current = { revision: current.revision + 1, data }
    if (i === 6) middle = current
    log = await decodeLog(delta.bytes, await digest(delta.bytes), 1, current.revision, await dataDigest(data))
    assert.deepEqual(Object.keys(log.at(-1).changes), [edits[i]])
  }
  for (const base of [start, middle]) {
    assert.deepEqual(await replay(base, log, await dataDigest(current.data)), current)
  }
})

test('削除・並べ替え・64KB超を全体保存に切り替え、変更はまとめて反映', async () => {
  const data = first.data
  assert.equal(await append(first, { ...data, tasks: data.tasks.slice(1) }), null)
  assert.equal(await append(first, { ...data, tasks: data.tasks.toReversed() }), null)
  const large = copy(sample(1))
  const next = structuredClone(large.data)
  for (const row of next.dailyRecords.slice(0, 4)) row.insight = '朝'.repeat(10000)
  assert.equal(await append(large, checkedData(next)), null)
  const added = checkedData({ ...data, entry: '追加', tasks: [...data.tasks, task('c')] })
  const delta = await append(first, added)
  assert.deepEqual((await replay(first, delta.entries, await dataDigest(added))).data, added)
  assert.equal(await append(copy(added), data), null)
  const removed = { ...large.data, habits: large.data.habits.slice(1) }
  assert.throws(() => checkedData(removed))
  removed.habitRecords = removed.habitRecords.filter(row => row.habitId !== large.data.habits[0].id)
  assert.equal(await append(large, checkedData(removed)), null)
})

test('変更履歴の欠落、破損、順序違い、不正な項目を拒否し、直前のデータを保持', async () => {
  const next = { ...first.data, entry: '差分' }
  const after = await dataDigest(next)
  const { entries, bytes } = await append(first, next)
  const hash = await digest(bytes)
  await assert.rejects(decodeLog(bytes.slice(0, -1), hash, 1, 2, after))
  await assert.rejects(decodeLog(bytes, hash, 1, 3, after))
  await assert.rejects(decodeLog(bytes, hash, 0, 1, after))
  for (const change of [
    { before: '0'.repeat(64) }, { after: '1'.repeat(64) }, { revision: 4 },
    { changes: { ...entries[0].changes, unexpected: [] } },
    { changes: { tasks: [task('c'), task('c')] } },
    { changes: { habitRecords: [{ id: 'c', habitId: 'absent', date: '2026-05-01' }] } },
  ]) await assert.rejects(replay(first, [{ ...entries[0], ...change }], after))
  assert.equal(first.data.entry, '')
  assert.equal(first.data.tasks.length, 2)
})

test('差分用の仮端末を全件用の保存場所から分離する', () => {
  const storage = memory()
  const device = name => openReviewDevice(storage, name, { length: 0 })
  device('empty').local.setItem('margin-entry', '全件')
  device('delta-empty').local.setItem('margin-entry', '差分')
  assert.equal(device('empty').local.getItem('margin-entry'), '全件')
  assert.equal(device('delta-empty').local.getItem('margin-entry'), '差分')
  assert.equal(device('delta-full').local.getItem('margin-entry'), null)
})
