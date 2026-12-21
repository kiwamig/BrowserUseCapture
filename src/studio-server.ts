import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { renderVideo } from './renderer.js';
import { BUILTIN_THEMES, resolveTheme } from './themes.js';
import type { TelopTheme, TimelineData } from './types.js';

export interface StudioServerOptions {
  port?: number;
  host?: string;
  outputDir?: string;
  themesDir?: string;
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

function listSessions(outputDir: string) {
  if (!fs.existsSync(outputDir)) return [];
  const entries = fs.readdirSync(outputDir, { withFileTypes: true });
  const sessions: Array<{
    id: string;
    title: string;
    createdAt: string;
    durationSec: number;
    stepsCount: number;
    timelinePath: string;
    videos: string[];
  }> = [];

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const dir = path.join(outputDir, ent.name);
    const tlPath = path.join(dir, 'timeline.json');
    if (!fs.existsSync(tlPath)) continue;
    try {
      const tl = JSON.parse(fs.readFileSync(tlPath, 'utf-8')) as TimelineData;
      const videos = fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.mp4'))
        .sort()
        .reverse();
      sessions.push({
        id: ent.name,
        title: tl.title,
        createdAt: tl.createdAt,
        durationSec: tl.durationSec,
        stepsCount: tl.entries.length,
        timelinePath: tlPath,
        videos,
      });
    } catch {
      // ignore invalid session folders
    }
  }
  return sessions.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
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
<title>anti-browse-capture Studio — テロップ＆動画デザインエディタ</title>
<style>
  :root {
    --bg: #0b1020;
    --panel: #131b2e;
    --panel-border: rgba(148, 163, 184, 0.18);
    --text: #f1f5f9;
    --muted: #94a3b8;
    --accent: #6366f1;
    --accent-hover: #818cf8;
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
    padding: 14px 24px;
    border-bottom: 1px solid var(--panel-border);
    background: rgba(19, 27, 46, 0.9);
    backdrop-filter: blur(8px);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
    font-weight: 800;
    font-size: 17px;
  }
  .brand-badge {
    background: var(--accent);
    color: #fff;
    font-size: 11px;
    padding: 3px 9px;
    border-radius: 999px;
    letter-spacing: 0.05em;
  }
  .layout {
    display: grid;
    grid-template-columns: 360px 1fr;
    gap: 20px;
    padding: 20px 24px;
    flex: 1;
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
  input[type="text"], input[type="number"], select, textarea {
    background: #0f172a;
    border: 1px solid var(--panel-border);
    color: var(--text);
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 13px;
    width: 100%;
  }
  input[type="color"] {
    width: 100%;
    height: 36px;
    border: 1px solid var(--panel-border);
    border-radius: 8px;
    background: #0f172a;
    cursor: pointer;
    padding: 2px;
  }
  input[type="range"] {
    width: 100%;
    accent-color: var(--accent);
  }
  .btn {
    background: var(--accent);
    color: #fff;
    border: none;
    border-radius: 9px;
    padding: 9px 14px;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.15s ease;
  }
  .btn:hover { background: var(--accent-hover); }
  .btn.secondary {
    background: #1e293b;
    border: 1px solid var(--panel-border);
  }
  .btn.secondary:hover { background: #334155; }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }

  .stage-wrap {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .preview-box {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    border-radius: 12px;
    overflow: hidden;
    border: 1px solid var(--panel-border);
    background:
      radial-gradient(circle at 20% 20%, rgba(99,102,241,0.22), transparent 45%),
      linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%);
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
  .mock-body {
    flex: 1;
    padding: 36px 48px;
    color: #0f172a;
    position: relative;
  }
  .mock-card {
    background: #ffffff;
    border-radius: 14px;
    padding: 24px;
    max-width: 520px;
    box-shadow: 0 10px 30px rgba(15,23,42,0.1);
  }
  .mock-btn {
    display: inline-block;
    margin-top: 14px;
    padding: 10px 20px;
    border-radius: 999px;
    background: #0f172a;
    color: #fff;
    font-weight: 700;
    font-size: 14px;
    position: relative;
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
    top: 16px;
    right: 20px;
    font-size: 12px;
    font-weight: 600;
    padding: 6px 12px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .status {
    font-size: 12px;
    color: #38bdf8;
    min-height: 18px;
  }
  .timeline-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 10px;
    max-height: 220px;
    overflow-y: auto;
  }
  .tl-item {
    display: grid;
    grid-template-columns: 76px 1fr 90px;
    gap: 8px;
    align-items: center;
    background: #0f172a;
    border: 1px solid var(--panel-border);
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 12px;
  }
  video {
    width: 100%;
    border-radius: 10px;
    background: #000;
    margin-top: 10px;
  }
</style>
</head>
<body>
  <header>
    <div class="brand">
      <span>🎬 anti-browse-capture Studio</span>
      <span class="brand-badge">OSS THEME &amp; VIDEO EDITOR</span>
    </div>
    <div class="btn-row">
      <button class="btn secondary" id="btnExportJson">JSONダウンロード</button>
      <button class="btn" id="btnSaveTheme">テーマを保存 (themes/*.json)</button>
    </div>
  </header>

  <main class="layout">
    <section class="panel">
      <h2>テロップデザイン設定</h2>
      <div class="controls">
        <label class="field">
          プリセット / 保存済みテーマ読み込み
          <select id="presetSelect"></select>
        </label>

        <div class="row">
          <label class="field">
            テーマ名（保存ファイル名）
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
          プレビュー用テロップ本文
          <input type="text" id="sampleTelop" value="「投稿する」ボタンをクリックして公開します" />
        </label>
        <label class="field">
          プレビュー用サブテキスト
          <input type="text" id="sampleSubtext" value="入力内容を確認してから押してください" />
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
            文字の縁取り (YouTube風)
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
        <h2>リアルタイムプレビュー (16:9)</h2>
        <div class="preview-box" id="previewBox">
          <div class="mock-browser">
            <div class="mock-bar">
              <span class="dot"></span><span class="dot"></span><span class="dot"></span>
              <span style="margin-left:8px;">https://example-service.app/compose</span>
            </div>
            <div class="mock-body">
              <div class="mock-card">
                <div style="font-weight:700; margin-bottom:8px;">新規投稿を作成</div>
                <div style="background:#f1f5f9; padding:12px; border-radius:8px; font-size:13px; color:#334155;">
                  anti-browse-capture で自動操作＆テロップ付き解説動画を作成しました！
                </div>
                <div class="mock-btn" id="mockHighlightTarget">投稿する</div>
              </div>
            </div>
          </div>
          <div class="preview-overlay" id="previewOverlay"></div>
        </div>
      </div>

      <div class="panel">
        <h2>
          <span>録画セッションの再レンダリング＆テロップ編集</span>
          <button class="btn secondary" id="btnRefreshSessions" style="padding:5px 10px; font-size:12px;">更新</button>
        </h2>
        <div class="row">
          <label class="field">
            録画済みセッション (output/)
            <select id="sessionSelect"></select>
          </label>
          <div style="display:flex; align-items:flex-end; gap:8px;">
            <button class="btn" id="btnRenderSession" style="width:100%;">このデザインでMP4書き出し</button>
          </div>
        </div>
        <div class="status" id="renderStatus" style="margin-top:8px;"></div>
        <div class="timeline-list" id="timelineList"></div>
        <video id="resultVideo" controls style="display:none;"></video>
      </div>
    </section>
  </main>

<script>
  let allThemes = {};
  let currentSession = null;
  let currentTimeline = null;

  const $ = (id) => document.getElementById(id);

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
    return {
      hex: '#' + toHex(m[1]) + toHex(m[2]) + toHex(m[3]),
      alpha: m[4] !== undefined ? Number(m[4]) : 1,
    };
  }

  function getCurrentThemeObject() {
    const fontSizePx = Number($('fontSizePx').value);
    const borderRadiusPx = Number($('borderRadiusPx').value);
    const bgAlpha = Number($('bgAlpha').value);
    const borderWidth = Number($('borderWidth').value);
    return {
      name: $('themeName').value.trim() || 'custom',
      description: 'Created in anti-browse-capture Studio',
      position: $('position').value,
      fontFamily: '"Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", "Noto Sans JP", system-ui, sans-serif',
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
    const telop = $('sampleTelop').value;
    const subtext = $('sampleSubtext').value;

    overlay.innerHTML = \`
      <div class="preview-title-pill" style="background:\${t.backgroundColor}; border:\${t.border}; color:\${t.subtextColor};">
        <span style="width:8px; height:8px; border-radius:50%; background:\${t.badgeBgColor};"></span>
        <span>操作説明デモ</span>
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
          <div style="color:\${t.textColor}; font-size:\${Math.round(t.fontSizePx * 0.78)}px; font-weight:700; line-height:1.35; \${strokeCss}">\${telop}</div>
          \${subtext ? \`<div style="color:\${t.subtextColor}; font-size:\${Math.round(t.subtextFontSizePx * 0.85)}px; margin-top:3px;">\${subtext}</div>\` : ''}
        </div>
        <div style="position:absolute; left:0; bottom:0; height:4px; width:50%; background:\${t.badgeBgColor};"></div>
      </div>
    \`;
  }

  function applyThemeToForm(t) {
    $('themeName').value = t.name;
    $('position').value = t.position || 'bottom';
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

  async function loadThemes() {
    const res = await fetch('/api/themes');
    allThemes = await res.json();
    const sel = $('presetSelect');
    sel.innerHTML = '';
    for (const [name, t] of Object.entries(allThemes)) {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = \`\${name} — \${t.description || ''}\`;
      sel.appendChild(opt);
    }
    if (allThemes.modern) applyThemeToForm(allThemes.modern);
  }

  async function loadSessions() {
    const res = await fetch('/api/sessions');
    const sessions = await res.json();
    const sel = $('sessionSelect');
    sel.innerHTML = '';
    if (sessions.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '(まだ録画セッションがありません)';
      sel.appendChild(opt);
      $('timelineList').innerHTML = '';
      return;
    }
    for (const s of sessions) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = \`\${s.title} (\${s.stepsCount}ステップ / \${s.durationSec}s)\`;
      sel.appendChild(opt);
    }
    await selectSession(sessions[0].id);
  }

  async function selectSession(id) {
    if (!id) return;
    currentSession = id;
    const res = await fetch(\`/api/sessions/\${encodeURIComponent(id)}/timeline\`);
    currentTimeline = await res.json();
    const list = $('timelineList');
    list.innerHTML = '';
    currentTimeline.entries.forEach((entry, idx) => {
      const row = document.createElement('div');
      row.className = 'tl-item';
      row.innerHTML = \`
        <span style="color:#818cf8; font-weight:700;">\${entry.badge}</span>
        <input type="text" value="\${entry.telop.replace(/"/g, '&quot;')}" data-idx="\${idx}" />
        <span style="color:#94a3b8; text-align:right;">\${entry.startSec.toFixed(1)}s–\${entry.endSec.toFixed(1)}s</span>
      \`;
      row.querySelector('input').addEventListener('input', (e) => {
        currentTimeline.entries[idx].telop = e.target.value;
      });
      list.appendChild(row);
    });
  }

  document.querySelectorAll('input, select').forEach((el) => {
    if (el.id === 'presetSelect' || el.id === 'sessionSelect') return;
    el.addEventListener('input', renderPreview);
  });

  $('presetSelect').addEventListener('change', (e) => {
    const t = allThemes[e.target.value];
    if (t) applyThemeToForm(t);
  });

  $('sessionSelect').addEventListener('change', (e) => selectSession(e.target.value));
  $('btnRefreshSessions').addEventListener('click', loadSessions);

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
  });

  $('btnExportJson').addEventListener('click', () => {
    const theme = getCurrentThemeObject();
    const blob = new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = \`\${theme.name}.json\`;
    a.click();
  });

  $('btnRenderSession').addEventListener('click', async () => {
    if (!currentSession) return;
    const btn = $('btnRenderSession');
    btn.disabled = true;
    $('renderStatus').textContent = '🎞️ MP4をレンダリング中です...';
    try {
      const theme = getCurrentThemeObject();
      const res = await fetch(\`/api/sessions/\${encodeURIComponent(currentSession)}/render\`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme, timeline: currentTimeline }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Render failed');
      $('renderStatus').textContent = \`✅ 書き出し完了: \${data.outputPath}\`;
      const video = $('resultVideo');
      video.src = \`/api/sessions/\${encodeURIComponent(currentSession)}/video/\${encodeURIComponent(data.fileName)}?t=\${Date.now()}\`;
      video.style.display = 'block';
    } catch (e) {
      $('renderStatus').textContent = \`❌ エラー: \${e.message}\`;
    } finally {
      btn.disabled = false;
    }
  });

  loadThemes();
  loadSessions();
</script>
</body>
</html>`;
}

export function startStudioServer(options: StudioServerOptions = {}): Promise<{ url: string; close: () => void }> {
  const port = options.port ?? 4173;
  const host = options.host ?? '127.0.0.1';
  const outputDir = path.resolve(options.outputDir ?? './output');
  const themesDir = path.resolve(options.themesDir ?? './themes');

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

      if (req.method === 'GET' && pathname === '/api/sessions') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(listSessions(outputDir)));
        return;
      }

      const tlMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/timeline$/);
      if (req.method === 'GET' && tlMatch) {
        const sessionId = path.basename(decodeURIComponent(tlMatch[1]));
        const tlPath = path.join(outputDir, sessionId, 'timeline.json');
        if (!fs.existsSync(tlPath)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Timeline not found' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(fs.readFileSync(tlPath, 'utf-8'));
        return;
      }

      const renderMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/render$/);
      if (req.method === 'POST' && renderMatch) {
        const sessionId = path.basename(decodeURIComponent(renderMatch[1]));
        const sessionDir = path.join(outputDir, sessionId);
        const tlPath = path.join(sessionDir, 'timeline.json');
        if (!fs.existsSync(tlPath)) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Session not found' }));
          return;
        }
        const body = await readJsonBody<{ theme: TelopTheme; timeline?: TimelineData }>(req);
        if (body.timeline) {
          fs.writeFileSync(tlPath, JSON.stringify(body.timeline, null, 2), 'utf-8');
        }
        fs.mkdirSync(themesDir, { recursive: true });
        const safeThemeName = (body.theme.name || 'studio').replace(/[^a-zA-Z0-9_-]/g, '-');
        const tempThemePath = path.join(themesDir, `${safeThemeName}.json`);
        fs.writeFileSync(tempThemePath, JSON.stringify({ ...body.theme, name: safeThemeName }, null, 2), 'utf-8');

        const result = await renderVideo({
          timelinePath: tlPath,
          theme: tempThemePath,
          forceOverlay: true,
        });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            ok: true,
            outputPath: result.outputPath,
            fileName: path.basename(result.outputPath),
          }),
        );
        return;
      }

      const videoMatch = pathname.match(/^\/api\/sessions\/([^/]+)\/video\/([^/]+)$/);
      if (req.method === 'GET' && videoMatch) {
        const sessionId = path.basename(decodeURIComponent(videoMatch[1]));
        const fileName = path.basename(decodeURIComponent(videoMatch[2]));
        const filePath = path.join(outputDir, sessionId, fileName);
        if (!fs.existsSync(filePath)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const stat = fs.statSync(filePath);
        res.writeHead(200, {
          'Content-Type': 'video/mp4',
          'Content-Length': stat.size,
        });
        fs.createReadStream(filePath).pipe(res);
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
