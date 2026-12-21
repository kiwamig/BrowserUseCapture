import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { runAiCapture, type AiProvider } from './ai-runner.js';
import { renderTelopPreviewImage } from './renderer.js';
import { BUILTIN_THEMES, resolveTheme } from './themes.js';
import {
  DEFAULT_STYLE_CAPTION,
  DEFAULT_VOICE_CAPTION,
  getIrodoriStatus,
  synthesizeSingleSample,
} from './tts.js';
import type { TelopTheme } from './types.js';

export interface StudioServerOptions {
  port?: number;
  host?: string;
  outputDir?: string;
  themesDir?: string;
}

interface AiJobState {
  id: string;
  status: 'running' | 'done' | 'error';
  logs: string[];
  outputPath?: string;
  videoUrl?: string;
  error?: string;
}

function readJsonBody<T>(req: http.IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')) as T);
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

function listCustomThemes(themesDir: string): Record<string, TelopTheme> {
  const map: Record<string, TelopTheme> = {};
  if (!fs.existsSync(themesDir)) return map;
  for (const file of fs.readdirSync(themesDir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const parsed = resolveTheme(path.join(themesDir, file));
      map[parsed.name] = parsed;
    } catch {
      // ignore malformed theme json
    }
  }
  return map;
}

function buildStudioHtml(): string {
  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>BrowserUseCapture Studio — テロップデザイン &amp; AIブラウザ操作</title>
<style>
  :root {
    --bg: #0b1020;
    --panel: #131b2e;
    --panel-border: rgba(148, 163, 184, 0.18);
    --text: #f1f5f9;
    --muted: #94a3b8;
    --accent: #6366f1;
    --accent-hover: #818cf8;
    --ok: #10b981;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: "Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", system-ui, sans-serif;
    min-height: 100vh;
    display: flex;
    flex-direction: column;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 12px 24px;
    border-bottom: 1px solid var(--panel-border);
    background: rgba(19, 27, 46, 0.92);
    backdrop-filter: blur(8px);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 800;
    font-size: 16px;
  }
  .brand-badge {
    background: var(--accent);
    color: #fff;
    font-size: 11px;
    padding: 3px 9px;
    border-radius: 999px;
  }
  .tabs {
    display: flex;
    gap: 6px;
    background: #0f172a;
    padding: 4px;
    border-radius: 10px;
    border: 1px solid var(--panel-border);
  }
  .tab-btn {
    background: transparent;
    color: var(--muted);
    border: none;
    padding: 7px 14px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    text-decoration: none;
  }
  .tab-btn.active {
    background: var(--accent);
    color: #fff;
  }
  .layout {
    display: grid;
    grid-template-columns: 370px 1fr;
    gap: 20px;
    padding: 20px 24px;
    flex: 1;
  }
  .single-layout {
    max-width: 960px;
    width: 100%;
    margin: 0 auto;
    padding: 24px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  @media (max-width: 980px) {
    .layout { grid-template-columns: 1fr; }
  }
  .panel {
    background: var(--panel);
    border: 1px solid var(--panel-border);
    border-radius: 14px;
    padding: 18px;
  }
  .panel h2 {
    margin: 0 0 14px;
    font-size: 15px;
    color: #e2e8f0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .controls {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-height: calc(100vh - 130px);
    overflow-y: auto;
    padding-right: 4px;
  }
  label.field {
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12px;
    color: var(--muted);
  }
  .row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  input[type="text"], input[type="password"], input[type="number"], select, textarea {
    background: #0f172a;
    border: 1px solid var(--panel-border);
    color: var(--text);
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 13px;
    width: 100%;
    font-family: inherit;
  }
  textarea { resize: vertical; min-height: 76px; }
  input[type="color"] {
    width: 100%;
    height: 36px;
    border: 1px solid var(--panel-border);
    border-radius: 8px;
    background: #0f172a;
    cursor: pointer;
    padding: 2px;
  }
  input[type="range"] { width: 100%; accent-color: var(--accent); }
  .btn {
    background: var(--accent);
    color: #fff;
    border: none;
    border-radius: 9px;
    padding: 9px 14px;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
  }
  .btn:hover { background: var(--accent-hover); }
  .btn.secondary {
    background: #1e293b;
    border: 1px solid var(--panel-border);
  }
  .btn.secondary:hover { background: #334155; }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }

  .stage-wrap { display: flex; flex-direction: column; gap: 18px; }
  .preview-box {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid var(--panel-border);
    background: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%);
  }
  .mock-browser {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
  }
  .mock-bar {
    height: 36px;
    background: #1e293b;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 14px;
    color: #cbd5e1;
    font-size: 12px;
  }
  .dot { width: 10px; height: 10px; border-radius: 50%; background: #475569; }
  .mock-grid { flex: 1; display: grid; grid-template-columns: 180px 1fr; }
  .mock-side { background: #fff; border-right: 1px solid #cbd5e1; padding: 18px 12px; display: flex; flex-direction: column; gap: 8px; }
  .mock-nav { padding: 8px 10px; border-radius: 7px; font-size: 12px; color: #475569; font-weight: 600; }
  .mock-nav.active { background: #eef2ff; color: #4f46e5; }
  .mock-body { padding: 28px 36px; color: #0f172a; }
  .mock-input { width: 75%; background: #fff; border: 1.5px solid #cbd5e1; border-radius: 8px; padding: 9px 12px; font-size: 13px; color: #334155; margin-top: 8px; }
  .mock-btn {
    display: inline-block;
    margin-top: 16px;
    padding: 9px 18px;
    border-radius: 8px;
    background: #0f172a;
    color: #fff;
    font-weight: 700;
    font-size: 13px;
  }
  .preview-overlay {
    position: absolute;
    inset: 0;
    pointer-events: none;
    display: flex;
    justify-content: center;
    padding: 0 24px;
  }
  .preview-title-pill {
    position: absolute;
    top: 46px;
    right: 18px;
    font-size: 12px;
    font-weight: 600;
    padding: 5px 12px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .status { font-size: 12px; color: #38bdf8; min-height: 18px; }
  .pill-ok { background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.4); padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .pill-opt { background: rgba(148,163,184,0.16); color: #cbd5e1; border: 1px solid rgba(148,163,184,0.35); padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .hint-box {
    background: rgba(99,102,241,0.1);
    border: 1px solid rgba(99,102,241,0.3);
    border-radius: 10px;
    padding: 12px 14px;
    font-size: 12px;
    color: #cbd5e1;
    line-height: 1.55;
  }
  .log-box {
    background: #070b14;
    border: 1px solid var(--panel-border);
    border-radius: 10px;
    padding: 12px;
    font-family: Consolas, monospace;
    font-size: 12px;
    color: #a5b4fc;
    min-height: 110px;
    max-height: 240px;
    overflow-y: auto;
    white-space: pre-wrap;
  }
  .hidden { display: none !important; }
  img.generated-preview { width: 100%; border-radius: 10px; border: 1px solid var(--panel-border); margin-top: 10px; }
  video { width: 100%; border-radius: 10px; background: #000; margin-top: 12px; }
</style>
</head>
<body>
  <header>
    <div class="brand">
      <span>🎬 BrowserUseCapture Studio</span>
      <span class="brand-badge">Universal Browser Use Capture Harness</span>
    </div>
    <div class="tabs">
      <button class="tab-btn active" id="tabDesign">🎨 デザインプレビュー</button>
      <button class="tab-btn" id="tabRunner">🤖 AIブラウザ操作 (API / ローカルLLM)</button>
      <a class="tab-btn" href="#runner" target="_blank" rel="noopener" title="別タブでAI操作ランナーを開く">↗ 別タブ</a>
    </div>
    <div class="btn-row">
      <button class="btn secondary" id="btnGenPreviewPng">プレビュー画像(PNG)生成</button>
      <button class="btn secondary" id="btnExportJson">JSON出力</button>
      <button class="btn" id="btnSaveTheme">テーマ保存</button>
    </div>
  </header>

  <!-- TAB 1: DESIGN PREVIEW -->
  <main class="layout" id="viewDesign">
    <section class="panel">
      <h2>テロップデザイン設定</h2>
      <div class="controls">
        <label class="field">
          プリセット / 保存済みテーマ
          <select id="presetSelect"></select>
        </label>

        <div class="row">
          <label class="field">
            テーマ名
            <input type="text" id="themeName" value="my-custom" />
          </label>
          <label class="field">
            表示位置
            <select id="position">
              <option value="bottom">下部 (bottom)</option>
              <option value="top">上部 (top)</option>
            </select>
          </label>
        </div>

        <label class="field">
          フォントプリセット
          <select id="fontPreset">
            <option value='"Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", "Noto Sans JP", sans-serif'>ゴシック標準 (Yu Gothic / Hiragino)</option>
            <option value='"Meiryo", "Hiragino Sans", sans-serif'>メイリオ (Meiryo)</option>
            <option value='"Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", serif'>明朝体 (Yu Mincho / Serif)</option>
            <option value='"BIZ UDPGothic", "Yu Gothic UI", sans-serif'>UDゴシック (BIZ UDPGothic)</option>
            <option value='"Consolas", "SFMono-Regular", "Yu Gothic UI", monospace'>等幅テック風 (Monospace)</option>
            <option value="custom">カスタムフォント名を入力...</option>
          </select>
        </label>
        <label class="field" id="customFontWrap">
          カスタム font-family 指定
          <input type="text" id="fontFamily" value='"Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", "Noto Sans JP", sans-serif' />
        </label>

        <div class="row">
          <label class="field">
            文字サイズ (<span id="fontSizeVal">28</span>px)
            <input type="range" id="fontSizePx" min="18" max="48" value="28" />
          </label>
          <label class="field">
            角丸 (<span id="radiusVal">16</span>px)
            <input type="range" id="borderRadiusPx" min="0" max="32" value="16" />
          </label>
        </div>

        <div class="row">
          <label class="field">
            背景色
            <input type="color" id="bgHex" value="#0f172a" />
          </label>
          <label class="field">
            背景不透明度 (<span id="bgAlphaVal">0.88</span>)
            <input type="range" id="bgAlpha" min="0.2" max="1" step="0.02" value="0.88" />
          </label>
        </div>

        <div class="row">
          <label class="field">
            メイン文字色
            <input type="color" id="textColor" value="#f8fafc" />
          </label>
          <label class="field">
            サブ文字色
            <input type="color" id="subtextColor" value="#cbd5e1" />
          </label>
        </div>

        <div class="row">
          <label class="field">
            バッジ背景色
            <input type="color" id="badgeBgColor" value="#6366f1" />
          </label>
          <label class="field">
            バッジ文字色
            <input type="color" id="badgeTextColor" value="#ffffff" />
          </label>
        </div>

        <div class="row">
          <label class="field">
            枠線カラー
            <input type="color" id="borderHex" value="#94a3b8" />
          </label>
          <label class="field">
            クリックハイライト色
            <input type="color" id="highlightColor" value="#6366f1" />
          </label>
        </div>

        <div class="row">
          <label class="field">
            枠線の太さ (<span id="borderWidthVal">2</span>px)
            <input type="range" id="borderWidth" min="0" max="6" value="2" />
          </label>
          <label class="field">
            文字の縁取り
            <select id="textStroke">
              <option value="">なし</option>
              <option value="2px #0F172A">黒縁取り (2px)</option>
              <option value="3px #000000">太め黒縁取り (3px)</option>
              <option value="2px #FFFFFF">白縁取り (2px)</option>
            </select>
          </label>
        </div>

        <div class="status" id="themeStatus"></div>
      </div>
    </section>

    <section class="stage-wrap">
      <div class="panel">
        <h2>
          <span>デザインプレビュー (16:9 汎用Web画面イメージ)</span>
          <span style="font-size:12px; color:#94a3b8; font-weight:500;">動画生成は任意のAIエージェント（MCP / CLI）または「AIブラウザ操作」タブで行います</span>
        </h2>
        <div class="preview-box">
          <div class="mock-browser">
            <div class="mock-bar">
              <span class="dot"></span><span class="dot"></span><span class="dot"></span>
              <span style="margin-left:8px;">https://app.example.com/workspace</span>
            </div>
            <div class="mock-grid">
              <div class="mock-side">
                <div class="mock-nav active">ダッシュボード</div>
                <div class="mock-nav">プロジェクト設定</div>
                <div class="mock-nav">メンバー管理</div>
                <div class="mock-nav">連携・API</div>
              </div>
              <div class="mock-body">
                <div style="font-weight:800; font-size:17px;">ワークスペース設定</div>
                <div style="font-size:12px; color:#64748b; margin-top:8px;">表示名</div>
                <div class="mock-input">新しいプロジェクト</div>
                <div class="mock-btn" id="mockHighlightTarget">設定を保存する</div>
              </div>
            </div>
          </div>
          <div class="preview-overlay" id="previewOverlay"></div>
        </div>

        <div id="pngPreviewResult" class="hidden" style="margin-top:14px;">
          <div class="btn-row" style="justify-content:space-between;">
            <span class="status" id="pngStatus"></span>
            <a id="pngDownloadLink" class="btn secondary" download="telop_preview.png" style="text-decoration:none; padding:5px 12px; font-size:12px;">PNGを保存</a>
          </div>
          <img id="pngPreviewImg" class="generated-preview" alt="Generated telop preview" />
        </div>
      </div>

      <div class="panel">
        <h2>
          <span>🎙️ 彩り TTS（Irodori-TTS）読み上げオプション</span>
          <span id="ttsBadge" class="pill-opt">確認中...</span>
        </h2>
        <div class="hint-box" style="margin-bottom:12px;">
          OSS本体ではオプション機能です。ローカルに Irodori-TTS を導入すると、各ステップのテロップに合わせた日本語ナレーション音声を自動生成してMP4へミックスできます。
        </div>
        <div class="row">
          <label class="field">
            声質の説明 (Voice Caption)
            <input type="text" id="voiceCaption" value="${DEFAULT_VOICE_CAPTION}" />
          </label>
          <label class="field">
            話し方の説明 (Style Caption)
            <input type="text" id="styleCaption" value="${DEFAULT_STYLE_CAPTION}" />
          </label>
        </div>
        <div class="row" style="margin-top:10px;">
          <label class="field">
            固定シード値 (声の一貫性用)
            <input type="number" id="ttsSeed" value="42" />
          </label>
          <label class="field">
            固定話者リファレンス WAV（任意・空欄時は自動で最初のステップに話者ロック）
            <input type="text" id="ttsRefWav" placeholder="例: output/tts_sample.wav" />
          </label>
        </div>
        <div class="btn-row" style="margin-top:10px;">
          <button class="btn secondary" id="btnTestTts">テスト音声を生成して試聴</button>
          <button class="btn secondary" id="btnLockSampleVoice">このテスト音声を固定話者にセット</button>
          <span class="status" id="ttsStatus"></span>
        </div>
        <audio id="ttsAudio" controls class="hidden" style="width:100%; margin-top:10px;"></audio>
      </div>
    </section>
  </main>

  <!-- TAB 2: AI BROWSER RUNNER -->
  <main class="single-layout hidden" id="viewRunner">
    <div class="panel">
      <h2>🤖 AIブラウザ自動操作ランナー（API / ローカルLLM連携）</h2>
      <div class="hint-box" style="margin-bottom:14px;">
        MCP対応のAIエージェント（Antigravity / Claude Code / Cursor / Windsurf / AutoGPT 等）から直接操作するほか、このタブから <strong>Gemini API / OpenAI API / Ollama（ローカルLLM）</strong> と連携して任意のWebサイトを自動操作・録画し、オプションでテロップ付きMP4を生成できます。
      </div>

      <div class="row" style="margin-bottom:12px;">
        <label class="field">
          LLM プロバイダ
          <select id="aiProvider">
            <option value="gemini">Gemini API (gemini-2.5-flash)</option>
            <option value="openai">OpenAI API (gpt-4o-mini)</option>
            <option value="ollama">Ollama ローカルLLM (qwen2.5:7b)</option>
          </select>
        </label>
        <label class="field">
          モデル名（空欄ならデフォルト）
          <input type="text" id="aiModel" placeholder="例: gemini-2.5-flash / qwen2.5:7b" />
        </label>
      </div>

      <div class="row" style="margin-bottom:12px;">
        <label class="field">
          APIキー（環境変数設定済み・Ollamaの場合は空欄可）
          <input type="password" id="aiApiKey" placeholder="GEMINI_API_KEY / OPENAI_API_KEY" />
        </label>
        <label class="field">
          カスタム Base URL（Ollama / OpenAI互換用・任意）
          <input type="text" id="aiBaseUrl" placeholder="例: http://127.0.0.1:11434/v1" />
        </label>
      </div>

      <div class="row" style="margin-bottom:12px;">
        <label class="field">
          開始URL
          <input type="text" id="aiUrl" placeholder="https://example.com" />
        </label>
        <label class="field">
          使用するテロップテーマ
          <select id="aiTheme"></select>
        </label>
      </div>

      <div class="row" style="margin-bottom:12px;">
        <label class="field">
          言語指定（テロップ・ブラウザロケール）
          <select id="aiLangPreset">
            <option value="Japanese">日本語 (デフォルト)</option>
            <option value="English">English</option>
            <option value="custom">その他（自由入力）</option>
          </select>
        </label>
        <label class="field">
          自由入力言語（その他選択時・任意の言語名）
          <input type="text" id="aiLangCustom" value="Japanese" placeholder="例: English, 中文, 한국어, Français" />
        </label>
      </div>

      <label class="field" style="margin-bottom:12px;">
        実行したいブラウザ操作の指示（自然言語）
        <textarea id="aiInstruction" placeholder="例: ページ内のドキュメントリンクをクリックして、検索欄にキーワードを入力し、結果が表示されるまでの手順を丁寧に説明して"></textarea>
      </label>

      <div class="row" style="margin-bottom:14px;">
        <label class="field">
          ログイン済みChrome接続 CDP URL（任意）
          <input type="text" id="aiCdpUrl" placeholder="例: http://127.0.0.1:9222" />
        </label>
        <label class="field" style="justify-content:center;">
          <span style="margin-bottom:4px;">オプション</span>
          <span style="display:flex; gap:14px; align-items:center; color:#e2e8f0; font-size:13px;">
            <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
              <input type="checkbox" id="aiUseTts" /> 彩りTTS読み上げを付ける
            </label>
            <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
              <input type="checkbox" id="aiHeadless" /> ヘッドレス実行
            </label>
          </span>
        </label>
      </div>

      <div class="btn-row">
        <button class="btn" id="btnStartAi">🚀 自動操作＆動画生成を開始</button>
        <span class="status" id="aiStatus"></span>
      </div>

      <div class="log-box" id="aiLogs" style="margin-top:14px;">ここに実行ログが表示されます...</div>
      <video id="aiResultVideo" controls class="hidden"></video>
    </div>
  </main>

<script>
  let allThemes = {};
  const $ = (id) => document.getElementById(id);

  function switchTab(tab) {
    const isRunner = tab === 'runner';
    $('viewDesign').classList.toggle('hidden', isRunner);
    $('viewRunner').classList.toggle('hidden', !isRunner);
    $('tabDesign').classList.toggle('active', !isRunner);
    $('tabRunner').classList.toggle('active', isRunner);
    history.replaceState(null, '', isRunner ? '#runner' : '#design');
  }

  $('tabDesign').addEventListener('click', () => switchTab('design'));
  $('tabRunner').addEventListener('click', () => switchTab('runner'));
  if (location.hash === '#runner') switchTab('runner');

  function hexToRgba(hex, alpha) {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) || 15;
    const g = parseInt(clean.slice(2, 4), 16) || 23;
    const b = parseInt(clean.slice(4, 6), 16) || 42;
    return \`rgba(\${r}, \${g}, \${b}, \${alpha})\`;
  }

  function parseRgbaToHexAlpha(rgba) {
    const m = rgba.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
    if (!m) return { hex: '#0f172a', alpha: 0.88 };
    const toHex = (n) => Number(n).toString(16).padStart(2, '0');
    return { hex: '#' + toHex(m[1]) + toHex(m[2]) + toHex(m[3]), alpha: m[4] !== undefined ? Number(m[4]) : 1 };
  }

  function getCurrentThemeObject() {
    const fontSizePx = Number($('fontSizePx').value);
    const borderRadiusPx = Number($('borderRadiusPx').value);
    const bgAlpha = Number($('bgAlpha').value);
    const borderWidth = Number($('borderWidth').value);
    return {
      name: $('themeName').value.trim() || 'custom',
      description: 'Created in BrowserUseCapture Studio',
      position: $('position').value,
      fontFamily: $('fontFamily').value.trim() || '"Yu Gothic UI", sans-serif',
      fontSizePx,
      subtextFontSizePx: Math.max(13, Math.round(fontSizePx * 0.64)),
      textColor: $('textColor').value,
      subtextColor: $('subtextColor').value,
      textStroke: $('textStroke').value || undefined,
      backgroundColor: hexToRgba($('bgHex').value, bgAlpha),
      border: borderWidth > 0 ? \`\${borderWidth}px solid \${$('borderHex').value}\` : 'none',
      borderRadiusPx,
      boxShadow: '0 12px 32px rgba(0, 0, 0, 0.42)',
      badgeBgColor: $('badgeBgColor').value,
      badgeTextColor: $('badgeTextColor').value,
      highlightColor: $('highlightColor').value,
      padding: '16px 26px',
      maxWidthPercent: 86,
      marginEdgePx: 26,
    };
  }

  function renderPreview() {
    const t = getCurrentThemeObject();
    $('fontSizeVal').textContent = t.fontSizePx;
    $('radiusVal').textContent = t.borderRadiusPx;
    $('bgAlphaVal').textContent = Number($('bgAlpha').value).toFixed(2);
    $('borderWidthVal').textContent = $('borderWidth').value;

    const btn = $('mockHighlightTarget');
    btn.style.boxShadow = \`0 0 0 4px \${t.highlightColor}55\`;
    btn.style.outline = \`3px solid \${t.highlightColor}\`;
    btn.style.outlineOffset = '3px';

    const overlay = $('previewOverlay');
    overlay.style.alignItems = t.position === 'top' ? 'flex-start' : 'flex-end';
    overlay.style.paddingTop = t.position === 'top' ? '48px' : '0';
    overlay.style.paddingBottom = t.position === 'bottom' ? '22px' : '0';

    const strokeCss = t.textStroke ? \`-webkit-text-stroke: \${t.textStroke}; paint-order: stroke fill;\` : '';

    const pillPosCss = t.position === 'top' ? 'bottom:18px; top:auto; right:18px;' : 'top:46px; bottom:auto; right:18px;';

    overlay.innerHTML = \`
      <div class="preview-title-pill" style="\${pillPosCss} background:\${t.backgroundColor}; border:\${t.border}; color:\${t.subtextColor}; font-family:\${t.fontFamily};">
        <span style="width:8px; height:8px; border-radius:50%; background:\${t.badgeBgColor};"></span>
        <span>ブラウザ操作ガイド</span>
        <span style="opacity:0.75;">2 / 4</span>
      </div>
      <div style="
        position:relative;
        max-width:\${t.maxWidthPercent}%;
        background:\${t.backgroundColor};
        border:\${t.border};
        border-radius:\${t.borderRadiusPx}px;
        box-shadow:\${t.boxShadow};
        padding:\${t.padding};
        font-family:\${t.fontFamily};
        display:flex;
        align-items:center;
        gap:14px;
        overflow:hidden;
      ">
        <span style="
          flex-shrink:0;
          background:\${t.badgeBgColor};
          color:\${t.badgeTextColor};
          font-weight:800;
          font-size:13px;
          padding:6px 12px;
          border-radius:999px;
        ">STEP 2</span>
        <div>
          <div style="color:\${t.textColor}; font-size:\${Math.round(t.fontSizePx * 0.78)}px; font-weight:700; line-height:1.35; \${strokeCss}">対象のボタンをクリックして設定を保存します</div>
          <div style="color:\${t.subtextColor}; font-size:\${Math.round(t.subtextFontSizePx * 0.85)}px; margin-top:3px;">このように操作説明のテロップが画面上に表示されます</div>
        </div>
        <div style="position:absolute; left:0; bottom:0; height:4px; width:50%; background:\${t.badgeBgColor};"></div>
      </div>
    \`;
  }

  function applyThemeToForm(t) {
    $('themeName').value = t.name;
    $('position').value = t.position || 'bottom';
    $('fontFamily').value = t.fontFamily || '"Yu Gothic UI", sans-serif';
    const presetOpt = Array.from($('fontPreset').options).find((o) => o.value === t.fontFamily);
    $('fontPreset').value = presetOpt ? presetOpt.value : 'custom';
    $('fontSizePx').value = t.fontSizePx || 28;
    $('borderRadiusPx').value = t.borderRadiusPx ?? 16;
    const bg = parseRgbaToHexAlpha(t.backgroundColor || 'rgba(15,23,42,0.88)');
    $('bgHex').value = bg.hex;
    $('bgAlpha').value = bg.alpha;
    $('textColor').value = t.textColor || '#f8fafc';
    $('subtextColor').value = t.subtextColor || '#cbd5e1';
    $('badgeBgColor').value = t.badgeBgColor || '#6366f1';
    $('badgeTextColor').value = t.badgeTextColor || '#ffffff';
    $('highlightColor').value = t.highlightColor || '#6366f1';
    $('textStroke').value = t.textStroke || '';
    const bm = (t.border || '').match(/([\\d.]+)px\\s+solid\\s+(#[0-9a-f]{6})/i);
    if (bm) {
      $('borderWidth').value = Math.round(Number(bm[1]));
      $('borderHex').value = bm[2];
    }
    renderPreview();
  }

  $('fontPreset').addEventListener('change', (e) => {
    if (e.target.value !== 'custom') {
      $('fontFamily').value = e.target.value;
      renderPreview();
    }
  });

  document.querySelectorAll('#viewDesign input, #viewDesign select').forEach((el) => {
    if (el.id === 'presetSelect' || el.id === 'fontPreset' || el.id === 'voiceCaption' || el.id === 'styleCaption') return;
    el.addEventListener('input', renderPreview);
  });

  async function loadThemes() {
    const res = await fetch('/api/themes');
    allThemes = await res.json();
    const sel = $('presetSelect');
    const aiSel = $('aiTheme');
    sel.innerHTML = '';
    aiSel.innerHTML = '';
    for (const [name, t] of Object.entries(allThemes)) {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = \`\${name} — \${t.description || ''}\`;
      sel.appendChild(opt);
      const opt2 = opt.cloneNode(true);
      aiSel.appendChild(opt2);
    }
    if (allThemes.modern) applyThemeToForm(allThemes.modern);
  }

  async function loadTtsStatus() {
    const res = await fetch('/api/tts/status');
    const st = await res.json();
    const badge = $('ttsBadge');
    if (st.installed) {
      badge.className = 'pill-ok';
      badge.textContent = '✅ Irodori-TTS 導入済み (ローカル)';
    } else {
      badge.className = 'pill-opt';
      badge.textContent = 'オプション未導入 (.local/Irodori-TTS)';
    }
  }

  $('presetSelect').addEventListener('change', (e) => {
    const t = allThemes[e.target.value];
    if (t) applyThemeToForm(t);
  });

  $('btnSaveTheme').addEventListener('click', async () => {
    const theme = getCurrentThemeObject();
    const res = await fetch('/api/themes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(theme),
    });
    const data = await res.json();
    $('themeStatus').textContent = res.ok ? \`✅ 保存しました: \${data.path}\` : \`❌ \${data.error}\`;
    await loadThemes();
    $('presetSelect').value = theme.name;
    $('aiTheme').value = theme.name;
  });

  $('btnExportJson').addEventListener('click', () => {
    const theme = getCurrentThemeObject();
    const blob = new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = \`\${theme.name}.json\`;
    a.click();
  });

  $('btnGenPreviewPng').addEventListener('click', async () => {
    const btn = $('btnGenPreviewPng');
    btn.disabled = true;
    $('themeStatus').textContent = '🖼️ 16:9 プレビューPNG画像を生成中...';
    try {
      const theme = getCurrentThemeObject();
      const res = await fetch('/api/preview-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Preview generation failed');
      const url = \`/api/preview-image/latest?t=\${Date.now()}\`;
      $('pngPreviewImg').src = url;
      $('pngDownloadLink').href = url;
      $('pngStatus').textContent = \`✅ プレビュー画像を生成しました: \${data.path}\`;
      $('pngPreviewResult').classList.remove('hidden');
      $('themeStatus').textContent = '✅ プレビューPNG画像を生成しました';
    } catch (e) {
      $('themeStatus').textContent = \`❌ \${e.message}\`;
    } finally {
      btn.disabled = false;
    }
  });

  $('btnTestTts').addEventListener('click', async () => {
    const btn = $('btnTestTts');
    btn.disabled = true;
    $('ttsStatus').textContent = '🎙️ Irodori-TTS でテスト音声を生成中（初回はモデル読み込みに少し時間がかかります）...';
    try {
      const res = await fetch('/api/tts/sample', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: 'こんにちは。操作説明のナレーション音声テストです。',
          voiceCaption: $('voiceCaption').value,
          styleCaption: $('styleCaption').value,
          seed: Number($('ttsSeed').value) || 42,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'TTS failed');
      window.__lastTtsSamplePath = data.path;
      const audio = $('ttsAudio');
      audio.src = \`/api/tts/sample/latest?t=\${Date.now()}\`;
      audio.classList.remove('hidden');
      audio.play().catch(() => {});
      $('ttsStatus').textContent = '✅ テスト音声を生成しました';
    } catch (e) {
      $('ttsStatus').textContent = \`❌ \${e.message}\`;
    } finally {
      btn.disabled = false;
    }
  });

  $('btnLockSampleVoice').addEventListener('click', () => {
    if (!window.__lastTtsSamplePath) {
      $('ttsStatus').textContent = '先に「テスト音声を生成して試聴」を実行してください';
      return;
    }
    $('ttsRefWav').value = window.__lastTtsSamplePath;
    $('ttsStatus').textContent = \`🔒 固定話者として設定しました: \${window.__lastTtsSamplePath}\`;
  });

  $('aiLangPreset').addEventListener('change', (e) => {
    if (e.target.value !== 'custom') {
      $('aiLangCustom').value = e.target.value;
    } else {
      $('aiLangCustom').focus();
    }
  });

  $('btnStartAi').addEventListener('click', async () => {
    const url = $('aiUrl').value.trim();
    const instruction = $('aiInstruction').value.trim();
    if (!url || !instruction) {
      $('aiStatus').textContent = '❌ 開始URLと操作指示を入力してください';
      return;
    }
    const btn = $('btnStartAi');
    btn.disabled = true;
    $('aiStatus').textContent = '🚀 AIブラウザ操作を実行中...';
    $('aiLogs').textContent = 'ジョブを開始しました...\\n';
    $('aiResultVideo').classList.add('hidden');

    try {
      const res = await fetch('/api/ai/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: $('aiProvider').value,
          model: $('aiModel').value.trim() || undefined,
          apiKey: $('aiApiKey').value.trim() || undefined,
          baseUrl: $('aiBaseUrl').value.trim() || undefined,
          startUrl: url,
          instruction,
          language: $('aiLangCustom').value.trim() || 'Japanese',
          theme: $('aiTheme').value,
          cdpUrl: $('aiCdpUrl').value.trim() || undefined,
          headless: $('aiHeadless').checked,
          tts: $('aiUseTts').checked
            ? {
                enabled: true,
                voiceCaption: $('voiceCaption').value,
                styleCaption: $('styleCaption').value,
                refWav: $('ttsRefWav').value.trim() || undefined,
                seed: Number($('ttsSeed').value) || 42,
                lockSpeaker: true,
              }
            : undefined,
        }),
      });
      const { jobId, error } = await res.json();
      if (!res.ok) throw new Error(error || 'Failed to start AI job');

      const timer = setInterval(async () => {
        const poll = await fetch(\`/api/ai/jobs/\${encodeURIComponent(jobId)}\`);
        const job = await poll.json();
        $('aiLogs').textContent = (job.logs || []).join('\\n');
        $('aiLogs').scrollTop = $('aiLogs').scrollHeight;
        if (job.status === 'done') {
          clearInterval(timer);
          btn.disabled = false;
          $('aiStatus').textContent = \`✅ 動画生成完了: \${job.outputPath}\`;
          if (job.videoUrl) {
            const v = $('aiResultVideo');
            v.src = job.videoUrl + '?t=' + Date.now();
            v.classList.remove('hidden');
          }
        } else if (job.status === 'error') {
          clearInterval(timer);
          btn.disabled = false;
          $('aiStatus').textContent = \`❌ エラー: \${job.error}\`;
        }
      }, 1000);
    } catch (e) {
      btn.disabled = false;
      $('aiStatus').textContent = \`❌ \${e.message}\`;
    }
  });

  loadThemes();
  loadTtsStatus();
</script>
</body>
</html>`;
}

export function startStudioServer(options: StudioServerOptions = {}): Promise<{ url: string; close: () => void }> {
  const port = options.port ?? 4173;
  const host = options.host ?? '127.0.0.1';
  const outputDir = path.resolve(options.outputDir ?? './output');
  const themesDir = path.resolve(options.themesDir ?? './themes');
  const jobs = new Map<string, AiJobState>();
  let latestPreviewPng = path.join(outputDir, 'telop_preview.png');
  let latestTtsWav = path.join(outputDir, 'tts_sample.wav');

  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${host}:${port}`);
    const pathname = reqUrl.pathname;

    try {
      if (req.method === 'GET' && pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildStudioHtml());
        return;
      }

      if (req.method === 'GET' && pathname === '/api/themes') {
        const merged = { ...BUILTIN_THEMES, ...listCustomThemes(themesDir) };
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(merged));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/themes') {
        const body = await readJsonBody<TelopTheme>(req);
        const safeName = (body.name || 'custom').replace(/[^a-zA-Z0-9_-]/g, '-');
        fs.mkdirSync(themesDir, { recursive: true });
        const filePath = path.join(themesDir, `${safeName}.json`);
        fs.writeFileSync(filePath, JSON.stringify({ ...body, name: safeName }, null, 2), 'utf-8');
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, name: safeName, path: filePath }));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/preview-image') {
        const body = await readJsonBody<{ theme: TelopTheme }>(req);
        latestPreviewPng = await renderTelopPreviewImage({
          theme: body.theme,
          outputPath: path.join(outputDir, 'telop_preview.png'),
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, path: latestPreviewPng }));
        return;
      }

      if (req.method === 'GET' && pathname === '/api/preview-image/latest') {
        if (!fs.existsSync(latestPreviewPng)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'image/png' });
        fs.createReadStream(latestPreviewPng).pipe(res);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/tts/status') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(getIrodoriStatus()));
        return;
      }

      if (req.method === 'POST' && pathname === '/api/tts/sample') {
        const body = await readJsonBody<{ text?: string; voiceCaption?: string; styleCaption?: string; seed?: number }>(req);
        latestTtsWav = await synthesizeSingleSample(
          body.text || 'こんにちは。操作説明のナレーション音声テストです。',
          path.join(outputDir, 'tts_sample.wav'),
          {
            enabled: true,
            voiceCaption: body.voiceCaption,
            styleCaption: body.styleCaption,
            seed: body.seed ?? 42,
            lockSpeaker: true,
          },
        );
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, path: latestTtsWav }));
        return;
      }

      if (req.method === 'GET' && pathname === '/api/tts/sample/latest') {
        if (!fs.existsSync(latestTtsWav)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'audio/wav' });
        fs.createReadStream(latestTtsWav).pipe(res);
        return;
      }

      if (req.method === 'POST' && pathname === '/api/ai/run') {
        const body = await readJsonBody<{
          provider: AiProvider;
          model?: string;
          apiKey?: string;
          baseUrl?: string;
          startUrl: string;
          instruction: string;
          language?: string;
          theme?: string;
          cdpUrl?: string;
          headless?: boolean;
          tts?: { enabled: boolean; voiceCaption?: string; styleCaption?: string; refWav?: string; seed?: number; lockSpeaker?: boolean };
        }>(req);

        const jobId = `job_${Date.now()}`;
        const job: AiJobState = { id: jobId, status: 'running', logs: ['[Studio] Starting AI capture...'] };
        jobs.set(jobId, job);

        runAiCapture({
          ...body,
          outputDir,
          onLog: (msg) => job.logs.push(msg),
        })
          .then((result) => {
            job.status = 'done';
            job.outputPath = result.outputPath;
            const rel = path.relative(outputDir, result.outputPath).split(path.sep).map(encodeURIComponent).join('/');
            job.videoUrl = `/api/output/${rel}`;
            job.logs.push(`✅ Done: ${result.outputPath}`);
          })
          .catch((err: Error) => {
            job.status = 'error';
            job.error = err.message;
            job.logs.push(`❌ Error: ${err.message}`);
          });

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ jobId }));
        return;
      }

      const jobMatch = pathname.match(/^\/api\/ai\/jobs\/([^/]+)$/);
      if (req.method === 'GET' && jobMatch) {
        const job = jobs.get(decodeURIComponent(jobMatch[1]));
        if (!job) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Job not found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(job));
        return;
      }

      if (req.method === 'GET' && pathname.startsWith('/api/output/')) {
        const rel = pathname.slice('/api/output/'.length).split('/').map(decodeURIComponent).join(path.sep);
        const full = path.resolve(outputDir, rel);
        if (!full.startsWith(outputDir) || !fs.existsSync(full)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const stat = fs.statSync(full);
        res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': stat.size });
        fs.createReadStream(full).pipe(res);
        return;
      }

      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const url = `http://${host}:${port}`;
      resolve({
        url,
        close: () => server.close(),
      });
    });
  });
}
