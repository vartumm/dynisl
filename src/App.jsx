import React, { useState, useEffect, useRef } from 'react';
import MainIsland from './components/MainIsland';
import CallMiniIsland from './components/CallMiniIsland';
import { ISLAND_THEMES } from './styles/islandThemes';
import { fetchLyrics, getActiveLineIndex, getKaraokeState } from './services/lyricsService';
import { notificationManager } from './services/notificationService';
import { getAppMeta } from './components/NotificationToast';
import {
  resolveNormalizedPosition,
  computeIslandCoords,
  coordsToNormalized,
  getIslandDimensions
} from './utils/positionPresets';

const DEFAULT_SETTINGS = {
  themeId: 'liquid-glass',
  autoHideFullscreen: true,
  layoutFixerEnabled: true,
  layoutAutoReplace: true,
  clipboardHookEnabled: true,
  showDate: true,
  customColor: '#0f172a',
  customAccent: '#38bdf8',
  positionPreset: 'top-center',
  customX: 50,
  customY: 0,
  edgeMargin: 12,
  displayId: null
};

export default function App() {
  // Settings
  const [settings, setSettings] = useState(() => {
    try {
      const saved = localStorage.getItem('dynisl_settings');
      return saved ? { ...DEFAULT_SETTINGS, ...JSON.parse(saved) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  });

  const updateSettings = (partial) => {
    setSettings((prev) => {
      const updated = { ...prev, ...partial };
      try {
        localStorage.setItem('dynisl_settings', JSON.stringify(updated));
      } catch { }
      return updated;
    });
  };

  // Views & States
  const [activeView, setActiveView] = useState('idle');
  const [settingsTab, setSettingsTab] = useState('appearance');
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [isHidden, setIsHidden] = useState(false);
  const [isPositioningMode, setIsPositioningMode] = useState(false);
  const [isDraggingPosition, setIsDraggingPosition] = useState(false);
  const [stageSize, setStageSize] = useState({
    width: typeof window !== 'undefined' ? window.innerWidth : 1920,
    height: typeof window !== 'undefined' ? window.innerHeight : 1080
  });
  const dragOriginRef = useRef(null);

  // Music state
  const [musicInfo, setMusicInfo] = useState({
    HasSession: false,
    Title: '',
    Artist: '',
    Album: '',
    ThumbnailBase64: '',
    Status: 'Stopped',
    PositionMs: 0,
    DurationMs: 0,
    AppId: '',
    IsAd: false
  });
  const [lyricsData, setLyricsData] = useState(null);
  const [currentPosMs, setCurrentPosMs] = useState(0);

  // Call / Secondary Island state
  const [isCallActive, setIsCallActive] = useState(false);
  const [isCallDismissed, setIsCallDismissed] = useState(false);
  const [callApp, setCallApp] = useState('discord');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [micPeak, setMicPeak] = useState(0);

  // Clipboard state
  const [clipboardItems, setClipboardItems] = useState([]);

  // File shelf state
  const [absorbedFiles, setAbsorbedFiles] = useState([]);

  // Notifications
  const [currentNotification, setCurrentNotification] = useState(null);
  const [notifications, setNotifications] = useState(() => {
    try {
      const saved = localStorage.getItem('dynisl_notifications');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const handleClearAllNotifications = () => {
    setNotifications([]);
    try {
      localStorage.removeItem('dynisl_notifications');
    } catch {}
  };

  const handleActivateNotification = (notif) => {
    if (!notif) return;
    const meta = getAppMeta(notif.app, notif.appName);
    const scheme = notif.scheme || meta.scheme;

    if (notif.filePath) {
      window.dynislAPI?.openPath?.(notif.filePath);
    }

    window.dynislAPI?.activateApp?.({
      app: notif.app,
      scheme,
      aumid: notif.aumid,
      filePath: notif.filePath
    });

    if (scheme && !notif.filePath) {
      window.dynislAPI?.openExternal?.(scheme);
    }

    setCurrentNotification(null);
    if (activeView === 'notifications') {
      setActiveView('idle');
    }
  };

  const handleRemoveNotification = (id) => {
    setNotifications((prev) => {
      const updated = prev.filter((n) => n.id !== id);
      try {
        localStorage.setItem('dynisl_notifications', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // Layout Fixer toast
  const [layoutFixData, setLayoutFixData] = useState(null);

  // Track lyrics fetching
  const lastTrackKeyRef = useRef('');

  useEffect(() => {
    if (!musicInfo?.Title || musicInfo?.IsAd) {
      setLyricsData(null);
      return;
    }

    const key = `${musicInfo.Artist}-${musicInfo.Title}`;
    if (key !== lastTrackKeyRef.current) {
      lastTrackKeyRef.current = key;
      fetchLyrics(musicInfo.Title, musicInfo.Artist, musicInfo.DurationMs / 1000).then((res) => {
        setLyricsData(res);
      });
    }
  }, [musicInfo?.Title, musicInfo?.Artist, musicInfo?.DurationMs, musicInfo?.IsAd]);

  // High-precision sub-second timekeeping engine with dynamic tempo & pause tracking
  const anchorRef = useRef({
    posMs: 0,
    perfTime: performance.now(),
    status: 'Stopped',
    durationMs: 0,
    playbackRate: 1.0
  });

  useEffect(() => {
    if (!musicInfo) return;
    const newPos = musicInfo.PositionMs || 0;
    const rate = musicInfo.PlaybackRate || 1.0;
    const now = performance.now();

    const isPlaying = musicInfo.Status === 'Playing';
    const wasPlaying = anchorRef.current.status === 'Playing';

    const prevEstimated = wasPlaying
      ? anchorRef.current.posMs + (now - anchorRef.current.perfTime) * (anchorRef.current.playbackRate || 1.0)
      : anchorRef.current.posMs;

    const diff = Math.abs(newPos - prevEstimated);

    // Resync anchor when deviation exceeds 450ms, tempo changes, or status changes (playing/paused)
    if (diff > 450 || musicInfo.Status !== anchorRef.current.status || Math.abs(rate - (anchorRef.current.playbackRate || 1.0)) > 0.05) {
      anchorRef.current = {
        posMs: newPos,
        perfTime: now,
        status: musicInfo.Status,
        durationMs: musicInfo.DurationMs || 0,
        playbackRate: rate
      };
      setCurrentPosMs(newPos);
    }
  }, [musicInfo?.PositionMs, musicInfo?.Status, musicInfo?.DurationMs, musicInfo?.PlaybackRate]);

  // High-frequency continuous tick (30ms ~ 33fps) only when time-synced lyrics/player UI is visible
  const needsLivePosTick =
    musicInfo?.Status === 'Playing' &&
    !musicInfo?.IsAd &&
    !isHidden &&
    (activeView === 'idle' || activeView === 'music');

  useEffect(() => {
    const computeAnchorPos = () => {
      const { posMs, perfTime, durationMs, playbackRate, status } = anchorRef.current;
      if (status !== 'Playing') return posMs;
      const rate = playbackRate || 1.0;
      const elapsed = (performance.now() - perfTime) * rate;
      let calculated = posMs + elapsed;
      if (durationMs > 0 && calculated > durationMs) {
        calculated = durationMs;
      }
      return calculated;
    };

    if (!needsLivePosTick) {
      return;
    }

    setCurrentPosMs(computeAnchorPos());
    const interval = setInterval(() => {
      setCurrentPosMs(computeAnchorPos());
    }, 30);

    return () => clearInterval(interval);
  }, [needsLivePosTick, musicInfo?.PlaybackRate]);

  // Compute comprehensive karaoke state (exact natural playback time without false offsets)
  const isMusicPlaying = musicInfo?.Status === 'Playing';
  const currentTimeSec = currentPosMs / 1000;
  const karaokeState = getKaraokeState(lyricsData, currentTimeSec, isMusicPlaying);
  const currentLyricLine = karaokeState.currentLine;

  const autoHideFullscreenRef = useRef(settings.autoHideFullscreen);
  autoHideFullscreenRef.current = settings.autoHideFullscreen;
  const isManualHideRef = useRef(false);
  const isFullscreenRef = useRef(false);

  // IPC Event listener from DynislCore
  useEffect(() => {
    if (!window.dynislAPI) return;

    window.dynislAPI.sendCommand('get_state');
    window.dynislAPI.sendCommand('set_suppress_toasts', { enabled: settings.suppressSystemToasts !== false });

    const unsubscribe = window.dynislAPI.onCoreEvent((payload) => {
      if (!payload) return;
      const { type, data } = payload;

      switch (type) {
        case 'media':
          setMusicInfo(data);
          break;

        case 'mic_peak':
          setMicPeak(data.peak);
          setIsSpeaking(data.isSpeaking);
          setIsMuted(data.isMuted);
          break;

        case 'call_status':
          if (data && typeof data.active === 'boolean') {
            setIsCallActive(data.active);
            if (!data.active) {
              setIsCallDismissed(false); // Reset dismissed state when call actually ends
            }
            if (data.app) setCallApp(data.app);
          }
          break;

        case 'notification':
          if (data) {
            setNotifications((prev) => {
              const item = {
                ...data,
                id: data.id || `notif-${Date.now()}`,
                timestamp: data.timestamp || new Date().toISOString()
              };
              const updated = [item, ...prev.filter((n) => n.id !== item.id)].slice(0, 50);
              try {
                localStorage.setItem('dynisl_notifications', JSON.stringify(updated));
              } catch {}
              return updated;
            });
            const suppressPopup =
              isManualHideRef.current ||
              (autoHideFullscreenRef.current && isFullscreenRef.current);
            if (!suppressPopup) {
              setCurrentNotification(data);
              setIsHidden(false);
              setTimeout(() => {
                setCurrentNotification((cur) => (cur?.id === data.id ? null : cur));
              }, 6000);
            }
          }
          break;

        case 'fullscreen': {
          const fs = Boolean(data?.isFullscreen);
          isFullscreenRef.current = fs;
          if (autoHideFullscreenRef.current) {
            setIsHidden(fs || isManualHideRef.current);
          }
          break;
        }

        case 'manual_hide_toggle': {
          const manual = Boolean(data?.isHidden);
          isManualHideRef.current = manual;
          setIsHidden(manual);
          break;
        }

        case 'layout_corrected':
          setLayoutFixData(data);
          setTimeout(() => setLayoutFixData(null), 3500);
          break;

        case 'win_v':
        case 'open_clipboard':
          isManualHideRef.current = false;
          setActiveView('clipboard');
          setIsHidden(false);
          break;

        case 'clipboard':
          if (Array.isArray(data)) {
            setClipboardItems(data);
          }
          break;

        default:
          break;
      }
    });

    const unsubNotifs = notificationManager.subscribe((list) => {
      if (list.length > 0) {
        setCurrentNotification(list[0]);
      }
    });

    return () => {
      unsubscribe?.();
      unsubNotifs?.();
    };
  }, []);

  // Compute Active Theme
  const themeObj = ISLAND_THEMES[settings.themeId] || ISLAND_THEMES['liquid-glass'];
  const theme = {
    ...themeObj,
    style: typeof themeObj.style === 'function'
      ? themeObj.style(settings.customColor, settings.customAccent)
      : themeObj.style
  };

  // Commands to Core
  const handlePlayPause = () => window.dynislAPI?.sendCommand('media_play_pause');
  const handleNext = () => window.dynislAPI?.sendCommand('media_next');
  const handlePrev = () => window.dynislAPI?.sendCommand('media_prev');
  const handleSeek = (posMs) => window.dynislAPI?.sendCommand('media_seek', { positionMs: Math.round(posMs) });
  const handleToggleMute = () => window.dynislAPI?.sendCommand('mic_set_mute', { mute: !isMuted });
  const handleSelectItem = (text) => {
    window.dynislAPI?.sendCommand('clipboard_set', { text });
    window.dynislAPI?.copyToClipboard(text);
  };
  const handlePinItem = (id) => window.dynislAPI?.sendCommand('clipboard_pin', { id });
  const handleRemoveItem = (id) => window.dynislAPI?.sendCommand('clipboard_remove', { id });
  const handleClearClipboard = () => window.dynislAPI?.sendCommand('clipboard_clear');

  const handleDropFiles = (files) => {
    setAbsorbedFiles((prev) => [...files, ...prev]);
    setActiveView('files');
    setIsHidden(false);
  };

  const handleRemoveFile = (id) => {
    setAbsorbedFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleClearFiles = () => {
    setAbsorbedFiles([]);
  };

  const handleEndCall = () => {
    setIsCallDismissed(true);
    window.dynislAPI?.sendCommand('call_disconnect', { app: callApp });
  };

  const showCallMini = isCallActive && !isCallDismissed && !isPositioningMode;

  // Track stage size for dynamic positioning
  useEffect(() => {
    const handleResize = () => {
      setStageSize({ width: window.innerWidth, height: window.innerHeight });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Sync selected display to Electron main process
  useEffect(() => {
    if (settings.displayId !== undefined && settings.displayId !== null) {
      window.dynislAPI?.setDisplay?.(settings.displayId);
    }
  }, [settings.displayId]);

  // Compute island dimensions & screen coordinates
  const islandDims = getIslandDimensions({
    activeView,
    currentNotification,
    layoutFixData,
    musicInfo,
    karaokeState,
    currentLyricLine,
    isMusicPlaying,
    isLyricsOpen,
    isPositioningMode
  });

  const normPos = resolveNormalizedPosition(settings);
  const isExpanded = islandDims.height > 55;
  const isTopAnchored = normPos.yPct <= 0.5 && (settings.edgeMargin ?? 12) <= 16;
  const offsetY = isTopAnchored ? (isExpanded ? 12 : 7) : 0;
  const callMiniWidth = showCallMini ? 120 : 0;
  const totalWidth = islandDims.width + callMiniWidth;
  const totalHeight = islandDims.height + offsetY;
  const callOnLeft = normPos.xPct > 70;

  const islandCoords = computeIslandCoords({
    stageWidth: stageSize.width,
    stageHeight: stageSize.height,
    islandWidth: totalWidth,
    islandHeight: totalHeight,
    xPct: normPos.xPct,
    yPct: normPos.yPct,
    edgeMargin: settings.edgeMargin ?? 12
  });

  // Sync exact island bounds, window placement, callActive, isHidden, isDragging to main process
  useEffect(() => {
    window.dynislAPI?.updateIslandBounds({
      left: islandCoords.left,
      top: islandCoords.top,
      width: totalWidth,
      height: totalHeight,
      xPct: normPos.xPct,
      yPct: normPos.yPct,
      isPositioningMode,
      callActive: showCallMini,
      isHidden,
      isDragging: isDraggingPosition
    });
  }, [
    islandCoords.left,
    islandCoords.top,
    totalWidth,
    totalHeight,
    normPos.xPct,
    normPos.yPct,
    isPositioningMode,
    showCallMini,
    isHidden,
    isDraggingPosition
  ]);

  // Direct on-screen drag handlers when isPositioningMode is active
  const handleStartPositionDrag = (e) => {
    if (!isPositioningMode || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPosition(true);
    window.dynislAPI?.setIgnoreMouseEvents(false);
    dragOriginRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startLeft: islandCoords.left,
      startTop: islandCoords.top
    };
  };

  useEffect(() => {
    if (!isPositioningMode) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        setIsDraggingPosition(false);
        setIsPositioningMode(false);
        setSettingsTab('position');
        setActiveView('settings');
      }
    };

    const handleMouseMoveDrag = (e) => {
      if (!isDraggingPosition || !dragOriginRef.current) return;
      const dx = e.clientX - dragOriginRef.current.startClientX;
      const dy = e.clientY - dragOriginRef.current.startClientY;
      const nextLeft = dragOriginRef.current.startLeft + dx;
      const nextTop = dragOriginRef.current.startTop + dy;

      const { xPct, yPct } = coordsToNormalized({
        left: nextLeft,
        top: nextTop,
        stageWidth: stageSize.width,
        stageHeight: stageSize.height,
        islandWidth: totalWidth,
        islandHeight: totalHeight,
        edgeMargin: settings.edgeMargin ?? 12
      });

      updateSettings({
        positionPreset: 'custom',
        customX: xPct,
        customY: yPct
      });
    };

    const handleMouseUpDrag = () => {
      if (isDraggingPosition) {
        setIsDraggingPosition(false);
        dragOriginRef.current = null;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('mousemove', handleMouseMoveDrag);
    window.addEventListener('mouseup', handleMouseUpDrag);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('mousemove', handleMouseMoveDrag);
      window.removeEventListener('mouseup', handleMouseUpDrag);
    };
  }, [isPositioningMode, isDraggingPosition, stageSize.width, stageSize.height, totalWidth, totalHeight, settings.edgeMargin]);

  // Seamless hover tracking: when cursor is over any interactive element, disable mouse passthrough
  useEffect(() => {
    const handleMouseMove = (e) => {
      if (isHidden) {
        window.dynislAPI?.setIgnoreMouseEvents(true);
        return;
      }
      if (isDraggingPosition) {
        window.dynislAPI?.setIgnoreMouseEvents(false);
        return;
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const isInteractive = Boolean(
        el && (
          el.closest('.island-interactive') ||
          el.closest('.island-capsule')
        )
      );
      window.dynislAPI?.setIgnoreMouseEvents(!isInteractive);
    };

    window.addEventListener('mousemove', handleMouseMove);
    return () => window.removeEventListener('mousemove', handleMouseMove);
  }, [isHidden, isDraggingPosition]);

  const anchorX = islandCoords.marginX + (normPos.xPct / 100) * Math.max(0, stageSize.width - islandCoords.marginX * 2);
  const anchorY = islandCoords.marginTop + (normPos.yPct / 100) * Math.max(0, stageSize.height - islandCoords.marginTop - (settings.edgeMargin ?? 12));

  const getHiddenOffset = () => {
    if (!isHidden) return { x: 0, y: 0 };
    if (normPos.yPct <= 35) return { x: 0, y: -(islandCoords.top + totalHeight + 80) };
    if (normPos.yPct >= 65) return { x: 0, y: stageSize.height - islandCoords.top + 80 };
    if (normPos.xPct < 50) return { x: -(islandCoords.left + totalWidth + 80), y: 0 };
    return { x: stageSize.width - islandCoords.left + 80, y: 0 };
  };

  const hiddenOff = getHiddenOffset();

  return (
    <div className="island-stage">
      {/* Main Island Container */}
      <div
        style={{
          position: 'absolute',
          left: `${anchorX}px`,
          top: `${anchorY}px`,
          display: 'flex',
          flexDirection: callOnLeft ? 'row-reverse' : 'row',
          alignItems: isTopAnchored ? 'flex-start' : 'center',
          justifyContent: 'center',
          transform: `translate(calc(${-normPos.xPct}% + ${hiddenOff.x}px), calc(${-normPos.yPct}% + ${hiddenOff.y}px))`,
          opacity: isHidden ? 0 : 1,
          transition: isDraggingPosition
            ? 'none'
            : 'transform 0.44s cubic-bezier(0.22, 1.25, 0.36, 1), opacity 0.25s ease',
          pointerEvents: isHidden ? 'none' : 'auto'
        }}
      >
        {/* Main Island Capsule */}
        <MainIsland
          activeView={activeView}
          setActiveView={(v) => {
            if (v === 'updates') setSettingsTab('updates');
            else if (v === 'settings') setSettingsTab((prev) => prev || 'appearance');
            setActiveView(v);
          }}
          settings={settings}
          settingsTab={settingsTab}
          onChangeSettingsTab={setSettingsTab}
          onUpdateSettings={updateSettings}
          theme={theme}
          musicInfo={musicInfo}
          lyricsData={lyricsData}
          karaokeState={karaokeState}
          currentLyricLine={currentLyricLine}
          currentTimeSec={currentTimeSec}
          clipboardItems={clipboardItems}
          absorbedFiles={absorbedFiles}
          currentNotification={currentNotification}
          notifications={notifications}
          onClearNotifications={handleClearAllNotifications}
          onRemoveNotification={handleRemoveNotification}
          onActivateNotification={handleActivateNotification}
          layoutFixData={layoutFixData}
          onDismissNotification={() => setCurrentNotification(null)}
          onDismissLayoutFix={() => setLayoutFixData(null)}
          onPlayPause={handlePlayPause}
          onNext={handleNext}
          onPrev={handlePrev}
          onSeek={handleSeek}
          onSelectItem={handleSelectItem}
          onPinItem={handlePinItem}
          onRemoveItem={handleRemoveItem}
          onClearClipboard={handleClearClipboard}
          onRemoveFile={handleRemoveFile}
          onClearFiles={handleClearFiles}
          onDropFiles={handleDropFiles}
          isMusicPlaying={isMusicPlaying}
          isLyricsOpen={isLyricsOpen}
          setIsLyricsOpen={setIsLyricsOpen}
          islandDims={islandDims}
          isTopAnchored={isTopAnchored}
          offsetY={offsetY}
          isPositioningMode={isPositioningMode}
          isDraggingPosition={isDraggingPosition}
          normPos={normPos}
          onStartPositionDrag={handleStartPositionDrag}
          onEnterPositioningMode={() => {
            setIsPositioningMode(true);
            setIsLyricsOpen(false);
            setActiveView('idle');
          }}
          onExitPositioningMode={() => {
            setIsDraggingPosition(false);
            setIsPositioningMode(false);
            setSettingsTab('position');
            setActiveView('settings');
          }}
        />

        {/* Secondary Call Mini-Island (Discord / Telegram) */}
        {showCallMini && (
          <div style={{ marginTop: isTopAnchored ? '7px' : '0px' }}>
            <CallMiniIsland
              isCallActive={showCallMini}
              isSpeaking={isSpeaking}
              theme={theme}
              appType={callApp}
              alignLeft={callOnLeft}
            />
          </div>
        )}
      </div>
    </div>
  );
}
