import type { Frame, Page } from 'playwright';

/**
 * Known CMP (Consent Management Platform) "Reject All" selectors across major websites.
 */
const KNOWN_REJECT_SELECTORS = [
  // OneTrust
  '#onetrust-reject-all-handler',
  'button.ot-pc-refuse-all-handler',
  // Cookiebot
  '#CybotCookiebotDialogBodyButtonDecline',
  'button[id*="Cookiebot"][id*="Decline" i]',
  // Didomi
  '#didomi-notice-disagree-button',
  'button.didomi-continue-without-agreeing',
  // Quantcast / CMPv2
  'button[mode="secondary"]:has-text("DISAGREE")',
  // TrustArc
  'a.rejectAll',
  'button.rejectAll',
  // Sourcepoint / Klaro / CookieYes / Complianz / Borlabs
  'button.cky-btn-reject',
  'button.cmplz-deny',
  'button.cn-decline',
  'button[data-testid="cookie-policy-dialog-reject-button"]',
  'button[data-testid="reject-all"]',
  'button[aria-label*="Reject all" i]',
  'button[aria-label*="Decline all" i]',
  'button[aria-label*="すべて拒否"]',
  'button[aria-label*="すべてを拒否"]',
];

/**
 * Generic text patterns for "Reject all" / "Essential only" buttons in Japanese & English.
 */
const REJECT_TEXT_PATTERNS: RegExp[] = [
  /^すべて(?:を)?拒否(?:する)?$/,
  /^全て(?:を)?拒否(?:する)?$/,
  /^Cookie(?:を|の)?(?:すべて)?拒否(?:する)?$/i,
  /^拒否(?:する)?$/,
  /^同意しない$/,
  /^必須(?:Cookie|クッキー)?のみ(?:許可|を受け入れる)?$/i,
  /^必要な(?:Cookie|クッキー)?のみ$/i,
  /^reject\s+all(?:\s+cookies)?$/i,
  /^decline\s+all(?:\s+cookies)?$/i,
  /^deny\s+all(?:\s+cookies)?$/i,
  /^reject\s+non-essential$/i,
  /^only\s+(?:essential|necessary)(?:\s+cookies)?$/i,
  /^essential\s+cookies\s+only$/i,
  /^necessary\s+cookies\s+only$/i,
  /^continue\s+without\s+accepting$/i,
  /^decline$/i,
  /^reject$/i,
  /^disagree$/i,
];

async function tryClickRejectInFrame(frame: Frame): Promise<boolean> {
  // 1. Fast path: known CMP selectors
  for (const selector of KNOWN_REJECT_SELECTORS) {
    try {
      const loc = frame.locator(selector).first();
      if (await loc.isVisible({ timeout: 150 })) {
        await loc.click({ timeout: 1500 });
        return true;
      }
    } catch {
      // continue trying other selectors
    }
  }

  // 2. Generic button/link scan matching reject/decline text
  try {
    const candidates = frame.locator('button, a[role="button"], input[type="button"], input[type="submit"]');
    const count = Math.min(await candidates.count(), 80);
    for (let i = 0; i < count; i += 1) {
      const el = candidates.nth(i);
      if (!(await el.isVisible({ timeout: 80 }).catch(() => false))) continue;
      const text = ((await el.innerText().catch(() => '')) || (await el.getAttribute('value').catch(() => '')) || '')
        .trim()
        .replace(/\s+/g, ' ');
      if (!text || text.length > 48) continue;
      if (REJECT_TEXT_PATTERNS.some((re) => re.test(text))) {
        // Confirm it sits inside a dialog/banner/footer/cookie container or is a top-level consent button
        const inConsentContext = await el
          .evaluate((node) => {
            let cur: HTMLElement | null = node as HTMLElement;
            while (cur) {
              const idCls = `${cur.id || ''} ${cur.className || ''} ${cur.getAttribute('role') || ''} ${cur.getAttribute('aria-label') || ''}`.toLowerCase();
              if (/cookie|consent|gdpr|privacy|onetrust|cookiebot|didomi|cmp|banner|dialog|modal/.test(idCls)) {
                return true;
              }
              cur = cur.parentElement;
            }
            return false;
          })
          .catch(() => false);

        if (inConsentContext || /すべて(?:を)?拒否|reject\s+all|decline\s+all|continue\s+without\s+accepting|必須.*のみ/i.test(text)) {
          await el.click({ timeout: 1500 }).catch(() => {});
          return true;
        }
      }
    }
  } catch {
    // ignore cross-origin or detached frame errors
  }

  return false;
}

/**
 * Attempts to automatically reject all non-essential cookies on the current page
 * (checking both the main frame and any CMP iframes).
 */
export async function rejectAllCookies(page: Page): Promise<boolean> {
  // Brief wait so late-mounted cookie banners have a chance to appear
  await page.waitForTimeout(350);

  for (const frame of page.frames()) {
    const clicked = await tryClickRejectInFrame(frame);
    if (clicked) {
      await page.waitForTimeout(300);
      return true;
    }
  }
  return false;
}
