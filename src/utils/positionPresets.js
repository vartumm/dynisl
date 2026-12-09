export const POSITION_PRESETS = [
  { id: 'top-left', label: 'Верхний левый угол', shortLabel: 'Верх-лево', xPct: 0, yPct: 0, group: 'corner' },
  { id: 'top-center', label: 'Верхний центр', shortLabel: 'Верх-центр', xPct: 50, yPct: 0, group: 'edge' },
  { id: 'top-right', label: 'Верхний правый угол', shortLabel: 'Верх-право', xPct: 100, yPct: 0, group: 'corner' },
  { id: 'center-left', label: 'Левый край по центру', shortLabel: 'Лево', xPct: 0, yPct: 50, group: 'edge' },
  { id: 'center', label: 'Центр экрана', shortLabel: 'Центр', xPct: 50, yPct: 50, group: 'center' },
  { id: 'center-right', label: 'Правый край по центру', shortLabel: 'Право', xPct: 100, yPct: 50, group: 'edge' },
  { id: 'bottom-left', label: 'Нижний левый угол', shortLabel: 'Низ-лево', xPct: 0, yPct: 100, group: 'corner' },
  { id: 'bottom-center', label: 'Нижний центр', shortLabel: 'Низ-центр', xPct: 50, yPct: 100, group: 'edge' },
  { id: 'bottom-right', label: 'Нижний правый угол', shortLabel: 'Низ-право', xPct: 100, yPct: 100, group: 'corner' }
];

export const PRESET_MAP = Object.fromEntries(POSITION_PRESETS.map((p) => [p.id, p]));

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Resolves effective normalized coordinates (xPct, yPct in 0..100) from settings.
 */
export function resolveNormalizedPosition(settings) {
  const presetId = settings?.positionPreset || 'top-center';
  if (presetId !== 'custom' && PRESET_MAP[presetId]) {
    const p = PRESET_MAP[presetId];
    return { presetId, xPct: p.xPct, yPct: p.yPct, label: p.label };
  }
  const xPct = clamp(Number(settings?.customX ?? 50), 0, 100);
  const yPct = clamp(Number(settings?.customY ?? 0), 0, 100);
  return {
    presetId: 'custom',
    xPct,
    yPct,
    label: `Кастомная (${Math.round(xPct)}%, ${Math.round(yPct)}%)`
  };
}

export function getIslandDimensions({
  activeView,
  currentNotification,
  layoutFixData,
  musicInfo,
  karaokeState,
  currentLyricLine,
  isMusicPlaying,
  isLyricsOpen,
  isPositioningMode
}) {
  let width = 250;
  let height = 38;
  let borderRadius = '20px';

  if (isPositioningMode) {
    return { width: 290, height: 42, borderRadius: '21px' };
  }

  if (currentNotification) {
    width = 420;
    height = 60;
    borderRadius = '28px';
  } else if (layoutFixData) {
    width = 350;
    height = 40;
    borderRadius = '20px';
  } else if (activeView === 'idle') {
    if (musicInfo?.HasSession && !musicInfo?.IsAd) {
      if (karaokeState?.hasLyrics || currentLyricLine || isMusicPlaying) {
        width = 470;
        height = 40;
      } else {
        width = 330;
        height = 40;
      }
    } else {
      width = 250;
      height = 38;
    }
    borderRadius = '20px';
  } else if (activeView === 'music') {
    if (isLyricsOpen) {
      width = 460;
      height = 360;
    } else {
      width = 440;
      height = 220;
    }
    borderRadius = '28px';
  } else if (activeView === 'clipboard') {
    width = 480;
    height = 360;
    borderRadius = '28px';
  } else if (activeView === 'files') {
    width = 490;
    height = 330;
    borderRadius = '28px';
  } else if (activeView === 'notifications') {
    width = 460;
    height = 360;
    borderRadius = '28px';
  } else if (activeView === 'settings' || activeView === 'updates') {
    width = 470;
    height = 400;
    borderRadius = '28px';
  }

  return { width, height, borderRadius };
}

/**
 * Computes pixel coordinates (left, top) inside the stage so the island never clips off-screen,
 * even when expanding from collapsed pill to full panel.
 */
export function computeIslandCoords({
  stageWidth,
  stageHeight,
  islandWidth,
  islandHeight,
  xPct,
  yPct,
  edgeMargin = 12
}) {
  const marginX = clamp(Number(edgeMargin ?? 12), 0, 80);
  // When anchored directly at the top edge, keep the meniscus flush (0px top margin; MainIsland adds offsetY)
  const isTopFlush = yPct <= 0.5 && marginX <= 16;
  const marginTop = isTopFlush ? 0 : marginX;
  const marginBottom = marginX;

  const availW = Math.max(0, stageWidth - islandWidth - marginX * 2);
  const availH = Math.max(0, stageHeight - islandHeight - marginTop - marginBottom);

  const left = Math.round(marginX + (clamp(xPct, 0, 100) / 100) * availW);
  const top = Math.round(marginTop + (clamp(yPct, 0, 100) / 100) * availH);

  return {
    left,
    top,
    isTopFlush,
    availW,
    availH,
    marginX,
    marginTop
  };
}

/**
 * Converts screen-space pixel coordinates (left, top) back into normalized percentages (0..100).
 */
export function coordsToNormalized({
  left,
  top,
  stageWidth,
  stageHeight,
  islandWidth,
  islandHeight,
  edgeMargin = 12
}) {
  const marginX = clamp(Number(edgeMargin ?? 12), 0, 80);
  const isTopFlush = top <= 4 && marginX <= 16;
  const marginTop = isTopFlush ? 0 : marginX;
  const marginBottom = marginX;

  const availW = Math.max(1, stageWidth - islandWidth - marginX * 2);
  const availH = Math.max(1, stageHeight - islandHeight - marginTop - marginBottom);

  const xPct = clamp(((left - marginX) / availW) * 100, 0, 100);
  const yPct = clamp(((top - marginTop) / availH) * 100, 0, 100);

  return {
    xPct: Math.round(xPct * 10) / 10,
    yPct: Math.round(yPct * 10) / 10
  };
}
