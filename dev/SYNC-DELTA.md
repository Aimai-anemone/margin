# 第3-C段階　全件同期と差分同期の比較

Windows 上の架空プロジェクト `demo-margin-auth` でのみ使います。認証は 127.0.0.1 の 9199 番、Firestore は 8189 番です。実アカウント、個人の入力、実際のバックアップは使用しないでください。本番のルールには適用しません。

## 自動試験

1. 画面試験と同時に実行しないでください。自動試験は専用のエミュレーターを起動して仮データを更新し、終了時に停止します。
2. Margin 直下の新しい PowerShell で実行します。今回は既存のテスト用 Java 21 と Firebase CLI 14.27.0 を使用しました。ダッシュボード側の CLI 16 は Java 25 を要求するため、ここでは使いません。

```powershell
node --test dev/*.test.mjs src/*.test.mjs
$qa = "$HOME\AppData\Local\Temp\margin-qa-firebase"
$env:Path = "$qa\java\jdk-21.0.13.1+2-jre\bin;$env:Path"
$cli = "$qa\node_modules\.bin\firebase.cmd"
$config = (Resolve-Path 'dev\firebase.storage-test.json').Path
$env:CI = 'true'
$env:FIREBASE_CLI_DISABLE_USAGE = 'true'
$run = New-Item -ItemType Directory -Path ('node_modules/.tmp/sync-' + [guid]::NewGuid()) -Force
$env:XDG_CONFIG_HOME = $run.FullName
Set-Location -LiteralPath $run.FullName
& $cli emulators:exec --only 'auth,firestore' --project demo-margin-auth --config $config 'node --test --test-concurrency=1 ../../../dev/check-auth.mjs ../../../dev/check-firestore.mjs ../../../dev/check-sync.mjs ../../../dev/check-delta.mjs'
```

3. 最後の試験には数分かかります。`fail 0` と終了コード 0 を確認してください。ログは Git 管理外の作業用フォルダーに限ります。

## 手動同期の確認

1. 新しい PowerShell で上記の環境準備を行い、最後の `emulators:exec` の行を次に置き換えます。

   ```powershell
   & $cli emulators:start --only 'auth,firestore' --project demo-margin-auth --config $config
   ```

2. 別の PowerShell で Margin 直下から `npm.cmd run test:auth`、続いて `npm.cmd run dev:auth` を実行します。
3. 新しいテスト専用ブラウザープロファイルで [差分 A](http://127.0.0.1:5183/margin/dev/ui-review.html?case=full&sync=delta) と [差分 B](http://127.0.0.1:5183/margin/dev/ui-review.html?case=empty&sync=delta) を開きます。設定で [架空アカウント](./AUTH.md) にログインし、「端末間同期（差分）」を確認します。[自動同期の試し方](./SYNC-AUTO.md) も参照してください。
4. A、B の順で「同期内容を確認」から反映します。A で仮の課題を完了し、もう一度 A、B の順で同期して両方に反映されることを確認します。[競合と復旧の手順](./SYNC-UI.md) も使えます。全件方式は URL の `&sync=delta` を外して試します。
5. 各方式の仮端末・復旧用の控え・タブのロック・Firestore 保存先は別です。終了時はログアウトし、両方の PowerShell で Ctrl+C を押します。再起動で保存先が空になっても、端末の控えは残るので新規試験には別のテストプロファイルを使用します。

## 仕組みと検証範囲

- 全件方式の `margin/{uid}`、差分方式の `marginDelta/{uid}`、ダッシュボードの `dashboards/{uid}` を分離します。既存の JSON バックアップは version 1 のままです。
- 差分方式は親に最新の版番号・全体保存の版番号・照合値、`parts/0` ～ `parts/8` に直近の全体、`changes/current` に最大15回分の変更をまとめて保存します。1件だけの変更でも、この短い履歴はまとめて更新します。
- 16回目、履歴が64,000バイトを超える場合、削除、並べ替え、保存先の復旧では全体を更新し、旧履歴と余分な分割データも同時に消します。JSON 復元は仮データの自動試験で復元後の反映に `restoredBackup: true` を指定します。テスト画面は元から実ファイルの復元確認を許可していません。
- 遅れた端末では前回の共通データが使える場合に変更履歴だけを取得します。古すぎる場合は最新の全体保存から再構築します。照合値、版番号、既存の10種類の検証に通った後に、従来の競合比較・確認・退避・復旧処理を使います。進行中のタイマーは端末に残します。
- 計測対象は初回同期後の2端末、各年16回の変更です。各回、送信側と受信側の両方で確認・反映し、全項目の一致を検査します。`download` と `upload` は分割データと差分のバイト数、`idle` は変更なしの確認1回で別途取得した本体のバイト数です。`reads`、`writes`、`deletes` はアプリからの文書操作数です。認証、親の管理情報のバイト数、通信ヘッダー、権限検査分などは含まず、本番の課金実測値とは異なります。
- 同期全体の上限は引き続き4,000,000バイトです。端末の控えは全体を保管するため、端末容量と再構築時間の評価は引き続き必要です。
