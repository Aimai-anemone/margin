# Margin の保存先と権限の確認（第2-B段階）

ここで使うのは PC 内の架空プロジェクト `demo-margin-auth` だけです。
通常の Margin は Firestore につながず、端末の保存も書き換えません。
本物のアカウント・設定ファイル・バックアップを使わないでください。
**テスト用ルールを本番へ公開しないでください。** 本人の ID は架空の値です。

## Windows で再確認する

Node.js 24、Java 21、Firebase CLI が必要です。認証テストを単独で起動中なら先に停止します。
Margin 直下の PowerShell で、既存のダッシュボードの CLI を利用できます。
Java にパスが通っていなければ、先にそのウィンドウだけで Java 21 の bin を PATH に加えてください。

```powershell
$cli = (Resolve-Path '..\ダッシュボード\node_modules\.bin\firebase.cmd').Path
$config = (Resolve-Path 'dev\firebase.storage-test.json').Path
New-Item -ItemType Directory -Force node_modules/.tmp | Out-Null
Set-Location node_modules/.tmp
& $cli emulators:start --only 'auth,firestore' --project demo-margin-auth --config $config
```

起動完了後、別の PowerShell を Margin 直下で開きます。
先に架空の本人と別人を用意し、次に認証付きで保存と読み取りを試します。

```powershell
npm.cmd run test:auth
node --test dev/check-firestore.mjs
```

認証は 127.0.0.1 の 9199、データは 8189 を使います。
最初のウィンドウで Ctrl+C を押すと停止します。テストデータは永続化しません。

## 互いに上書きしないための取り決め

- ダッシュボードの保存先は `dashboards/{uid}` のままです。権限は既存のひな形で本人 ID だけをテスト用に差し替えています。
- Margin は `margin/{uid}` に形式番号、更新番号、サーバー時刻、分割順を保存し、
  `margin/{uid}/parts/0` ～ `8` に必要な分だけ内容を置きます。
  両方とも本人の ID でのみ直接読み書きできます。別アカウントは自分の ID でも利用できません。
  同じ本人には両領域の権限があります。保存先の分離はアプリごとに本人の権限を分ける仕組みではありません。
- 1回の保存で全体を確定します。更新番号は1から1ずつ進めます。競合時は後から届いた同じ番号の保存を拒否します。
  縮小時は余った部分も同時に削除します。親だけの変更、直接削除、一覧取得は許可しません。
- 内容は基本7項目、日次記録、習慣と実績の3組です。5分着手は完了回数のみです。
  ルールは外側の形式・大きさ・更新番号を検査し、中の文章や日付などはアプリ側で送受信時に既存の復元検証を使います。
  10項目の不足や不正な内容は拒否します。受信時は親と各部分の番号・種類を照合し、不一致なら適用しません。
- この環境では一括リクエストが 4 MiB を超えると失敗したため、同期用の内容は UTF-8 で合計 4,000,000 バイト、
  1部分 600,000 バイトまでとします。超過時は切り捨てず中止します。従来の JSON 復元上限 5 MiB は別です。

実際の端末を接続する前に、初回の空データによる上書き防止、更新競合時の選択、途中のタイマーの保護、
受信失敗時の端末データ維持を検証します。本番ルールはその時点のダッシュボード側と再照合が必要です。
