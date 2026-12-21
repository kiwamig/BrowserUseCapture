import type { OccupiedRect, SafeLayoutPlan, TelopPosition, TelopTheme, TimelineData, TitleCorner } from './types.js';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function intersectionArea(a: Box, b: Box): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

function buildTelopBox(viewport: { width: number; height: number }, position: TelopPosition, theme: TelopTheme): Box {
  const width = Math.round((viewport.width * theme.maxWidthPercent) / 100);
  const height = Math.max(100, Math.round(theme.fontSizePx * 2.6 + 44));
  const x = Math.round((viewport.width - width) / 2);
  const y =
    position === 'top'
      ? theme.marginEdgePx
      : Math.max(0, viewport.height - theme.marginEdgePx - height);
  return { x, y, width, height };
}

function buildTitlePillBox(viewport: { width: number; height: number }, corner: TitleCorner): Box {
  const width = Math.min(460, Math.round(viewport.width * 0.28));
  const height = 52;
  const marginX = 28;
  const marginY = 24;
  const x = corner.endsWith('right') ? viewport.width - marginX - width : marginX;
  const y = corner.startsWith('bottom') ? viewport.height - marginY - height : marginY;
  return { x, y, width, height };
}

function collectAllRects(timeline: TimelineData): OccupiedRect[] {
  const all: OccupiedRect[] = [];
  for (const entry of timeline.entries) {
    if (entry.occupiedRects && entry.occupiedRects.length > 0) {
      for (const r of entry.occupiedRects) {
        all.push(r);
      }
    }
    if (entry.clickPoint) {
      // Give strong avoidance around every actual click/input coordinate across the video
      all.push({
        x: Math.max(0, entry.clickPoint.x - 60),
        y: Math.max(0, entry.clickPoint.y - 36),
        width: 120,
        height: 72,
        weight: 6,
      });
    }
  }
  return all;
}

function scoreBoxOverlap(candidate: Box, rects: OccupiedRect[]): number {
  let score = 0;
  for (const rect of rects) {
    const area = intersectionArea(candidate, rect);
    if (area > 0) {
      score += area * (rect.weight ?? 1);
    }
  }
  return Math.round(score);
}

/**
 * Post-capture layout planner:
 * Analyzes UI element bounding boxes & interaction coordinates across ALL recorded steps
 * and picks a single fixed safe position for the telop card and section title pill
 * so they avoid page UI consistently throughout the entire video without jumping around.
 */
export function planSafeLayout(
  timeline: TimelineData,
  theme: TelopTheme,
  autoAvoidUi = true,
): SafeLayoutPlan {
  const defaultTelopPos: TelopPosition = theme.position;
  const defaultTitleCorner: TitleCorner = defaultTelopPos === 'top' ? 'bottom-right' : 'top-right';

  if (!autoAvoidUi || timeline.entries.length === 0) {
    return {
      telopPosition: defaultTelopPos,
      titleCorner: defaultTitleCorner,
      telopOverlapScore: 0,
      titleOverlapScore: 0,
    };
  }

  const rects = collectAllRects(timeline);
  if (rects.length === 0) {
    return {
      telopPosition: defaultTelopPos,
      titleCorner: defaultTitleCorner,
      telopOverlapScore: 0,
      titleOverlapScore: 0,
    };
  }

  const { viewport } = timeline;

  // 1. Decide fixed telop vertical position (prefer theme.position unless the opposite side is significantly cleaner)
  const bottomScore = scoreBoxOverlap(buildTelopBox(viewport, 'bottom', theme), rects);
  const topScore = scoreBoxOverlap(buildTelopBox(viewport, 'top', theme), rects);

  let telopPosition: TelopPosition = defaultTelopPos;
  let telopOverlapScore = defaultTelopPos === 'bottom' ? bottomScore : topScore;
  const altPos: TelopPosition = defaultTelopPos === 'bottom' ? 'top' : 'bottom';
  const altScore = altPos === 'bottom' ? bottomScore : topScore;

  // Switch away from theme default only when the default has real overlap and the opposite side reduces overlap by >= 25%
  if (telopOverlapScore > 0 && altScore < telopOverlapScore * 0.75) {
    telopPosition = altPos;
    telopOverlapScore = altScore;
  }

  const chosenTelopBox = buildTelopBox(viewport, telopPosition, theme);

  // 2. Decide fixed title-pill corner from all 4 corners, excluding any corner overlapping the telop card
  const allCorners: TitleCorner[] =
    telopPosition === 'bottom'
      ? ['top-right', 'top-left', 'bottom-right', 'bottom-left']
      : ['bottom-right', 'bottom-left', 'top-right', 'top-left'];

  let bestCorner: TitleCorner = allCorners[0];
  let bestScore = Number.POSITIVE_INFINITY;

  for (const corner of allCorners) {
    const pillBox = buildTitlePillBox(viewport, corner);
    // Heavily penalize colliding with the telop card itself
    const selfOverlap = intersectionArea(pillBox, chosenTelopBox) > 0 ? 1e12 : 0;
    const uiOverlap = scoreBoxOverlap(pillBox, rects);
    const total = selfOverlap + uiOverlap;
    if (total < bestScore) {
      bestScore = total;
      bestCorner = corner;
    }
  }

  return {
    telopPosition,
    titleCorner: bestCorner,
    telopOverlapScore,
    titleOverlapScore: bestScore >= 1e12 ? 0 : bestScore,
  };
}
