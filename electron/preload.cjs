const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, handler) {
  const listener = (_event, ...payload) => handler(...payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const workspaceApi = {
  getConfig: () => ipcRenderer.invoke("workspace:getConfig"),
  chooseDirectory: () => ipcRenderer.invoke("workspace:chooseDir"),
  setDirectory: (targetPath) => ipcRenderer.invoke("workspace:setDir", targetPath),
  getDefaultDirectory: () => ipcRenderer.invoke("workspace:getDefaultDirectory"),
  scanFiles: () => ipcRenderer.invoke("workspace:scanFiles"),
  listFolders: () => ipcRenderer.invoke("workspace:listFolders"),
  createFolder: (name) => ipcRenderer.invoke("workspace:createFolder", { name }),
  deleteFolder: (name) => ipcRenderer.invoke("workspace:deleteFolder", { name }),
  moveToFolder: (filePath, folderName) =>
    ipcRenderer.invoke("workspace:moveToFolder", { filePath, folderName }),
  readFileBytes: (filePath) => ipcRenderer.invoke("workspace:readFileBytes", filePath),
  writeFileBytes: (name, bytes, options) =>
    ipcRenderer.invoke("workspace:writeFileBytes", { name, bytes, ...options }),
  renameFile: (filePath, newName, options) =>
    ipcRenderer.invoke("workspace:renameFile", { filePath, newName, ...options }),
  moveToTrash: (filePath) => ipcRenderer.invoke("workspace:moveToTrash", filePath),
  restoreFromTrash: (filePath) => ipcRenderer.invoke("workspace:restoreFromTrash", filePath),
  deletePermanently: (filePath) => ipcRenderer.invoke("workspace:deletePermanently", filePath),
  emptyTrash: () => ipcRenderer.invoke("workspace:emptyTrash"),
  revealInFinder: (filePath) => ipcRenderer.invoke("workspace:revealInFinder", filePath),
  onChanged: (handler) => subscribe("workspace:changed", handler),
};

const safeStorageApi = {
  isAvailable: () => ipcRenderer.invoke("safeStorage:isAvailable"),
  encryptString: (plainText) => ipcRenderer.invoke("safeStorage:encryptString", plainText),
  decryptString: (encryptedBase64) => ipcRenderer.invoke("safeStorage:decryptString", encryptedBase64),
};

contextBridge.exposeInMainWorld("vooDesktop", {
  loopbackCollab: {
    start: () => ipcRenderer.invoke("collab:loopback-start"),
    stop: () => ipcRenderer.invoke("collab:loopback-stop"),
  },
  version: () => ipcRenderer.invoke("app:version"),
  updates: {
    status: () => ipcRenderer.invoke("updates:status"),
    onStatus: (handler) => subscribe("updates:status", handler),
    quitAndInstall: () => ipcRenderer.invoke("updates:install"),
  },
  platform: process.platform,
  windowControls: {
    supported: process.platform === "linux",
    minimize: () => ipcRenderer.invoke("window:minimize"),
    toggleMaximize: () => ipcRenderer.invoke("window:toggleMaximize"),
    isMaximized: () => ipcRenderer.invoke("window:isMaximized"),
    close: () => ipcRenderer.invoke("window:close"),
    onMaximizedChange: (handler) => subscribe("window:maximized", handler),
  },
  safeStorage: safeStorageApi,
  webImageGenerate: (args) => ipcRenderer.invoke("webImage:generate", args),
  webImageCancel: (jobId) => ipcRenderer.invoke("webImage:cancel", jobId),
  onWebImageProgress: (handler) => subscribe("webImage:progress", handler),
  localEngine: {
    status: () => ipcRenderer.invoke("voo:local-engine-status"),
    ensureRunning: () => ipcRenderer.invoke("voo:local-engine-ensure-running"),
    start: () => ipcRenderer.invoke("voo:local-engine-start"),
    stop: () => ipcRenderer.invoke("voo:local-engine-stop"),
    setStorageDir: (modelsRoot) =>
      ipcRenderer.invoke("voo:local-engine-set-storage-dir", modelsRoot),
    chooseStorageDir: () => ipcRenderer.invoke("voo:local-engine-choose-storage-dir"),
    request: (request) => ipcRenderer.invoke("voo:local-engine-request", request),
  },
  localBackend: {
    request: (request) => ipcRenderer.invoke("voo:local-engine-request", request),
  },
  mcpGateway: {
    status: () => ipcRenderer.invoke("mcpGateway:status"),
    setEnabled: (enabled) => ipcRenderer.invoke("mcpGateway:setEnabled", enabled),
    setPort: (port) => ipcRenderer.invoke("mcpGateway:setPort", port),
    rotateToken: () => ipcRenderer.invoke("mcpGateway:rotateToken"),
    setScope: (scope) => ipcRenderer.invoke("mcpGateway:setScope", scope),
    clearAudit: () => ipcRenderer.invoke("mcpGateway:clearAudit"),
    exportAudit: () => ipcRenderer.invoke("mcpGateway:exportAudit"),
    checkCanvas: () => ipcRenderer.invoke("mcpGateway:checkCanvas"),
  },
  remoteServer: {
    status: () => ipcRenderer.invoke("voo:remote-server-status"),
    detectTransports: () => ipcRenderer.invoke("voo:remote-server-detect-transports"),
    start: (options) => ipcRenderer.invoke("voo:remote-server-start", options),
    stop: () => ipcRenderer.invoke("voo:remote-server-stop"),
    regeneratePair: () => ipcRenderer.invoke("voo:remote-server-regenerate-pair"),
    setCollabMeta: (meta) => ipcRenderer.invoke("voo:remote-server-set-collab-meta", meta),
    pair: (options) => ipcRenderer.invoke("voo:remote-server-pair", options),
    request: (request) => ipcRenderer.invoke("voo:remote-server-request", request),
  },
  hy3dSwift: {
    status: (overrides) => ipcRenderer.invoke("voo:hy3d-status", overrides),
    getConfig: () => ipcRenderer.invoke("voo:hy3d-get-config"),
    setConfig: (config) => ipcRenderer.invoke("voo:hy3d-set-config", config),
    chooseBinary: () => ipcRenderer.invoke("voo:hy3d-choose-binary"),
    chooseWeightsDir: () => ipcRenderer.invoke("voo:hy3d-choose-weights-dir"),
    downloadWeights: (options) => ipcRenderer.invoke("voo:hy3d-download-weights", options),
    cancelDownload: () => ipcRenderer.invoke("voo:hy3d-cancel-download"),
    run: (options) => ipcRenderer.invoke("voo:hy3d-run", options),
    cancel: (jobId) => ipcRenderer.invoke("voo:hy3d-cancel", jobId),
    saveGlb: (options) => ipcRenderer.invoke("voo:hy3d-save-glb", options),
    onProgress: (handler) => subscribe("voo:hy3d-progress", handler),
    onDownloadProgress: (handler) => subscribe("voo:hy3d-download-progress", handler),
  },
  localCli: {
    connect: () => ipcRenderer.invoke("voo:codex-connect"),
    advance: (options) => ipcRenderer.invoke("voo:codex-advance", options),
    cancel: (options) => ipcRenderer.invoke("voo:codex-cancel", options),
    checkAll: (options) => ipcRenderer.invoke("voo:cli-check-all", options),
    checkStatus: (cliId, options) => ipcRenderer.invoke("voo:cli-status", cliId, options),
    dshStatus: (options) => ipcRenderer.invoke("voo:dsh-connector-status", options),
    dshInstall: (options) => ipcRenderer.invoke("voo:dsh-connector-install", options),
    runText: (cliId, options) => ipcRenderer.invoke("voo:cli-run-text", cliId, options),
    onText: (handler) => subscribe("voo:codex-text", handler),
  },
  workspace: workspaceApi,
});

contextBridge.exposeInMainWorld("vooElectron", {
  chooseExportPath: ({ name, format, title }) =>
    ipcRenderer.invoke("dialog:chooseExportPath", { name, format, title }),
  writeImageFile: (filePath, dataUrl) =>
    ipcRenderer.invoke("fs:writeImageFile", filePath, dataUrl),
});

contextBridge.exposeInMainWorld("electronAPI", {
  isElectron: true,
  platform: process.platform,
  openFileDialog: (options) => ipcRenderer.invoke("dialog:openFile", options),
  saveFileDialog: (options) => ipcRenderer.invoke("dialog:saveFile", options),
  readFile: (filePath) => ipcRenderer.invoke("fs:readFile", filePath),
  readFileBytes: (filePath) => ipcRenderer.invoke("fs:readBinary", filePath),
  writeFile: (filePath, content) => ipcRenderer.invoke("fs:writeFile", filePath, content),
  writeFileBytes: (filePath, bytes) => ipcRenderer.invoke("fs:writeBinary", filePath, bytes),
  statFile: (filePath) => ipcRenderer.invoke("fs:stat", filePath),
  renameFile: (fromPath, toPath) => ipcRenderer.invoke("fs:rename", fromPath, toPath),
  deleteFile: (filePath) => ipcRenderer.invoke("fs:unlink", filePath),
  readdir: (dirPath) => ipcRenderer.invoke("fs:readdir", dirPath),
  watchFile: (filePath, handler) => {
    const listener = (_event, payload) => {
      if (payload?.filePath === filePath) handler(payload);
    };
    ipcRenderer.on("fs:watched", listener);
    void ipcRenderer.invoke("fs:watch", filePath);
    return () => {
      ipcRenderer.removeListener("fs:watched", listener);
      void ipcRenderer.invoke("fs:unwatch", filePath);
    };
  },
  confirmSaveConflict: (options) => ipcRenderer.invoke("dialog:saveConflict", options),
  isModelBundled: (modelName) => ipcRenderer.invoke("model:isBundled", modelName),
  loadModelBytes: (modelName) => ipcRenderer.invoke("model:loadBytes", modelName),
  onMenuAction: (callback) => {
    const handler = (_, action) => callback(action);
    ipcRenderer.on("menu:action", handler);
    return () => ipcRenderer.removeListener("menu:action", handler);
  },
  safeStorage: safeStorageApi,
  workspace: workspaceApi,
});
