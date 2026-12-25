// Run after a normal build. Never print bundled config or user content.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

const dist = new URL('../dist/', import.meta.url)
const files = await readdir(dist, { recursive: true })
if (!files.includes('index.html') || !files.includes('sw.js')) throw new Error('先に通常版をビルドしてください。')
const markers = [
  'margin-review:demo-margin-auth:', 'margin-test-owner', '127.0.0.1:8189',
  'ui-review.html', 'firestore.test.rules',
]
let connected = false
let origin = false
for (const file of files) {
  if (/(^|[\\/])(dev|ui-review\.html|firestore\.test\.rules|\.env.*)([\\/]|$)/.test(file)) {
    throw new Error('テスト用のファイルまたは環境設定が含まれています。')
  }
  if (!/\.(js|html|map|webmanifest|json)$/.test(file)) continue
  const text = await readFile(join(import.meta.dirname, '..', 'dist', file), 'utf8')
  connected ||= text.includes('marginDelta')
  origin ||= !!process.env.MARGIN_SYNC_ORIGIN && text.includes(process.env.MARGIN_SYNC_ORIGIN)
  if (markers.some(marker => text.includes(marker))) throw new Error('テスト用同期の識別子が含まれています。')
}
if (connected !== Boolean(process.env.MARGIN_SYNC_ORIGIN) || connected !== origin) {
  throw new Error('同期機能と公開先が一致しません。')
}
console.log('仮端末の混入なし。公開用の同期機能は' + (connected ? '有効です。' : '無効です。'))
