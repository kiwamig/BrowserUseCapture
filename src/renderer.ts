import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { planSafeLayout } from './layout-planner.js';
import { resolveTheme } from './themes.js';
import { synthesizeStepNarrations, type SynthesizedNarration } from './tts.js';
import type {
  RenderOptions,
  SafeLayoutPlan,
  TelopTheme,
  TimelineData,
  TimelineEntry,
  TitleCorner,
  ViewportSize,
} from './types.js';

/**
 * Resolves an external FFmpeg CLI binary installed on the user's machine.
 * BrowserUseCapture intentionally invokes FFmpeg as an external tool rather than
 * bundling GPL binaries in the repository.
 */
async function resolveFfmpegPath(): Promise<string> {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }

  // 1. Check system PATH ("ffmpeg")
  const probe = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  if (probe.status === 0) {
    return 'ffmpeg';
  }

  // 2. Check optional user-installed "ffmpeg-static" if present locally
  try {
    const modName = 'ffmpeg-static';
    const mod = (await import(modName)) as { default?: string };
    if (mod.default && fs.existsSync(mod.default)) {
      return mod.default;
    }
  } catch {
    // not installed; fall through
  }

  throw new Error(
    [
      'FFmpeg CLI was not found on your system.',
      'Please install FFmpeg (external tool) or set FFMPEG_PATH:',
      '  - Windows: winget install Gyan.FFmpeg',
      '  - macOS:   brew install ffmpeg',
      '  - Linux:   sudo apt install ffmpeg',
    ].join('\n'),
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTitleCornerCss(corner: TitleCorner, withMockBackground: boolean): string {
  const topOffset = withMockBackground ? 60 : 24;
  switch (corner) {
    case 'top-left':
      return `top: ${topOffset}px; left: 28px;`;
    case 'bottom-right':
      return `bottom: 24px; right: 28px;`;
    case 'bottom-left':
      return `bottom: 24px; left: 28px;`;
    case 'top-right':
    default:
      return `top: ${topOffset}px; right: 28px;`;
  }
}

function buildTelopCardHtml(
  entry: TimelineEntry,
  totalSteps: number,
  videoTitle: string,
  theme: TelopTheme,
  withMockBackground = false,
  layout?: Pick<SafeLayoutPlan, 'telopPosition' | 'titleCorner'>,
): string {
  const effectivePos = layout?.telopPosition ?? theme.position;
  const effectiveCorner: TitleCorner =
    layout?.titleCorner ?? (effectivePos === 'top' ? 'bottom-right' : 'top-right');
  const strokeCss = theme.textStroke
    ? `-webkit-text-stroke: ${theme.textStroke}; paint-order: stroke fill;`
    : '';
  const alignItems = effectivePos === 'top' ? 'flex-start' : 'flex-end';
  const paddingEdge =
    effectivePos === 'top'
      ? `padding-top: ${theme.marginEdgePx}px;`
      : `padding-bottom: ${theme.marginEdgePx}px;`;

  const progressPercent = Math.min(100, Math.round((entry.index / Math.max(1, totalSteps)) * 100));

  const mockBgHtml = withMockBackground
    ? `
    <div class="mock-bg">
      <div class="mock-topbar">
        <span class="mock-dot"></span><span class="mock-dot"></span><span class="mock-dot"></span>
        <span class="mock-url">https://app.example.com/workspace</span>
      </div>
      <div class="mock-content">
        <div class="mock-sidebar">
          <div class="mock-nav active">ダッシュボード</div>
          <div class="mock-nav">プロジェクト設定</div>
          <div class="mock-nav">メンバー管理</div>
          <div class="mock-nav">連携・API</div>
        </div>
        <div class="mock-main">
          <div class="mock-h">ワークスペース設定</div>
          <div class="mock-input-label">表示名</div>
          <div class="mock-input">新しいプロジェクト</div>
          <div class="mock-btn-hl" style="outline: 3px solid ${theme.highlightColor}; box-shadow: 0 0 0 5px ${theme.highlightColor}44;">
            設定を保存する
          </div>
        </div>
      </div>
    </div>`
    : '';

  const titlePillPositionCss = buildTitleCornerCss(effectiveCorner, withMockBackground);

  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    background: ${withMockBackground ? '#e2e8f0' : 'transparent'};
    font-family: ${theme.fontFamily};
    overflow: hidden;
  }
  .mock-bg {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    background: linear-gradient(135deg, #f8fafc 0%, #e2e8f0 100%);
  }
  .mock-topbar {
    height: 44px;
    background: #1e293b;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 18px;
    color: #cbd5e1;
    font-size: 13px;
  }
  .mock-dot { width: 11px; height: 11px; border-radius: 50%; background: #475569; }
  .mock-url { margin-left: 12px; background: #0f172a; padding: 5px 14px; border-radius: 6px; color: #94a3b8; }
  .mock-content { flex: 1; display: grid; grid-template-columns: 230px 1fr; }
  .mock-sidebar { background: #ffffff; border-right: 1px solid #cbd5e1; padding: 24px 16px; display: flex; flex-direction: column; gap: 10px; }
  .mock-nav { padding: 10px 14px; border-radius: 8px; font-size: 14px; color: #475569; font-weight: 600; }
  .mock-nav.active { background: #eef2ff; color: #4f46e5; }
  .mock-main { padding: 40px 56px; color: #0f172a; }
  .mock-h { font-size: 24px; font-weight: 800; margin-bottom: 22px; }
  .mock-input-label { font-size: 13px; font-weight: 600; color: #475569; margin-bottom: 8px; }
  .mock-input { width: 420px; background: #fff; border: 1.5px solid #cbd5e1; border-radius: 10px; padding: 12px 16px; font-size: 15px; color: #1e293b; }
  .mock-btn-hl { display: inline-block; margin-top: 22px; background: #0f172a; color: #fff; padding: 12px 24px; border-radius: 10px; font-size: 15px; font-weight: 700; }

  .canvas {
    position: relative;
    width: 100%;
    height: 100%;
    display: flex;
    justify-content: center;
    align-items: ${alignItems};
    ${paddingEdge}
    padding-left: 28px;
    padding-right: 28px;
    z-index: 2;
  }
  .title-pill {
    position: absolute;
    ${titlePillPositionCss}
    background: ${theme.backgroundColor};
    border: ${theme.border};
    color: ${theme.subtextColor};
    font-size: 16px;
    font-weight: 600;
    padding: 8px 16px;
    border-radius: 999px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
    display: flex;
    align-items: center;
    gap: 10px;
    z-index: 3;
  }
  .title-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: ${theme.badgeBgColor};
  }
  .card {
    position: relative;
    max-width: ${theme.maxWidthPercent}%;
    background: ${theme.backgroundColor};
    border: ${theme.border};
    border-radius: ${theme.borderRadiusPx}px;
    box-shadow: ${theme.boxShadow};
    padding: ${theme.padding};
    display: flex;
    align-items: center;
    gap: 18px;
    overflow: hidden;
  }
  .badge {
    flex-shrink: 0;
    background: ${theme.badgeBgColor};
    color: ${theme.badgeTextColor};
    font-weight: 800;
    font-size: 15px;
    letter-spacing: 0.06em;
    padding: 7px 14px;
    border-radius: 999px;
    white-space: nowrap;
  }
  .texts {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .main-text {
    color: ${theme.textColor};
    font-size: ${theme.fontSizePx}px;
    font-weight: 700;
    line-height: 1.35;
    ${strokeCss}
  }
  .sub-text {
    color: ${theme.subtextColor};
    font-size: ${theme.subtextFontSizePx}px;
    font-weight: 500;
    line-height: 1.35;
  }
  .progress-bar {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 4px;
    width: ${progressPercent}%;
    background: ${theme.badgeBgColor};
  }
</style>
</head>
<body>
  ${mockBgHtml}
  <div class="canvas">
    <div class="title-pill">
      <span class="title-dot"></span>
      <span>${escapeHtml(videoTitle)}</span>
      <span style="opacity:0.75;">${entry.index} / ${totalSteps}</span>
    </div>
    <div class="card">
      ${entry.badge ? `<span class="badge">${escapeHtml(entry.badge)}</span>` : ''}
      <div class="texts">
        <div class="main-text">${escapeHtml(entry.telop)}</div>
        ${entry.subtext ? `<div class="sub-text">${escapeHtml(entry.subtext)}</div>` : ''}
      </div>
      <div class="progress-bar"></div>
    </div>
  </div>
</body>
</html>`;
}

export interface PreviewImageOptions {
  theme?: string | TelopTheme;
  outputPath: string;
  language?: string;
  title?: string;
  badge?: string;
  telop?: string;
  subtext?: string;
  viewport?: ViewportSize;
}

/**
 * Generates a standalone 16:9 PNG preview image showing how the telop design looks
 * over a generic web application screen. Useful for design confirmation & Studio export.
 */
export async function renderTelopPreviewImage(options: PreviewImageOptions): Promise<string> {
  const theme =
    typeof options.theme === 'object' && options.theme !== null
      ? options.theme
      : resolveTheme(options.theme);
  const viewport = options.viewport ?? { width: 1920, height: 1080 };
  const outputPath = path.resolve(options.outputPath);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const lang = (options.language ?? 'ja').trim().toLowerCase();
  const isJa = !lang || lang === 'ja' || lang.includes('japan') || lang.includes('日本');

  const sampleEntry: TimelineEntry = {
    index: 2,
    badge: options.badge ?? 'STEP 2',
    telop:
      options.telop ??
      (isJa
        ? '対象のボタンをクリックして設定を保存します'
        : 'Click the target button to save your workspace settings'),
    subtext:
      options.subtext ??
      (isJa
        ? 'このように操作説明のテロップが画面上に表示されます'
        : 'Explanation captions appear cleanly synced with each browser action'),
    action: 'click',
    startSec: 0,
    endSec: 3,
  };

  const html = buildTelopCardHtml(
    sampleEntry,
    4,
    options.title ?? (isJa ? 'ブラウザ操作ガイド' : 'Browser Walkthrough Guide'),
    theme,
    true,
  );

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.screenshot({ path: outputPath, type: 'png' });
  } finally {
    await browser.close();
  }

  return outputPath;
}

async function generateTelopOverlays(
  timeline: TimelineData,
  theme: TelopTheme,
  tempDir: string,
  layout: SafeLayoutPlan,
): Promise<Array<{ pngPath: string; startSec: number; endSec: number }>> {
  const overlays: Array<{ pngPath: string; startSec: number; endSec: number }> = [];
  if (timeline.entries.length === 0) return overlays;

  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({
      viewport: timeline.viewport,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    for (const entry of timeline.entries) {
      if (!entry.telop?.trim()) continue;
      const html = buildTelopCardHtml(entry, timeline.entries.length, timeline.title, theme, false, layout);
      await page.setContent(html, { waitUntil: 'load' });
      const pngPath = path.join(tempDir, `telop_${String(entry.index).padStart(3, '0')}.png`);
      await page.screenshot({
        path: pngPath,
        omitBackground: true,
        type: 'png',
      });
      overlays.push({
        pngPath,
        startSec: entry.startSec,
        endSec: entry.endSec,
      });
    }
  } finally {
    await browser.close();
  }

  return overlays;
}

async function runFfmpeg(args: string[]): Promise<void> {
  const bin = await resolveFfmpegPath();
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', (err) => reject(new Error(`Failed to start ffmpeg (${bin}): ${err.message}`)));
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg exited with code ${code}.\n${stderr.slice(-1500)}`));
      }
    });
  });
}

function findRawVideo(sessionDir: string): string {
  const files = fs.readdirSync(sessionDir);
  const webm = files.find((f) => f.endsWith('.webm'));
  if (webm) return path.join(sessionDir, webm);
  const mp4 = files.find((f) => f.endsWith('.mp4') && !f.endsWith('_rendered.mp4'));
  if (mp4) return path.join(sessionDir, mp4);
  throw new Error(`No raw video (.webm) found in ${sessionDir}`);
}

export async function renderVideo(
  options: RenderOptions,
): Promise<{
  outputPath: string;
  durationSec: number;
  themeUsed: string;
  hasAudio: boolean;
  layoutUsed: SafeLayoutPlan;
}> {
  const timelinePath = path.resolve(options.timelinePath);
  if (!fs.existsSync(timelinePath)) {
    throw new Error(`Timeline file not found: ${timelinePath}`);
  }

  const timeline = JSON.parse(fs.readFileSync(timelinePath, 'utf-8')) as TimelineData;
  const sessionDir = path.dirname(timelinePath);
  const rawVideoPath = options.rawVideoPath
    ? path.resolve(options.rawVideoPath)
    : findRawVideo(sessionDir);

  const theme = resolveTheme(options.theme ?? timeline.theme);
  const crf = options.crf ?? 20;
  const fps = options.fps ?? 30;

  const defaultOut = path.join(sessionDir, `output_${theme.name}.mp4`);
  const outputPath = options.outputPath ? path.resolve(options.outputPath) : defaultOut;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  const includeTelop = options.includeTelop ?? true;
  const skipTelopOverlay = !includeTelop || (timeline.liveTelop && !options.forceOverlay);
  const layoutUsed = planSafeLayout(timeline, theme, options.autoAvoidUi ?? true);
  const tempDir = path.join(sessionDir, `.render_tmp_${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const overlays =
      skipTelopOverlay || timeline.entries.length === 0
        ? []
        : await generateTelopOverlays(timeline, theme, tempDir, layoutUsed);

    let narrations: SynthesizedNarration[] = [];
    if (options.tts?.enabled && timeline.entries.length > 0) {
      narrations = await synthesizeStepNarrations(timeline.entries, tempDir, options.tts);
    }

    if (overlays.length === 0 && narrations.length === 0) {
      await runFfmpeg([
        '-y',
        '-i',
        rawVideoPath,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-preset',
        'medium',
        '-crf',
        String(crf),
        '-r',
        String(fps),
        '-movflags',
        '+faststart',
        outputPath,
      ]);
      return {
        outputPath,
        durationSec: timeline.durationSec,
        themeUsed: theme.name,
        hasAudio: false,
        layoutUsed,
      };
    }

    const args: string[] = ['-y', '-i', rawVideoPath];
    for (const ov of overlays) {
      args.push('-i', ov.pngPath);
    }
    const audioInputStartIdx = 1 + overlays.length;
    for (const nar of narrations) {
      args.push('-i', nar.wavPath);
    }

    const filterLines: string[] = [];

    // Video overlay chain (normalized so step 1 starts at t=0 and adjacent steps never overlap)
    let videoMap = '0:v';
    if (overlays.length > 0) {
      const normalized = overlays.map((ov, idx) => {
        const startSec = idx === 0 ? 0 : Math.max(0, ov.startSec);
        const nextStart = idx < overlays.length - 1 ? Math.max(startSec + 0.05, overlays[idx + 1].startSec) : null;
        return { ...ov, startSec, endSec: nextStart };
      });

      let currentLabel = '[0:v]';
      normalized.forEach((ov, idx) => {
        const inputIdx = idx + 1;
        const nextLabel = idx === normalized.length - 1 ? '[vout]' : `[v${idx}]`;
        const enableExpr =
          ov.endSec === null
            ? `gte(t,${ov.startSec.toFixed(3)})`
            : `gte(t,${ov.startSec.toFixed(3)})*lt(t,${ov.endSec.toFixed(3)})`;
        filterLines.push(
          `${currentLabel}[${inputIdx}:v]overlay=0:0:enable='${enableExpr}'${nextLabel}`,
        );
        currentLabel = nextLabel;
      });
      videoMap = '[vout]';
    }

    // Audio narration delay & mix chain
    let audioMap: string | null = null;
    if (narrations.length > 0) {
      const delayedLabels: string[] = [];
      narrations.forEach((nar, idx) => {
        const inputIdx = audioInputStartIdx + idx;
        const delayMs = Math.max(0, Math.round(nar.startSec * 1000));
        const label = `[a${idx}]`;
        filterLines.push(`[${inputIdx}:a]adelay=${delayMs}|${delayMs}${label}`);
        delayedLabels.push(label);
      });
      if (delayedLabels.length === 1) {
        audioMap = delayedLabels[0];
      } else {
        filterLines.push(
          `${delayedLabels.join('')}amix=inputs=${delayedLabels.length}:duration=longest:normalize=0[aout]`,
        );
        audioMap = '[aout]';
      }
    }

    const filterScriptPath = path.join(tempDir, 'filter_complex.txt');
    fs.writeFileSync(filterScriptPath, filterLines.join(';\n'), 'utf-8');

    args.push('-filter_complex_script', filterScriptPath, '-map', videoMap);
    if (audioMap) {
      args.push('-map', audioMap, '-c:a', 'aac', '-b:a', '192k');
    }

    args.push(
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-preset',
      'medium',
      '-crf',
      String(crf),
      '-r',
      String(fps),
      '-movflags',
      '+faststart',
      outputPath,
    );

    await runFfmpeg(args);
    return {
      outputPath,
      durationSec: timeline.durationSec,
      themeUsed: theme.name,
      hasAudio: narrations.length > 0,
      layoutUsed,
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
