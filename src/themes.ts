import fs from 'node:fs';
import path from 'node:path';
import type { BuiltinThemeName, TelopTheme } from './types.js';

const JP_SANS_STACK =
  '"Hiragino Kaku Gothic ProN", "Yu Gothic UI", "Meiryo", "Noto Sans JP", system-ui, -apple-system, sans-serif';

export const BUILTIN_THEMES: Record<BuiltinThemeName, TelopTheme> = {
  modern: {
    name: 'modern',
    description: '洗練されたグラスモーフィズム風（SaaS解説・チュートリアル標準）',
    position: 'bottom',
    fontFamily: JP_SANS_STACK,
    fontSizePx: 28,
    subtextFontSizePx: 18,
    textColor: '#F8FAFC',
    subtextColor: '#CBD5E1',
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    border: '1.5px solid rgba(148, 163, 184, 0.35)',
    borderRadiusPx: 16,
    boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
    backdropFilter: 'blur(12px)',
    badgeBgColor: '#6366F1',
    badgeTextColor: '#FFFFFF',
    highlightColor: '#6366F1',
    padding: '18px 28px',
    maxWidthPercent: 86,
    marginEdgePx: 32,
  },
  youtube: {
    name: 'youtube',
    description: '視認性重視のYouTube解説動画風（太字＋くっきり縁取り＋イエローアクセント）',
    position: 'bottom',
    fontFamily: JP_SANS_STACK,
    fontSizePx: 34,
    subtextFontSizePx: 20,
    textColor: '#FFFFFF',
    subtextColor: '#FEF08A',
    textStroke: '2px #0F172A',
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    border: '3px solid #FACC15',
    borderRadiusPx: 14,
    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.65)',
    badgeBgColor: '#EF4444',
    badgeTextColor: '#FFFFFF',
    highlightColor: '#EF4444',
    padding: '16px 30px',
    maxWidthPercent: 90,
    marginEdgePx: 28,
  },
  minimal: {
    name: 'minimal',
    description: '明るい白ベースのプロダクト公式ドキュメント風',
    position: 'bottom',
    fontFamily: JP_SANS_STACK,
    fontSizePx: 26,
    subtextFontSizePx: 17,
    textColor: '#0F172A',
    subtextColor: '#475569',
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    border: '1.5px solid rgba(15, 23, 42, 0.14)',
    borderRadiusPx: 14,
    boxShadow: '0 10px 28px rgba(15, 23, 42, 0.18)',
    backdropFilter: 'blur(10px)',
    badgeBgColor: '#0EA5E9',
    badgeTextColor: '#FFFFFF',
    highlightColor: '#0EA5E9',
    padding: '16px 26px',
    maxWidthPercent: 84,
    marginEdgePx: 32,
  },
  dark: {
    name: 'dark',
    description: '開発者ツール・ダークUI向けのネオンシアン強調テーマ',
    position: 'bottom',
    fontFamily: JP_SANS_STACK,
    fontSizePx: 27,
    subtextFontSizePx: 18,
    textColor: '#E2E8F0',
    subtextColor: '#94A3B8',
    backgroundColor: 'rgba(9, 9, 11, 0.92)',
    border: '1.5px solid rgba(34, 211, 238, 0.55)',
    borderRadiusPx: 12,
    boxShadow: '0 0 24px rgba(34, 211, 238, 0.22), 0 12px 28px rgba(0, 0, 0, 0.6)',
    badgeBgColor: '#06B6D4',
    badgeTextColor: '#083344',
    highlightColor: '#22D3EE',
    padding: '16px 26px',
    maxWidthPercent: 86,
    marginEdgePx: 32,
  },
};

export function resolveTheme(themeNameOrPath?: string): TelopTheme {
  if (!themeNameOrPath) {
    return BUILTIN_THEMES.modern;
  }

  if (themeNameOrPath in BUILTIN_THEMES) {
    return BUILTIN_THEMES[themeNameOrPath as BuiltinThemeName];
  }

  const resolvedPath = path.resolve(themeNameOrPath);
  const themesDirCandidate = path.resolve('./themes', `${themeNameOrPath}.json`);
  const targetPath = fs.existsSync(resolvedPath)
    ? resolvedPath
    : fs.existsSync(themesDirCandidate)
      ? themesDirCandidate
      : null;

  if (targetPath) {
    const raw = fs.readFileSync(targetPath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<TelopTheme>;
    return {
      ...BUILTIN_THEMES.modern,
      ...parsed,
      name: parsed.name ?? path.basename(targetPath, path.extname(targetPath)),
    };
  }

  throw new Error(
    `Unknown theme "${themeNameOrPath}". Built-in themes: ${Object.keys(BUILTIN_THEMES).join(', ')} (or provide a path to a custom JSON theme file).`,
  );
}

export function listThemes(): TelopTheme[] {
  return Object.values(BUILTIN_THEMES);
}
