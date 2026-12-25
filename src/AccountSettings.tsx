import { useEffect, useState, type FormEvent, type ComponentType } from 'react'
import type { AuthConfig } from './MarginAuth'
import { getAccountClient } from './AccountClient'
import { MarginButton } from './ui/MarginControls'

declare const __MARGIN_AUTH__: AuthConfig | null
const config = __MARGIN_AUTH__
const testMode = config?.emulator
const unavailable = !config ? 'この環境ではログインの設定が済んでいません。'
  : !window.isSecureContext || (testMode && location.hostname !== '127.0.0.1')
    ? 'ログインには HTTPS またはこのPCの localhost を使用してください。'
    : ''

export type SyncControls = { refresh: () => void; busy: boolean; setBusy: (value: boolean) => void }
export type SyncPanel = ComponentType<SyncControls>

export default function AccountSettings({ panel: Panel, controls }: { panel?: SyncPanel; controls?: SyncControls }) {
  const [client, setClient] = useState<Awaited<ReturnType<typeof getAccountClient>>>()
  const [email, setEmail] = useState<string | null>()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const syncing = controls?.busy
  const [error, setError] = useState('')

  useEffect(() => {
    if (!config || unavailable) return
    let active = true
    let unsubscribe: (() => void) | undefined
    getAccountClient(config).then(auth => {
      if (!active) return
      setClient(auth)
      unsubscribe = auth.watch((account, message) => {
        setEmail(account)
        setEditing(false)
        setError(message ?? '')
      })
    }).catch(() => {
      if (active) setError('ログイン画面を準備できませんでした。設定を開き直してください。')
    })
    return () => { active = false; unsubscribe?.() }
  }, [])

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!client || busy) return
    const form = event.currentTarget
    const data = new FormData(form)
    setBusy(true)
    setError('')
    try {
      await client.login(String(data.get('email')), String(data.get('password')))
    } catch (cause) {
      setError(client.authMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    if (!client || busy || syncing) return
    setBusy(true)
    setError('')
    try {
      await client.logout()
    } catch {
      setError('ログアウトできませんでした。もう一度お試しください。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card account-settings" aria-labelledby="account-heading">
      <h2 id="account-heading" className="card-title">{testMode ? 'アカウント（テスト用）' : 'アカウント'}</h2>
      <p role="status" className="supporting-text">
        {unavailable || (email === undefined ? (error ? '' : 'ログイン状態を確認中…')
          : email ? `ログイン中 · ${email}` : '未ログイン')}
      </p>
      <p className="supporting-text">{import.meta.env.DEV && testMode && Panel
        ? '仮データ専用です。このブラウザーに端末の変更と直近の同期前の控えを保存します。'
        : Panel ? 'ダッシュボードと同じアカウントでログインします。初めての同期は内容の確認後に行います。'
        : '記録はこの端末に保存されます。ログインしても、まだ端末間で同期されません。'}</p>
      {Panel && controls && client && email &&
        <Panel {...controls} busy={busy || syncing === true} />}
      {client && email && (
        <MarginButton type="button" disabled={busy || syncing} onClick={logout}>
          {busy ? 'ログアウト中…' : 'ログアウト'}
        </MarginButton>
      )}
      {client && email === null && (editing ? (
        <form className="entry-editor" onSubmit={login} aria-busy={busy}>
          <p className="supporting-text">{testMode
            ? 'ローカルテスト専用です。本物のメールアドレスやパスワードは入力しないでください。'
            : 'ダッシュボードと同じメールアドレスとパスワードを入力してください。'}</p>
          <label className="form-field input-label">メールアドレス
            <input className="entry-input" type="email" name="email" autoCapitalize="none"
              autoComplete={testMode ? 'off' : 'username'} required disabled={busy} />
          </label>
          <label className="form-field input-label">パスワード
            <input className="entry-input" type="password" name="password"
              autoComplete={testMode ? 'off' : 'current-password'} required disabled={busy} />
          </label>
          <footer className="editor-actions">
            <MarginButton tone="primary" type="submit" disabled={busy}>
              {busy ? 'ログイン中…' : 'ログインする'}
            </MarginButton>
            <MarginButton type="button" disabled={busy} onClick={() => { setEditing(false); setError('') }}>
              キャンセル
            </MarginButton>
          </footer>
        </form>
      ) : (
        <MarginButton type="button" onClick={() => setEditing(true)}>ログイン</MarginButton>
      ))}
      {error && <p className="storage-message" role="alert">{error}</p>}
    </section>
  )
}
