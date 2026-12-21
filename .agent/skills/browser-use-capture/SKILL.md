---
name: browser-use-capture
description: Universal Browser Use capture harness for AI agents. Captures Full HD (1920x1080) browser automation sessions with automatic cookie banner rejection, and optionally renders tutorial MP4 videos with synchronized explanation telops, click highlights, and optional Irodori-TTS narration.
---

# BrowserUseCapture Skill

このスキルは、**あらゆるAIエージェント作業環境**においてブラウザ自動操作（Browser Use）の様子をフルHD（1920×1080）でキャプチャし、必要に応じて説明テロップや彩りTTSナレーション音声付きの解説動画（MP4）を生成するためのガイドです。

## 0. 初回セットアップ確認

- 外部ツールとして `ffmpeg` が PATH に通っていること（未導入時は `winget install Gyan.FFmpeg` / `brew install ffmpeg` / `sudo apt install ffmpeg`）
- Node.js 依存・Playwright Chromium・ビルドが済んでいること：
  ```bash
  npm install
  npx playwright install chromium
  npm run build
  ```

## 1. 用途の確認（純粋キャプチャ vs 説明動画モード）

- **純粋な Browser Use キャプチャのみ** の場合：
  - `telop` を省略し、`finish_and_render` で `includeTelop: false`（または CLI の `--no-telop`）を指定してフルHD MP4を書き出します。
- **操作説明動画（チュートリアル）として作成する** 場合：
  - 録画前にユーザーへ以下の設定項目を順番に質問（選択肢＋自由入力可）して確認します（おまかせ指定時は省略可）：
    1. **言語指定（デフォルト：日本語）**: `日本語 (ja)` / `English (en)` / その他（自由入力：例 中国語、韓国語、フランス語 等）。選んだ言語を `start_capture` / `generate_telop_preview` の `language` に渡し、テロップ本文・タイトル・ブラウザロケールをすべてその言語で統一します。
    2. **ベーステーマ**: `modern` / `youtube` / `minimal` / `dark`
    3. **テロップ表示位置**: 下部（`bottom`） / 上部（`top`） ※後工程でUI回避の自動調整も有効
    4. **フォント**: ゴシック標準 / メイリオ / 明朝体 / UDゴシック / 等幅 / カスタム指定
    5. **配色・縁取り（任意）**
    6. **オプション：彩り TTS（Irodori-TTS）読み上げ音声の有無・声質**
  - 確定したら `save_custom_theme` → `generate_telop_preview`（`language` 指定付き）で **16:9 プレビューPNG画像** を生成し、見た目を確認してから録画へ進みます。

## 2. ブラウザ操作＆録画の実行

### MCP サーバー経由（推奨）
1. `start_capture` でフルHD録画セッションを開始（ログイン済みChrome接続時は `cdpUrl: "http://127.0.0.1:9222"` を指定）
2. `perform_step` (`goto`) で対象URLへ遷移（Cookie同意バナーは自動で「すべて拒否」を試行）
3. `inspect_page` で操作可能な要素（セレクタ・テキスト）を確認
4. `perform_step` (`click` / `type` / `press` / `scroll` / `hover` / `wait` / `telop`) で操作を実行
5. `finish_and_render` で MP4 を一発出力（説明動画時は `includeTelop: true`、彩りTTS使用時は `ttsEnabled: true` で自動話者ロック有効）

### CLI 経由
```bash
# 説明動画モード
node dist/cli.js run examples/demo-scenario.yaml --theme modern

# 純粋キャプチャモード（テロップ無し）
node dist/cli.js run examples/demo-scenario.yaml --no-telop

# 彩りTTSナレーション付き（オプション）
node dist/cli.js run examples/demo-scenario.yaml --theme modern --tts
```

## 3. Studio UI（デザインプレビュー & 別タブ AI操作）

```bash
npm run studio
```
- `http://127.0.0.1:4173/#design`: フォント指定・配色・プレビューPNG生成・彩りTTS試聴＆固定話者ロック
- `http://127.0.0.1:4173/#runner`: API（Gemini / OpenAI）またはローカルLLM（Ollama）連携による自動操作ランナー
