import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  confirmed, createAutoSync, createMarginSync, dailyFixture, emptyData, memory, openReviewDevice, owner, task, timer,
} from './sync-fixtures.mjs'

const entry = 'margin-entry'
const tasks = 'margin-tasks'

async function setup(t, initial = true) {
  const store = memory()
  const d = openReviewDevice(store, 'delta-empty', { length: 0 })
  let cloud = { revision: 1, data: { ...emptyData(), entry: '初期' } }
  let listener
  let writes = 0
  let reads = 0
  const options = {
    editing: () => false,
    refresh: () => {},
    recover: () => {},
  }
  function update(patch) {
    cloud = { revision: cloud.revision + 1, data: { ...cloud.data, ...patch } }
    listener?.(cloud.revision)
  }
  const remote = {
    async read() { reads++; return structuredClone(cloud) },
    async commit(expected, next, check) {
      check()
      assert.equal(expected.revision, cloud.revision)
      writes++
      update(next)
    },
    watch(fn) {
      assert.equal(listener, undefined)
      listener = fn
      return () => { listener = undefined }
    },
  }
  function start(device) {
    const sync = createMarginSync(device.local, device.journal, owner, remote)
    const auto = createAutoSync({ ...device, sync, delay: 5, watch: remote.watch,
      refresh: fields => options.refresh(fields), editing: () => options.editing(), recover: () => options.recover() })
    t.after(() => auto.dispose())
    return { auto, sync }
  }
  const { auto, sync } = start(d)
  if (initial) await (await sync.preview()).apply(confirmed)
  auto.start()
  if (initial) auto.enable(true)
  return { ...d, store, sync, auto, remote, options, update, start,
    phase: () => auto.snapshot().phase, reads: () => reads, writes: () => writes, cloud: () => cloud.data }
}

test('初回は比較と同意が必須。オフ、手動確認、非表示中は自動で書かない', async t => {
  const a = await setup(t, false)
  a.auto.enable(true)
  assert.equal(a.phase(), 'initial')
  assert.equal(a.reads(), 0)
  await (await a.sync.preview()).apply(confirmed)
  a.auto.enable(true)
  assert.ok(a.auto.beginManual())
  a.local.setItem(entry, '手動確認中')
  await sleep(30)
  assert.equal(a.writes(), 0)
  a.auto.endManual()
  a.auto.environment(true, false)
  await sleep(30)
  assert.equal(a.writes(), 0)
  a.auto.environment(true, true)
  await sleep(30)
  assert.equal(a.cloud().entry, '手動確認中')
  a.auto.enable(false)
  a.local.setItem(entry, '停止中')
  await sleep(30)
  assert.equal(a.writes(), 1)
})

test('連続保存をまとめ、受信と自分の通知では再送せず、タイマーは共有しない', async t => {
  const a = await setup(t)
  for (let n = 1; n <= 25; n++) a.local.setItem(entry, String(n))
  await sleep(40)
  assert.equal(a.writes(), 1)
  assert.equal(a.cloud().entry, '25')
  const idle = a.reads()
  a.local.setItem(entry, '25')
  await sleep(30)
  assert.equal(a.reads(), idle)
  a.local.setItem('margin-five-minute-starts', JSON.stringify({ counts: [], activeTimer: timer }))
  await sleep(30)
  assert.equal(a.reads(), idle)
  assert.equal(a.writes(), 1)
  assert.deepEqual(a.cloud().fiveMinuteStarts, [])
  a.update({ tasks: [task('t')] })
  await sleep(40)
  assert.equal(a.phase(), 'current')
  assert.equal(a.writes(), 1)
  assert.deepEqual(JSON.parse(a.local.getItem(tasks)), [task('t')])
})

test('編集中に受信を保留し、入力を保存後に再比較。競合時は両方を維持', async t => {
  const a = await setup(t)
  a.options.editing = () => true
  a.update({ entry: '相手' })
  await sleep(30)
  assert.equal(a.phase(), 'editing')
  assert.equal(a.local.getItem(entry), '初期')
  a.local.setItem(entry, 'こちら')
  a.options.editing = () => false
  a.auto.editorClosed()
  await sleep(40)
  assert.equal(a.phase(), 'conflict')
  assert.equal(a.cloud().entry, '相手')
  assert.equal(a.local.getItem(entry), 'こちら')
  assert.ok(a.auto.beginManual())
  const preview = await a.sync.preview()
  await preview.apply({ confirmed: true, choices: new Map([[preview.conflicts[0].key, 'cloud']]) })
  a.auto.endManual()
  await sleep(30)
  assert.equal(a.phase(), 'current')
  assert.equal(a.local.getItem(entry), '相手')
})

test('オフライン変更と自動設定を再起動後に回収。復旧後は自動再送しない', async t => {
  const a = await setup(t)
  a.auto.environment(false, true)
  a.local.setItem(entry, '圏外')
  a.update({ tasks: [task('a')] })
  a.auto.dispose()
  const b = openReviewDevice(a.store, 'delta-empty', { length: 0 })
  const { auto, sync } = a.start(b)
  auto.start(false, true)
  assert.equal(auto.snapshot().phase, 'offline')
  auto.environment(true, true)
  await sleep(40)
  assert.equal(a.cloud().entry, '圏外')
  assert.deepEqual(sync.currentData().tasks, [task('a')])
  assert.ok(auto.beginManual())
  sync.restoreLocal()
  auto.endManual()
  await sleep(30)
  assert.equal(auto.snapshot().phase, 'initial')
  assert.equal(b.local.getItem(tasks), null)
  assert.equal(a.writes(), 1)
})

test('送信応答喪失・端末の部分反映を自動で再試行しない', async t => {
  const a = await setup(t)
  const commit = a.remote.commit
  a.remote.commit = async (...args) => { await commit(...args); throw new Error('仮の中断') }
  a.local.setItem(entry, '確定待ち')
  await sleep(40)
  assert.equal(a.phase(), 'confirm')
  assert.equal(a.writes(), 1)
  assert.equal(a.sync.status().uncertain, true)
  const b = await setup(t)
  let interrupted = false
  b.options.recover = () => { interrupted = true }
  const save = b.local.setItem
  b.local.setItem = (key, text) => {
    if (key === tasks) throw new Error('中断')
    save(key, text)
  }
  b.update({ entry: '相手', tasks: [task('x')] })
  await sleep(40)
  assert.ok(interrupted)
  assert.ok(b.interrupted())
  assert.equal(b.phase(), 'recovery')
  assert.equal(b.writes(), 0)
})

test('容量不足、破損、上限超過を送信前に停止', async t => {
  for (const phase of ['capacity', 'failed', 'limit']) {
    const a = await setup(t)
    a.local.setItem(entry, '変更')
    if (phase === 'capacity') a.store.setItem = () => { throw new DOMException('不足', 'QuotaExceededError') }
    if (phase === 'failed') a.local.setItem(tasks, '{')
    if (phase === 'limit') a.local.setItem('margin-daily-records', JSON.stringify(dailyFixture(134)))
    await sleep(40)
    assert.equal(a.phase(), phase)
    assert.equal(a.local.getItem(entry), '変更')
    assert.equal(a.writes(), 0)
  }
})

test('比較中の再編集は新しい内容で再比較し、ログアウト時は遅い応答を破棄', async t => {
  for (const logout of [false, true]) {
    const a = await setup(t)
    const read = a.remote.read
    let resume
    a.remote.read = () => new Promise(resolve => { resume = () => resolve(read()) })
    a.local.setItem(entry, '古い')
    await sleep(30)
    assert.equal(a.auto.beginManual(), false)
    a.local.setItem(entry, '新しい')
    if (logout) a.auto.dispose()
    a.remote.read = read
    resume()
    await sleep(40)
    assert.equal(a.cloud().entry, logout ? '初期' : '新しい')
    assert.equal(a.writes(), logout ? 0 : 1)
  }
})
