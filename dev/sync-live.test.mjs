import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  beforeBackupRestore, confirmed, createMarginSync, dailyFixture, memory,
  openSyncDevice, owner, registerRestoreGuard, saveStoredText, task,
} from './sync-fixtures.mjs'

function fixture() {
  const local = memory()
  let saved = null
  const remote = {
    async read() { return structuredClone(saved) },
    async commit(previous, data, check) {
      check()
      assert.deepEqual(saved, previous)
      saved = { revision: (previous?.revision ?? 0) + 1, data: structuredClone(data) }
    },
  }
  function start() {
    const controller = new AbortController()
    const device = openSyncDevice(local, 'demo', owner, controller.signal)
    const sync = createMarginSync(local, device.journal, device.account, remote)
    return { device, sync, controller }
  }
  return { start, local, remote }
}

test('端末の初回は送信なし。退避と自動同期の選択は再起動後も本人だけが使用', async () => {
  const { local, start, remote } = fixture()
  local.put('margin-daily-records', dailyFixture(12))
  const { device, sync, controller } = start()
  assert.equal(device.automatic(), false)
  const plan = await sync.preview()
  await assert.rejects(plan.apply())
  assert.equal(await remote.read(), null)
  await plan.apply(confirmed)
  device.automatic(true)
  controller.abort()
  assert.throws(() => sync.status())
  assert.equal(start().device.automatic(), true)
  assert.equal(start().sync.status().revision, 1)
  const other = openSyncDevice(local, 'demo', 'other', new AbortController().signal)
  assert.equal(other.automatic(), false)
  assert.equal(createMarginSync(local, other.journal, other.account, remote).status().revision, undefined)
})

test('JSON復元後は自動送信を再開せず、ファイルにない共有先の課題は残す', async () => {
  const { local, start, remote } = fixture()
  local.put('margin-tasks', [task('shared')])
  const { device, sync } = start()
  await (await sync.preview()).apply(confirmed)
  device.automatic(true)
  const unregister = registerRestoreGuard(device.beforeRestore)
  try { beforeBackupRestore() } finally { unregister() }
  local.put('margin-tasks', [task('imported')])
  const reopened = start()
  assert.equal(reopened.device.restored(), true)
  assert.equal(reopened.device.automatic(), false)
  assert.throws(() => reopened.device.automatic(true))
  const plan = await reopened.sync.preview(undefined, reopened.device.restored())
  await assert.rejects(plan.apply())
  assert.deepEqual((await remote.read()).data.tasks, [task('shared')])
  await plan.apply({ ...confirmed, restoredBackup: true })
  reopened.device.reviewed()
  assert.equal(start().device.automatic(), false)
  assert.equal(start().device.restored(), false)
  assert.deepEqual(local.read('margin-tasks'), [task('shared'), task('imported')])
})

test('退避容量不足なら送信なし、通信後に結果が不明ならJSON復元を止める', async () => {
  const { local, start, remote } = fixture()
  local.setItem('margin-entry', 'test')
  const { sync } = start()
  const write = local.setItem
  local.setItem = () => { throw new DOMException('', 'QuotaExceededError') }
  await assert.rejects((await sync.preview()).apply(confirmed), { name: 'QuotaExceededError' })
  assert.equal(await remote.read(), null)
  local.setItem = write
  remote.commit = async () => { throw new Error('offline') }
  await assert.rejects((await sync.preview()).apply(confirmed))
  assert.throws(() => start().device.beforeRestore())
  assert.equal(local.getItem('margin-entry'), 'test')
})

test('実際の保存成功だけ通知する。失敗と購読解除後は通知なし', () => {
  const { local, start } = fixture()
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true })
  let changes = 0
  const stop = start().device.subscribe(() => changes++)
  try {
    saveStoredText('margin-entry', '仮', 'test')
    assert.equal(changes, 1)
    const write = local.setItem
    local.setItem = () => { throw new Error() }
    assert.throws(() => saveStoredText('margin-entry', '仮', 'fail'))
    local.setItem = write
    stop()
    saveStoredText('margin-entry', '仮', null)
    assert.equal(changes, 1)
  } finally {
    stop()
    if (old) Object.defineProperty(globalThis, 'localStorage', old)
    else delete globalThis.localStorage
  }
})
