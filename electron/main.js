const { app, BrowserWindow, ipcMain, screen, shell, globalShortcut, clipboard } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const { isAutoStartEnabled, setAutoStart } = require('./autostart');
const { initUpdater } = require('./updater');

const WINDOW_MAX_W = 640;
const WINDOW_MAX_H = 450;

const renderSettingsPath = path.join(app.getPath('userData'), 'render-settings.json');

function loadRenderSettings() {
  try {
    if (fs.existsSync(renderSettingsPath)) {
      const parsed = JSON.parse(fs.readFileSync(renderSettingsPath, 'utf8'));
      return { safeRender: parsed.safeRender !== false };
    }
  } catch { }
  return { safeRender: true };
}

function saveRenderSettings(next) {
  try {
    fs.writeFileSync(renderSettingsPath, JSON.stringify(next, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save render settings:', err);
  }
}

let renderSettings = loadRenderSettings();
if (renderSettings.safeRender) {
  // Disable GPU DirectComposition/MPO overlay path to prevent Windows DWM screen freezes on expanded transparent overlays
  app.disableHardwareAcceleration();
}

let mainWindow = null;
let coreProcess = null;
let isHiddenManually = false;
let isCurrentlyIgnoring = true;
let selectedDisplayId = null;
let hideWindowTimer = null;

let windowLayout = {
  xPct: 50,
  yPct: 0,
  isPositioningMode: false
};

let islandBounds = {
  left: null,
  top: null,
  width: 290,
  height: 44,
  callActive: false,
  isHidden: false,
  isDragging: false
};

function syncWindowVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const shouldHide = isHiddenManually || islandBounds.isHidden;

  if (shouldHide) {
    if (!isCurrentlyIgnoring) {
      isCurrentlyIgnoring = true;
    }
    mainWindow.setIgnoreMouseEvents(true);
    if (!hideWindowTimer && mainWindow.isVisible()) {
      hideWindowTimer = setTimeout(() => {
        hideWindowTimer = null;
        if (mainWindow && !mainWindow.isDestroyed() && (isHiddenManually || islandBounds.isHidden)) {
          mainWindow.hide();
        }
      }, 320);
    }
  } else {
    if (hideWindowTimer) {
      clearTimeout(hideWindowTimer);
      hideWindowTimer = null;
    }
    if (!mainWindow.isVisible()) {
      mainWindow.showInactive();
      mainWindow.setAlwaysOnTop(true, 'screen-saver');
      if (isCurrentlyIgnoring) {
        mainWindow.setIgnoreMouseEvents(true, { forward: true });
      }
    }
  }
}

function toggleManualHide() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  isHiddenManually = !isHiddenManually;
  if (!isHiddenManually) {
    islandBounds.isHidden = false;
    isCurrentlyIgnoring = true;
    mainWindow.setIgnoreMouseEvents(true, { forward: true });
  } else {
    isCurrentlyIgnoring = true;
    mainWindow.setIgnoreMouseEvents(true);
  }
  syncWindowVisibility();
  mainWindow.webContents.send('core-event', {
    type: 'manual_hide_toggle',
    data: { isHidden: isHiddenManually }
  });
}

function getTargetDisplay() {
  const all = screen.getAllDisplays();
  if (selectedDisplayId !== null && selectedDisplayId !== undefined) {
    const found = all.find((d) => String(d.id) === String(selectedDisplayId));
    if (found) return found;
  }
  return screen.getPrimaryDisplay();
}

function computeWindowBounds() {
  const target = getTargetDisplay();
  const area = target.workArea || target.bounds;
  if (windowLayout.isPositioningMode) {
    return {
      x: area.x,
      y: area.y,
      width: area.width,
      height: area.height
    };
  }
  const winW = Math.min(WINDOW_MAX_W, area.width);
  const winH = Math.min(WINDOW_MAX_H, area.height);
  const xPct = Math.max(0, Math.min(100, Number(windowLayout.xPct ?? 50)));
  const yPct = Math.max(0, Math.min(100, Number(windowLayout.yPct ?? 0)));
  const x = area.x + Math.round((xPct / 100) * Math.max(0, area.width - winW));
  const y = area.y + Math.round((yPct / 100) * Math.max(0, area.height - winH));
  return { x, y, width: winW, height: winH };
}

function syncWindowToDisplay() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const next = computeWindowBounds();
  const cur = mainWindow.getBounds();
  if (
    cur.x !== next.x ||
    cur.y !== next.y ||
    cur.width !== next.width ||
    cur.height !== next.height
  ) {
    mainWindow.setBounds(next);
  }
}

function getCorePath() {
  if (app.isPackaged) {
    const packagedPath = path.join(process.resourcesPath, 'core', 'DynislCore.exe');
    if (fs.existsSync(packagedPath)) return packagedPath;
    const directPath = path.join(process.resourcesPath, 'DynislCore.exe');
    if (fs.existsSync(directPath)) return directPath;
  }
  const pubPath = path.join(__dirname, '..', 'core', 'publish', 'DynislCore.exe');
  if (fs.existsSync(pubPath)) return pubPath;
  const relPath = path.join(__dirname, '..', 'core', 'bin', 'Release', 'net8.0-windows10.0.19041.0', 'DynislCore.exe');
  if (fs.existsSync(relPath)) return relPath;
  const devPath = path.join(__dirname, '..', 'core', 'bin', 'Debug', 'net8.0-windows10.0.19041.0', 'DynislCore.exe');
  if (fs.existsSync(devPath)) return devPath;
  return null;
}

function startCoreProcess() {
  const corePath = getCorePath();
  if (!corePath) {
    console.error('DynislCore.exe not found!');
    return;
  }

  console.log('Spawning DynislCore from:', corePath);
  coreProcess = spawn(corePath, [], {
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
    env: { ...process.env, PATH: `D:\\dotnet;${process.env.PATH || ''}` }
  });

  const rl = readline.createInterface({
    input: coreProcess.stdout,
    terminal: false
  });

  rl.on('line', (line) => {
    if (!line || !line.trim()) return;
    try {
      const data = JSON.parse(line);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('core-event', data);

        if (data.type === 'win_v') {
          isHiddenManually = false;
          syncWindowVisibility();
          mainWindow.webContents.send('core-event', { type: 'open_clipboard' });
        }
      }
    } catch (err) {
      // not JSON
    }
  });

  coreProcess.on('exit', (code) => {
    console.log('DynislCore exited with code:', code);
  });
}

function sendToCore(payload) {
  if (coreProcess && coreProcess.stdin && !coreProcess.stdin.destroyed) {
    try {
      coreProcess.stdin.write(JSON.stringify(payload) + '\n');
    } catch (err) {
      console.error('Error sending to core:', err);
    }
  }
}

function createWindow() {
  const initialBounds = computeWindowBounds();

  mainWindow = new BrowserWindow({
    width: initialBounds.width,
    height: initialBounds.height,
    x: initialBounds.x,
    y: initialBounds.y,
    backgroundColor: '#00000000',
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    hasShadow: false,
    focusable: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
      devTools: false
    }
  });

  mainWindow.on('minimize', (e) => {
    e.preventDefault();
  });

  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  mainWindow.setIgnoreMouseEvents(true, { forward: true });

  const distPath = path.join(__dirname, '..', 'dist', 'index.html');
  if (fs.existsSync(distPath)) {
    mainWindow.loadFile(distPath);
  } else {
    mainWindow.loadURL('http://localhost:5173');
  }

  // Anti-tamper & anti-debugging protection
  mainWindow.webContents.on('devtools-opened', () => {
    mainWindow.webContents.closeDevTools();
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      (input.control && input.shift && (input.key === 'I' || input.key === 'i' || input.key === 'J' || input.key === 'j')) ||
      input.key === 'F12'
    ) {
      event.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Native mouse bounds check (runs every 50ms to guarantee zero lag click-through)
  setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;

    if (isHiddenManually || islandBounds.isHidden) {
      // When hidden, ALWAYS pass through mouse clicks completely!
      if (!isCurrentlyIgnoring) {
        isCurrentlyIgnoring = true;
        mainWindow.setIgnoreMouseEvents(true);
      }
      return;
    }

    if (islandBounds.isDragging) {
      if (isCurrentlyIgnoring) {
        isCurrentlyIgnoring = false;
        mainWindow.setIgnoreMouseEvents(false);
      }
      return;
    }

    const cursor = screen.getCursorScreenPoint();
    const winBounds = mainWindow.getBounds();

    let isInside = false;
    if (typeof islandBounds.left === 'number' && typeof islandBounds.top === 'number') {
      const pad = 16;
      const left = winBounds.x + islandBounds.left - pad;
      const top = winBounds.y + islandBounds.top - pad;
      const right = winBounds.x + islandBounds.left + islandBounds.width + pad;
      const bottom = winBounds.y + islandBounds.top + Math.max(islandBounds.height, 44) + pad;
      isInside = cursor.x >= left && cursor.x <= right && cursor.y >= top && cursor.y <= bottom;
    } else {
      isInside =
        cursor.x >= winBounds.x &&
        cursor.x <= winBounds.x + winBounds.width &&
        cursor.y >= winBounds.y &&
        cursor.y <= winBounds.y + winBounds.height;
    }

    // Only enforce pass-through when cursor leaves the island bounds (safety net).
    // Entering is handled immediately by renderer mousemove so we never oscillate WS_EX_TRANSPARENT!
    if (!isInside && !isCurrentlyIgnoring) {
      isCurrentlyIgnoring = true;
      mainWindow.setIgnoreMouseEvents(true, { forward: true });
    }
  }, 50);
}

app.whenReady().then(() => {
  createWindow();
  startCoreProcess();
  initUpdater(mainWindow);

  // Register manual hide toggle shortcut
  globalShortcut.register('CommandOrControl+Shift+H', () => {
    toggleManualHide();
  });

  // Global Win+V fallback hotkey
  try {
    globalShortcut.register('Alt+V', () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        isHiddenManually = false;
        syncWindowVisibility();
        mainWindow.webContents.send('core-event', { type: 'open_clipboard' });
      }
    });
  } catch { }

  // IPC Handlers
  ipcMain.on('set-ignore-mouse-events', (event, ignore) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (isHiddenManually || islandBounds.isHidden) {
        if (!isCurrentlyIgnoring) {
          isCurrentlyIgnoring = true;
          mainWindow.setIgnoreMouseEvents(true);
        }
        return;
      }
      if (isCurrentlyIgnoring !== ignore) {
        isCurrentlyIgnoring = ignore;
        if (ignore) {
          mainWindow.setIgnoreMouseEvents(true, { forward: true });
        } else {
          mainWindow.setIgnoreMouseEvents(false);
        }
      }
    }
  });

  ipcMain.on('update-island-bounds', (event, bounds) => {
    if (bounds) {
      const prevHidden = islandBounds.isHidden;
      islandBounds = { ...islandBounds, ...bounds };
      if (prevHidden !== islandBounds.isHidden) {
        syncWindowVisibility();
      }
      const nextX = typeof bounds.xPct === 'number' ? bounds.xPct : windowLayout.xPct;
      const nextY = typeof bounds.yPct === 'number' ? bounds.yPct : windowLayout.yPct;
      const nextPosMode = typeof bounds.isPositioningMode === 'boolean'
        ? bounds.isPositioningMode
        : windowLayout.isPositioningMode;

      if (
        nextX !== windowLayout.xPct ||
        nextY !== windowLayout.yPct ||
        nextPosMode !== windowLayout.isPositioningMode
      ) {
        windowLayout = {
          xPct: nextX,
          yPct: nextY,
          isPositioningMode: nextPosMode
        };
        syncWindowToDisplay();
      }
    }
  });

  ipcMain.on('send-core-command', (event, payload) => {
    sendToCore(payload);
  });

  ipcMain.on('activate-app', (event, data) => {
    sendToCore({ cmd: 'activate_app', ...(data || {}) });

    // 1. If screenshot filePath is provided, open the actual screenshot image file!
    if (data?.filePath && fs.existsSync(data.filePath)) {
      shell.openPath(data.filePath);
      return;
    }

    if (data?.app === 'screenshot') {
      const oneDrive = process.env.OneDrive;
      const dirs = [
        oneDrive ? path.join(oneDrive, 'Изображения', 'Screenshots') : null,
        oneDrive ? path.join(oneDrive, 'Изображения', 'Снимки экрана') : null,
        path.join(app.getPath('pictures'), 'Screenshots'),
        path.join(app.getPath('pictures'), 'Снимки экрана')
      ].filter(Boolean);

      for (const d of dirs) {
        if (fs.existsSync(d)) {
          const files = fs.readdirSync(d).filter(f => f.endsWith('.png')).map(f => ({
            name: f,
            time: fs.statSync(path.join(d, f)).mtimeMs
          })).sort((a, b) => b.time - a.time);

          if (files.length > 0) {
            shell.openPath(path.join(d, files[0].name));
            return;
          }
        }
      }
      shell.openExternal('ms-screensketch:').catch(() => {});
      return;
    }

    // 2. Telegram: launch executable to force restore from tray if needed
    if (data?.app === 'telegram' || (data?.scheme && data.scheme.startsWith('tg:'))) {
      const ayuPath = 'D:\\ayu\\AyuGram.exe';
      if (fs.existsSync(ayuPath)) {
        spawn(ayuPath, [], { detached: true, stdio: 'ignore' }).unref();
      }
      shell.openExternal('tg://').catch(() => {});
      return;
    }

    if (data?.scheme) {
      shell.openExternal(data.scheme).catch(() => {});
    }
  });

  ipcMain.on('open-external', (event, url) => {
    if (url) shell.openExternal(url);
  });

  ipcMain.on('open-path', (event, filePath) => {
    if (filePath && fs.existsSync(filePath)) {
      shell.openPath(filePath);
    }
  });

  ipcMain.on('copy-clipboard', (event, text) => {
    clipboard.writeText(text);
  });

  ipcMain.on('copy-file-clipboard', (event, filePath) => {
    clipboard.writeText(filePath);
  });

  ipcMain.on('toggle-hide', () => {
    toggleManualHide();
  });

  ipcMain.on('close-app', () => {
    app.quit();
  });

  ipcMain.on('relaunch-app', () => {
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('get-safe-render', () => {
    return renderSettings.safeRender;
  });

  ipcMain.handle('set-safe-render', (event, enable) => {
    renderSettings = { safeRender: Boolean(enable) };
    saveRenderSettings(renderSettings);
    return renderSettings.safeRender;
  });

  // Autostart IPC handlers
  ipcMain.handle('get-autostart', () => {
    return isAutoStartEnabled();
  });

  ipcMain.handle('set-autostart', (event, enable) => {
    return setAutoStart(enable);
  });

  // Display / multi-monitor IPC handlers
  ipcMain.handle('get-displays', () => {
    const primary = screen.getPrimaryDisplay();
    return screen.getAllDisplays().map((d, idx) => ({
      id: d.id,
      label: d.label || `Монитор ${idx + 1}`,
      bounds: d.bounds,
      workArea: d.workArea,
      isPrimary: d.id === primary.id
    }));
  });

  ipcMain.handle('set-display', (event, displayId) => {
    selectedDisplayId = displayId ?? null;
    syncWindowToDisplay();
    return getTargetDisplay().id;
  });

  screen.on('display-metrics-changed', syncWindowToDisplay);
  screen.on('display-added', syncWindowToDisplay);
  screen.on('display-removed', syncWindowToDisplay);
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (coreProcess) {
    try {
      coreProcess.kill();
    } catch { }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
