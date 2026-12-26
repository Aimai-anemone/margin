# Margin 開発ガイド

## プロジェクト概要

Marginは、個人利用のiPhone向けPWA課題管理アプリです。

利用者はプログラミング初心者です。
変更内容と確認方法を、専門用語を抑えて一工程ずつ説明してください。

## 開発環境

- Windows 11
- VS Code
- Node.js / npm
- Git
- React
- TypeScript
- Vite
- vite-plugin-pwa
- プロジェクト場所: C:\Users\shant\margin
- 開発起動: npm run dev
- ローカルURL: http://localhost:5173/margin/
- 本番ビルド: npm run build
- 静的解析: npm run lint
- 公開先: GitHub Pages
- 公開パス: /margin/

## アプリの方針

- アプリ名はMargin
- 静かでシンプル、少し温かみのあるUI
- 個人利用
- 外部AIなし
- アカウントなし
- データはlocalStorageに保存
- Windowsだけで開発
- iPhone 13で使用
- GitHub PagesへPWAとして公開
- オフライン利用に対応

## 完成済み機能

### 今日の入口

- 登録
- 変更
- 削除
- localStorage保存

### 課題管理

- 複数課題登録
- 締切順表示
- 課題詳細
- 編集
- 削除確認
- 完了状態
- 完了済み一覧
- 未完了へ戻す
- 再読み込み後の状態保持

### 授業テンプレート

- 登録
- 編集
- 削除確認
- 曜日と時限
- 標準の課題形式
- 標準の最初の入口
- 課題追加フォームへの自動反映

### データ保護

- JSONバックアップの書き出し
- JSONからの復元
- 復元前の確認
- 不正なバックアップファイルの拒否

### PWA・公開

- Web App Manifest
- Service Worker
- オフライン起動
- PWAアイコン
- GitHub Pages
- GitHub Actionsによる自動公開
- iPhoneホーム画面からの起動

## localStorageキー

- margin-entry
- margin-tasks
- margin-courses

既存キーの名前は、移行処理なしに変更しないでください。

## 主なファイル

- src/App.tsx
- src/App.css
- src/index.css
- src/TaskList.tsx
- src/TaskCard.tsx
- src/CourseTemplates.tsx
- src/DataBackup.tsx
- vite.config.ts
- index.html
- .github/workflows/deploy.yml

## 重要な作業ルール

- 既存機能を壊さない
- 変更は1機能ずつ小さく行う
- 長いファイルを理由なく全面置換しない
- 変更前に関連コードを読む
- 変更したファイルと理由を説明する
- localStorageの既存データとの互換性を維持する
- 危険なGitコマンドを実行しない
- git reset --hardを実行しない
- git push --forceを実行しない
- mainブランチへ直接作業しない
- ユーザーの課題内容やバックアップJSONをGitへ追加しない
- 外部サービス、分析、広告、AI、認証を勝手に追加しない
- 新しいnpmパッケージは、必要性を説明してから追加する
- 有料サービスを追加しない
- 秘密情報、APIキー、トークンをコードに保存しない

## コーディングルール

- TypeScriptを使用する
- Reactの既存設計に合わせる
- コンポーネントはPascalCase
- 変数と関数はcamelCase
- インデントは既存ファイルに合わせる
- 動的プロパティは `[field\]: value` と書く
- React上で利用者の入力を表示する際に dangerouslySetInnerHTMLを使わない
- 不明な型を安易にanyへ変更しない

## UIルール

- 静かでシンプルな見た目を維持する
- 少し温かみのある配色を維持する
- iPhone 13幅を優先する
- 画面の横方向へのはみ出しを防ぐ
- 下部ナビゲーションと内容を重ねない
- ボタンや入力欄のタップ領域を確保する
- 既存クラスへの影響を避け、必要なら専用クラスを使う

## 作業後の必須確認

変更後は次を実行してください。

1. npm run lint
2. npm run build
3. git diffの確認
4. 変更した機能の動作確認項目を提示

lintまたはbuildが失敗した場合は、成功するまでコミットしないでください。

## Gitルール

### ブランチの役割

| ブランチ | 役割 | 運用 |
| --- | --- | --- |
| `codex-development` | 通常の開発・修正・動作確認 | ここで作業し、確認済みの変更をGitHubにpushする。ここから直接本番公開しない。 |
| `main` | 正式版・本番公開 | 直接編集・コミット・pushせず、`codex-development` からのプルリクエスト（PR）で変更を取り込む。 |
| `design-modern` | 以前のデザイン開発・公開の履歴保管 | 通常の開発・公開・同期には使わず、そのまま残す。 |

- 正式完成版タグ `v1.0.0` は維持する。
- 作業ブランチへのpushと本番公開は別の操作。ユーザーが確認・依頼した範囲で進める。pushのみの依頼では `main` に統合しない。
- `main` に統合すると、`.github/workflows/deploy.yml` によりGitHub ActionsがGitHub Pagesへの公開を自動で開始する。通常は手動公開しない。

### 開発から公開までの手順

1. **作業前の確認**
   - `git status -sb` で現在のブランチと未コミットの変更を確認する。既存の作業を保護し、`codex-development` で作業する。
   - `git fetch origin` でGitHubの最新情報を取得し、作業ブランチと `origin/codex-development`、`origin/main` の差分を確認する。
2. **開発と動作確認**
   - 変更を小さく分け、`npm run dev` で動作を確認する。「作業後の必須確認」を実施し、変更内容と確認方法をユーザーに伝える。
3. **コミットとpush**
   - `git status` を再確認し、今回の対象ファイルだけを追加する。`git diff --cached` でコミット内容を確認し、日本語の簡潔なメッセージでコミットする。
   - ユーザーの確認後、依頼に応じて `git push origin codex-development` を実行する。
4. **本番への統合**
   - 公開の依頼がある場合は、GitHubで統合先を `main`、変更元を `codex-development` にしてPRを作成する。
   - 差分全体と競合の有無を確認し、履歴を残すマージコミット方式で統合する。作業ブランチは削除しない。
5. **公開確認**
   - GitHub Actionsの「Deploy Margin to GitHub Pages」で、今回の `main` のコミットに対する `build` と `deploy` の成功を確認する。
   - [本番のMargin](https://aimai-anemone.github.io/margin/) で変更箇所と再読み込みを確認してから公開完了を報告する。
6. **次の開発準備**
   - `git fetch origin` で統合結果を取得する。未コミットの変更や別の作業がある場合は、先に内容を確認して保護する。
   - ローカルの `main` と `codex-development` をそれぞれ `origin/main` まで進める。各ブランチで `git merge --ff-only origin/main` を使い、履歴が分岐していたら差分を確認する。
   - `codex-development` に戻り、統合結果だけが追加されることを確認して `git push origin codex-development` を実行する。
   - `git rev-list --left-right --count origin/main...origin/codex-development` の左右の件数が両方とも `0` なら、GitHub上の両ブランチの履歴は一致している。

### 公開やブランチの更新に失敗した場合

- GitHub Actionsの失敗箇所を確認し、`main` への統合と本番公開のどこまで完了したかを分けて報告する。
- 公開制限を回避するために別のブランチから公開したり、保護設定を変更したりしない。
- 履歴が分岐している場合は、強制pushや作業の破棄で揃えない。

## 回答方法

利用者はプログラミング初心者です。

作業結果を説明するときは、次を含めてください。

- 何を変更したか
- 変更したファイル
- 変更理由
- 動作確認方法
- 既存データへの影響
- lintとbuildの結果
- 次にユーザーが行う操作

大きな変更を一度に実行せず、必要に応じて調査、実装、確認に分けてください。