import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkedData, confirmed, createMarginSync, emptyData, memory, owner, planMarginSync, task, timer } from './sync-fixtures.mjs'

const entry = 'margin-entry'
const tasks = 'margin-tasks'
const counts = 'margin-five-minute-starts'
const saved = (changes, revision = 1) => ({ revision, data: checkedData({ ...emptyData(), ...changes }) })
const initial = saved({ entry: '入口', tasks: [task('元')] })
const quota = () => { throw new DOMException('full', 'QuotaExceededError') }

function setup(cloud = initial) {
  const local = memory()
  const journal = memory()
  const remote = {
    cloud,
    async read() { return remote.cloud },
    async commit(expected, data, check) {
      check()
      assert.deepEqual(expected, remote.cloud)
      remote.cloud = saved(data, (expected?.revision ?? 0) + 1)
    },
  }
  const restart = () => createMarginSync(local, journal, owner, remote)
  const apply = async options => (await restart().preview()).apply(options)
  return { local, journal, remote, restart, apply }
}

test('設定画面の選択を事前表示し、確定まで保存せず、端末と保存先の復旧を個別に判定する', async () => {
  const { local, remote, restart, journal } = setup()
  const sync = restart()
  assert.equal(sync.status().revision, undefined)
  assert.equal(sync.status().canRestoreLocal, false)
  assert.equal(sync.status().canRestoreCloud, false)
  local.setItem(entry, 'この端末')
  local.put(tasks, [task('追加')])
  const preview = await sync.preview()
  assert.ok(preview.initial)
  assert.equal(preview.resolve(new Map()), null)
  const key = preview.conflicts[0].key
  const choices = new Map([[key, 'cloud']])
  const result = preview.resolve(choices)
  assert.equal(result.entry, '入口')
  assert.equal(result.tasks.length, 2)
  assert.equal(preview.resolve(new Map([[key, 'local']])).entry, 'この端末')
  assert.equal(sync.currentData().entry, 'この端末')
  assert.deepEqual(remote.cloud, initial)
  assert.equal(journal.values.size, 0)
  await preview.apply({ ...confirmed, choices })
  assert.deepEqual(sync.currentData(), result)
  assert.deepEqual(remote.cloud.data, result)
  assert.deepEqual(restart().status(), {
    revision: 2, pending: false, interrupted: false, uncertain: false,
    canRestoreLocal: true, canRestoreCloud: true,
  })
  sync.restoreLocal()
  assert.equal(sync.currentData().entry, 'この端末')
  assert.equal(sync.status().canRestoreLocal, false)
  assert.equal(sync.status().canRestoreCloud, true)
  await (await sync.previewCloudRestore()).apply(true)
  assert.equal(sync.status().canRestoreCloud, false)
  assert.deepEqual(remote.cloud.data, initial.data)
})

test('未同期の端末編集や不正なデータを検出し、古い版へ戻す操作を出さない', async () => {
  const { local, restart, apply, remote } = setup()
  local.setItem(tasks, '{')
  assert.throws(() => restart().status())
  local.removeItem(tasks)
  await apply(confirmed)
  local.setItem(entry, '変更')
  assert.ok(restart().status().pending)
  assert.equal(restart().status().canRestoreLocal, false)
  await apply()
  assert.ok(restart().status().canRestoreCloud)
  remote.cloud = saved(remote.cloud.data, remote.cloud.revision + 1)
  await apply()
  assert.equal(restart().status().canRestoreCloud, false)
})

test('双方空なら書き込まない。片側にデータがあれば確認し、同一内容は再送しない', async () => {
  const { local, journal, remote, apply } = setup(null)
  await apply()
  assert.equal(remote.cloud, null)
  assert.equal(journal.values.size, 0)
  local.setItem(entry, '端末')
  await assert.rejects(apply(), /確認/)
  await apply(confirmed)
  await apply()
  assert.deepEqual(remote.cloud, saved({ entry: '端末' }))
})

test('初回の異なる内容は項目単位で選ぶ。片側だけの追加や退避は失わない', async () => {
  const { local, remote, restart } = setup()
  local.put(tasks, [task('別')])
  local.setItem(entry, '別の入口')
  const preview = await restart().preview()
  await assert.rejects(preview.apply(confirmed), /競合/)
  assert.equal(remote.cloud, initial)
  assert.equal(local.getItem(entry), '別の入口')
  await preview.apply({ ...confirmed, choices: new Map([[preview.conflicts[0].key, 'local']]) })
  assert.deepEqual(remote.cloud.data.tasks, [task('元'), task('別')])
  assert.equal(remote.cloud.data.entry, '別の入口')
  assert.deepEqual(restart().previousCopies().cloud, initial)
  restart().restoreLocal()
  assert.deepEqual(local.read(tasks), [task('別')])
  assert.equal(remote.cloud.revision, 2)
})

test('キー消失からの復帰で空データを送らず、確認後に受信。意図した入口の削除は確認付き', async () => {
  const { local, remote, restart, apply } = setup()
  await apply(confirmed)
  local.values.clear()
  assert.deepEqual((await restart().preview()).missing, ['entry', 'tasks'])
  await assert.rejects(apply(), /確認/)
  await apply(confirmed)
  assert.equal(remote.cloud, initial)
  assert.deepEqual(local.read(tasks), initial.data.tasks)
  local.removeItem(entry)
  // A retained tasks key distinguishes this from clearing the entire store.
  await assert.rejects(apply(), /確認/)
  await apply(confirmed)
  assert.equal(remote.cloud.data.entry, '')
})

test('端末・退避・クラウドが壊れている場合、または世代が逆転した場合は停止', async () => {
  const { local, journal, remote, apply } = setup()
  await apply(confirmed)
  local.setItem(tasks, '{')
  await assert.rejects(apply())
  assert.equal(local.getItem(tasks), '{')
  local.put(tasks, initial.data.tasks)
  local.put(counts, { activeTimer: {}, counts: [] })
  await assert.rejects(apply())
  local.removeItem(counts)
  for (const cloud of [null, saved({ entry: '同じ番号で改変' }), { revision: 2, data: {} }]) {
    remote.cloud = cloud
    await assert.rejects(apply())
  }
  remote.cloud = saved({ entry: '二版' }, 2)
  await apply()
  remote.cloud = initial
  await assert.rejects(apply())
  journal.setItem([...journal.values.keys()][0], '{')
  await assert.rejects(apply())
  assert.equal(local.getItem(entry), '二版')
})

test('同期前の退避が容量不足のときは送信も受信もしない', async () => {
  const { journal, local, remote, apply } = setup()
  local.put(tasks, [task('新規')])
  journal.setItem = quota
  await assert.rejects(apply(confirmed), { name: 'QuotaExceededError' })
  assert.equal(remote.cloud, initial)
  assert.equal(local.getItem(entry), null)
  assert.deepEqual(local.read(tasks), [task('新規')])
})

test('入口しかない端末を初期化しても、確認でクラウドから入口を復元する', async () => {
  const { local, remote, apply } = setup(saved({ entry: '入口' }))
  await apply(confirmed)
  local.values.clear()
  await assert.rejects(apply(), /確認/)
  await apply(confirmed)
  assert.equal(local.getItem(entry), '入口')
  assert.equal(remote.cloud.revision, 1)
})

test('クラウドの復旧は送信直後の版だけ許可し、別端末の変更を戻さない', async () => {
  const { local, remote, restart, apply } = setup()
  await apply(confirmed)
  await assert.rejects(restart().previewCloudRestore())
  local.setItem(entry, '送信')
  await apply()
  const undo = await restart().previewCloudRestore()
  assert.deepEqual(undo.previous, initial)
  remote.cloud = saved({ entry: '別' }, 3)
  await assert.rejects(restart().previewCloudRestore(), /確認/)
  assert.equal(remote.cloud.data.entry, '別')
})

test('端末への途中書き込みの失敗で巻き戻す。巻き戻しも失敗した場合は次回に復旧', async () => {
  for (const failRollback of [false, true]) {
    const { local, remote, restart, apply } = setup()
    local.setItem(entry, '')
    local.setItem('unrelated', '維持')
    const set = local.setItem
    let count = 0
    local.setItem = (key, value) => {
      if (++count === 2 || (count > 2 && failRollback)) quota()
      set(key, value)
    }
    await assert.rejects(apply(confirmed), failRollback ? /完全には/ : /元のデータ/)
    assert.equal(local.getItem(entry), failRollback ? '入口' : '')
    assert.equal(remote.cloud, initial)
    await assert.rejects(apply(), /復旧/)
    assert.ok(restart().status().interrupted)
    assert.ok(restart().status().canRestoreLocal)
    assert.equal(restart().status().canRestoreCloud, false)
    local.setItem = set
    restart().restoreLocal()
    assert.equal(local.getItem(entry), '')
    assert.equal(local.getItem(tasks), null)
    assert.equal(local.getItem('unrelated'), '維持')
  }
})

test('最終確定の保存失敗を再起動後に復旧し、後続の編集があれば巻き戻さない', async () => {
  const { local, journal, restart, apply } = setup()
  const set = journal.setItem
  journal.setItem = (key, value) => {
    if (!JSON.parse(value).applying) {
      journal.setItem = set
      quota()
    }
    set(key, value)
  }
  await assert.rejects(apply(confirmed))
  assert.equal(local.getItem(entry), '入口')
  await assert.rejects(apply(), /復旧/)
  restart().restoreLocal()
  assert.equal(local.getItem(entry), null)
  await apply(confirmed)
  local.setItem(entry, '次の編集')
  assert.throws(() => restart().restoreLocal(), /確認/)
  assert.equal(local.getItem(entry), '次の編集')
})

test('確認後の端末変更と送信直前の変更を検出する', async () => {
  const { local, remote, restart, apply } = setup()
  const pending = await restart().preview()
  local.setItem(entry, '編集')
  await assert.rejects(pending.apply(confirmed), /確認/)
  local.removeItem(entry)
  local.put(tasks, [task('次')])
  remote.commit = async (_, __, check) => { local.setItem(entry, '直前'); check() }
  await assert.rejects(apply(confirmed), /確認/)
  assert.equal(remote.cloud, initial)
  assert.equal(local.getItem(entry), '直前')
})

test('送信後に応答を失っても圏外での再編集を保護し、重複送信しない', async () => {
  const { local, remote, restart, apply } = setup()
  await apply(confirmed)
  const commit = remote.commit
  remote.commit = async (...args) => { await commit(...args); throw new Error('切断') }
  local.setItem(entry, '変更')
  await assert.rejects(apply(), /切断/)
  remote.commit = commit
  local.setItem(entry, '入口')
  const pending = await restart().preview()
  assert.ok(pending.uncertain)
  assert.ok(restart().status().uncertain)
  assert.equal(restart().status().canRestoreCloud, false)
  await assert.rejects(pending.apply(), /確認/)
  await pending.apply(confirmed)
  assert.equal(remote.cloud.data.entry, '入口')
  await apply()
  assert.equal(remote.cloud.revision, 3)
})

const now = '2026-01-01T00:00:00.000Z'
const habit = { id: 'h', name: '本', steps: { 1: '開く', 2: '読む', 3: '読み切る' },
  frequency: 'daily', weekdays: [], trigger: '', status: 'active', createdAt: now, updatedAt: now }
const record = { id: 'r', habitId: 'h', date: timer.date, habitName: '本', result: 2,
  selectedContent: '読む', createdAt: now, updatedAt: now }
const day = date => ({ date, insight: '記録', loosePlans: [], createdAt: now, updatedAt: now,
  screenTimeMinutes: null, unintendedMinutes: null })

test('同じ日の別IDの習慣実績は競合。日別記録は別日を残し、競合の片方だけ選んでも未確定', () => {
  const base = saved({ habits: [habit] })
  const left = saved({ habits: [habit], habitRecords: [record], dailyRecords: [day(timer.date), day('2026-01-02')] })
  const right = saved({ habits: [habit], habitRecords: [{ ...record, id: 'r2', result: 'rest', selectedContent: null }],
    dailyRecords: [{ ...day(timer.date), insight: '別' }, day('2026-01-03')] }, 2)
  const { conflicts } = planMarginSync(base, left.data, right)
  assert.deepEqual(conflicts.map(c => c.field), ['habitRecords', 'dailyRecords'])
  const choices = new Map([[conflicts[0].key, 'cloud']])
  assert.equal(planMarginSync(base, left.data, right, choices).next, null)
  choices.set(conflicts[1].key, 'local')
  const { next } = planMarginSync(base, left.data, right, choices)
  assert.deepEqual(next.habitRecords, right.data.habitRecords)
  assert.equal(next.dailyRecords.length, 3)
  assert.equal(next.dailyRecords[0].insight, '記録')
})

test('習慣削除と別端末の新規実績はまとめて選択。片側だけの削除は反映', () => {
  const base = saved({ habits: [habit] })
  const right = saved({ habits: [habit], habitRecords: [record] }, 2)
  const { conflicts } = planMarginSync(base, emptyData(), right)
  assert.equal(conflicts.length, 1)
  for (const side of ['local', 'cloud']) {
    const { next } = planMarginSync(base, emptyData(), right, new Map([[conflicts[0].key, side]]))
    assert.deepEqual(next, side === 'local' ? emptyData() : right.data)
  }
  assert.deepEqual(planMarginSync(initial, saved({ entry: '入口' }).data,
    saved({ entry: '別', tasks: initial.data.tasks }, 2)).next.tasks, [])
})
