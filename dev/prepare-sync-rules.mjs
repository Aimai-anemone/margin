// Local generation only. The emulator variant uses the same paths with a fake UID.
// The private variant stays under node_modules and must never be committed.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseEnv } from 'node:util'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const read = path => readFileSync(path, 'utf8').replaceAll('\r','').trim()
const test = read('dev/firestore.test.rules')
const start = test.indexOf('    match /marginDelta/{uid}')
const end = test.indexOf('    match /margin/{uid}')
assert.ok(start > 0 && end > start)
const block = test.slice(start, end).trimEnd()
assert.equal(block.split('margin-test-owner').length, 2)
const folder = 'node_modules/.tmp/margin-release'
mkdirSync(folder, { recursive: true })
const sample = test.slice(test.indexOf("rules_version"), test.indexOf('    // Separate emulator-only')).trimEnd() + '\n  }\n}'
const replaceOwner = (text, uid) => text.replace("'margin-test-owner'", "'" + uid + "'")
const combine = (template, uid) => template.slice(0, -5).trimEnd() + '\n\n' + replaceOwner(block, uid) + '\n  }\n}\n'
writeFileSync(join(folder, 'demo.rules'), combine(sample, 'margin-test-owner'))
writeFileSync(join(folder, 'demo.json'), JSON.stringify({
  ...JSON.parse(read('dev/firebase.storage-test.json')), firestore: { rules: 'demo.rules' },
}))
if (process.argv.includes('--local')) {
  const margin = parseEnv(read('.env.local'))
  const dashboard = parseEnv(read('../ダッシュボード/.env.local'))
  const uid = dashboard.VITE_FIREBASE_OWNER_UID
  const current = read('../ダッシュボード/firestore.rules.local')
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(uid) ||
    ['PROJECT_ID','API_KEY','APP_ID'].some(key => !margin['MARGIN_FIREBASE_' + key] ||
      margin['MARGIN_FIREBASE_' + key] !== dashboard['VITE_FIREBASE_' + key]) ||
    createHash('sha256').update(uid).digest('hex') !== margin.MARGIN_FIREBASE_OWNER_HASH ||
    current !== replaceOwner(sample, uid)) throw new Error('設定か元のルールが異なります。処理を中止しました。')
  writeFileSync(join(folder, 'candidate.rules'), combine(current, uid))
  writeFileSync(join(folder, 'previous.rules'), current + '\n')
  console.log('ダッシュボードの既存ルールを維持し、本人専用の差分同期を追加する候補を作成しました。')
}
