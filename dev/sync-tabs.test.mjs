import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  confirmed, createMarginSync, emptyData, memory, openReviewDevice, owner, withReviewTab,
} from './sync-fixtures.mjs'

const blank = { length: 0 }
const entry = 'margin-entry'

test('同じ端末では1タブだけが開き、別端末は開ける。閉じたタブの遅い書き込みを拒否', async () => {
  const store = memory()
  const a = new AbortController()
  const b = new AbortController()
  const opened = Promise.withResolvers()
  const first = withReviewTab(navigator.locks, 'empty', a.signal, async () => {
    const device = openReviewDevice(store, 'empty', blank, a.signal)
    device.local.setItem(entry, '先のタブ')
    opened.resolve(device)
  })
  const device = await opened.promise
  const saved = [...store.values]
  assert.equal(await withReviewTab(navigator.locks, 'empty', b.signal, () => assert.fail()), false)
  assert.deepEqual([...store.values], saved)
  const other = new AbortController()
  assert.ok(await withReviewTab(navigator.locks, 'full', other.signal, async () => {
    openReviewDevice(store, 'full', blank, other.signal).local.setItem(entry, '別端末')
    other.abort()
  }))
  a.abort()
  assert.ok(await first)
  assert.ok(await withReviewTab(navigator.locks, 'empty', b.signal, async () => {
    const next = openReviewDevice(store, 'empty', blank, b.signal)
    assert.equal(next.local.getItem(entry), '先のタブ')
    assert.throws(() => device.local.setItem(entry, '遅れた変更'))
    assert.throws(() => device.journal.setItem('margin-sync-v1:' + owner, '{}'))
    next.local.setItem(entry, '引き継ぎ')
    b.abort()
  }))
  assert.equal(openReviewDevice(store, 'empty', blank).local.getItem(entry), '引き継ぎ')
})

test('初期化失敗後はロックを解放し、閉じたタブの比較を新しいタブで実行しない', async () => {
  const a = new AbortController()
  await assert.rejects(withReviewTab(navigator.locks, 'empty', a.signal, async () => { throw new Error('中断') }))
  const store = memory()
  const cloud = { revision: 1, data: { ...emptyData(), entry: '受信' } }
  const paused = Promise.withResolvers()
  const resume = Promise.withResolvers()
  let pending
  const first = withReviewTab(navigator.locks, 'empty', a.signal, async () => {
    const d = openReviewDevice(store, 'empty', blank, a.signal)
    let reads = 0
    const sync = createMarginSync(d.local, d.journal, owner, {
      read: async () => {
        if (++reads === 2) { paused.resolve(); await resume.promise }
        return cloud
      },
      commit: () => assert.fail(),
    })
    pending = (await sync.preview()).apply(confirmed)
  })
  await paused.promise
  a.abort()
  await first
  const b = new AbortController()
  assert.ok(await withReviewTab(navigator.locks, 'empty', b.signal, async () => {
    const d = openReviewDevice(store, 'empty', blank, b.signal)
    resume.resolve()
    await assert.rejects(pending, /確認後/)
    assert.equal(d.local.getItem(entry), null)
    assert.equal(d.interrupted(), false)
    b.abort()
  }))
})
