import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { confirmed, createMarginSync, emptyData, memory, openReviewDevice, owner, task } from './sync-fixtures.mjs'

const entry = 'margin-entry'
const tasks = 'margin-tasks'
const initial = { revision: 1, data: { ...emptyData(), entry: '保存先', tasks: [task('課題')] } }
const seed = { length: 0 }
const offline = async () => { throw new Error('通信なし') }
const remote = { read: async () => initial, commit: offline }

function reopen(store, target = remote, device = 'empty') {
  const d = openReviewDevice(store, device, seed)
  return { ...d, sync: createMarginSync(d.local, d.journal, owner, target) }
}

test('テスト端末A・Bと実データを分離し、空にした端末には初期値を再投入しない', async () => {
  const store = memory([[entry, '対象外']])
  const full = () => openReviewDevice(store, 'full', { length: 1, key: () => entry, getItem: () => '初期値' })
  const a = full()
  assert.equal(a.local.getItem(entry), '初期値')
  a.local.removeItem(entry)
  const b = reopen(store)
  await (await b.sync.preview()).apply(confirmed)
  assert.equal(full().local.getItem(entry), null)
  assert.equal(store.getItem(entry), '対象外')
  assert.throws(() => openReviewDevice(store, 'other', seed))
  assert.throws(() => openReviewDevice(store, 'full', store))
  assert.throws(() => b.local.setItem('other', '対象外'))
  assert.throws(() => b.journal.getItem('margin-sync-v1:other'))
  const restarted = reopen(store)
  assert.equal(restarted.sync.status().revision, 1)
  assert.ok(restarted.sync.status().canRestoreLocal)
  assert.equal(restarted.sync.previousCopies().local.entry, '')
  restarted.local.setItem(entry, '圏外の編集')
  assert.throws(() => b.local.setItem(entry, '別タブの古い編集'))
  const next = reopen(store, { read: offline, commit: offline })
  assert.ok(next.sync.status().pending)
  assert.throws(() => next.sync.restoreLocal())
  await assert.rejects(next.sync.preview())
  assert.equal(reopen(store).local.getItem(entry), '圏外の編集')
})

test('破損、端末の取り違え、退避容量不足でも既存の保存内容を残す', async () => {
  const store = memory()
  const a = reopen(store)
  a.local.setItem(entry, '編集中')
  const [key, text] = [...store.values][0]
  const saved = JSON.parse(text)
  const write = store.setItem
  store.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }
  await assert.rejects((await a.sync.preview()).apply({
    ...confirmed, choices: new Map([[JSON.stringify(['entry', '']), 'cloud']]),
  }), { name: 'QuotaExceededError' })
  assert.equal(store.getItem(key), text)
  store.setItem = write
  for (const bad of ['{', { ...saved, owner: 'other' }, { ...saved, device: 'full' },
    { ...saved, journal: '{' }, { ...saved, rows: [...saved.rows, ...saved.rows] }]) {
    const raw = typeof bad === 'string' ? bad : JSON.stringify(bad)
    store.setItem(key, raw)
    assert.throws(() => reopen(store).interrupted())
    assert.equal(store.getItem(key), raw)
  }
})

test('端末反映の途中でプロセスを終了し、別プロセスで退避・部分反映を読み直して復旧', t => {
  // Node's file-backed Web Storage is confined to a fresh temporary directory.
  const dir = mkdtempSync(join(tmpdir(), 'margin-restart-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const run = (stage, expected) => {
    const result = spawnSync(process.execPath, [
      '--experimental-webstorage', '--localstorage-file=' + join(dir, 'fake.db'),
      '--input-type=module', '--eval', `
        import assert from 'node:assert/strict'
        import { createMarginSync, openReviewDevice, owner, confirmed } from '${new URL('./sync-fixtures.mjs', import.meta.url)}'
        const d = openReviewDevice(localStorage, 'empty', { length: 0 })
        const sync = createMarginSync(d.local, d.journal, owner, {
          read: async () => (${JSON.stringify(initial)}), commit: () => assert.fail(),
        })
        ${stage}
      `,
    ], { encoding: 'utf8', timeout: 10000 })
    assert.equal(result.status, expected, result.stderr)
  }
  run(`
    const set = d.local.setItem
    d.local.setItem = (key, text) => {
      set(key, text)
      if (key === 'margin-entry') process.exit(37)
    }
    await (await sync.preview()).apply(confirmed)
  `, 37)
  run(`
    assert.ok(d.interrupted())
    assert.equal(d.local.getItem('margin-entry'), '保存先')
    assert.equal(d.local.getItem('margin-tasks'), null)
    await assert.rejects(sync.preview(), /復旧/)
    const remove = d.local.removeItem
    d.local.removeItem = key => { remove(key); process.exit(38) }
    sync.restoreLocal()
  `, 38)
  run(`
    assert.ok(d.interrupted())
    sync.restoreLocal()
    assert.equal(d.interrupted(), false)
    assert.equal(d.local.length, 0)
  `, 0)
  run('assert.equal(d.interrupted(), false); assert.equal(d.local.length, 0)', 0)
})

test('送信成功直後の切断を再比較し、重複送信せず端末と保存先の両方を復旧できる', async () => {
  let cloud = initial
  const store = memory()
  const link = {
    read: async () => cloud,
    async commit(expected, data, check) {
      check()
      assert.deepEqual(expected, cloud)
      cloud = { revision: cloud.revision + 1, data }
      throw new Error('応答前に終了')
    },
  }
  const a = reopen(store, link)
  a.local.setItem(tasks, JSON.stringify([task('端末')]))
  await assert.rejects((await a.sync.preview()).apply(confirmed), /終了/)
  assert.equal(cloud.revision, 2)
  const b = reopen(store, link)
  assert.ok(b.sync.status().uncertain)
  const preview = await b.sync.preview()
  await assert.rejects(preview.apply(), /確認/)
  await preview.apply(confirmed)
  assert.equal(cloud.revision, 2)
  const c = reopen(store, link)
  assert.deepEqual(c.sync.currentData(), cloud.data)
  assert.ok(c.sync.status().canRestoreLocal && c.sync.status().canRestoreCloud)
  assert.deepEqual(c.sync.previousCopies().cloud, initial)
  c.sync.restoreLocal()
  await assert.rejects((await c.sync.previewCloudRestore()).apply(true), /終了/)
  const d = reopen(store, link)
  assert.ok(d.sync.status().uncertain)
  assert.equal(d.sync.status().canRestoreCloud, false)
  await assert.rejects(d.sync.previewCloudRestore())
  assert.deepEqual(cloud.data, initial.data)
  assert.equal(cloud.revision, 3)
  await assert.rejects(d.sync.preview())
  assert.ok(d.sync.status().checkingRestore)
  assert.equal(await d.sync.checkCloudRestore(), true)
  const restored = reopen(store, link)
  assert.equal(restored.sync.status().uncertain, false)
  assert.equal(restored.sync.status().canRestoreCloud, false)
  assert.deepEqual(restored.sync.currentData().tasks, [task('端末')])
  assert.equal(cloud.revision, 3)
})

test('保存先の復旧前に切断したら再送せず、変化がなければ改めて手動復旧できる', async () => {
  const store = memory()
  let cloud = initial
  const link = {
    read: async () => cloud,
    async commit(expected, data, check) {
      check()
      if (expected.revision === 2) throw new Error('切断')
      cloud = { revision: 2, data }
    },
  }
  const a = reopen(store, link)
  a.local.setItem(tasks, JSON.stringify([task('端末')]))
  await (await a.sync.preview()).apply(confirmed)
  await assert.rejects((await a.sync.previewCloudRestore()).apply(true), /切断/)
  const changed = reopen(store, { ...link, read: async () => ({ ...cloud, revision: 4 }) })
  await assert.rejects(changed.sync.checkCloudRestore())
  assert.ok(changed.sync.status().checkingRestore)
  const b = reopen(store, link)
  assert.equal(await b.sync.checkCloudRestore(), false)
  assert.equal(cloud.revision, 2)
  assert.ok(reopen(store, link).sync.status().canRestoreCloud)
})

test('保存先のリセット後は端末から自動で初回送信せず、控えを残す', async () => {
  const store = memory()
  await (await reopen(store).sync.preview()).apply(confirmed)
  const saved = [...store.values]
  const restarted = reopen(store, { read: async () => null, commit: () => assert.fail() })
  await assert.rejects(restarted.sync.preview(), /更新番号/)
  assert.ok(restarted.sync.status().canRestoreLocal)
  assert.deepEqual([...store.values], saved)
})
