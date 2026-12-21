import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { rejectAllCookies } from './cookie-reject.js';
import { clearHighlight, ensureOverlayInjected, moveCursorAndHighlight, showLiveTelop } from './overlay.js';
import { resolveTheme } from './themes.js';
import type {
  InteractiveElementInfo,
  OccupiedRect,
  PageSnapshot,
  RecordingSessionResult,
  ScenarioStep,
  TelopTheme,
  TimelineData,
  TimelineEntry,
  ViewportSize,
} from './types.js';

export interface RecorderOptions {
  title: string;
  description?: string;
  language?: string;
  viewport?: ViewportSize;
  theme?: string;
  liveTelop?: boolean;
  cdpUrl?: string;
  headless?: boolean;
  autoRejectCookies?: boolean;
  outputDir?: string;
}

function resolveBrowserLocale(language?: string): string {
  const raw = (language ?? 'ja').trim();
  const lower = raw.toLowerCase();
  if (!lower || lower === 'ja' || lower.includes('japan') || raw.includes('日本')) return 'ja-JP';
  if (lower === 'en' || lower.includes('english') || raw.includes('英語')) return 'en-US';
  if (lower.startsWith('zh') || lower.includes('chinese') || raw.includes('中国')) return 'zh-CN';
  if (lower.startsWith('ko') || lower.includes('korean') || raw.includes('韓国')) return 'ko-KR';
  if (lower.startsWith('fr') || lower.includes('french')) return 'fr-FR';
  if (lower.startsWith('de') || lower.includes('german')) return 'de-DE';
  if (lower.startsWith('es') || lower.includes('spanish')) return 'es-ES';
  if (/^[a-z]{2,3}(-[A-Z]{2})?$/.test(raw)) return raw;
  return 'en-US';
}

export class CaptureRecorder {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  private isCdpConnection = false;

  private readonly title: string;
  private readonly description?: string;
  private readonly language: string;
  private readonly viewport: ViewportSize;
  private readonly theme: TelopTheme;
  private readonly liveTelop: boolean;
  private readonly cdpUrl?: string;
  private readonly headless: boolean;
  private readonly autoRejectCookies: boolean;
  private readonly outputDir: string;

  private sessionDir = '';
  private recordingStartMs = 0;
  private stepCount = 0;
  private entries: TimelineEntry[] = [];

  constructor(options: RecorderOptions) {
    this.title = options.title;
    this.description = options.description;
    this.language = options.language ?? 'ja';
    this.viewport = options.viewport ?? { width: 1920, height: 1080 };
    this.theme = resolveTheme(options.theme);
    this.liveTelop = options.liveTelop ?? false;
    this.cdpUrl = options.cdpUrl;
    this.headless = options.headless ?? false;
    this.autoRejectCookies = options.autoRejectCookies ?? true;
    this.outputDir = path.resolve(options.outputDir ?? './output');
  }

  async start(): Promise<void> {
    const safeSlug = this.title
      .toLowerCase()
      .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9faf]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'capture';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    this.sessionDir = path.join(this.outputDir, `${stamp}_${safeSlug}`);
    fs.mkdirSync(this.sessionDir, { recursive: true });

    if (this.cdpUrl) {
      this.isCdpConnection = true;
      this.browser = await chromium.connectOverCDP(this.cdpUrl);
      this.context = await this.browser.newContext({
        viewport: this.viewport,
        recordVideo: {
          dir: this.sessionDir,
          size: this.viewport,
        },
      });
    } else {
      this.browser = await chromium.launch({
        headless: this.headless,
        args: ['--start-maximized', `--window-size=${this.viewport.width},${this.viewport.height}`],
      });
      this.context = await this.browser.newContext({
        viewport: this.viewport,
        locale: resolveBrowserLocale(this.language),
        extraHTTPHeaders: this.autoRejectCookies
          ? { DNT: '1', 'Sec-GPC': '1' }
          : undefined,
        recordVideo: {
          dir: this.sessionDir,
          size: this.viewport,
        },
      });
    }

    this.page = await this.context.newPage();
    this.recordingStartMs = Date.now();
    await ensureOverlayInjected(this.page, this.theme.highlightColor);
  }

  private getActivePage(): Page {
    if (!this.page) {
      throw new Error('Recorder is not started. Call start() first.');
    }
    return this.page;
  }

  private nowSec(): number {
    return Math.max(0, Number(((Date.now() - this.recordingStartMs) / 1000).toFixed(3)));
  }

  async executeStep(step: ScenarioStep): Promise<TimelineEntry> {
    const page = this.getActivePage();
    this.stepCount += 1;
    const badge = step.badge ?? `STEP ${this.stepCount}`;
    const pauseBefore = step.pauseBeforeMs ?? 400;
    const pauseAfter = step.pauseAfterMs ?? 1400;
    const shouldHighlight = step.highlight ?? true;

    const startSec = this.nowSec();
    let clickPoint: { x: number; y: number } | undefined;
    let targetBox: { x: number; y: number; width: number; height: number } | undefined;

    await ensureOverlayInjected(page, this.theme.highlightColor);
    if (this.liveTelop && step.telop) {
      await showLiveTelop(page, badge, step.telop, step.subtext, this.theme);
    }

    if (pauseBefore > 0) {
      await page.waitForTimeout(pauseBefore);
    }

    switch (step.action) {
      case 'goto': {
        if (!step.url) throw new Error(`Step ${this.stepCount} (goto) requires "url".`);
        await page.goto(step.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
        if (this.autoRejectCookies) {
          await rejectAllCookies(page);
        }
        await ensureOverlayInjected(page, this.theme.highlightColor);
        if (this.liveTelop && step.telop) {
          await showLiveTelop(page, badge, step.telop, step.subtext, this.theme);
        }
        break;
      }

      case 'click': {
        const locator = this.resolveLocator(page, step);
        await locator.waitFor({ state: 'visible', timeout: 15000 });
        await locator.scrollIntoViewIfNeeded();
        const box = await locator.boundingBox();
        if (box) targetBox = box;
        if (box && shouldHighlight) {
          clickPoint = await moveCursorAndHighlight(page, box, {
            clickEffect: true,
            highlightColor: this.theme.highlightColor,
          });
          await page.waitForTimeout(380);
        }
        await locator.click({ timeout: 15000 });
        await page.waitForTimeout(250);
        await ensureOverlayInjected(page, this.theme.highlightColor).catch(() => {});
        if (this.liveTelop && step.telop) {
          await showLiveTelop(page, badge, step.telop, step.subtext, this.theme).catch(() => {});
        }
        break;
      }

      case 'type': {
        if (step.text === undefined) throw new Error(`Step ${this.stepCount} (type) requires "text".`);
        const locator = this.resolveLocator(page, step);
        await locator.waitFor({ state: 'visible', timeout: 15000 });
        await locator.scrollIntoViewIfNeeded();
        const box = await locator.boundingBox();
        if (box) targetBox = box;
        if (box && shouldHighlight) {
          clickPoint = await moveCursorAndHighlight(page, box, {
            clickEffect: true,
            highlightColor: this.theme.highlightColor,
          });
          await page.waitForTimeout(350);
        }
        await locator.click({ timeout: 15000 });
        if (step.clear !== false) {
          await locator.fill('');
        }
        await locator.pressSequentially(step.text, { delay: step.delayMs ?? 45 });
        break;
      }

      case 'press': {
        if (!step.key) throw new Error(`Step ${this.stepCount} (press) requires "key".`);
        if (step.selector) {
          const locator = page.locator(step.selector).first();
          await locator.press(step.key);
        } else {
          await page.keyboard.press(step.key);
        }
        break;
      }

      case 'hover': {
        const locator = this.resolveLocator(page, step);
        await locator.waitFor({ state: 'visible', timeout: 15000 });
        await locator.scrollIntoViewIfNeeded();
        const box = await locator.boundingBox();
        if (box) targetBox = box;
        if (box && shouldHighlight) {
          clickPoint = await moveCursorAndHighlight(page, box, {
            clickEffect: false,
            highlightColor: this.theme.highlightColor,
          });
        }
        await locator.hover();
        break;
      }

      case 'scroll': {
        if (step.selector) {
          const locator = page.locator(step.selector).first();
          await locator.scrollIntoViewIfNeeded();
        } else {
          const dx = step.deltaX ?? 0;
          const dy = step.deltaY ?? 450;
          await page.evaluate(
            ({ x, y }) => window.scrollBy({ left: x, top: y, behavior: 'smooth' }),
            { x: dx, y: dy },
          );
        }
        break;
      }

      case 'wait':
      case 'telop': {
        await page.waitForTimeout(step.ms ?? 1500);
        break;
      }
    }

    const occupiedRects = await this.collectOccupiedUiRects(page, targetBox);

    if (pauseAfter > 0) {
      await page.waitForTimeout(pauseAfter);
    }

    await clearHighlight(page);
    const endSec = this.nowSec();

    const entry: TimelineEntry = {
      index: this.stepCount,
      badge,
      telop: step.telop ?? '',
      subtext: step.subtext,
      action: step.action,
      startSec,
      endSec: Math.max(endSec, startSec + 0.5),
      clickPoint,
      occupiedRects,
    };
    this.entries.push(entry);
    return entry;
  }

  private async collectOccupiedUiRects(
    page: Page,
    targetBox?: { x: number; y: number; width: number; height: number },
  ): Promise<OccupiedRect[]> {
    const rects: OccupiedRect[] = [];
    if (targetBox) {
      rects.push({
        x: Math.round(targetBox.x),
        y: Math.round(targetBox.y),
        width: Math.round(targetBox.width),
        height: Math.round(targetBox.height),
        weight: 5,
      });
    }

    const domRects = await page
      .evaluate((): OccupiedRect[] => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const nodes = Array.from(
          document.querySelectorAll(
            'header, nav, footer, h1, h2, button, a, input, textarea, select, [role="button"], [role="navigation"], [role="dialog"]',
          ),
        );
        const found: OccupiedRect[] = [];
        for (const el of nodes) {
          if (el.closest('#__abc_overlay_root__')) continue;
          const r = el.getBoundingClientRect();
          if (r.width < 12 || r.height < 12) continue;
          if (r.right <= 0 || r.bottom <= 0 || r.left >= vw || r.top >= vh) continue;
          // Skip full-page wrappers that would cover the whole screen
          if (r.width > vw * 0.92 && r.height > vh * 0.6) continue;

          const style = window.getComputedStyle(el);
          if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
            continue;
          }

          const tag = el.tagName.toLowerCase();
          const weight =
            tag === 'header' || tag === 'nav' || tag === 'footer' || tag === 'button' || tag === 'input'
              ? 2
              : 1;

          found.push({
            x: Math.max(0, Math.round(r.x)),
            y: Math.max(0, Math.round(r.y)),
            width: Math.round(Math.min(vw - Math.max(0, r.x), r.width)),
            height: Math.round(Math.min(vh - Math.max(0, r.y), r.height)),
            weight,
          });
          if (found.length >= 45) break;
        }
        return found;
      })
      .catch(() => [] as OccupiedRect[]);

    return [...rects, ...domRects];
  }

  private resolveLocator(page: Page, step: ScenarioStep) {
    if (step.selector) {
      return page.locator(step.selector).first();
    }
    if (step.text) {
      return page.getByText(step.text, { exact: false }).first();
    }
    throw new Error(`Step ${this.stepCount} (${step.action}) requires either "selector" or "text".`);
  }

  /**
   * Returns a compact list of interactive DOM elements and an optional screenshot
   * so an AI agent (Antigravity MCP or standalone LLM) can decide the next browser action.
   */
  async getPageSnapshot(saveScreenshot = true): Promise<PageSnapshot> {
    const page = this.getActivePage();
    const url = page.url();
    const title = await page.title();

    const elements = await page.evaluate((): InteractiveElementInfo[] => {
      const candidates = Array.from(
        document.querySelectorAll(
          'a, button, input, textarea, select, [role="button"], [role="link"], [role="textbox"], [contenteditable="true"]',
        ),
      );
      const results: InteractiveElementInfo[] = [];
      let idx = 0;

      for (const el of candidates) {
        if (el.closest('#__abc_overlay_root__')) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 4 || rect.height < 4) continue;
        if (rect.bottom < 0 || rect.top > window.innerHeight) continue;

        const style = window.getComputedStyle(el);
        if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) {
          continue;
        }

        const htmlEl = el as HTMLElement;
        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role') || tag;
        const text = (htmlEl.innerText || htmlEl.getAttribute('value') || '').trim().replace(/\s+/g, ' ').slice(0, 80);
        const placeholder = el.getAttribute('placeholder') || undefined;
        const ariaLabel = el.getAttribute('aria-label') || undefined;

        let selector = tag;
        if (el.id) {
          selector = `#${CSS.escape(el.id)}`;
        } else if (el.getAttribute('data-testid')) {
          selector = `[data-testid="${el.getAttribute('data-testid')}"]`;
        } else if (ariaLabel) {
          selector = `${tag}[aria-label="${ariaLabel.replace(/"/g, '\\"')}"]`;
        } else if (placeholder) {
          selector = `${tag}[placeholder="${placeholder.replace(/"/g, '\\"')}"]`;
        } else if (text && (tag === 'button' || tag === 'a' || role === 'button')) {
          selector = `${tag}:has-text("${text.slice(0, 32).replace(/"/g, '\\"')}")`;
        } else if (el.getAttribute('name')) {
          selector = `${tag}[name="${el.getAttribute('name')}"]`;
        }

        idx += 1;
        results.push({
          index: idx,
          tag,
          role,
          text,
          placeholder,
          ariaLabel,
          selector,
          box: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          },
        });
        if (results.length >= 60) break;
      }
      return results;
    });

    let screenshotPath: string | undefined;
    if (saveScreenshot && this.sessionDir) {
      screenshotPath = path.join(this.sessionDir, `snapshot_${Date.now()}.png`);
      await page.screenshot({ path: screenshotPath });
    }

    return { url, title, elements, screenshotPath };
  }

  async stop(): Promise<RecordingSessionResult> {
    if (!this.page || !this.context) {
      throw new Error('Recorder is not running.');
    }

    const video = this.page.video();
    const durationSec = this.nowSec();

    await this.page.close();
    const rawVideoPath = video ? await video.path() : '';
    await this.context.close();

    if (this.browser && !this.isCdpConnection) {
      await this.browser.close();
    }

    this.page = null;
    this.context = null;
    this.browser = null;

    if (!rawVideoPath || !fs.existsSync(rawVideoPath)) {
      throw new Error('Failed to locate recorded video file.');
    }

    const timeline: TimelineData = {
      version: '1.0',
      title: this.title,
      description: this.description,
      language: this.language,
      viewport: this.viewport,
      theme: this.theme.name,
      liveTelop: this.liveTelop,
      durationSec,
      createdAt: new Date().toISOString(),
      entries: this.entries,
    };

    const timelinePath = path.join(this.sessionDir, 'timeline.json');
    fs.writeFileSync(timelinePath, JSON.stringify(timeline, null, 2), 'utf-8');

    return {
      sessionDir: this.sessionDir,
      rawVideoPath,
      timelinePath,
      timeline,
    };
  }
}
