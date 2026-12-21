#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { Command } from 'commander';
import { runAiCapture, type AiProvider } from './ai-runner.js';
import { renderTelopPreviewImage, renderVideo } from './renderer.js';
import { loadScenario, runScenario } from './scenario.js';
import { startStudioServer } from './studio-server.js';
import { listThemes } from './themes.js';

const program = new Command();

program
  .name('browser-use-capture')
  .description('Universal Browser Use capture harness for AI agents — record Full HD browser workflows and optionally render tutorial MP4 videos with telops & TTS')
  .version('0.2.0');

program
  .command('run <scenarioFile>')
  .description('Run a YAML/JSON scenario and generate a tutorial MP4 video with telops')
  .option('-t, --theme <theme>', 'Telop theme (modern, youtube, minimal, dark, or JSON path)')
  .option('-l, --lang <language>', 'Language for browser locale & captions (default: ja; supports en, English, or any custom language)')
  .option('-o, --output <file>', 'Output MP4 file path')
  .option('--output-dir <dir>', 'Output directory for session files')
  .option('--live-telop', 'Show live telop overlay inside the browser during recording')
  .option('--no-telop', 'Output raw Browser Use capture MP4 without explanation telop overlays')
  .option('--headless', 'Run browser in headless mode')
  .option('--cdp <url>', 'Attach to an existing Chrome via CDP URL (e.g. http://127.0.0.1:9222)')
  .option('--tts', 'Enable optional Irodori-TTS voice narration')
  .option('--voice-caption <text>', 'Voice caption for Irodori-TTS')
  .option('--style-caption <text>', 'Style caption for Irodori-TTS')
  .option('--ref-wav <path>', 'Reference WAV path for consistent speaker cloning in Irodori-TTS')
  .option('--tts-seed <number>', 'Fixed random seed for Irodori-TTS (default: 42)', '42')
  .action(async (scenarioFile: string, opts) => {
    try {
      const scenario = loadScenario(scenarioFile);
      console.log(`🎬 Starting capture: "${scenario.title}" (${scenario.steps.length} steps)`);
      const result = await runScenario(scenario, {
        theme: opts.theme,
        liveTelop: opts.liveTelop,
        headless: opts.headless,
        cdpUrl: opts.cdp,
        outputDir: opts.outputDir,
        outputPath: opts.output,
        language: opts.lang,
        includeTelop: opts.telop !== false,
        tts: opts.tts
          ? {
              enabled: true,
              voiceCaption: opts.voiceCaption,
              styleCaption: opts.styleCaption,
              refWav: opts.refWav,
              seed: Number(opts.ttsSeed),
              lockSpeaker: true,
            }
          : undefined,
        onStep: (idx, total, telop) => {
          console.log(`  [${idx}/${total}] ${telop}`);
        },
      });
      console.log(`\n✅ Video rendered successfully!`);
      console.log(`   MP4:      ${result.outputPath}`);
      console.log(`   Timeline: ${result.recording.timelinePath}`);
      console.log(`   Theme:    ${result.themeUsed}`);
    } catch (err) {
      console.error('❌ Error:', (err as Error).message);
      process.exit(1);
    }
  });

program
  .command('render <timelineFile>')
  .description('Re-render an MP4 from an existing timeline.json with a new telop theme')
  .option('-t, --theme <theme>', 'Telop theme (modern, youtube, minimal, dark, or JSON path)', 'modern')
  .option('-o, --output <file>', 'Output MP4 file path')
  .option('--crf <number>', 'H.264 CRF quality (lower = higher quality)', '20')
  .option('--tts', 'Enable optional Irodori-TTS voice narration')
  .option('--voice-caption <text>', 'Voice caption for Irodori-TTS')
  .option('--style-caption <text>', 'Style caption for Irodori-TTS')
  .action(async (timelineFile: string, opts) => {
    try {
      console.log(`🎞️ Rendering video with theme "${opts.theme}"...`);
      const result = await renderVideo({
        timelinePath: timelineFile,
        theme: opts.theme,
        outputPath: opts.output,
        crf: Number(opts.crf),
        forceOverlay: true,
        tts: opts.tts
          ? {
              enabled: true,
              voiceCaption: opts.voiceCaption,
              styleCaption: opts.styleCaption,
            }
          : undefined,
      });
      console.log(`✅ Rendered: ${result.outputPath} (${result.durationSec}s)`);
    } catch (err) {
      console.error('❌ Error:', (err as Error).message);
      process.exit(1);
    }
  });

program
  .command('ai <instruction>')
  .description('Autonomously operate a browser with an LLM and generate a tutorial MP4 video')
  .requiredOption('-u, --url <url>', 'Starting URL')
  .option('-p, --provider <provider>', 'LLM provider: gemini | openai | ollama', 'gemini')
  .option('-m, --model <model>', 'Model name (e.g. gemini-2.5-flash, gpt-4o-mini, qwen2.5:7b)')
  .option('--base-url <url>', 'Custom OpenAI-compatible API base URL')
  .option('-t, --theme <theme>', 'Telop theme', 'modern')
  .option('-l, --lang <language>', 'Language for captions & browser locale (default: Japanese; supports English or any custom language)', 'Japanese')
  .option('--title <title>', 'Video title')
  .option('--max-steps <number>', 'Maximum AI steps', '15')
  .option('--live-telop', 'Show live telop overlay inside the browser')
  .option('--headless', 'Run browser in headless mode')
  .option('--cdp <url>', 'Attach to an existing Chrome via CDP URL')
  .option('--output-dir <dir>', 'Output directory', './output')
  .action(async (instruction: string, opts) => {
    try {
      const result = await runAiCapture({
        instruction,
        startUrl: opts.url,
        title: opts.title,
        provider: opts.provider as AiProvider,
        model: opts.model,
        baseUrl: opts.baseUrl,
        theme: opts.theme,
        language: opts.lang,
        liveTelop: opts.liveTelop,
        headless: opts.headless,
        cdpUrl: opts.cdp,
        outputDir: opts.outputDir,
        maxSteps: Number(opts.maxSteps),
        onLog: (msg) => console.log(`  ${msg}`),
      });
      console.log(`\n✅ AI tutorial video generated!`);
      console.log(`   MP4:      ${result.outputPath}`);
      console.log(`   Timeline: ${result.timelinePath}`);
      console.log(`   Steps:    ${result.stepsExecuted}`);
    } catch (err) {
      console.error('❌ Error:', (err as Error).message);
      process.exit(1);
    }
  });

program
  .command('themes')
  .description('List built-in telop themes')
  .action(() => {
    console.log('Available built-in telop themes:\n');
    for (const theme of listThemes()) {
      console.log(`  - ${theme.name.padEnd(10)} (${theme.position}) : ${theme.description}`);
    }
  });

program
  .command('init [file]')
  .description('Create a starter scenario YAML file')
  .action((file = 'scenario.yaml') => {
    const target = path.resolve(file);
    if (fs.existsSync(target)) {
      console.error(`File already exists: ${target}`);
      process.exit(1);
    }
    const sample = `title: "Webサービスの操作説明デモ"
theme: "modern"
viewport:
  width: 1920
  height: 1080
headless: false
steps:
  - action: goto
    url: "https://example.com"
    telop: "まずは対象サービスのトップページを開きます"
    subtext: "ブラウザからURLにアクセスします"
    pauseAfterMs: 1500
  - action: telop
    telop: "このように操作手順と説明テロップが自動で同期されます"
    ms: 2000
`;
    fs.writeFileSync(target, sample, 'utf-8');
    console.log(`✨ Created starter scenario: ${target}`);
  });

program
  .command('preview')
  .description('Generate a 16:9 PNG preview image of a telop theme')
  .option('-t, --theme <theme>', 'Telop theme (modern, youtube, minimal, dark, or JSON path)', 'modern')
  .option('-l, --lang <language>', 'Preview language (default: ja; e.g. en, English, or any custom language)', 'ja')
  .option('-o, --output <file>', 'Output PNG path', './output/telop_preview.png')
  .option('--title <text>', 'Sample video title', 'ブラウザ操作ガイド')
  .option('--telop <text>', 'Sample main telop text', '対象のボタンをクリックして設定を保存します')
  .option('--subtext <text>', 'Sample subtext', 'このように操作説明のテロップが画面上に表示されます')
  .action(async (opts) => {
    try {
      const outPath = await renderTelopPreviewImage({
        theme: opts.theme,
        language: opts.lang,
        outputPath: opts.output,
        title: opts.title,
        telop: opts.telop,
        subtext: opts.subtext,
      });
      console.log(`🖼️ Preview image generated: ${outPath}`);
    } catch (err) {
      console.error('❌ Error:', (err as Error).message);
      process.exit(1);
    }
  });

program
  .command('studio')
  .description('Launch the browser-based Telop Design Studio & Video Re-renderer Web UI')
  .option('-p, --port <number>', 'Port number', '4173')
  .option('--output-dir <dir>', 'Directory containing recorded sessions', './output')
  .option('--themes-dir <dir>', 'Directory for saved custom themes', './themes')
  .action(async (opts) => {
    const { url } = await startStudioServer({
      port: Number(opts.port),
      outputDir: opts.outputDir,
      themesDir: opts.themesDir,
    });
    console.log(`🎨 BrowserUseCapture Studio is running at: ${url}`);
    console.log(`   Open this URL in another browser tab to customize telop design & render MP4s.`);
    console.log(`   Press Ctrl+C to stop.`);
  });

program.parse();
