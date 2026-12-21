---
name: anti-browse-capture
description: Automatically operate a web browser step-by-step, capture the screen with animated click highlights, and render a tutorial MP4 video with synchronized Japanese/English explanation telops. Use when the user asks to record a browser walkthrough, create a how-to / tutorial video of a web service, or customize telop designs in Studio.
---

# anti-browse-capture Skill

このスキルは、Webサービスの操作手順を自動でブラウザ操作＆画面録画し、説明テロップ付きの解説動画（MP4）を一発生成するためのガイドです。

## 0. 初回セットアップ確認

初回のみ以下が済んでいるか確認し、未実行なら実行してください：
```bash
npm install
npx playwright install chromium
npm run build
```

## 1. 動画作成の2つのルート

### ルートA: MCPサーバーが接続されている場合（対話的・自律操作）
`anti-browse-capture` MCPサーバーのツールを使って、画面を見ながら1ステップずつ操作・録画します：
1. `start_capture` で録画開始（`title`, `theme`, 必要ならログイン済みChrome用の `cdpUrl` を指定）
2. `perform_step` (`action: "goto"`, `url`, `telop`) で対象ページを開く
3. `inspect_page` で現在の画面の操作可能な要素（セレクタ・テキスト）を確認
4. `perform_step` (`click` / `type` / `press` / `scroll` / `wait` / `telop`) で1操作ずつ丁寧に説明テロップを付けながら実行
5. 最後に完了確認の `telop` ステップを入れ、`finish_and_render` を呼んでMP4を一発生成し、出力された `.mp4` パスをユーザーに報告する

### ルートB: MCP未登録・またはシナリオ一発実行したい場合（すぐ動く！）
1. ユーザーの指示内容から操作手順を整理し、一時的なYAMLシナリオ（例: `examples/custom-task.yaml`）を作成する
2. 以下のコマンドで録画〜テロップ合成MP4書き出しまで一発実行する：
   ```bash
   npm run dev -- run examples/custom-task.yaml --theme modern
   ```
3. 出力された `output/<timestamp>_.../output_modern.mp4` と `timeline.json` のパスをユーザーに報告する

## 2. テロップデザインをブラウザの別タブでカスタマイズしたい場合

ユーザーが「テロップのデザインを変えたい」「色やフォントを調整したい」と言ったら、**Telop Design Studio** を起動します：
```bash
npm run studio
```
起動した URL（デフォルト `http://127.0.0.1:4173`）を案内すると、ブラウザの別タブで以下が行えます：
- テロップの配色・文字サイズ・角丸・縁取り・配置（上部/下部）・ハイライト色のリアルタイムプレビュー＆調整
- カスタムテーマの `themes/<name>.json` 保存・JSONダウンロード
- 録画済みセッション（`output/*/timeline.json`）のテロップ文言編集＆その場でMP4再レンダリング

## 3. ログインが必要なWebサービス（X, Notion, SaaS等）の場合

既存のログイン済みChromeをリモートデバッグ有効で起動し、`--cdp http://127.0.0.1:9222`（または `start_capture` の `cdpUrl`）を指定して接続します：
```bash
# Windows例
chrome.exe --remote-debugging-port=9222
```
