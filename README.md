# anti-browse-capture

**AIによるブラウザ自動操作（Browser Use）＋画面録画＋説明テロップ合成を一発で完結させ、Webサービスの操作説明動画（MP4）を自動生成するオープンソース・ハーネス。**

Antigravity の **MCPサーバー＆スキル** としてチャット指示だけで動かせるほか、**スタンドアロンCLI（シナリオYAML / Gemini API / OpenAI / Ollama ローカルLLM）** および **ブラウザ上でテロップデザインを自由にカスタマイズできる Studio Web UI** を同梱しています。

---

## 主な特徴

- **操作＆説明テロップの自動同期**: クリック・文字入力・スクロールなどの各操作に合わせ、**クリック波紋・要素ハイライト枠・カーソル演出** と **説明テロップ** を自動で記録。
- **一発で高品質MP4を書き出し（FFmpeg同梱）**: `ffmpeg-static` を内蔵しているため、システムへのFFmpeg手動インストール不要。HTML/CSSレンダリングの透過テロップを合成するため、**日本語フォント・角丸・縁取り・ステップ進捗バーが文字化けゼロ** で美しく描画されます。
- **Telop Design Studio（ブラウザ別タブでデザインプレビュー＆AI操作）**: `npm run studio` でローカルWeb UIを起動。
  - **デザインプレビュータブ**: 汎用Web画面上でフォント・文字サイズ・配色・縁取り・配置をリアルタイムプレビューし、**16:9 プレビューPNG画像生成** やカスタムテーマ（`themes/*.json`）保存が可能。
  - **AIブラウザ操作タブ（API / ローカルLLM連携）**: Gemini API / OpenAI API / Ollama と連携し、URLと自然言語の指示からブラウザ自動操作〜MP4生成を実行可能。
- **オプション: 彩り TTS（Irodori-TTS）ナレーション音声合成**: [Aratako/Irodori-TTS](https://github.com/Aratako/Irodori-TTS) をローカル導入（`.local/Irodori-TTS`）すると、各ステップの説明テロップに合わせた日本語読み上げ音声を自動生成して MP4 にミックス可能。
- **Antigravity 対話ヒアリング対応**: 同梱スキル `.agent/skills/anti-browse-capture/SKILL.md` により、Antigravity 上でテロップ設定（テーマ・位置・フォント・配色・TTS有無）を順番に確認し、プレビュー画像を生成してから動画撮影へ進めます。
- **ハイブリッド駆動（Antigravity + スタンドアロン）**:
  - **Antigravity連携**: リポジトリ内に `.agent/skills/anti-browse-capture/SKILL.md` と MCPサーバー（`dist/mcp-server.js`）を同梱。クローンして「〇〇の操作説明動画を作って」と指示するだけで完結。
  - **AI自律実行モード**: Gemini API / OpenAI API / Ollama（ローカルLLM）に対応。
  - **ログイン済みChrome接続（CDP）**: `--cdp http://127.0.0.1:9222` で普段ログイン済みのChromeセッションへ接続可能。

---

## クイックスタート

```bash
git clone https://github.com/kiwamig/anti-browse-capture.git
cd anti-browse-capture

npm install
npx playwright install chromium
npm run build
```

### 1. 動作確認（モックSNS投稿の解説動画を生成）
```bash
npm run test:smoke
```
`output/` 配下に、操作録画（`.webm`）・タイムライン（`timeline.json`）・テロップ合成済み動画（`output_modern.mp4` / `output_youtube.mp4`）が生成されます。

### 2. シナリオYAMLから解説動画を一発生成
```bash
npm run dev -- run examples/demo-scenario.yaml --theme modern
```

### 3. テロップデザインをブラウザ別タブでカスタマイズ（Studio UI）
```bash
npm run studio
```
ブラウザで `http://127.0.0.1:4173` を開くと、以下がリアルタイムに操作できます：
- プリセット（`modern` / `youtube` / `minimal` / `dark`）をベースにした自由なデザイン調整
- カスタムテーマの保存（`themes/<name>.json`）＆ JSONダウンロード
- 録画済みセッションのテロップ文言編集 ＆ その場で MP4 再書き出し・再生プレビュー

### 4. Antigravity で使う（MCPサーバー登録）
`mcp_config.example.json` を参考に、Antigravity の MCP 設定に以下を追加してください：

```json
{
  "mcpServers": {
    "anti-browse-capture": {
      "command": "node",
      "args": ["/ABS/PATH/TO/anti-browse-capture/dist/mcp-server.js"]
    }
  }
}
```
その後、Antigravity のチャットで次のように指示するだけで、ブラウザ操作からテロップ付きMP4生成まで自動で完結します：

> 「〇〇のページを開いて、テキスト入力から投稿完了までの手順を解説動画にして」

※このリポジトリには `.agent/skills/anti-browse-capture/SKILL.md` が同梱されているため、Antigravity でプロジェクトを開くだけで使い方やワークフローが自動認識されます。

### 5. スタンドアロン AI モード（Gemini / OpenAI / Ollama）
```bash
# Gemini API
export GEMINI_API_KEY="your-key"
npm run dev -- ai "検索ボックスに anti-browse-capture と入力して検索結果を表示する" --url https://example.com --provider gemini

# ローカルLLM (Ollama)
npm run dev -- ai "ページ内の主要リンクを順番に紹介する" --url https://example.com --provider ollama --model qwen2.5:7b
```

---

## CLIコマンド一覧

| コマンド | 説明 |
| --- | --- |
| `anti-browse-capture run <scenario.yaml>` | シナリオを実行してテロップ付きMP4を一発生成 |
| `anti-browse-capture render <timeline.json> --theme <name>` | 録画済みタイムラインから別テーマでMP4を再レンダリング |
| `anti-browse-capture studio` | テロップデザイン編集＆再レンダリング用Web UIを起動 |
| `anti-browse-capture ai "<指示>" --url <URL>` | LLM（Gemini/OpenAI/Ollama）で自律操作＆動画生成 |
| `anti-browse-capture themes` | 組み込みテロップテーマ一覧を表示 |
| `anti-browse-capture init [file]` | シナリオYAMLの雛形を作成 |

---

## カスタムテーマの仕組み

Studio で保存したテーマ（例: `themes/my-brand.json`）は、CLI や MCP からそのまま名前指定で利用できます：

```bash
npm run dev -- run examples/demo-scenario.yaml --theme my-brand
```

---

## ライセンス

[MIT License](./LICENSE)
