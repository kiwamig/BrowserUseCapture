import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { CaptureRecorder } from './recorder.js';
import { renderVideo } from './renderer.js';
import type { RecordingSessionResult, Scenario, TtsOptions } from './types.js';

export function loadScenario(filePath: string): Scenario {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Scenario file not found: ${absPath}`);
  }
  const raw = fs.readFileSync(absPath, 'utf-8');
  const parsed = absPath.endsWith('.json') ? (JSON.parse(raw) as Scenario) : (YAML.parse(raw) as Scenario);

  if (!parsed || !parsed.title || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error(`Invalid scenario file "${absPath}": must include "title" and non-empty "steps" array.`);
  }
  return parsed;
}

export interface RunScenarioResult {
  recording: RecordingSessionResult;
  outputPath: string;
  themeUsed: string;
}

export async function runScenario(
  scenario: Scenario,
  overrides?: {
    theme?: string;
    liveTelop?: boolean;
    headless?: boolean;
    cdpUrl?: string;
    outputDir?: string;
    outputPath?: string;
    language?: string;
    includeTelop?: boolean;
    tts?: TtsOptions;
    onStep?: (index: number, total: number, telop: string) => void;
  },
): Promise<RunScenarioResult> {
  const theme = overrides?.theme ?? scenario.theme ?? 'modern';
  const liveTelop = overrides?.liveTelop ?? scenario.liveTelop ?? false;
  const headless = overrides?.headless ?? scenario.headless ?? false;
  const cdpUrl = overrides?.cdpUrl ?? scenario.cdpUrl;
  const outputDir = overrides?.outputDir ?? scenario.outputDir ?? './output';

  const recorder = new CaptureRecorder({
    title: scenario.title,
    description: scenario.description,
    language: overrides?.language ?? scenario.language ?? 'ja',
    viewport: scenario.viewport,
    theme,
    liveTelop,
    cdpUrl,
    headless,
    autoRejectCookies: scenario.autoRejectCookies ?? true,
    outputDir,
  });

  await recorder.start();

  try {
    for (let i = 0; i < scenario.steps.length; i += 1) {
      const step = scenario.steps[i];
      overrides?.onStep?.(i + 1, scenario.steps.length, step.telop ?? step.action);
      await recorder.executeStep(step);
    }
  } finally {
    // Ensure recording is finalized even if a step throws, or let stop run cleanly below
  }

  const recording = await recorder.stop();
  const explicitOut =
    overrides?.outputPath ??
    (scenario.outputFile ? path.join(recording.sessionDir, scenario.outputFile) : undefined);

  const rendered = await renderVideo({
    timelinePath: recording.timelinePath,
    rawVideoPath: recording.rawVideoPath,
    outputPath: explicitOut,
    theme,
    includeTelop: overrides?.includeTelop ?? true,
    tts: overrides?.tts,
  });

  return {
    recording,
    outputPath: rendered.outputPath,
    themeUsed: rendered.themeUsed,
  };
}
