// Emulator-only. No app config, account secrets, localStorage, or files.
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { initializeApp, deleteApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth'
import { disableNetwork, doc, enableNetwork, getDocFromServer, terminate } from 'firebase/firestore'
import {
  checkedData, confirmed, connectTestStorage, createMarginSync, dailyFixture, emptyData, memory, openReviewDevice, owner, task, timer,
} from './sync-fixtures.mjs'

const projectId = 'demo-margin-auth'
async function device(name, mode) {
  const app = initializeApp({ projectId, appId: projectId, apiKey: projectId }, name)
  const auth = getAuth(app)
  connectAuthEmulator(auth, 'http://127.0.0.1:9199', { disableWarnings: true })
  assert.throws(() => connectTestStorage(app), /本人確認/)
  const login = await signInWithEmailAndPassword(auth, owner + '@example.test', 'test-only-' + owner)
  assert.equal(login.user.uid, owner)
  const { db, remote } = connectTestStorage(app, mode)
  after(async () => { await terminate(db); await deleteApp(app) })
  const local = memory()
  let journal = memory()
  const sync = () => createMarginSync(local, journal, owner, remote)
  function reload() {
    journal = memory(JSON.parse(JSON.stringify([...journal.values])))
    const entries = JSON.parse(JSON.stringify([...local.values]))
    local.values.clear()
    for (const [key, value] of entries) local.setItem(key, value)
  }
  return { db, remote, local, reload, sync }
}

const tasks = 'margin-tasks'
const entry = 'margin-entry'
const counts = 'margin-five-minute-starts'
for (const mode of ['full', 'delta']) test(mode + ' 架空の2端末で初回・圏外・競合・復旧を確認', { timeout: 90000 }, async t => {
  const a = await device(mode + 'A', mode)
  const b = await device(mode + 'B', mode)
  const originalDashboard = (await getDocFromServer(doc(a.db, 'dashboards', owner))).data()
  // Tests may follow 2-B in the same ephemeral emulator. Only replace that fixture.
  const previous = await a.remote.read()
  if (previous) await a.remote.commit(previous, checkedData({ ...emptyData(), entry: '初回' }), () => {})
  a.local.setItem(entry, '初回')
  a.local.put(tasks, [task('共通')])
  a.local.put(counts, { counts: [], activeTimer: timer })
  const sync = async device => (await device.sync().preview()).apply()
  await t.test('初回は確認まで無変更、空端末は保存済み内容を受信', async () => {
    const first = await a.sync().preview()
    assert.ok(first.needsConfirmation)
    await assert.rejects(first.apply(), /確認/)
    assert.deepEqual(await a.remote.read(), first.cloud)
    await first.apply(confirmed)
    const blank = await b.sync().preview()
    await assert.rejects(blank.apply(), /確認/)
    await blank.apply(confirmed)
    assert.deepEqual(b.local.read(tasks), [task('共通')])
    assert.equal(b.local.getItem(counts), null)
    assert.deepEqual(a.local.read(counts).activeTimer, timer)
  })
  await t.test('通信遮断・保存文字列からの再構築・再接続後に別々の追加を両方保持', async () => {
    await disableNetwork(a.db)
    a.local.put(tasks, [task('共通'), task('圏外')])
    await assert.rejects(a.sync().preview(), { code: 'unavailable' })
    b.local.put(tasks, [task('共通'), task('オンライン')])
    b.local.put(counts, { counts: [{ date: timer.date, count: 2 }], activeTimer: null })
    await sync(b)
    a.reload()
    assert.equal(a.local.read(tasks)[1].id, '圏外')
    await enableNetwork(a.db)
    await sync(a)
    await sync(b)
    assert.deepEqual(a.local.read(tasks), [task('共通'), task('オンライン'), task('圏外')])
    assert.deepEqual(b.local.read(tasks), a.local.read(tasks))
    assert.deepEqual(a.local.read(counts), { counts: [{ date: timer.date, count: 2 }], activeTimer: timer })
    assert.ok(!JSON.stringify(await a.remote.read()).includes(timer.content))
  })
  await t.test('同じ課題の編集と削除、入口の同時変更は個別に選択', async () => {
    a.local.put(tasks, [...a.local.read(tasks).slice(1), task('追加')])
    a.local.setItem(entry, 'A')
    b.local.put(tasks, [task('共通', '編集'), ...b.local.read(tasks).slice(1)])
    b.local.setItem(entry, 'B')
    await sync(b)
    const pending = await a.sync().preview()
    assert.deepEqual(pending.conflicts.map(c => c.field), ['entry', 'tasks'])
    await assert.rejects(pending.apply(), /競合/)
    assert.equal(a.local.getItem(entry), 'A')
    assert.equal((await b.remote.read()).data.entry, 'B')
    const choices = new Map(pending.conflicts.map(c => [c.key, c.field === 'entry' ? 'local' : 'cloud']))
    await pending.apply({ choices })
    await sync(b)
    assert.equal(b.local.getItem(entry), 'A')
    assert.deepEqual(b.local.read(tasks), [task('共通', '編集'), task('オンライン'), task('圏外'), task('追加')])
    assert.equal(a.sync().previousCopies().cloud.data.entry, 'B')
  })
  await t.test('確認後の別端末の更新を拒否、端末だけを復旧、ダッシュボードは不変', async () => {
    const old = await a.sync().preview()
    const undo = await a.sync().previewCloudRestore()
    b.local.setItem(entry, '新しい内容')
    await sync(b)
    await assert.rejects(undo.apply(true), /確認後/)
    await assert.rejects(old.apply(), /確認/)
    await sync(a)
    assert.equal(a.local.getItem(entry), '新しい内容')
    a.sync().restoreLocal()
    assert.equal(a.local.getItem(entry), 'A')
    assert.equal((await b.remote.read()).data.entry, '新しい内容')
    assert.ok((await a.sync().preview()).needsConfirmation)
    assert.deepEqual((await getDocFromServer(doc(b.db, 'dashboards', owner))).data(), originalDashboard)
  })
  await t.test('送信直前のクラウドの内容を確認し、新しい版として復旧する', async () => {
    const undo = await b.sync().previewCloudRestore()
    await assert.rejects(undo.apply(false), /確認/)
    await undo.apply(true)
    assert.deepEqual(await a.remote.read(), { revision: undo.current.revision + 1, data: undo.previous.data })
    assert.equal(b.local.getItem(entry), '新しい内容')
    assert.ok((await b.sync().preview()).needsConfirmation)
    b.sync().restoreLocal()
    assert.equal(b.local.getItem(entry), '新しい内容')
  })
  await t.test('再起動後に送信と復旧の結果を再確認し、保存先の版を二重に進めない', async () => {
    const storage = memory()
    const restart = (link = a.remote) => {
      const d = openReviewDevice(storage, 'empty', { length: 0 })
      return { local: d.local, sync: createMarginSync(d.local, d.journal, owner, link) }
    }
    const disconnect = {
      read: a.remote.read,
      async commit(...args) {
        await a.remote.commit(...args)
        throw new Error('応答を受け取る前に終了')
      },
    }
    const before = await a.remote.read()
    await (await restart().sync.preview()).apply(confirmed)
    assert.ok(restart().sync.status().canRestoreLocal)
    restart().local.setItem(entry, '再起動テスト')
    await assert.rejects((await restart(disconnect).sync.preview()).apply(), /終了/)
    assert.ok(restart().sync.status().uncertain)
    await (await restart().sync.preview()).apply(confirmed)
    assert.equal((await a.remote.read()).revision, before.revision + 1)
    await assert.rejects((await restart(disconnect).sync.previewCloudRestore()).apply(true), /終了/)
    assert.equal(await restart().sync.checkCloudRestore(), true)
    assert.deepEqual(await b.remote.read(), { revision: before.revision + 2, data: before.data })
    assert.equal(restart().local.getItem(entry), '再起動テスト')
    assert.deepEqual((await getDocFromServer(doc(b.db, 'dashboards', owner))).data(), originalDashboard)
  })
  await t.test('約4MBを送受信し、再起動後に端末・保存先を個別に復旧。別端末の古い比較は拒否', async () => {
    const before = await a.remote.read()
    const storage = memory()
    function open(name, remote) {
      const d = openReviewDevice(storage, name, { length: 0 })
      return { local: d.local, sync: createMarginSync(d.local, d.journal, owner, remote) }
    }
    const first = () => open('full', a.remote)
    const second = () => open('empty', b.remote)
    await (await first().sync.preview()).apply(confirmed)
    await (await second().sync.preview()).apply(confirmed)
    const outdated = await second().sync.preview()
    const records = dailyFixture()
    first().local.setItem('margin-daily-records', JSON.stringify(records))
    await (await first().sync.preview()).apply()
    await assert.rejects(outdated.apply(confirmed), /確認後/)
    await (await second().sync.preview()).apply()
    assert.ok(JSON.stringify(second().sync.currentData().dailyRecords) === JSON.stringify(records))
    assert.equal(second().sync.status().revision, before.revision + 1)
    second().sync.restoreLocal()
    assert.deepEqual(second().sync.currentData(), before.data)
    assert.equal((await b.remote.read()).data.dailyRecords.length, records.length)
    await (await first().sync.previewCloudRestore()).apply(true)
    assert.deepEqual(await b.remote.read(), { revision: before.revision + 2, data: before.data })
    assert.equal(first().sync.currentData().dailyRecords.length, records.length)
    assert.deepEqual((await getDocFromServer(doc(b.db, 'dashboards', owner))).data(), originalDashboard)
  })
})
