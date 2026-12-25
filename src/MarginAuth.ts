import { initializeApp } from 'firebase/app'
import {
  beforeAuthStateChanged, connectAuthEmulator, indexedDBLocalPersistence,
  initializeAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'firebase/auth'

export type AuthConfig = {
  emulator: boolean
  projectId: string
  apiKey: string
  appId: string
  ownerHash: string
}

async function isOwner(uid: string, expected: string) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(uid))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('') === expected
}

export const wrongAccount = 'ダッシュボードと同じ本人のアカウントを使用してください。'

export function authMessage(error: unknown) {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : ''
  switch (code) {
    case 'auth/login-blocked':
      return wrongAccount
    case 'auth/invalid-email':
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'メールアドレスとパスワードを確認してください。'
    case 'auth/network-request-failed':
      return '接続できませんでした。通信環境を確認して、もう一度お試しください。'
    case 'auth/too-many-requests':
      return 'しばらく時間をおいてから、もう一度お試しください。'
    default:
      return '認証できませんでした。接続先とブラウザーの設定を確認してください。'
  }
}

export function createMarginAuth(config: AuthConfig) {
  const { emulator, projectId, apiKey, appId, ownerHash } = config
  if (emulator !== (projectId === 'demo-margin-auth') || !/^[a-f0-9]{64}$/.test(ownerHash)) {
    throw new Error('認証設定を確認してください。')
  }
  const app = initializeApp({ projectId, apiKey, appId }, emulator ? 'margin-auth-test' : 'margin-pwa')
  const auth = initializeAuth(app, { persistence: indexedDBLocalPersistence })
  if (emulator) connectAuthEmulator(auth, 'http://127.0.0.1:9199', { disableWarnings: true })

  // 本人以外のセッションを保存しない。端末に復元されたセッションも表示前に再確認する。
  beforeAuthStateChanged(auth, async user => {
    if (user && !await isOwner(user.uid, ownerHash)) throw new Error(wrongAccount)
  })

  return {
    watch(update: (email: string | null, error?: string, verifiedUid?: string) => void) {
      let active = true
      const unsubscribe = onAuthStateChanged(auth, async user => {
        if (!user) return update(null)
        try {
          const allowed = await isOwner(user.uid, ownerHash)
          if (!active || user !== auth.currentUser) return
          if (allowed && user.email) return update(user.email, undefined, user.uid)
          await signOut(auth)
          if (active) update(null, wrongAccount)
        } catch {
          if (active) update(null, '本人確認ができませんでした。もう一度お試しください。')
        }
      })
      return () => { active = false; unsubscribe() }
    },
    async login(email: string, password: string) {
      await signInWithEmailAndPassword(auth, email.trim(), password)
    },
    logout: () => signOut(auth),
  }
}
