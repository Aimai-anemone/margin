import { createHash } from 'node:crypto'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

function authConfig(mode: string, command: string) {
  if (mode === 'auth-emulator') {
    if (command !== 'serve') throw new Error('認証テストは開発サーバー専用です。')
    return {
      emulator: true,
      projectId: 'demo-margin-auth',
      apiKey: 'demo-margin-auth',
      appId: 'demo-margin-auth',
      ownerHash: createHash('sha256').update('margin-test-owner').digest('hex'),
    }
  }
  const env = loadEnv(mode, process.cwd(), 'MARGIN_FIREBASE_')
  const apiKey = env.MARGIN_FIREBASE_API_KEY
  const appId = env.MARGIN_FIREBASE_APP_ID
  const projectId = env.MARGIN_FIREBASE_PROJECT_ID
  const ownerHash = env.MARGIN_FIREBASE_OWNER_HASH
  if (!apiKey || !appId || !projectId || projectId.startsWith('demo-') ||
      !/^[a-f0-9]{64}$/.test(ownerHash ?? '')) return null
  return { emulator: false, projectId, apiKey, appId, ownerHash }
}

function syncDefines(mode: string, command: string) {
  const config = authConfig(mode, command)
  const origin = mode === 'production' && command === 'build'
    ? loadEnv(mode, process.cwd(), 'MARGIN_SYNC_').MARGIN_SYNC_ORIGIN ?? '' : ''
  if (origin && (!config || config.emulator || !/^https:\/\/[a-z0-9-]+\.github\.io$/.test(origin))) {
    throw new Error('同期用の公開先・Firebase設定を確認してください。')
  }
  return { __MARGIN_AUTH__: JSON.stringify(config), __MARGIN_SYNC_ORIGIN__: JSON.stringify(origin) }
}

export default defineConfig(({ mode, command }) => ({
  define: syncDefines(mode, command),
  base: '/margin/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,webp}'],
        // Legacy public copies remain untouched on disk, but are not precached.
        globIgnores: ['**/scenery-40/**', 'public/**'],
      },
      manifest: {
        name: 'Margin',
        short_name: 'Margin',
        description:
          '今日の余白をつくるための個人用課題管理アプリ',
        theme_color: '#f5f4ef',
        background_color: '#f5f4ef',
        display: 'standalone',
        start_url: '.',
        scope: '.',
        lang: 'ja',
        icons: [
  {
    src: 'pwa-window-192x192.png',
    sizes: '192x192',
    type: 'image/png',
    purpose: 'any',
  },
  {
    src: 'pwa-window-512x512.png',
    sizes: '512x512',
    type: 'image/png',
    purpose: 'any',
  },
],
      },
    }),
  ],
}))
