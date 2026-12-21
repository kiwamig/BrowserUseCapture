



# BrowserUseCapture

**あらゆるAIエージェント作業環境（MCP / CLI / SDK）で使える、汎用 Browser Use キャプチャハーネス。**

AIエージェント（Antigravity / Claude Code / Claude Desktop / Cursor / Windsurf / AutoGPT / 自作エージェント等）がブラウザを自動操作している様子を **フルHD（1920×1080）動画＋構造化タイムライン** として自動キャプチャし、**オプションで説明テロップ・クリックハイライト・彩りTTSナレーション音声を合成して操作説明動画（MP4）にも仕上げられる** オープンソースツールです。

---

## 🎬 生成サンプル（例：ChatGPT の始め方 解説動画）

`BrowserUseCapture` を使って、実際のブラウザ操作の自動キャプチャから説明テロップ・ハイライト・ナレーション音声合成までを一気通貫で生成したサンプルです（約55秒 / フルHD 1920×1080）：

https://github.com/user-attachments/assets/f3c9fad8-ec27-47c7-a393-ac89423c8389

<video src="https://github.com/kiwamig/BrowserUseCapture/raw/main/assets/chatgpt_getting_started_v3.mp4" controls width="100%"></video>

---

## 主な特徴

- **汎用 Browser Use キャプチャ（基本モード）**:
  - AIエージェントのブラウザ操作（URL遷移・クリック・入力・スクロール等）を **最大化ウィンドウ＆フルHD（1920×1080）** で録画し、操作履歴（`timeline.json`）を自動記録。
  - `--no-telop`（または MCP の `includeTelop: false`）で、テロップ無しの純粋な操作キャプチャ動画としても書き出し可能。
  - **Cookie 同意バナーの自動「すべて拒否」**: `DNT: 1` / `Sec-GPC: 1` ヘッダー付与＋主要CMPや日本語・英語の「すべて拒否 / 必須のみ / Reject all / Decline all」ボタンを自動検出してクリック。
  - **ログイン済みChrome接続（CDP）**: `--cdp http://127.0.0.1:9222` で普段ログイン済みのChromeへ接続可能。
- **オプション: 操作説明動画（チュートリアル）化**:
  - クリック波紋・要素ハイライト枠・仮想カーソル演出、および HTML/CSS 透過PNG合成による **日本語文字化けゼロの説明テロップ** を自動付与。
  - ステップ進捗ピルの自動退避（上部/下部テロップと重ならない配置）＆半開区間タイムライン制御により、冒頭から末尾まで重なり・途切れゼロで描画。
- **オプション: 彩り TTS（Irodori-TTS）による一貫した読み上げ音声**:
  - [Aratako/Irodori-TTS](https://github.com/Aratako/Irodori-TTS) をローカルに別途導入して組み合わせることで、各ステップの説明テロップに合わせた日本語ナレーション音声を自動合成＆MP4へミックス可能。
  - **自然言語での指示に対応**: AI エージェントに対して「**音声合成でナレーションをつけてください**」のように伝えるだけで、自動でナレーション音声付き MP4 を生成できます。
  - **自動話者ロック＋固定シード**により、複数セクションをまたいでも一貫した同一話者の声質を維持します。
- **あらゆるAIエージェント環境に対応**:
  - **標準 MCP サーバー**（`dist/mcp-server.js`）として Antigravity / Claude Code / Claude Desktop / Cursor / Windsurf 等にそのまま接続可能。
  - **CLI & Node.js ライブラリ** として AutoGPT や独自エージェントパイプラインからも組み込み可能。
  - **BrowserUseCapture Studio（Web UI）** で、テロップデザイン・フォント・プレビューPNG確認や、Gemini / OpenAI / Ollama（ローカルLLM）連携による直接操作が可能。

---

## クイックスタート

### 前提ツール（外部インストール）
動画エンコードには外部ツールとして **FFmpeg** を使用します（ライセンス配慮のため本リポジトリにはバイナリを同梱していません）：
```bash
# Windows (winget)
winget install Gyan.FFmpeg

# macOS (Homebrew)
brew install ffmpeg

# Ubuntu / Debian
sudo apt install ffmpeg
```

### インストール
```bash
git clone https://github.com/kiwamig/BrowserUseCapture.git
cd BrowserUseCapture

npm install
npx playwright install chromium
npm run build
```

### 1. 一番簡単・標準的な使い方（AIエージェントにそのまま頼むだけ）

本ツールの**標準的な使い方**はとてもシンプルです。MCP の設定やシナリオ YAML の手書きをしなくても、**リポジトリをクローンして AI エージェントで開くだけ**で、すぐに動画を作成できます。

1. 上記の「インストール」を実行して `BrowserUseCapture` を手元に用意する（初回のみ）
2. クローンした `BrowserUseCapture` フォルダを、お使いの AI エージェント（Antigravity / Claude Code / Cursor / Windsurf 等）でワークスペースとして開く
3. チャット欄で、普段どおり日本語で話しかけるだけ！
   - **説明動画を作りたいとき**:
     > 「ChatGPT の始め方の説明動画を作ってください」
   - **具体的な Web UI 操作を録画して解説動画にしたいとき**:
     > 「Googleマップで東京スカイツリーを検索して、公式サイトの営業時間を確認する Web UI 操作をして動画を録画し、説明動画を作ってください」
   - **テロップ無しで操作の様子だけ録画したいとき**:
     > 「〇〇の Web UI を操作して、手順の動画を録画してください（テロップなし）」

これだけで、AI エージェントが同梱スキル（`.agent/skills/browser-use-capture/SKILL.md`）を自動で読み込み、テロップデザインの確認からブラウザ自動操作、フルHD MP4 動画の書き出しまでを一気通貫で行ってくれます。

### 2. シナリオ実行（説明動画モード / 純粋キャプチャモード）
```bash
# 説明テロップ付きフルHD MP4を生成
node dist/cli.js run examples/demo-scenario.yaml --theme modern

# テロップ無しの純粋な Browser Use キャプチャMP4を生成
node dist/cli.js run examples/demo-scenario.yaml --no-telop
```

### 3. BrowserUseCapture Studio（デザインプレビュー & AI操作UI）
```bash
npm run studio
```
- `http://127.0.0.1:4173/#design`: フォント指定・配色調整・16:9 プレビューPNG生成・彩りTTS試聴＆固定話者ロック
- `http://127.0.0.1:4173/#runner`: Gemini API / OpenAI API / Ollama（ローカルLLM）連携で任意のURLを自動操作＆動画化

### 4. あらゆる MCP 対応 AI エージェントへの接続
`mcp_config.example.json` を参考に、お使いのAIエージェント（Antigravity / Claude Desktop / Claude Code / Cursor / Windsurf 等）の MCP 設定へ追加してください：

```json
{
  "mcpServers": {
    "browser-use-capture": {
      "command": "node",
      "args": ["/ABS/PATH/TO/BrowserUseCapture/dist/mcp-server.js"]
    }
  }
}
```
また、`.agent/skills/browser-use-capture/SKILL.md` に Agent Skill 形式のガイドを同梱しています。

### 5. オプション: 彩り TTS（Irodori-TTS）との組み合わせ
```bash
git clone https://github.com/Aratako/Irodori-TTS.git .local/Irodori-TTS
cd .local/Irodori-TTS
uv sync --extra cu128   # NVIDIA CUDA 12.8（CPUのみの場合は --extra cpu）
```
導入後は、AI エージェントに自然言語で次のように伝えるだけでナレーション付き MP4 を自動生成できます：
> 「**音声合成でナレーションをつけてください**」（声質や話し方のイメージもそのまま指定できます）

CLI から直接実行する場合は、`--tts`（および任意で `--ref-wav`, `--tts-seed`）を付けるだけでナレーション付き MP4 を生成できます。

---

## CLI コマンド一覧

| コマンド | 説明 |
| --- | --- |
| `browser-use-capture run <scenario.yaml>` | シナリオを実行してフルHD MP4を生成（`--no-telop` / `--tts` 対応） |
| `browser-use-capture render <timeline.json>` | 録画済みタイムラインから別テーマでMP4を再レンダリング |
| `browser-use-capture preview` | テロップデザインの 16:9 プレビューPNG画像を生成 |
| `browser-use-capture studio` | デザインプレビュー＆AI操作ランナー Web UI を起動 |
| `browser-use-capture ai "<指示>" --url <URL>` | LLM（Gemini / OpenAI / Ollama）で自律操作＆動画生成 |
| `browser-use-capture themes` | 組み込みテロップテーマ一覧を表示 |
| `browser-use-capture init [file]` | シナリオYAMLの雛形を作成 |

---

## Acknowledgements & Special Thanks

`BrowserUseCapture` は、以下の素晴らしいオープンソースプロジェクトの力によって成り立っています。開発者およびコミュニティの皆様に心より感謝いたします。

- **[Playwright](https://github.com/microsoft/playwright)** (Apache-2.0) — 信頼性の高いブラウザ自動操作・画面録画・透過PNGレンダリング基盤
- **[Model Context Protocol (MCP) TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)** (MIT) — あらゆるAIエージェント環境と連携するための標準プロトコル実装
- **[FFmpeg](https://ffmpeg.org/)** (LGPL-2.1+ / GPL-2.0+, 外部CLI連携) — 高品質な動画トランスコード・テロップ合成・音声ミックスエンジン
- **[Aratako/Irodori-TTS](https://github.com/Aratako/Irodori-TTS)** (Code: MIT, オプション外部連携) — 自然な日本語表現とリファレンス話者固定を実現する音声合成モデル
- **[Commander.js](https://github.com/tj/commander.js)** (MIT) / **[Zod](https://github.com/colinhacks/zod)** (MIT) / **[yaml](https://github.com/eemeli/yaml)** (ISC) / **[TypeScript](https://github.com/microsoft/TypeScript)** (Apache-2.0)

各ライブラリ・外部ツールの詳細なライセンス表記は [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md) をご覧ください。

---

## ライセンス

[MIT License](./LICENSE)
