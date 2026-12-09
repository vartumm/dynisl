import React, { useState, useRef, useEffect } from 'react';
import { Move, Check } from 'lucide-react';
import IslandBezelConnector from './IslandBezelConnector';
import IdleView from './IdleView';
import MusicPlayerView from './MusicPlayerView';
import ClipboardView from './ClipboardView';
import FileShelfView from './FileShelfView';
import SettingsView from './SettingsView';
import NotificationToast from './NotificationToast';
import LayoutFixerToast from './LayoutFixerToast';
import NotificationCenterView from './NotificationCenterView';

export default function MainIsland({
  activeView,
  setActiveView,
  settings,
  onUpdateSettings,
  theme,
  musicInfo,
  lyricsData,
  karaokeState,
  currentLyricLine,
  currentTimeSec,
  clipboardItems,
  absorbedFiles,
  currentNotification,
  notifications = [],
  layoutFixData,
  onDismissNotification,
  onDismissLayoutFix,
  onActivateNotification,
  onClearNotifications,
  onRemoveNotification,
  onPlayPause,
  onNext,
  onPrev,
  onSeek,
  onSelectItem,
  onPinItem,
  onRemoveItem,
  onClearClipboard,
  onRemoveFile,
  onClearFiles,
  onDropFiles,
  isMusicPlaying,
  isLyricsOpen,
  setIsLyricsOpen,
  islandDims,
  isTopAnchored = true,
  offsetY = 7,
  settingsTab,
  onChangeSettingsTab,
  isPositioningMode = false,
  isDraggingPosition = false,
  normPos,
  onStartPositionDrag,
  onEnterPositioningMode,
  onExitPositioningMode
}) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [magneticPull, setMagneticPull] = useState({ x: 0, y: 0 });
  const islandRef = useRef(null);

  const width = islandDims?.width ?? 250;
  const height = islandDims?.height ?? 38;
  const borderRadius = islandDims?.borderRadius ?? '20px';
  const isExpanded = height > 55;

  // Jitter-free magnetic proximity listener anchored to actual island screen rect
  useEffect(() => {
    const handleWindowDragOver = (e) => {
      e.preventDefault();
      const rect = islandRef.current?.getBoundingClientRect();
      const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const centerY = rect ? rect.top + rect.height / 2 : 24;
      const dx = e.clientX - centerX;
      const dy = e.clientY - centerY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < 260) {
        if (!isDragOver) setIsDragOver(true);
        const pullX = Math.max(-20, Math.min(20, dx * 0.1));
        const pullY = Math.max(-20, Math.min(24, dy * 0.14));
        setMagneticPull({ x: pullX, y: pullY });
      } else {
        if (isDragOver) {
          setIsDragOver(false);
          setMagneticPull({ x: 0, y: 0 });
        }
      }
    };

    const handleWindowDragLeave = (e) => {
      if (e.clientY <= 0 || e.clientY >= window.innerHeight || e.clientX <= 0 || e.clientX >= window.innerWidth) {
        setIsDragOver(false);
        setMagneticPull({ x: 0, y: 0 });
      }
    };

    const handleWindowDrop = () => {
      setIsDragOver(false);
      setMagneticPull({ x: 0, y: 0 });
    };

    window.addEventListener('dragover', handleWindowDragOver);
    window.addEventListener('dragleave', handleWindowDragLeave);
    window.addEventListener('drop', handleWindowDrop);

    return () => {
      window.removeEventListener('dragover', handleWindowDragOver);
      window.removeEventListener('dragleave', handleWindowDragLeave);
      window.removeEventListener('drop', handleWindowDrop);
    };
  }, [isDragOver]);

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    setMagneticPull({ x: 0, y: 0 });

    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const dropped = Array.from(e.dataTransfer.files).map((f) => ({
        id: `file-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
        name: f.name,
        size: f.size,
        path: f.path || f.name,
        type: f.type,
        timestamp: Date.now()
      }));
      onDropFiles(dropped);
    }
  };

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center'
      }}
    >
      {/* Water droplet meniscus adhering to ceiling (only when anchored at top edge) */}
      {isTopAnchored && (
        <IslandBezelConnector
          islandWidth={width}
          islandHeight={height}
          theme={theme}
          isExpanded={isExpanded}
          offsetY={offsetY + (isDragOver ? magneticPull.y * 0.4 : 0)}
        />
      )}

      {/* Main Capsule Body */}
      <div
        ref={islandRef}
        className={`island-capsule island-interactive ${isDragOver ? 'file-drop-absorbing' : ''}`}
        onDrop={handleDrop}
        onMouseDown={isPositioningMode ? onStartPositionDrag : undefined}
        onClick={(e) => {
          if (isPositioningMode) return;
          if (activeView === 'idle') {
            if (musicInfo?.HasSession && musicInfo?.Title) {
              setActiveView('music');
            } else {
              setActiveView('clipboard');
            }
          }
        }}
        style={{
          ...theme?.style,
          width: `${width}px`,
          height: `${height}px`,
          borderRadius,
          marginTop: `${offsetY}px`,
          cursor: isPositioningMode
            ? isDraggingPosition ? 'grabbing' : 'grab'
            : activeView === 'idle' ? 'pointer' : 'default',
          transform: isDragOver
            ? `translate(${magneticPull.x}px, ${magneticPull.y}px)`
            : 'translate(0, 0)',
          boxShadow: isPositioningMode
            ? '0 0 0 2px #38bdf8, 0 14px 36px rgba(56, 189, 248, 0.35)'
            : isDragOver
            ? '0 0 35px rgba(56, 189, 248, 0.8), 0 24px 50px rgba(0, 0, 0, 0.7)'
            : theme?.style?.boxShadow
        }}
      >
        {/* Specular glass reflection line highlight on top border */}
        {theme?.glassHighlight && <div className="glass-reflection-line" />}

        {/* View Contents */}
        {isPositioningMode ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              height: '100%',
              padding: '0 10px 0 12px',
              gap: '8px'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', pointerEvents: 'none' }}>
              <Move size={14} color="#38bdf8" />
              <span style={{ fontSize: '11.5px', fontWeight: '700', color: '#ffffff', whiteSpace: 'nowrap' }}>
                Перетащите ({Math.round(normPos?.xPct ?? 50)}%, {Math.round(normPos?.yPct ?? 0)}%)
              </span>
            </div>
            <button
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onExitPositioningMode?.();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                background: '#38bdf8',
                color: '#09111e',
                border: 'none',
                borderRadius: '9999px',
                padding: '4px 10px',
                fontSize: '11px',
                fontWeight: '700',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              <Check size={12} strokeWidth={3} />
              <span>Готово</span>
            </button>
          </div>
        ) : currentNotification ? (
          <NotificationToast
            notification={currentNotification}
            onDismiss={onDismissNotification}
            onOpenCenter={() => {
              onDismissNotification();
              setActiveView('notifications');
            }}
            onActivate={onActivateNotification}
            theme={theme}
          />
        ) : layoutFixData ? (
          <LayoutFixerToast
            data={layoutFixData}
            onDismiss={onDismissLayoutFix}
          />
        ) : activeView === 'idle' ? (
          <IdleView
            settings={settings}
            onOpenView={(view) => {
              if (view === 'lyrics') {
                setActiveView('music');
                setIsLyricsOpen(true);
              } else {
                setActiveView(view);
              }
            }}
            theme={theme}
            isMusicPlaying={isMusicPlaying}
            musicInfo={musicInfo}
            currentLyricLine={currentLyricLine}
            karaokeState={karaokeState}
            notificationsCount={notifications?.length || 0}
          />
        ) : activeView === 'music' ? (
          <MusicPlayerView
            musicInfo={musicInfo}
            lyricsData={lyricsData}
            currentTimeSec={currentTimeSec}
            onPlayPause={onPlayPause}
            onNext={onNext}
            onPrev={onPrev}
            onSeek={onSeek}
            onClose={() => {
              setIsLyricsOpen(false);
              setActiveView('idle');
            }}
            theme={theme}
            isLyricsOpen={isLyricsOpen}
            setIsLyricsOpen={setIsLyricsOpen}
          />
        ) : activeView === 'clipboard' ? (
          <ClipboardView
            items={clipboardItems}
            onSelectItem={onSelectItem}
            onPinItem={onPinItem}
            onRemoveItem={onRemoveItem}
            onClear={onClearClipboard}
            onClose={() => setActiveView('idle')}
            theme={theme}
          />
        ) : activeView === 'files' ? (
          <FileShelfView
            files={absorbedFiles}
            onRemoveFile={onRemoveFile}
            onClearFiles={onClearFiles}
            onClose={() => setActiveView('idle')}
            theme={theme}
          />
        ) : activeView === 'notifications' ? (
          <NotificationCenterView
            notifications={notifications}
            onClearAll={onClearNotifications}
            onRemoveItem={onRemoveNotification}
            onActivateItem={onActivateNotification}
            onClose={() => setActiveView('idle')}
            theme={theme}
          />
        ) : activeView === 'settings' || activeView === 'updates' ? (
          <SettingsView
            settings={settings}
            onUpdateSettings={onUpdateSettings}
            onClose={() => setActiveView('idle')}
            theme={theme}
            initialTab={activeView === 'updates' ? 'updates' : settingsTab}
            onTabChange={onChangeSettingsTab}
            onEnterPositioningMode={onEnterPositioningMode}
          />
        ) : null}
      </div>
    </div>
  );
}
