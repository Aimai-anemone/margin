// Run explicitly with npm run test:auth. Never load .env or use an actual account.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, test } from 'node:test'
import { deleteApp, getApp } from 'firebase/app'
import { authMessage, createMarginAuth, wrongAccount } from '../src/MarginAuth.ts'

const config = {
  projectId: 'demo-margin-auth', apiKey: 'demo-margin-auth', appId: 'demo-margin-auth',
  emulator: true, ownerHash: createHash('sha256').update('margin-test-owner').digest('hex'),
}
const client = createMarginAuth(config)
after(() => deleteApp(getApp('margin-auth-test')))

async function fixture(id) {
  const email = id + '@example.test'
  const password = 'test-only-' + id
  const response = await fetch('http://127.0.0.1:9199/identitytoolkit.googleapis.com/v1/accounts:signUp', {
    method: 'POST', redirect: 'error',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ localId: id, email, password }),
  })
  if (!response.ok) {
    const code = (await response.json()).error?.message
    assert.ok(['DUPLICATE_LOCAL_ID', 'EMAIL_EXISTS'].includes(code), 'テスト用アカウントを準備できません。')
  }
  return { email, password }
}

function currentAccount() {
  return new Promise(resolve => {
    const stop = client.watch(email => { stop(); resolve(email) })
  })
}

test('テスト接続先の取り違えを拒否する', () => {
  assert.throws(() => createMarginAuth({ ...config, emulator: false }))
  assert.throws(() => createMarginAuth({ ...config, projectId: 'other' }))
})

test('ログイン・本人確認・再購読・ログアウト', { timeout: 15000 }, async () => {
  const owner = await fixture('margin-test-owner')
  const other = await fixture('margin-test-other')
  assert.equal(await currentAccount(), null)
  await assert.rejects(client.login(owner.email, 'invalid'), error =>
    authMessage(error) === 'メールアドレスとパスワードを確認してください。')
  await assert.rejects(client.login(other.email, other.password), error => authMessage(error) === wrongAccount)
  assert.equal(await currentAccount(), null)
  await client.login(' ' + owner.email + ' ', owner.password)
  assert.equal(await currentAccount(), owner.email)
  await client.logout()
  assert.equal(await currentAccount(), null)
})
