import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TimelineEntry, TtsOptions } from './types.js';

export const DEFAULT_IRODORI_CHECKPOINT = 'Aratako/Irodori-TTS-v5-Small';
export const DEFAULT_VOICE_CAPTION =
  'A clear, friendly Japanese narrator with a calm, articulate studio voice.';
export const DEFAULT_STYLE_CAPTION =
  'Explaining software steps clearly at a comfortable, steady pace.';

export interface IrodoriStatus {
  installed: boolean;
  dir: string;
  hasVenv: boolean;
  hasInferScript: boolean;
}

export function resolveIrodoriDir(customDir?: string): string {
  if (customDir) return path.resolve(customDir);
  if (process.env.IRODORI_TTS_DIR) return path.resolve(process.env.IRODORI_TTS_DIR);
  return path.resolve('./.local/Irodori-TTS');
}

export function getIrodoriStatus(customDir?: string): IrodoriStatus {
  const dir = resolveIrodoriDir(customDir);
  const hasInferScript = fs.existsSync(path.join(dir, 'infer.py'));
  const hasVenv = fs.existsSync(path.join(dir, '.venv'));
  return {
    installed: hasInferScript && hasVenv,
    dir,
    hasVenv,
    hasInferScript,
  };
}

export interface SynthesizedNarration {
  entryIndex: number;
  startSec: number;
  wavPath: string;
}

const BATCH_PYTHON_SCRIPT = `
import json, sys
from pathlib import Path
if str(Path.cwd()) not in sys.path:
    sys.path.insert(0, str(Path.cwd()))
from irodori_tts.inference_runtime import (
    InferenceRuntime,
    RuntimeKey,
    SamplingRequest,
    default_runtime_device,
    download_hf_checkpoint,
    save_wav,
)

cfg = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
checkpoint = download_hf_checkpoint(cfg["checkpoint"])
device = default_runtime_device()
key = RuntimeKey(
    checkpoint=checkpoint,
    model_device=device,
    codec_device=device,
    low_vram=bool(cfg.get("lowVram", True)),
)
runtime = InferenceRuntime.from_key(key)

base_seed = int(cfg.get("seed", 42))
lock_speaker = bool(cfg.get("lockSpeaker", True))
locked_ref_wav = cfg.get("refWav") or None
items = list(cfg["items"])

# Pick the longest text step as the anchor speaker when auto-locking from voiceCaption
order = list(range(len(items)))
if lock_speaker and not locked_ref_wav and len(items) > 1:
    anchor_pos = max(range(len(items)), key=lambda idx: len(items[idx]["text"]))
    order = [anchor_pos] + [idx for idx in range(len(items)) if idx != anchor_pos]

for idx in order:
    item = items[idx]
    req_kwargs = {
        "text": item["text"],
        "seed": base_seed,
    }
    if locked_ref_wav:
        req_kwargs["ref_wav"] = locked_ref_wav
    elif cfg.get("voiceCaption"):
        req_kwargs["voice_caption"] = cfg["voiceCaption"]
    if cfg.get("styleCaption"):
        req_kwargs["style_caption"] = cfg["styleCaption"]

    req = SamplingRequest(**req_kwargs)
    result = runtime.synthesize(req)
    audio = result.audios[0]
    save_wav(item["outputWav"], audio, result.sample_rate)
    if lock_speaker and not locked_ref_wav:
        locked_ref_wav = item["outputWav"]
    print(f"SYNTH_OK:{item['index']}:{item['outputWav']}", flush=True)
`;

function runUvPython(irodoriDir: string, scriptPath: string, manifestPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existingPyPath = process.env.PYTHONPATH;
    const pythonPath = existingPyPath ? `${irodoriDir}${path.delimiter}${existingPyPath}` : irodoriDir;
    const child = spawn('uv', ['run', '--no-sync', 'python', scriptPath, manifestPath], {
      cwd: irodoriDir,
      env: { ...process.env, PYTHONPATH: pythonPath },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr += d.toString();
    });
    child.on('error', (err) =>
      reject(new Error(`Failed to launch uv for Irodori-TTS: ${err.message}`)),
    );
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Irodori-TTS exited with code ${code}.\n${stderr.slice(-1500)}`));
      }
    });
  });
}

async function synthesizeViaApi(
  items: Array<{ index: number; text: string; outputWav: string; startSec: number }>,
  options: TtsOptions,
): Promise<SynthesizedNarration[]> {
  const baseUrl = (options.apiBaseUrl || process.env.IRODORI_TTS_URL || 'http://127.0.0.1:8000/v1').replace(
    /\/$/,
    '',
  );
  const results: SynthesizedNarration[] = [];

  for (const item of items) {
    const res = await fetch(`${baseUrl}/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: options.checkpoint || DEFAULT_IRODORI_CHECKPOINT,
        input: item.text,
        voice: options.voiceCaption || DEFAULT_VOICE_CAPTION,
        response_format: 'wav',
      }),
    });
    if (!res.ok) {
      throw new Error(`Irodori-TTS API error (${res.status}): ${await res.text()}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(item.outputWav, buf);
    results.push({
      entryIndex: item.index,
      startSec: item.startSec,
      wavPath: item.outputWav,
    });
  }
  return results;
}

export async function synthesizeStepNarrations(
  entries: TimelineEntry[],
  tempDir: string,
  options: TtsOptions,
): Promise<SynthesizedNarration[]> {
  const items = entries
    .filter((e) => e.telop && e.telop.trim().length > 0)
    .map((e) => ({
      index: e.index,
      startSec: e.startSec,
      text: e.telop.trim(),
      outputWav: path.join(tempDir, `tts_${String(e.index).padStart(3, '0')}.wav`),
    }));

  if (items.length === 0) return [];

  if (options.provider === 'irodori-api') {
    return synthesizeViaApi(items, options);
  }

  const status = getIrodoriStatus(options.irodoriDir);
  if (!status.installed) {
    throw new Error(
      `Irodori-TTS is not installed at "${status.dir}". Clone https://github.com/Aratako/Irodori-TTS and run "uv sync --extra cu128" (or "--extra cpu").`,
    );
  }

  const scriptPath = path.join(tempDir, 'run_irodori_batch.py');
  const manifestPath = path.join(tempDir, 'irodori_manifest.json');
  fs.writeFileSync(scriptPath, BATCH_PYTHON_SCRIPT, 'utf-8');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        checkpoint: options.checkpoint || DEFAULT_IRODORI_CHECKPOINT,
        voiceCaption: options.voiceCaption ?? DEFAULT_VOICE_CAPTION,
        styleCaption: options.styleCaption ?? DEFAULT_STYLE_CAPTION,
        refWav: options.refWav,
        seed: options.seed ?? 42,
        lockSpeaker: options.lockSpeaker ?? true,
        lowVram: options.lowVram ?? true,
        items,
      },
      null,
      2,
    ),
    'utf-8',
  );

  await runUvPython(status.dir, scriptPath, manifestPath);

  return items
    .filter((item) => fs.existsSync(item.outputWav))
    .map((item) => ({
      entryIndex: item.index,
      startSec: item.startSec,
      wavPath: item.outputWav,
    }));
}

export async function synthesizeSingleSample(
  text: string,
  outputWavPath: string,
  options: TtsOptions,
): Promise<string> {
  const tempDir = path.dirname(outputWavPath);
  fs.mkdirSync(tempDir, { recursive: true });
  const results = await synthesizeStepNarrations(
    [
      {
        index: 1,
        badge: 'SAMPLE',
        telop: text,
        action: 'telop',
        startSec: 0,
        endSec: 3,
      },
    ],
    tempDir,
    options,
  );
  if (results.length === 0) {
    throw new Error('No audio generated.');
  }
  if (results[0].wavPath !== outputWavPath) {
    fs.copyFileSync(results[0].wavPath, outputWavPath);
  }
  return outputWavPath;
}
