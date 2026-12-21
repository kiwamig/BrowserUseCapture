---
name: anti-browse-capture
description: Automatically operate any web browser workflow step-by-step, capture the screen with animated click highlights, and render a tutorial MP4 video with synchronized explanation telops (and optional Irodori-TTS narration). Includes interactive design confirmation and preview image generation.
---

# anti-browse-capture Skill

このスキルは、**あらゆるWebサービス・Webアプリのブラウザ操作**を自動で実行・録画し、説明テロップ（およびオプションの彩りTTSナレーション音声）付きの解説動画（MP4）を一発生成するためのガイドです。

## 0. 初回セットアップ確認

未実行の場合は以下を実行してください：
```bash
npm install
npx playwright install chromium
npm run build
```

## 1. Antigravity 上でのデザイン・設定ヒアリング手順（重要）

ユーザーが「ブラウザ操作の動画を作って」「テロップデザインを決めたい」と依頼してきた場合、**いきなり録画せず、まず Studio の各設定項目を順番に質問（`ask_question` 等）して確認**してください（ユーザーが「おまかせ」「デフォルトで」と明言した場合は省略可）：

1. **ベーステーマ**: `modern`（標準グラスモーフィズム） / `youtube`（太字＋縁取り） / `minimal`（白ベース） / `dark`（ダークUI向け）
2. **テロップ表示位置**: 下部（`bottom`） / 上部（`top`）
3. **フォント**: ゴシック標準（Yu Gothic / Hiragino） / メイリオ / 明朝体 / UDゴシック / 等幅コード風 / 任意のカスタムフォント名
4. **配色・縁取りの調整（任意）**: 背景色・文字色・バッジ色・クリックハイライト色・縁取りの有無
5. **読み上げ音声（オプション：彩り TTS / Irodori-TTS）**: ナレーションを付けるか（付ける場合は声質・話し方のイメージ）

### プレビューPNG画像の自動生成と確認
ヒアリング結果が決まったら、録画に入る前に必ず：
1. カスタム設定がある場合は `save_custom_theme`（または `themes/<name>.json` 作成）で保存する
2. `generate_telop_preview`（または `npm run dev -- preview --theme <name> --output ./output/telop_preview.png`）で **16:9 プレビューPNG画像** を生成し、ユーザーに確認してもらう
3. OKが出たら実際のブラウザ自動操作＆動画生成へ進む

## 2. 動画生成の実行ルート

### ルートA: MCPサーバー経由（推奨・対話的自律操作）
1. `start_capture` で録画開始（ログインが必要なサービスは `cdpUrl: "http://127.0.0.1:9222"` を指定）
2. `perform_step` (`goto`) で対象ページを開く
3. `inspect_page` で操作可能な要素（セレクタ・テキスト）を取得
4. `perform_step` (`click` / `type` / `press` / `scroll` / `hover` / `wait` / `telop`) で1操作ずつ説明テロップを付けながら実行
5. `finish_and_render`（必要なら `ttsEnabled: true`, `voiceCaption`, `styleCaption` を指定）で MP4 を一発書き出し

### ルートB: シナリオYAML / CLI 経由（MCP未接続時でも動作）
```bash
npm run dev -- run examples/demo-scenario.yaml --theme modern
# 彩りTTSナレーション付きの場合（オプション）
npm run dev -- run examples/demo-scenario.yaml --theme modern --tts
```

## 3. Studio UI（デザインプレビュー ＆ 別タブ AIブラウザ操作）

```bash
npm run studio
```
- `http://127.0.0.1:4173/#design`: 汎用Web画面でのテロップデザインプレビュー・フォント指定・PNG生成・彩りTTSテスト試聴
- `http://127.0.0.1:4173/#runner`: API（Gemini / OpenAI）またはローカルLLM（Ollama）連携によるブラウザ自動操作＆動画生成タブ

## 4. オプション: 彩り TTS（Irodori-TTS）のローカル導入

音声読み上げを使いたい場合は、リポジトリ外（`.local/Irodori-TTS`）に [Aratako/Irodori-TTS](https://github.com/Aratako/Irodori-TTS) を導入します：
```bash
git clone https://github.com/Aratako/Irodori-TTS.git .local/Irodori-TTS
cd .local/Irodori-TTS
uv sync --extra cu128   # GPU(CUDA 12.8) / CPUのみの場合は --extra cpu
```
