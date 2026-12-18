const { app, BrowserWindow, ipcMain, dialog, screen } = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");

let bridgeProcesses = [];
let mainWindow     = null;
let controlWindow  = null;
let launcherWindow = null;

// True when started without --frontend (`npm run start`): sessions are
// picked from the launcher, and ending one returns to it instead of quitting.
let launcherMode = false;

// ── Python bridges ───────────────────────────────────────────────────────────
//
// Both run for the app's whole lifetime (across launcher sessions), so their
// LSL outlets stay open for one continuous LabRecorder recording.
//   bridge     lsl_ws_bridge/main.py            LSL ⇄ WebSocket, RespFishMarkers outlet
//   videosync  videosync_to_lsl/videosync_to_lsl.py   VideoSync Pro UDP → VideoSyncMarkers

const BRIDGES = [
  { label: "bridge",    script: ["lsl_ws_bridge", "main.py"] },
  { label: "videosync", script: ["videosync_to_lsl", "videosync_to_lsl.py"] },
];

function startBridges() {
  // Shared venv at the repo root
  const venvPython = process.platform === "win32"
  ? path.join(
    __dirname, "..", ".venv", "Scripts", "python.exe"
  ) : path.join(
    __dirname, "..", ".venv", "bin", "python3"
  );

  for (const { label, script } of BRIDGES) {
    const scriptPath = path.join(__dirname, "..", ...script);
    const proc = spawn(venvPython, [scriptPath], {
      stdio: ["ignore", "pipe", "pipe"],
      // UTF-8 for piped output: on Windows Python otherwise uses cp1252 and
      // logging fails on non-ASCII characters such as "→".
      env: { ...process.env, PYTHONUTF8: "1" },
    });

    proc.stdout.on("data", (d) =>
      console.log(`[${label}]`, d.toString().trimEnd())
    );
    proc.stderr.on("data", (d) =>
      console.error(`[${label}]`, d.toString().trimEnd())
    );
    proc.on("exit", (code) =>
      console.log(`[${label}] exited with code`, code)
    );
    proc.on("error", (err) =>
      console.error(`[${label}] failed to start:`, err.message)
    );

    bridgeProcesses.push(proc);
  }
}

function killBridges() {
  for (const proc of bridgeProcesses) {
    if (!proc.killed) proc.kill();
  }
  bridgeProcesses = [];
}

// ── IPC: File I/O ────────────────────────────────────────────────────────────
//
// All file paths sent from the renderer are resolved relative to the app's
// working directory (i.e. the electron/ folder).  Absolute paths are passed
// through unchanged.  The renderer never touches the filesystem directly.

/**
 * ensure-dir
 * Creates a directory (and any missing parents) if it does not exist.
 * Returns { ok: true } or { ok: false, error: string }.
 */
ipcMain.handle("ensure-dir", (_event, dirPath) => {
  try {
    const resolved = path.isAbsolute(dirPath)
      ? dirPath
      : path.join(__dirname, dirPath);
    fs.mkdirSync(resolved, { recursive: true });
    return { ok: true };
  } catch (err) {
    console.error("[fs] ensure-dir failed:", err.message);
    return { ok: false, error: err.message };
  }
});

/**
 * write-csv
 * Writes a UTF-8 string to a file, creating parent directories as needed.
 * Overwrites any existing file at that path.
 * Returns { ok: true } or { ok: false, error: string }.
 *
 * Args:
 *   filePath  – destination path (relative to app dir, or absolute)
 *   content   – the full CSV string to write
 */
ipcMain.handle("write-csv", (_event, filePath, content) => {
  try {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.join(__dirname, filePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.writeFileSync(resolved, content, "utf8");
    console.log("[fs] wrote", resolved);
    return { ok: true };
  } catch (err) {
    console.error("[fs] write-csv failed:", err.message);
    return { ok: false, error: err.message };
  }
});

/**
 * append-csv
 * Appends a UTF-8 string to a file.  Creates the file (and parent dirs) if
 * it does not yet exist.  Useful for writing frame-data rows incrementally
 * rather than buffering the whole trial in memory.
 * Returns { ok: true } or { ok: false, error: string }.
 */
function appendCSV(filePath, content) {
  try {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.join(__dirname, filePath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    fs.appendFileSync(resolved, content, "utf8");
    return { ok: true };
  } catch (err) {
    console.error("[fs] append-csv failed:", err.message);
    return { ok: false, error: err.message };
  }
}
ipcMain.handle("append-csv", (_event, filePath, content) => appendCSV(filePath, content));

/**
 * append-csv-sync
 * Same as append-csv, but the renderer blocks until the data is on disk.
 * Only for last-moment flushes from a 'pagehide' handler (window closing /
 * app quitting), where an async invoke might never be delivered.
 */
ipcMain.on("append-csv-sync", (event, filePath, content) => {
  event.returnValue = appendCSV(filePath, content);
});

/**
 * read-file
 * Reads a UTF-8 file and returns its content.
 * Returns { ok: true, content: string } or { ok: false, error: string }.
 */
ipcMain.handle("read-file", (_event, filePath) => {
  try {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.join(__dirname, filePath);
    const content = require("fs").readFileSync(resolved, "utf8");
    return { ok: true, content };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// ── Text-to-speech (iBreath question read-out) ───────────────────────────────
// Piper TTS, optional — see modules/tts/ttsMain.js. Rendering runs in a
// child process, so the windows never wait on it.
const tts = require("./modules/tts/ttsMain.js");
ipcMain.handle("tts:status", () => tts.status());
ipcMain.handle("tts:prerender", (_event, texts) => tts.prerender(texts));
ipcMain.handle("tts:read", (_event, wavPath) => {
  try {
    return { ok: true, data: tts.read(wavPath) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/**
 * file-exists
 * Checks whether a file exists at the given path, without reading its
 * content — safe to use on large files (e.g. videos).
 * Returns { ok: true, exists: boolean } or { ok: false, error: string }.
 */
ipcMain.handle("file-exists", (_event, filePath) => {
  try {
    const resolved = path.isAbsolute(filePath)
      ? filePath
      : path.join(__dirname, filePath);
    return { ok: true, exists: fs.existsSync(resolved) };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/**
 * list-dir
 * Lists a directory's entries (read-only), e.g. a subject's session folders.
 * A missing directory is not an error: it lists as empty.
 * Returns { ok: true, entries: [{ name, isDir }] } or { ok: false, error: string }.
 */
ipcMain.handle("list-dir", (_event, dirPath) => {
  try {
    const resolved = path.isAbsolute(dirPath)
      ? dirPath
      : path.join(__dirname, dirPath);
    if (!fs.existsSync(resolved)) return { ok: true, entries: [] };
    const entries = fs.readdirSync(resolved, { withFileTypes: true })
      .map((e) => ({ name: e.name, isDir: e.isDirectory() }));
    return { ok: true, entries };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

/**
 * pick-directory
 * Opens a native folder-picker dialog.
 * Returns the selected path string, or null if cancelled.
 */
ipcMain.handle("pick-directory", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: "Select data output directory",
    properties: ["openDirectory", "createDirectory"],
  });
  return result.canceled ? null : result.filePaths[0];
});

/**
 * pick-file
 * Opens a native file-picker dialog, filtered to the given extensions.
 * Returns the selected path string, or null if cancelled.
 */
ipcMain.handle("pick-file", async (event, { title, extensions } = {}) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: title ?? "Select a file",
    properties: ["openFile"],
    filters: extensions ? [{ name: extensions.join("/"), extensions }] : undefined,
  });
  return result.canceled ? null : result.filePaths[0];
});

// ── Experimenter control window ───────────────────────────────────────────────

function createControlWindow(frontend) {
  // Full width of the display it opens on (the primary one — the scene window
  // takes the secondary), vertically centred like before. workArea excludes
  // the taskbar / menu bar.
  const { workArea } = screen.getPrimaryDisplay();
  const height = 260;
  controlWindow = new BrowserWindow({
    x: workArea.x,
    y: workArea.y + Math.round((workArea.height - height) / 2),
    width: workArea.width,
    height,
    minWidth: 700,
    minHeight: 200,
    title: "Experimenter Controls",
    backgroundColor: "#000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  controlWindow.loadFile("experimenter.html", { query: { frontend } });
  controlWindow.on("closed", () => {
    controlWindow = null;
    onExperimentWindowClosed();
  });
}

// ── Session end / back to launcher ────────────────────────────────────────────
//
// Direct launch (`npm run <frontend>`): closing either experiment window
// quits the app, as before.
//
// Launcher mode: closing either experiment window ends (aborts) the session
// and returns to the launcher. The frontends' 'pagehide' handlers save
// whatever is still in memory. When a session ends on its own, the scene
// window calls session.ended(); the experimenter window then shows a
// "Back to menu" button (session:back-to-menu). Quitting = closing the launcher.
//
// The launcher is opened *before* the experiment windows close, so the app
// never has zero windows. Otherwise 'window-all-closed' would quit it and kill
// the LSL bridge process, closing its RespFishMarkers outlet. That outlet must
// stay open across sessions (e.g. for one continuous LabRecorder recording).

function onExperimentWindowClosed() {
  if (!launcherMode) {
    app.quit();
    return;
  }
  returnToLauncher();
}

function returnToLauncher() {
  if (!launcherWindow) createLauncherWindow();
  // close() (not destroy()) so each window's 'pagehide' handler runs and
  // flushes its data. Each 'closed' handler re-enters here; that's a no-op
  // once the launcher exists and the window is gone.
  mainWindow?.close();
  controlWindow?.close();
}

// Scene window: the session is over and its final writes are dispatched.
ipcMain.on("session:ended", () => {
  if (launcherMode) controlWindow?.webContents.send("session:ended");
});

// Experimenter window: "Back to menu" clicked.
ipcMain.on("session:back-to-menu", () => {
  if (launcherMode) returnToLauncher();
});

// Relay: scene window → experimenter window
ipcMain.on("hud:state", (_event, data) => {
  controlWindow?.webContents.send("hud:state", data);
});

// Relay: experimenter window → scene window
ipcMain.on("hud:action", (_event, data) => {
  mainWindow?.webContents.send("hud:action", data);
});

ipcMain.on("hud:open-control", () => {
  controlWindow?.focus();
});

// Relay: scene window → experimenter window (frontend state)
ipcMain.on("frontend:state", (_event, data) => {
  controlWindow?.webContents.send("frontend:state", data);
});
// Relay: experimenter window → scene window (frontend action)
ipcMain.on("frontend:action", (_event, data) => {
  mainWindow?.webContents.send("frontend:action", data);
});

// Relay: experimenter window → scene window (resp stream data)
ipcMain.on("stream:sample", (_event, data) => {
  mainWindow?.webContents.send("stream:sample", data);
});
ipcMain.on("stream:status", (_event, data) => {
  mainWindow?.webContents.send("stream:status", data);
});
ipcMain.on("gaze:sample", (_event, data) => {
  mainWindow?.webContents.send("gaze:sample", data);
});
// Relay: scene window → experimenter window (status replay request)
ipcMain.on("stream:request-status", () => {
  controlWindow?.webContents.send("stream:request-status");
});

// Scene window self-management (e.g. minimize while an external calibration
// window needs the display, restore once it's done).
ipcMain.on("window:minimize", () => {
  mainWindow?.minimize();
});
ipcMain.on("window:restore", () => {
  mainWindow?.restore();
  mainWindow?.focus();
});

// ── Scene window ──────────────────────────────────────────────────────────────

function createWindow(frontend) {
  const primary = screen.getPrimaryDisplay();
  const secondary = screen.getAllDisplays().find(d => d.id !== primary.id);

  const opts = {
    width: 1200,
    height: 820,
    minWidth: 600,
    minHeight: 500,
    title: "RespFish",
    backgroundColor: "#0f485f",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  };

  if (secondary) {
    opts.x = secondary.bounds.x;
    opts.y = secondary.bounds.y;
    opts.fullscreen = true;
  }

  mainWindow = new BrowserWindow(opts);
  mainWindow.loadFile("index.html", { query: { frontend } });
  mainWindow.on("closed", () => {
    mainWindow = null;
    onExperimentWindowClosed();
  });
}

// ── Launcher window ───────────────────────────────────────────────────────────

function createLauncherWindow() {
  launcherWindow = new BrowserWindow({
    width: 520,
    height: 430,
    resizable: false,
    title: "RespFish",
    backgroundColor: "#0b1e30",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  launcherWindow.loadFile("launcher.html");
  launcherWindow.setMenuBarVisibility(false);
  launcherWindow.on("closed", () => {
    launcherWindow = null;
    // Only quit if no experiment windows were opened
    if (!mainWindow && !controlWindow) app.quit();
  });
}

function launchFrontend(frontend) {
  // Create experiment windows FIRST so there is never a windowless moment.
  // If the launcher closes before mainWindow exists, window-all-closed fires
  // and app.quit() is called — creating the windows synchronously prevents that.
  createWindow(frontend);
  createControlWindow(frontend);
  if (launcherWindow) {
    launcherWindow.removeAllListeners("closed");
    launcherWindow.close();
    launcherWindow = null;
  }
}

// ── Camera permission ─────────────────────────────────────────────────────────
// Must be set on the default session before any window loads so that
// WebGazer's getUserMedia() call is not silently denied on macOS.

function setupPermissions() {
  const { session } = require("electron");
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(permission === "media");
    }
  );
  // Also set the check handler so synchronous permission checks pass
  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission) => permission === "media"
  );
}

// ── App lifecycle ─────────────────────────────────────────────────────────────

// Prevent Chromium from throttling timers and rAF when the window loses focus.
// Without this, requestAnimationFrame stalls when the app is not the active
// window, which delays state transitions and marker sends.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-background-timer-throttling');

// Allow scripted video.play() without a prior user gesture in that window —
// needed because the baseline video is started by an IPC action from the
// experimenter window, not a click inside the scene window itself.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

app.whenReady().then(() => {
  setupPermissions();
  startBridges();

  // `--frontend=<name>` (used by the npm scripts — works on every platform),
  // or the FRONTEND env var as a fallback.
  const frontendArg = process.argv.find((a) => a.startsWith("--frontend="));
  const frontend = frontendArg?.slice("--frontend=".length) || process.env.FRONTEND;
  if (frontend) {
    // Direct launch via `npm run ibreath` etc. — skip the launcher.
    // Brief delay so the bridge socket is ready before the renderer connects.
    setTimeout(() => {
      createWindow(frontend);
      createControlWindow(frontend);
    }, 600);
  } else {
    // No frontend specified — show the launcher so the user can choose.
    // Persistent listener: the launcher comes back after every session.
    launcherMode = true;
    createLauncherWindow();
    ipcMain.on("launcher:select", (_event, chosen) => {
      if (mainWindow || controlWindow) return;   // a session is still open / closing
      launchFrontend(chosen);
    });
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createLauncherWindow();
  });
});

app.on("window-all-closed", () => {
  killBridges();
  app.quit();
});

app.on("before-quit", killBridges);