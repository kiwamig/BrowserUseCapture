#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { CaptureRecorder } from './recorder.js';
import { renderTelopPreviewImage, renderVideo } from './renderer.js';
import { loadScenario, runScenario } from './scenario.js';
import { startStudioServer } from './studio-server.js';
import { BUILTIN_THEMES, listThemes } from './themes.js';
import { getIrodoriStatus } from './tts.js';

let activeRecorder: CaptureRecorder | null = null;
let studioUrl: string | null = null;

const server = new McpServer({
  name: 'browser-use-capture',
  version: '0.2.0',
});

server.tool(
  'start_capture',
  'Start a new browser recording session for creating a tutorial video with auto-synced telops.',
  {
    title: z.string().describe('Title of the tutorial video (also shown in the corner pill)'),
    description: z.string().optional().describe('Optional short description'),
    language: z.string().optional().default('ja').describe('Language for browser locale & captions (default: ja; supports en, English, or any custom language)'),
    theme: z.string().optional().default('modern').describe('Telop theme: modern, youtube, minimal, dark, or path to JSON'),
    width: z.number().int().positive().optional().default(1920).describe('Viewport width in pixels (default: 1920 Full HD)'),
    height: z.number().int().positive().optional().default(1080).describe('Viewport height in pixels (default: 1080 Full HD)'),
    liveTelop: z.boolean().optional().default(false).describe('Show live telop overlay inside the browser during recording'),
    cdpUrl: z.string().optional().describe('Optional CDP URL (e.g. http://127.0.0.1:9222) to attach to an existing logged-in Chrome'),
    headless: z.boolean().optional().default(false).describe('Run browser headlessly'),
    outputDir: z.string().optional().default('./output').describe('Directory for output video and timeline'),
  },
  async (args) => {
    if (activeRecorder) {
      throw new Error('A capture session is already running. Call finish_and_render first.');
    }
    activeRecorder = new CaptureRecorder({
      title: args.title,
      description: args.description,
      language: args.language,
      viewport: { width: args.width, height: args.height },
      theme: args.theme,
      liveTelop: args.liveTelop,
      cdpUrl: args.cdpUrl,
      headless: args.headless,
      outputDir: args.outputDir,
    });
    await activeRecorder.start();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              status: 'started',
              title: args.title,
              viewport: { width: args.width, height: args.height },
              theme: args.theme,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'inspect_page',
  'Inspect the current browser page and list visible interactive elements (buttons, inputs, links) with selectors and coordinates.',
  {
    saveScreenshot: z.boolean().optional().default(true).describe('Also save a PNG screenshot of the current view'),
  },
  async (args) => {
    if (!activeRecorder) {
      throw new Error('No active capture session. Call start_capture first.');
    }
    const snapshot = await activeRecorder.getPageSnapshot(args.saveScreenshot);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(snapshot, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'perform_step',
  'Execute a single browser action with animated cursor/highlight and record its synchronized explanation telop.',
  {
    action: z.enum(['goto', 'click', 'type', 'press', 'scroll', 'hover', 'wait', 'telop']),
    telop: z.string().optional().describe('Optional explanation caption shown during this step (omit for raw capture mode)'),
    badge: z.string().optional().describe('Optional badge label (default: STEP N)'),
    subtext: z.string().optional().describe('Optional secondary caption line'),
    url: z.string().optional().describe('Target URL for goto'),
    selector: z.string().optional().describe('CSS or Playwright selector for click/type/hover/scroll'),
    text: z.string().optional().describe('Text to type (for type) or visible text fallback (for click)'),
    key: z.string().optional().describe('Key name for press (e.g. Enter, Tab)'),
    deltaX: z.number().optional().describe('Horizontal scroll amount'),
    deltaY: z.number().optional().describe('Vertical scroll amount'),
    ms: z.number().int().positive().optional().describe('Duration in ms for wait/telop'),
    delayMs: z.number().int().nonnegative().optional().describe('Typing delay per character in ms (default 45)'),
    pauseBeforeMs: z.number().int().nonnegative().optional().describe('Pause before action in ms (default 400)'),
    pauseAfterMs: z.number().int().nonnegative().optional().describe('Pause after action in ms (default 1400)'),
    highlight: z.boolean().optional().default(true).describe('Show animated highlight box and click ripple'),
  },
  async (args) => {
    if (!activeRecorder) {
      throw new Error('No active capture session. Call start_capture first.');
    }
    const entry = await activeRecorder.executeStep(args);
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ status: 'ok', entry }, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'finish_and_render',
  'Stop the active recording session and immediately render the final MP4 tutorial video with composited telops.',
  {
    theme: z.string().optional().describe('Override telop theme for rendering'),
    outputPath: z.string().optional().describe('Optional custom output MP4 file path'),
    crf: z.number().int().min(10).max(35).optional().default(20).describe('H.264 CRF quality (lower = higher quality)'),
    includeTelop: z.boolean().optional().default(true).describe('Composite explanation telops onto the MP4 (false = raw Browser Use capture video)'),
    ttsEnabled: z.boolean().optional().default(false).describe('Enable optional Irodori-TTS narration voiceover'),
    voiceCaption: z.string().optional().describe('Voice description for Irodori-TTS'),
    styleCaption: z.string().optional().describe('Speaking style description for Irodori-TTS'),
    refWav: z.string().optional().describe('Optional reference WAV path for consistent speaker cloning'),
    ttsSeed: z.number().int().optional().default(42).describe('Fixed random seed for consistent voice generation'),
  },
  async (args) => {
    if (!activeRecorder) {
      throw new Error('No active capture session.');
    }
    const recorder = activeRecorder;
    activeRecorder = null;

    const recording = await recorder.stop();
    const rendered = await renderVideo({
      timelinePath: recording.timelinePath,
      rawVideoPath: recording.rawVideoPath,
      outputPath: args.outputPath,
      theme: args.theme,
      crf: args.crf,
      includeTelop: args.includeTelop,
      tts: args.ttsEnabled
        ? {
            enabled: true,
            voiceCaption: args.voiceCaption,
            styleCaption: args.styleCaption,
            refWav: args.refWav,
            seed: args.ttsSeed,
            lockSpeaker: true,
          }
        : undefined,
    });

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              status: 'rendered',
              outputPath: rendered.outputPath,
              timelinePath: recording.timelinePath,
              rawVideoPath: recording.rawVideoPath,
              durationSec: rendered.durationSec,
              themeUsed: rendered.themeUsed,
              layoutUsed: rendered.layoutUsed,
              stepsCount: recording.timeline.entries.length,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'run_scenario',
  'Run a YAML or JSON scenario file end-to-end and output a rendered MP4 tutorial video with telops.',
  {
    scenarioPath: z.string().describe('Path to the YAML or JSON scenario file'),
    theme: z.string().optional().describe('Override telop theme'),
    headless: z.boolean().optional().describe('Override headless mode'),
    outputPath: z.string().optional().describe('Override output MP4 path'),
  },
  async (args) => {
    const scenario = loadScenario(args.scenarioPath);
    const result = await runScenario(scenario, {
      theme: args.theme,
      headless: args.headless,
      outputPath: args.outputPath,
    });
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              status: 'rendered',
              outputPath: result.outputPath,
              timelinePath: result.recording.timelinePath,
              themeUsed: result.themeUsed,
              durationSec: result.recording.timeline.durationSec,
            },
            null,
            2,
          ),
        },
      ],
    };
  },
);

server.tool(
  'rerender_video',
  'Re-render an existing timeline.json with a different telop theme without re-recording the browser.',
  {
    timelinePath: z.string().describe('Path to timeline.json from a previous recording'),
    theme: z.string().describe('New telop theme name or custom JSON theme path'),
    outputPath: z.string().optional().describe('Optional custom output MP4 file path'),
  },
  async (args) => {
    const rendered = await renderVideo({
      timelinePath: args.timelinePath,
      theme: args.theme,
      outputPath: args.outputPath,
      forceOverlay: true,
    });
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ status: 'rendered', ...rendered }, null, 2),
        },
      ],
    };
  },
);

server.tool('list_themes', 'List all built-in telop themes and their descriptions.', {}, async () => {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(
          listThemes().map((t) => ({ name: t.name, position: t.position, description: t.description })),
          null,
          2,
        ),
      },
    ],
  };
});

server.tool(
  'generate_telop_preview',
  'Generate a 16:9 PNG preview image of a telop design (built-in or custom) so the user can visually confirm before recording.',
  {
    theme: z.string().optional().default('modern').describe('Theme name or path to custom JSON'),
    language: z.string().optional().default('ja').describe('Preview caption language (default: ja; e.g. en, English, or any language)'),
    outputPath: z.string().optional().default('./output/telop_preview.png'),
    title: z.string().optional().default('ブラウザ操作ガイド'),
    telop: z.string().optional().default('対象のボタンをクリックして設定を保存します'),
    subtext: z.string().optional().default('このように操作説明のテロップが画面上に表示されます'),
  },
  async (args) => {
    const filePath = await renderTelopPreviewImage(args);
    return {
      content: [{ type: 'text', text: JSON.stringify({ status: 'ok', previewImagePath: filePath }, null, 2) }],
    };
  },
);

server.tool(
  'save_custom_theme',
  'Save a custom telop theme JSON (including fontFamily, colors, position, stroke, highlightColor) into themes/<name>.json.',
  {
    name: z.string().describe('Theme identifier name'),
    baseTheme: z.enum(['modern', 'youtube', 'minimal', 'dark']).optional().default('modern'),
    position: z.enum(['bottom', 'top']).optional(),
    fontFamily: z.string().optional(),
    fontSizePx: z.number().int().optional(),
    backgroundColor: z.string().optional(),
    textColor: z.string().optional(),
    subtextColor: z.string().optional(),
    textStroke: z.string().optional(),
    badgeBgColor: z.string().optional(),
    badgeTextColor: z.string().optional(),
    highlightColor: z.string().optional(),
    border: z.string().optional(),
    borderRadiusPx: z.number().int().optional(),
  },
  async (args) => {
    const base = BUILTIN_THEMES[args.baseTheme];
    const safeName = args.name.replace(/[^a-zA-Z0-9_-]/g, '-') || 'custom';
    const merged = {
      ...base,
      name: safeName,
      description: `Custom theme (${safeName})`,
      ...(args.position ? { position: args.position } : {}),
      ...(args.fontFamily ? { fontFamily: args.fontFamily } : {}),
      ...(args.fontSizePx ? { fontSizePx: args.fontSizePx, subtextFontSizePx: Math.max(13, Math.round(args.fontSizePx * 0.64)) } : {}),
      ...(args.backgroundColor ? { backgroundColor: args.backgroundColor } : {}),
      ...(args.textColor ? { textColor: args.textColor } : {}),
      ...(args.subtextColor ? { subtextColor: args.subtextColor } : {}),
      ...(args.textStroke !== undefined ? { textStroke: args.textStroke || undefined } : {}),
      ...(args.badgeBgColor ? { badgeBgColor: args.badgeBgColor } : {}),
      ...(args.badgeTextColor ? { badgeTextColor: args.badgeTextColor } : {}),
      ...(args.highlightColor ? { highlightColor: args.highlightColor } : {}),
      ...(args.border ? { border: args.border } : {}),
      ...(args.borderRadiusPx !== undefined ? { borderRadiusPx: args.borderRadiusPx } : {}),
    };
    const themesDir = path.resolve('./themes');
    fs.mkdirSync(themesDir, { recursive: true });
    const themePath = path.join(themesDir, `${safeName}.json`);
    fs.writeFileSync(themePath, JSON.stringify(merged, null, 2), 'utf-8');
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ status: 'saved', name: safeName, path: themePath, irodoriTtsInstalled: getIrodoriStatus().installed }, null, 2),
        },
      ],
    };
  },
);

server.tool(
  'start_studio',
  'Start the local Telop Design Studio Web UI so the user can customize telop design and re-render videos in another browser tab.',
  {
    port: z.number().int().positive().optional().default(4173),
    outputDir: z.string().optional().default('./output'),
  },
  async (args) => {
    if (!studioUrl) {
      const studio = await startStudioServer({ port: args.port, outputDir: args.outputDir });
      studioUrl = studio.url;
    }
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({ status: 'running', url: studioUrl }, null, 2),
        },
      ],
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[browser-use-capture-mcp] Fatal error:', err);
  process.exit(1);
});
