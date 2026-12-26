// Run only on a fresh, private emulator, after check-auth. No browser storage.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { initializeApp, deleteApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import { Bytes, doc, getDocFromServer, serverTimestamp, setDoc, terminate, writeBatch } from 'firebase/firestore'
import {
  confirmed, connectTestStorage, createAutoSync, createMarginSync, dailyFixture, emptyData, memory, openReviewDevice, owner,
  prepareBackupForRestore, restoreBackupValues, task,
} from './sync-fixtures.mjs'
import { edit, edits, sample } from './delta-fixtures.mjs'

const projectId = 'demo-margin-auth'
async function device(name, mode) {
  const app = initializeApp({ projectId, appId: projectId, apiKey: projectId }, name)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9199', { disableWarnings: true })
  await signInWithEmailAndPassword(auth, owner + '@example.test', 'test-only-' + owner)
  const link = connectTestStorage(app, mode)
  after(async () => { await terminate(link.db); await deleteApp(app) })
  return link
}

const keys = {
  entry: 'entry', tasks: 'tasks', courses: 'courses', timetableSettings: 'timetable-settings',
  loosePlans: 'loose-plans', weeklySchedules: 'weekly-schedules', fiveMinuteStarts: 'five-minute-starts',
  dailyRecords: 'daily-records', habits: 'habits', habitRecords: 'habit-records',
}
const noop = () => {}
const root = 'marginDelta/' + owner
const get = async (db, path) => (await getDocFromServer(doc(db, path))).data()
const denied = promise => assert.rejects(promise, { code: 'permission-denied' })

test('自動同期で5年分の全10種類を2端末に反映し、再接続・競合・停止を確認', { timeout: 150000 }, async t => {
  const a = await device('auto-a', 'delta')
  const b = await device('auto-b', 'delta')
  let expected = sample(5)
  await a.remote.commit(await a.remote.read(), expected, noop, 'restore')
  async function open(link, name) {
    const d = openReviewDevice(memory(), name, { length: 0 })
    const sync = createMarginSync(d.local, d.journal, owner, link.remote)
    await (await sync.preview()).apply(confirmed)
    const auto = createAutoSync({
      ...d, sync, watch: link.remote.watch, delay: 80, editing: () => false,
      refresh: noop, recover: noop,
    })
    t.after(auto.dispose)
    auto.start()
    auto.enable(true)
    return { ...d, sync, auto }
  }
  const first = await open(a, 'delta-full')
  const second = await open(b, 'delta-empty')
  async function until(d, phase, entry) {
    for (let i = 0; i < 400; i++) {
      if (d.auto.snapshot().phase === phase && d.local.getItem('margin-entry') === entry) return
      await sleep(80)
    }
    assert.fail('想定した状態に到達しませんでした ' + d.auto.snapshot().phase)
  }
  await until(first, 'current', expected.entry)
  await until(second, 'current', expected.entry)
  const start = first.sync.status().revision
  const before = { ...b.traffic }
  const sent = a.traffic.upload
  for (const field of Object.keys(keys)) {
    expected = edit(expected, edits.indexOf(field))
    first.local.setItem('margin-' + keys[field], field === 'entry' ? expected.entry :
      JSON.stringify(field === 'fiveMinuteStarts' ? { counts: expected[field], activeTimer: null } : expected[field]))
  }
  await until(second, 'current', expected.entry)
  assert.equal(second.sync.status().revision, start + 1)
  assert.deepEqual(second.sync.currentData(), expected)
  assert.ok(b.traffic.download - before.download < 64000)
  t.diagnostic('全10種類の連続保存を1版に集約。本文の送信 ' + (a.traffic.upload - sent) +
    ' B、受信 ' + (b.traffic.download - before.download) + ' B')
  await sleep(400)
  const idle = [a.traffic.reads, b.traffic.reads]
  await sleep(450)
  assert.deepEqual([a.traffic.reads, b.traffic.reads], idle)
  second.auto.environment(false, true)
  second.local.setItem('margin-entry', '端末B')
  first.local.setItem('margin-entry', '端末A')
  await until(first, 'current', '端末A')
  second.auto.environment(true, true)
  await until(second, 'conflict', '端末B')
  assert.equal((await b.remote.read()).data.entry, '端末A')
  first.auto.enable(false)
  first.local.setItem('margin-entry', '停止後')
  await sleep(300)
  assert.equal((await b.remote.read()).data.entry, '端末A')
})

test('差分の一括確定、部分更新拒否、長期離脱、削除と履歴破棄', { timeout: 60000 }, async () => {
  const { remote, db } = await device('delta-guard', 'delta')
  const b = await device('delta-late', 'delta')
  const start = { ...emptyData(), tasks: [task('one'), task('two')] }
  const log = root + '/changes/current'
  const write = async data => remote.commit(await remote.read(), data, noop)
  await remote.commit(await remote.read(), start, noop, 'restore')
  const old = await b.remote.read()
  const head = await get(db, root)
  const partial = { ...head, revision: head.revision + 1, updatedAt: serverTimestamp(), hash: 'a'.repeat(64), logHash: 'b'.repeat(64) }
  await denied(setDoc(doc(db, root), partial))
  await denied(setDoc(doc(db, root + '/parts/0'), await get(db, root + '/parts/0')))
  const oversized = writeBatch(db)
  oversized.set(doc(db, root), partial)
  oversized.set(doc(db, log), { revision: partial.revision, hash: partial.logHash, payload: Bytes.fromUint8Array(new Uint8Array(64001)) })
  await denied(oversized.commit())
  for (let i = 1; i <= 33; i++) {
    await write({ ...start, entry: '更新' + i })
    const h = await get(db, root)
    assert.equal(h.revision - h.base, i % 16)
    assert.equal(!!await get(db, log), !!(i % 16))
  }
  await denied(setDoc(doc(db, log), await get(db, log)))
  await assert.rejects(b.remote.commit(old, start, noop))
  const latest = await b.remote.read(old)
  assert.equal(latest.data.entry, '更新33')
  await write({ ...start, entry: '更新33', tasks: [task('two')] })
  assert.equal(await get(db, log), undefined)
  assert.deepEqual((await b.remote.read(latest)).data.tasks, [task('two')])
  const expected = await remote.read()
  const attempts = await Promise.allSettled([remote, b.remote].map((r, i) =>
    r.commit(expected, { ...expected.data, entry: '同時' + i }, noop)))
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1)
  assert.equal((await remote.read()).revision, expected.revision + 1)
})

test('9分割の全体保存と縮小、JSON復元後の全体保存', async () => {
  const a = await device('delta-large', 'delta')
  const b = await device('delta-large-b', 'delta')
  const log = root + '/changes/current'
  const last = root + '/parts/8'
  const large = { ...emptyData(), dailyRecords: dailyFixture() }
  await a.remote.commit(await a.remote.read(), large, noop)
  const before = await b.remote.read()
  assert.equal((await get(a.db, root)).parts.length, 9)
  await a.remote.commit(before, { ...large, entry: '変更' }, noop)
  assert.ok(await get(a.db, log))
  const small = { ...emptyData(), entry: '復元前' }
  await a.remote.commit(await a.remote.read(), small, noop)
  assert.equal(await get(a.db, log), undefined)
  assert.equal(await get(a.db, last), undefined)
  assert.deepEqual((await b.remote.read(before)).data, small)

  const { sender, apply, local } = pair(a, b)
  await apply(sender)
  const backup = prepareBackupForRestore({ version: 1, createdAt: '2026-01-01T00:00:00.000Z', ...small, entry: '復元後' })
  assert.ok(backup.data)
  const values = Object.entries(keys).map(([field, key]) => ({
    key: 'margin-' + key,
    value: field === 'entry' ? backup.data.entry : JSON.stringify(field === 'fiveMinuteStarts'
      ? { counts: backup.data[field], activeTimer: null } : backup.data[field]),
  }))
  assert.equal(restoreBackupValues(values, local).status, 'success')
  await (await sender.preview()).apply({ ...confirmed, restoredBackup: true })
  assert.equal(await get(a.db, log), undefined)
  assert.equal((await b.remote.read()).data.entry, '復元後')
})

function pair(a, b) {
  const local = memory()
  const sender = createMarginSync(local, memory(), owner, a.remote)
  const receiver = createMarginSync(memory(), memory(), owner, b.remote)
  async function apply(sync) { await (await sync.preview()).apply(confirmed) }
  return { sender, receiver, local, apply }
}

async function measure(mode, years, t) {
  const a = await device(mode + years + 'a', mode)
  const b = await device(mode + years + 'b', mode)
  const { sender, receiver, local, apply } = pair(a, b)
  let expected = sample(years)
  await a.remote.commit(await a.remote.read(), expected, noop, 'restore')
  await apply(sender)
  await apply(receiver)
  const total = () => Object.fromEntries(Object.keys(a.traffic).map(k => [k, a.traffic[k] + b.traffic[k]]))
  const before = total()
  await sender.preview()
  const idle = total().download - before.download
  const initial = total()
  for (const [i, field] of edits.entries()) {
    expected = edit(expected, i)
    if (field === 'entry') local.setItem('margin-entry', expected.entry)
    else local.put('margin-' + keys[field], field === 'fiveMinuteStarts'
      ? { activeTimer: null, counts: expected[field] } : expected[field])
    await apply(sender)
    await apply(receiver)
    assert.ok(JSON.stringify(receiver.currentData()) === JSON.stringify(expected), field + ' 受信不一致')
    assert.ok(JSON.stringify(sender.currentData()) === JSON.stringify(expected), field + ' 送信不一致')
  }
  const result = total()
  for (const k of Object.keys(result)) result[k] -= initial[k]
  t.diagnostic(JSON.stringify({ mode, years, idle, ...result }))
  return { idle, ...result }
}

for (const years of [1, 3, 5]) test(years + '年分・全10種類を2端末で16回同期', { timeout: 600000 }, async t => {
  const full = await measure('full', years, t)
  const delta = await measure('delta', years, t)
  assert.equal(delta.idle, 0)
  assert.ok(full.idle > 0)
  assert.ok(delta.download < full.download / 10)
  assert.ok(delta.upload < full.upload / 5)
  assert.ok(delta.reads < full.reads && delta.writes < full.writes)
  assert.equal(delta.deletes, 1)
})
