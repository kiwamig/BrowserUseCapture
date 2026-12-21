import { CaptureRecorder } from './recorder.js';
import { renderVideo } from './renderer.js';
import type { PageSnapshot, ScenarioStep, TtsOptions } from './types.js';

export type AiProvider = 'gemini' | 'openai' | 'ollama';

export interface AiRunOptions {
  instruction: string;
  startUrl: string;
  title?: string;
  provider?: AiProvider;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  theme?: string;
  liveTelop?: boolean;
  headless?: boolean;
  cdpUrl?: string;
  outputDir?: string;
  maxSteps?: number;
  language?: string;
  tts?: TtsOptions;
  onLog?: (message: string) => void;
}

interface AiDecision {
  done: boolean;
  reason?: string;
  step?: ScenarioStep;
}

function buildSystemPrompt(language: string): string {
  return `You are an expert AI browser operator controlling a web browser via BrowserUseCapture.
Your job is to complete the user's goal step-by-step while writing clear, friendly ${language} explanation telops (captions) for viewers watching a tutorial video.

Respond ONLY with a valid JSON object matching this schema:
{
  "done": boolean,
  "reason": "short status note",
  "step": {
    "action": "goto" | "click" | "type" | "press" | "scroll" | "hover" | "wait" | "telop",
    "selector": "CSS/Playwright selector from the provided elements list (required for click/type/hover)",
    "url": "URL (for goto)",
    "text": "text to type (for type)",
    "key": "Enter | Tab | Escape etc. (for press)",
    "deltaY": 400,
    "ms": 1500,
    "telop": "Clear, concise ${language} caption explaining what this step does",
    "subtext": "Optional short tip or detail in ${language}"
  }
}

Rules:
- Perform ONE clear action per turn so the tutorial video is easy to follow.
- Prefer selectors directly from the current page elements list.
- When the goal is fully achieved, return {"done": true, "reason": "..."} (optionally include a final "telop" action step first to confirm completion to viewers, then return done: true on the next turn).
- Never output markdown fences or extra prose outside the JSON object.`;
}

async function callLlm(
  provider: AiProvider,
  model: string,
  systemPrompt: string,
  userPrompt: string,
  apiKey?: string,
  baseUrl?: string,
): Promise<AiDecision> {
  if (provider === 'gemini') {
    const key = apiKey || process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error('GEMINI_API_KEY is required for provider "gemini".');
    }
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Gemini API error (${res.status}): ${await res.text()}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    return parseDecisionJson(text);
  }

  // OpenAI or Ollama (OpenAI-compatible chat/completions endpoint)
  const endpoint =
    baseUrl ||
    (provider === 'ollama'
      ? (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/v1')
      : (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1'));
  const key = apiKey || process.env.OPENAI_API_KEY || (provider === 'ollama' ? 'ollama' : '');
  if (!key && provider === 'openai') {
    throw new Error('OPENAI_API_KEY is required for provider "openai".');
  }

  const res = await fetch(`${endpoint.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(key ? { Authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });
  if (!res.ok) {
    throw new Error(`${provider} API error (${res.status}): ${await res.text()}`);
  }
  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = data.choices?.[0]?.message?.content ?? '';
  return parseDecisionJson(text);
}

function parseDecisionJson(raw: string): AiDecision {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
  const parsed = JSON.parse(cleaned) as AiDecision;
  if (typeof parsed.done !== 'boolean') {
    throw new Error(`Unexpected LLM JSON response: ${cleaned.slice(0, 300)}`);
  }
  return parsed;
}

function formatSnapshotPrompt(
  instruction: string,
  history: string[],
  snapshot: PageSnapshot,
): string {
  const elemLines = snapshot.elements
    .slice(0, 45)
    .map(
      (e) =>
        `[${e.index}] <${e.tag} role="${e.role}"> selector=${JSON.stringify(e.selector)} text=${JSON.stringify(e.text)}${e.placeholder ? ` placeholder=${JSON.stringify(e.placeholder)}` : ''}`,
    )
    .join('\n');

  return `Goal: ${instruction}

Completed steps so far:
${history.length > 0 ? history.map((h, i) => `${i + 1}. ${h}`).join('\n') : '(none yet)'}

Current Page:
- URL: ${snapshot.url}
- Title: ${snapshot.title}

Visible interactive elements:
${elemLines || '(no interactive elements detected)'}

Decide the next single tutorial step (or set done=true if completed).`;
}

export async function runAiCapture(options: AiRunOptions): Promise<{
  outputPath: string;
  timelinePath: string;
  stepsExecuted: number;
}> {
  const provider: AiProvider = options.provider ?? 'gemini';
  const defaultModel =
    provider === 'gemini'
      ? 'gemini-2.5-flash'
      : provider === 'ollama'
        ? 'qwen2.5:7b'
        : 'gpt-4o-mini';
  const model = options.model ?? defaultModel;
  const maxSteps = options.maxSteps ?? 15;
  const language = options.language ?? 'Japanese';
  const isJa = language.toLowerCase() === 'ja' || language.toLowerCase().includes('japan') || language.includes('日本');
  const log = options.onLog ?? (() => {});

  const recorder = new CaptureRecorder({
    title: options.title ?? options.instruction.slice(0, 48),
    language,
    theme: options.theme ?? 'modern',
    liveTelop: options.liveTelop ?? false,
    headless: options.headless ?? false,
    cdpUrl: options.cdpUrl,
    outputDir: options.outputDir ?? './output',
  });

  await recorder.start();
  const history: string[] = [];

  try {
    log(`Opening start URL: ${options.startUrl}`);
    await recorder.executeStep({
      action: 'goto',
      url: options.startUrl,
      telop: isJa ? '対象ページを開きます' : 'Open the target web page',
      subtext: options.startUrl,
    });
    history.push(`goto ${options.startUrl}`);

    const systemPrompt = buildSystemPrompt(language);

    for (let i = 0; i < maxSteps; i += 1) {
      const snapshot = await recorder.getPageSnapshot(false);
      const userPrompt = formatSnapshotPrompt(options.instruction, history, snapshot);
      log(`[AI ${provider}/${model}] Deciding step ${i + 1}...`);

      const decision = await callLlm(
        provider,
        model,
        systemPrompt,
        userPrompt,
        options.apiKey,
        options.baseUrl,
      );

      if (decision.done || !decision.step) {
        log(`AI marked task complete: ${decision.reason ?? 'done'}`);
        break;
      }

      log(`Executing (${decision.step.action}): ${decision.step.telop}`);
      await recorder.executeStep(decision.step);
      history.push(`${decision.step.action} ${decision.step.selector ?? decision.step.url ?? ''} -> "${decision.step.telop}"`);
    }
  } finally {
    // handled below
  }

  const recording = await recorder.stop();
  log(`Rendering MP4 video with telops...`);
  const rendered = await renderVideo({
    timelinePath: recording.timelinePath,
    rawVideoPath: recording.rawVideoPath,
    theme: options.theme ?? 'modern',
    tts: options.tts,
  });

  return {
    outputPath: rendered.outputPath,
    timelinePath: recording.timelinePath,
    stepsExecuted: recording.timeline.entries.length,
  };
}
