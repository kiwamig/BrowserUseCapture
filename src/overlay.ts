import type { Page } from 'playwright';
import type { TelopTheme } from './types.js';

/**
 * Injects visual guide helpers (virtual cursor, click ripple, highlight box, and optional live telop HUD)
 * into the active browser page. Safe to call repeatedly after navigations.
 */
export async function ensureOverlayInjected(page: Page, highlightColor = '#6366F1'): Promise<void> {
  await page.evaluate((color: string) => {
    const ROOT_ID = '__abc_overlay_root__';
    if (document.getElementById(ROOT_ID)) return;

    const style = document.createElement('style');
    style.id = '__abc_overlay_style__';
    style.textContent = `
      #${ROOT_ID} {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 2147483647;
        overflow: hidden;
      }
      .__abc_cursor__ {
        position: fixed;
        width: 22px;
        height: 22px;
        border-radius: 50%;
        background: ${color};
        border: 3px solid #ffffff;
        box-shadow: 0 3px 12px rgba(0, 0, 0, 0.45);
        transform: translate(-50%, -50%);
        transition: left 0.32s cubic-bezier(0.22, 1, 0.36, 1), top 0.32s cubic-bezier(0.22, 1, 0.36, 1), transform 0.12s ease;
        opacity: 0;
      }
      .__abc_cursor__.visible {
        opacity: 0.95;
      }
      .__abc_cursor__.clicking {
        transform: translate(-50%, -50%) scale(0.75);
      }
      .__abc_ripple__ {
        position: fixed;
        width: 20px;
        height: 20px;
        border-radius: 50%;
        border: 3px solid ${color};
        transform: translate(-50%, -50%) scale(0.6);
        opacity: 0.95;
        animation: __abc_ripple_anim__ 0.65s ease-out forwards;
      }
      @keyframes __abc_ripple_anim__ {
        0% { transform: translate(-50%, -50%) scale(0.6); opacity: 0.95; }
        100% { transform: translate(-50%, -50%) scale(3.4); opacity: 0; }
      }
      .__abc_highlight__ {
        position: fixed;
        border: 3px solid ${color};
        border-radius: 8px;
        background: ${color}1f;
        box-shadow: 0 0 0 4px ${color}33, 0 8px 24px rgba(0,0,0,0.22);
        transition: all 0.2s ease;
      }
      .__abc_live_telop_wrap__ {
        position: fixed;
        left: 0;
        right: 0;
        display: flex;
        justify-content: center;
        padding: 0 24px;
        pointer-events: none;
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
    `;
    document.head.appendChild(style);

    const root = document.createElement('div');
    root.id = ROOT_ID;

    const cursor = document.createElement('div');
    cursor.id = '__abc_cursor__';
    cursor.className = '__abc_cursor__';
    cursor.style.left = '50%';
    cursor.style.top = '50%';
    root.appendChild(cursor);

    const highlight = document.createElement('div');
    highlight.id = '__abc_highlight__';
    highlight.className = '__abc_highlight__';
    highlight.style.display = 'none';
    root.appendChild(highlight);

    const liveTelopWrap = document.createElement('div');
    liveTelopWrap.id = '__abc_live_telop__';
    liveTelopWrap.className = '__abc_live_telop_wrap__';
    liveTelopWrap.style.opacity = '0';
    root.appendChild(liveTelopWrap);

    document.documentElement.appendChild(root);
  }, highlightColor);
}

export async function moveCursorAndHighlight(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
  options?: { clickEffect?: boolean; highlightColor?: string },
): Promise<{ x: number; y: number }> {
  await ensureOverlayInjected(page, options?.highlightColor);
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  await page.evaluate(
    ({ x, y, width, height, cx, cy, clickEffect }) => {
      const cursor = document.getElementById('__abc_cursor__');
      const hl = document.getElementById('__abc_highlight__');
      const root = document.getElementById('__abc_overlay_root__');

      if (hl) {
        hl.style.display = 'block';
        hl.style.left = `${Math.max(0, x - 4)}px`;
        hl.style.top = `${Math.max(0, y - 4)}px`;
        hl.style.width = `${width + 8}px`;
        hl.style.height = `${height + 8}px`;
      }

      if (cursor) {
        cursor.classList.add('visible');
        cursor.style.left = `${cx}px`;
        cursor.style.top = `${cy}px`;
        if (clickEffect) {
          setTimeout(() => {
            cursor.classList.add('clicking');
            if (root) {
              const ripple = document.createElement('div');
              ripple.className = '__abc_ripple__';
              ripple.style.left = `${cx}px`;
              ripple.style.top = `${cy}px`;
              root.appendChild(ripple);
              setTimeout(() => ripple.remove(), 700);
            }
            setTimeout(() => cursor.classList.remove('clicking'), 160);
          }, 260);
        }
      }
    },
    { ...box, cx, cy, clickEffect: options?.clickEffect ?? false },
  );

  return { x: Math.round(cx), y: Math.round(cy) };
}

export async function clearHighlight(page: Page): Promise<void> {
  await page
    .evaluate(() => {
      const hl = document.getElementById('__abc_highlight__');
      if (hl) hl.style.display = 'none';
    })
    .catch(() => {});
}

export async function showLiveTelop(
  page: Page,
  badge: string,
  telop: string,
  subtext: string | undefined,
  theme: TelopTheme,
): Promise<void> {
  await ensureOverlayInjected(page, theme.highlightColor);
  await page.evaluate(
    ({ badge, telop, subtext, theme }) => {
      const wrap = document.getElementById('__abc_live_telop__');
      if (!wrap) return;
      wrap.style.top = theme.position === 'top' ? `${theme.marginEdgePx}px` : 'auto';
      wrap.style.bottom = theme.position === 'bottom' ? `${theme.marginEdgePx}px` : 'auto';

      const escapeHtml = (s: string) =>
        s
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');

      const strokeCss = theme.textStroke ? `-webkit-text-stroke: ${theme.textStroke}; paint-order: stroke fill;` : '';
      wrap.innerHTML = `
        <div style="
          max-width: ${theme.maxWidthPercent}%;
          background: ${theme.backgroundColor};
          border: ${theme.border};
          border-radius: ${theme.borderRadiusPx}px;
          box-shadow: ${theme.boxShadow};
          ${theme.backdropFilter ? `backdrop-filter: ${theme.backdropFilter};` : ''}
          padding: ${theme.padding};
          font-family: ${theme.fontFamily};
          display: flex;
          align-items: center;
          gap: 16px;
        ">
          ${
            badge
              ? `<span style="
                  flex-shrink: 0;
                  background: ${theme.badgeBgColor};
                  color: ${theme.badgeTextColor};
                  font-weight: 800;
                  font-size: 14px;
                  letter-spacing: 0.06em;
                  padding: 6px 12px;
                  border-radius: 999px;
                  white-space: nowrap;
                ">${escapeHtml(badge)}</span>`
              : ''
          }
          <div style="display:flex; flex-direction:column; gap:4px;">
            <div style="
              color: ${theme.textColor};
              font-size: ${theme.fontSizePx}px;
              font-weight: 700;
              line-height: 1.35;
              ${strokeCss}
            ">${escapeHtml(telop)}</div>
            ${
              subtext
                ? `<div style="
                    color: ${theme.subtextColor};
                    font-size: ${theme.subtextFontSizePx}px;
                    font-weight: 500;
                    line-height: 1.35;
                  ">${escapeHtml(subtext)}</div>`
                : ''
            }
          </div>
        </div>
      `;
      wrap.style.opacity = '1';
    },
    { badge, telop, subtext, theme },
  );
}
