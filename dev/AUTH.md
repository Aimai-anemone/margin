# Margin のログイン確認

この段階では認証のみを扱います。ログイン、ログアウトのどちらでも記録は端末に残ります。
Firestore の読み書きや、ダッシュボードとのデータ共有は行いません。

## 架空のアカウントで試す

1. Margin のフォルダーで PowerShell を開きます。ダッシュボードに導入済みの Firebase CLI を使います。
   開発用ログは Git の対象外に置きます。

   ```powershell
   $cli = (Resolve-Path '..\ダッシュボード\node_modules\.bin\firebase.cmd').Path
   $config = (Resolve-Path 'dev\firebase.auth.json').Path
   New-Item -ItemType Directory -Force node_modules/.tmp | Out-Null
   Set-Location node_modules/.tmp
   & $cli emulators:start --only auth --config $config --project demo-margin-auth
   ```

2. Margin のフォルダーにもう一つ PowerShell を開き、次の順に実行します。

   ```powershell
   npm.cmd run test:auth
   npm.cmd run dev:auth
   ```

3. [仮データ画面](http://127.0.0.1:5183/margin/dev/ui-review.html?case=full) の「設定」を開き、
   **アカウント（テスト用）** と表示されることを確認します。この画面では実際の認証情報を入力しないでください。
4. テストで作成した架空の本人は `margin-test-owner@example.test`、パスワードは `test-only-margin-test-owner` です。
   別人の試験では両方の `owner` を `other` にします。別人は拒否されます。
5. ログイン後に再読み込みし、設定で状態を確認します。ログアウトしてから、各 PowerShell で Ctrl+C を押します。
   テスト用の認証サーバーを再起動した場合は手順2のテストを再実行します。

## 通常の開発画面

`npm.cmd run dev` はテスト環境と異なります。HTTPS または PC の localhost で、設定済みの Firebase Authentication に接続します。
本物のパスワードはアプリのログイン欄にだけ入力します。ブラウザーでの認証状態の保持は Firebase SDK が担当します。
本人確認はアプリのログイン制御です。今後 Firestore を使う際は別途サーバー側のアクセス制限が必要です。

ローカル設定の `.env.local` は Git 管理外です。ビルド時に必要なのは
`MARGIN_FIREBASE_API_KEY`、`MARGIN_FIREBASE_PROJECT_ID`、`MARGIN_FIREBASE_APP_ID`、
`MARGIN_FIREBASE_OWNER_HASH`（本人 UID の SHA-256、小文字の16進表記）です。
これらはブラウザー用の設定です。パスワードや管理者用秘密鍵を含めないでください。
未設定のビルドではログインを無効にし、端末内の機能はそのまま利用できます。
GitHub Pages でログインを利用する際は将来ビルド環境にも設定が必要です。
