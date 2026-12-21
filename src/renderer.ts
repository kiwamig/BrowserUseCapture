import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ffmpegStatic from 'ffmpeg-static';
import { chromium } from 'playwright';
import { resolveTheme } from './themes.js';
import type { RenderOptions, TelopTheme, TimelineData, TimelineEntry } from './types.js';

function getFfmpegPath(): string {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  const staticPath = ffmpegStatic as unknown as string | null;
  if (staticPath && fs.existsSync(staticPath)) {
    return staticPath;
  }
  return 'ffmpeg';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTelopCardHtml(
  entry: TimelineEntry,
  totalSteps: number,
  videoTitle: string,
  theme: TelopTheme,
): string {
  const strokeCss = theme.textStroke
    ? `-webkit-text-stroke: ${theme.textStroke}; paint-order: stroke fill;`
    : '';
  const alignItems = theme.position === 'top' ? 'flex-start' : 'flex-end';
  const paddingEdge =
    theme.position === 'top'
      ? `padding-top: ${theme.marginEdgePx}px;`
      : `padding-bottom: ${theme.marginEdgePx}px;`;

  const progressPercent = Math.min(100, Math.round((entry.index / Math.max(1, totalSteps)) * 100));

  return `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    background: transparent;
    font-family: ${theme.fontFamily};
    overflow: hidden;
  }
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
  }
  .title-pill {
    position: absolute;
    top: 20px;
    right: 24px;
    background: ${theme.backgroundColor};
    border: ${theme.border};
    color: ${theme.subtextColor};
    font-size: 14px;
    font-weight: 600;
    padding: 7px 14px;
    border-radius: 999px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.28);
    display: flex;
    align-items: center;
    gap: 10px;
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

async function generateTelopOverlays(
  timeline: TimelineData,
  theme: TelopTheme,
  tempDir: string,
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
      const html = buildTelopCardHtml(entry, timeline.entries.length, timeline.title, theme);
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

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const bin = getFfmpegPath();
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
): Promise<{ outputPath: string; durationSec: number; themeUsed: string }> {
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

  const skipTelopOverlay = timeline.liveTelop && !options.forceOverlay;
  if (skipTelopOverlay || timeline.entries.length === 0) {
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
    return { outputPath, durationSec: timeline.durationSec, themeUsed: theme.name };
  }

  const tempDir = path.join(sessionDir, `.render_tmp_${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });

  try {
    const overlays = await generateTelopOverlays(timeline, theme, tempDir);

    const args: string[] = ['-y', '-i', rawVideoPath];
    for (const ov of overlays) {
      args.push('-i', ov.pngPath);
    }

    const filterLines: string[] = [];
    let currentLabel = '[0:v]';
    overlays.forEach((ov, idx) => {
      const inputIdx = idx + 1;
      const nextLabel = idx === overlays.length - 1 ? '[vout]' : `[v${idx}]`;
      filterLines.push(
        `${currentLabel}[${inputIdx}:v]overlay=0:0:enable='between(t,${ov.startSec.toFixed(3)},${ov.endSec.toFixed(3)})'${nextLabel}`,
      );
      currentLabel = nextLabel;
    });

    const filterScriptPath = path.join(tempDir, 'filter_complex.txt');
    fs.writeFileSync(filterScriptPath, filterLines.join(';\n'), 'utf-8');

    args.push(
      '-filter_complex_script',
      filterScriptPath,
      '-map',
      '[vout]',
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
    return { outputPath, durationSec: timeline.durationSec, themeUsed: theme.name };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}
