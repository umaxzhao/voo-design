const { app, BrowserWindow, Menu, dialog, ipcMain, safeStorage, session } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { windowChromeOptions, attachWindowChrome, registerWindowControls } = require("./window-chrome.cjs");
const { saveConflictMessages } = require("./native-messages.cjs");

// Ensure desktop identity on Linux so window manager and dock associate the icon
if (process.platform === "linux") {
  if (typeof app?.setName === "function") {
    app.setName("VOO Design");
  }
  if (typeof app?.setDesktopName === "function") {
    app.setDesktopName("voo-design.desktop");
  }
}

function getAppIconPath() {
  const candidates = [
    path.join(__dirname, "icon.png"),
    path.join(__dirname, "../build/icon.png"),
    ...(process.resourcesPath ? [
      path.join(process.resourcesPath, "build/icon.png"),
      path.join(process.resourcesPath, "icon.png"),
    ] : []),
    path.join(__dirname, "../build/icons/512x512.png"),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return path.join(__dirname, "icon.png");
}

let mainWindow = null;
const loopbackCollab = require("./lan-loopback-ipc.cjs").registerLoopbackIpc(ipcMain, app, () => mainWindow);
const closeGuard = require("./close-guard.cjs").createCloseGuard({ app, dialog, getWindow: () => mainWindow });

function createMainWindow() {
  const isDev = process.env.NODE_ENV === "development" || !app.isPackaged;
  const iconPath = getAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#000000",
    show: isDev,
    icon: iconPath,
    ...windowChromeOptions(process.platform),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: true,
    },
  });

  closeGuard.attach(mainWindow);
  require("./packaged_smoke.cjs")(app, mainWindow);

  const showWindow = () => {
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  };

  mainWindow.once("ready-to-show", showWindow);
  // Guarantee window becomes visible even if ready-to-show is delayed or skipped
  setTimeout(showWindow, 1200);

  const devServerUrl = process.env.VITE_DEV_SERVER_URL || (isDev ? "http://localhost:5173" : null);

  if (devServerUrl) {
    const loadPromise = mainWindow.loadURL(devServerUrl);
    if (loadPromise && typeof loadPromise.catch === "function") {
      loadPromise.catch(() => {
        const indexPath = path.join(__dirname, "../dist/index.html");
        if (fs.existsSync(indexPath)) {
          mainWindow.loadFile(indexPath);
        }
        showWindow();
      });
    }

    if (mainWindow.webContents && typeof mainWindow.webContents.on === "function") {
      mainWindow.webContents.on("did-fail-load", (event, errorCode, errorDescription, validatedURL) => {
        if (validatedURL && validatedURL.includes("localhost:5173")) {
          const indexPath = path.join(__dirname, "../dist/index.html");
          if (fs.existsSync(indexPath)) {
            mainWindow.loadFile(indexPath);
          }
        }
        showWindow();
      });
    }
  } else {
    // A packaged app with no build output cannot run; fail loudly instead of
    // opening a blank window pointed at a dev server that does not exist.
    const indexPath = path.join(__dirname, "../dist/index.html");
    if (!fs.existsSync(indexPath)) {
      throw new Error(`Missing build output: ${indexPath}. Run "npm run build" first.`);
    }
    mainWindow.loadFile(indexPath);
  }

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  require("./native-menu.cjs")({ app, Menu, dispatchMenuAction, platform: process.platform });
  attachWindowChrome(mainWindow, process.platform);
}

function dispatchMenuAction(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("menu:action", action);
  }
}


ipcMain.handle("app:version", () => app.getVersion());
registerWindowControls({ ipcMain, getWindow: () => mainWindow });

// SafeStorage IPC Handlers for credential encryption
ipcMain.handle("safeStorage:isAvailable", () => {
  try {
    return Boolean(safeStorage && safeStorage.isEncryptionAvailable());
  } catch {
    return false;
  }
});

ipcMain.handle("safeStorage:encryptString", async (_, plainText) => {
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
    throw new Error("safeStorage encryption is not available");
  }
  const buffer = safeStorage.encryptString(plainText);
  return buffer.toString("base64");
});

ipcMain.handle("safeStorage:decryptString", async (_, encryptedBase64) => {
  if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
    throw new Error("safeStorage encryption is not available");
  }
  const buffer = Buffer.from(encryptedBase64, "base64");
  return safeStorage.decryptString(buffer);
});

// IPC Handlers
ipcMain.handle("dialog:openFile", async (_, options = {}) => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ["openFile"],
    filters: options.filters || [
      { name: "VOO Design Document / Snapshot", extensions: ["voo", "zip", "json"] },
      { name: "Image Files", extensions: ["png", "jpg", "jpeg", "webp", "svg", "psd"] },
      { name: "Figma Files", extensions: ["fig"] },
      { name: "All Files", extensions: ["*"] },
    ],
  });
  if (result.canceled || !result.filePaths.length) return null;
  const filePath = result.filePaths[0];
  // Bytes for every format: the renderer decodes text, binary .voo and images itself.
  return { filePath, bytes: await fs.promises.readFile(filePath) };
});

ipcMain.handle("dialog:saveFile", async (_, { content, defaultPath, filters } = {}) => {
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultPath || "Untitled.voo",
    filters: filters || [
      { name: "VOO Design Document / Snapshot", extensions: ["voo", "zip", "json"] },
      { name: "All Files", extensions: ["*"] },
    ],
  });
  if (result.canceled || !result.filePath) return null;
  if (content !== undefined) {
    await fs.promises.writeFile(result.filePath, content, "utf-8");
  }
  return result.filePath;
});

ipcMain.handle("fs:readFile", async (_, filePath) => {
  return await fs.promises.readFile(filePath, "utf-8");
});

ipcMain.handle("fs:readBinary", async (_, filePath) => {
  return await fs.promises.readFile(filePath);
});

ipcMain.handle("fs:writeBinary", async (_, filePath, bytes) => {
  await fs.promises.writeFile(filePath, bytes);
  return true;
});

ipcMain.handle("fs:writeFile", async (_, filePath, content) => {
  await fs.promises.writeFile(filePath, content, "utf-8");
  return true;
});

ipcMain.handle("fs:stat", async (_, filePath) => {
  const stat = await fs.promises.stat(filePath);
  return { size: stat.size, mtimeMs: stat.mtimeMs };
});

// Save-conflict handling stages bytes beside the target, then renames them in.
ipcMain.handle("fs:rename", async (_, fromPath, toPath) => {
  await fs.promises.rename(fromPath, toPath);
  return true;
});

ipcMain.handle("fs:unlink", async (_, filePath) => {
  await fs.promises.rm(filePath, { force: true });
  return true;
});

ipcMain.handle("fs:readdir", async (_, dirPath) => {
  return await fs.promises.readdir(dirPath);
});

/** Directory watches for open documents, keyed by sender + file path. */
const documentWatchers = new Map();
function stopDocumentWatch(key) {
  const entry = documentWatchers.get(key);
  if (!entry) return;
  documentWatchers.delete(key);
  try {
    entry.watcher.close();
  } catch {
    // Already gone.
  }
}

ipcMain.handle("fs:watch", async (event, filePath) => {
  if (typeof filePath !== "string" || !filePath) return false;
  const key = `${event.sender.id}:${filePath}`;
  if (documentWatchers.has(key)) return true;
  try {
    const watcher = fs.watch(
      path.dirname(filePath),
      { persistent: false },
      (eventType, filename) => {
        const name = filename?.toString();
        // Some platforms omit the name; let the renderer re-check either way.
        if (name && name !== path.basename(filePath)) return;
        if (!event.sender.isDestroyed()) {
          event.sender.send("fs:watched", { filePath, eventType, fileName: name ?? null });
        }
      },
    );
    watcher.on("error", () => stopDocumentWatch(key));
    documentWatchers.set(key, { watcher });
    event.sender.once("destroyed", () => stopDocumentWatch(key));
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle("fs:unwatch", async (event, filePath) => {
  stopDocumentWatch(`${event.sender.id}:${filePath}`);
  return true;
});

// A save whose file changed on disk must ask before replacing the other copy.
ipcMain.handle("dialog:saveConflict", async (event, { fileName } = {}) => {
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  const text = saveConflictMessages(app.getLocale?.() ?? "en");
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    title: text.title,
    message: fileName ? `${text.message} (${fileName})` : text.message,
    detail: text.detail,
    buttons: [text.overwrite, text.copy, text.cancel],
    defaultId: 1,
    cancelId: 2,
    noLink: true,
  });
  return ["overwrite", "copy", "cancel"][response] ?? "cancel";
});

// Export dialog: native save dialog with a clean title (fixes #13 blob: URL title)
ipcMain.handle("dialog:chooseExportPath", async (_, { name, format, title } = {}) => {
  const ext = (format || "png").replace(/^jpeg$/i, "jpg");
  const filterName = ext.toUpperCase();
  const result = await dialog.showSaveDialog(mainWindow, {
    title: title || "Export",
    defaultPath: name || `export.${ext}`,
    filters: [
      { name: filterName, extensions: [ext] },
      { name: "All Files", extensions: ["*"] },
    ],
  });
  if (result.canceled || !result.filePath) return null;
  return result.filePath;
});

ipcMain.handle("fs:writeImageFile", async (_, filePath, dataUrl) => {
  const match = /^data:[^;]*;base64,(.*)$/.exec(dataUrl);
  if (!match) throw new Error("Invalid data URL");
  const buffer = Buffer.from(match[1], "base64");
  await fs.promises.writeFile(filePath, buffer);
  return true;
});

// Optional local model bytes are read through a fixed-file IPC boundary.
require("./client-models.cjs").registerClientModelIpc(ipcMain, app);
// Register Local CLI Bridge IPC Handlers
import("./local_backend_bridge.js").then(({ registerLocalCliIpc }) => {
  registerLocalCliIpc(ipcMain, { app });
}).catch((err) => {
  console.warn("[electron] Could not register local CLI IPC:", err);
});

// Web image generation: the user's signed-in Chrome, via the extension bridge.
import("./web_image_ipc.js").then(({ registerWebImageIpc }) => {
  registerWebImageIpc(ipcMain, {
    getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  });
}).catch((err) => {
  console.warn("[electron] Could not register web image IPC:", err);
});
// Native Swift Hunyuan3D-Swift (`hy3d` + `mlx.metallib`) local Image-to-3D sidecar.
let hy3dSwiftRuntime = null;
import("./hy3d_swift_manager.js").then(({ registerHy3dSwiftIpc }) => {
  hy3dSwiftRuntime = registerHy3dSwiftIpc(ipcMain, {
    app,
    dialog,
    getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  });
}).catch((err) => {
  console.warn("[electron] Could not register Hunyuan3D-Swift IPC:", err);
});
// Unified VOO Local Engine (Plan A): probe-first reuse or on-demand local daemon.
let localEngineRuntime = null;
import("./local_engine_manager.js").then(({ registerLocalEngineIpc }) => {
  localEngineRuntime = registerLocalEngineIpc(ipcMain, {
    app,
    dialog,
    getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
  });
}).catch((err) => {
  console.warn("[electron] Could not register VOO Local Engine IPC:", err);
});
// In-app MCP HTTP gateway: lets remote MCP clients drive the local canvas.
let mcpGatewayRuntime = null;
import("./mcp_gateway_manager.js").then(({ registerMcpGatewayIpc }) => {
  mcpGatewayRuntime = registerMcpGatewayIpc(ipcMain, { app });
}).catch((err) => {
  console.warn("[electron] Could not register MCP gateway IPC:", err);
});
// Remote VOO Server: share web editor + local models over LAN / Tailscale / Cloudflare.
let remoteServerRuntime = null;
import("./remote_server_manager.js").then(({ registerRemoteServerIpc }) => {
  remoteServerRuntime = registerRemoteServerIpc(ipcMain, {
    app,
    getLocalEngineManager: () => localEngineRuntime,
  });
}).catch((err) => {
  console.warn("[electron] Could not register Remote VOO Server IPC:", err);
});
// Register Workspace Manager IPC Handlers
try {
  const { registerWorkspaceIpc } = require("./workspace_manager.cjs");
  registerWorkspaceIpc(ipcMain, () => mainWindow);
} catch (err) {
  console.warn("[electron] Could not register workspace IPC:", err);
}

// The desktop owns the bridge; an explicitly launched web bridge may share it.
let cliBridge = null;
let cliBridgeStartup = Promise.resolve();
let cliBridgeShutdown = null;
let cliBridgeQuitComplete = false;
let cliBridgeRetry = null;

async function startDesktopCliBridge() {
  try {
    const { startCliBridgeServer, DEFAULT_CLI_BRIDGE_ORIGINS } = await import("./cli_bridge_server.js");
    const { CLI_BRIDGE_DEFAULT_PORT } = await import("../src/shared/cli_bridge_protocol.js");
    const rawPort = process.env.VOO_CLI_BRIDGE_PORT;
    const port = rawPort ? Number(rawPort) : CLI_BRIDGE_DEFAULT_PORT;
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error(`Invalid VOO_CLI_BRIDGE_PORT: ${rawPort}`);
    }
    const extraOrigins = (process.env.VOO_CLI_BRIDGE_ORIGINS ?? "")
      .split(",").map((origin) => origin.trim()).filter(Boolean);
    try {
      cliBridge = await startCliBridgeServer({
        host: "127.0.0.1", port,
        origins: [...DEFAULT_CLI_BRIDGE_ORIGINS, ...extraOrigins],
      });
      console.info(`[electron] CLI bridge listening on ws://127.0.0.1:${cliBridge.port}`);
    } catch (err) {
      if (err.code !== "EADDRINUSE") throw err;
      console.info(`[electron] Reusing existing CLI bridge on ws://127.0.0.1:${port}`);
      // A pre-existing web/legacy MCP bridge can exit independently. Keep
      // trying to acquire the port so the renderer can reconnect to the app.
      if (!cliBridgeShutdown) cliBridgeRetry = setTimeout(() => {
        cliBridgeRetry = null;
        cliBridgeStartup = startDesktopCliBridge();
      }, 2000);
    }
  } catch (err) {
    console.warn("[electron] Could not start CLI bridge:", err);
  }
}

app.on("before-quit", (event) => {
  if (cliBridgeQuitComplete) return;
  event.preventDefault();
  // Wait for in-flight startup too, so quitting during listen cannot leak a server.
  if (!cliBridgeShutdown) {
    cliBridgeShutdown = (async () => {
      // Decide about unsaved work before stopping services. Cancelling quit
      // must leave the live editor and its CLI bridge connected.
      if (!await closeGuard.confirm()) { cliBridgeShutdown = null; return; }
      clearTimeout(cliBridgeRetry);
      cliBridgeRetry = null;
      await cliBridgeStartup;
      if (cliBridge) await cliBridge.close();
      if (remoteServerRuntime) await remoteServerRuntime.dispose();
      if (mcpGatewayRuntime) await mcpGatewayRuntime.dispose();
      if (localEngineRuntime) await localEngineRuntime.dispose();
      if (hy3dSwiftRuntime) await hy3dSwiftRuntime.dispose();
      await loopbackCollab.stop();
      cliBridge = null;
      cliBridgeQuitComplete = true;
      app.quit();
    })().catch((err) => {
      cliBridgeShutdown = null;
      console.warn("[electron] Could not close CLI bridge:", err);
    });
  }
  return cliBridgeShutdown;
});

app.whenReady().then(() => {
  // Fallback: if a Blob-URL download still reaches Chromium's built-in save
  // dialog (e.g. from an older renderer codepath), override the dialog title
  // so it never shows the raw blob:file:/// URL.
  session?.defaultSession?.on?.("will-download", (_event, item) => {
    item.setSaveDialogOptions?.({
      title: "Export",
      defaultPath: item.getFilename?.(),
    });
  });

  cliBridgeStartup = startDesktopCliBridge();
  createMainWindow();
  require("./updater.cjs").setupUpdater({ app, ipcMain, getWindow: () => mainWindow });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
