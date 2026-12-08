import { BG, BRIDGE_PORT_NAME, EVENTS, makeRequest, RPC } from "../src/shared/messages.js";
import { PLATFORM_URLS, routePlatformJob } from "../src/content/platform_router.js";

function editorDocument(sender) {
  if (sender?.origin !== "https://voo.run" || sender.frameId !== 0 || !sender.documentId || !sender.url) return null;
  const path = new URL(sender.url).pathname;
  return path === "/editor" || path.startsWith("/editor/") ? sender.documentId : null;
}

export function attachHostedWebImage({ runtime, tabs }, {
  routeJob = (job, options) => routePlatformJob(job, tabs, options),
} = {}) {
  const ports = new Map();
  const jobs = new Map();
  let keepAlive;

  function removeJob(jobId) {
    jobs.delete(jobId);
    if (jobs.size === 0) {
      clearInterval(keepAlive);
      keepAlive = undefined;
    }
  }

  runtime.onConnectExternal.addListener((port) => {
    const documentId = editorDocument(port.sender);
    if (!documentId || port.name !== BRIDGE_PORT_NAME) {
      port.disconnect();
      return;
    }
    ports.set(documentId, port);
    port.onDisconnect.addListener(() => {
      if (ports.get(documentId) === port) ports.delete(documentId);
      for (const [jobId, job] of jobs) {
        if (job.port === port) removeJob(jobId);
      }
    });
  });

  runtime.onMessageExternal.addListener((message, sender, respond) => {
    const documentId = editorDocument(sender);
    if (!documentId) return;
    if (message?.type === BG.EXTERNAL_PING) {
      respond({ ok: true, version: runtime.getManifest().version, webImage: true });
      return;
    }
    const port = ports.get(documentId);
    const { type, jobId, platform, prompt, count, images, medium } = message ?? {};
    if (type === BG.CANCEL_JOB) {
      if (port && jobs.get(jobId)?.port === port) removeJob(jobId);
      respond({ ok: true });
      return;
    }
    if (type !== BG.ROUTE_PLATFORM_REQUEST) return;
    if (!port || !jobId || jobs.has(jobId) || !Object.hasOwn(PLATFORM_URLS, platform) || typeof prompt !== "string" || !prompt.trim()) {
      respond({ ok: false, error: "invalidPlatformRequest" });
      return;
    }

    const job = { port, tabId: null };
    jobs.set(jobId, job);
    // Pending turns can outlast Chrome's 30-second idle worker lifetime.
    keepAlive ??= setInterval(() => void runtime.getPlatformInfo(), 20000);
    const envelope = makeRequest(RPC.GENERATE, {
      prompt,
      count: Math.min(4, Math.max(1, Math.round(Number(count) || 1))),
      ...(Array.isArray(images) && images.length ? { images } : {}),
      ...(platform === "gemini" && medium === "html" ? { medium } : {}),
      loginWaitMs: 0,
    });
    routeJob({ platform, envelope, jobId }, {
      onTab: (tabId) => { job.tabId = tabId; },
    }).then(
      () => respond({ ok: true }),
      (error) => {
        removeJob(jobId);
        respond({ ok: false, error: error?.code || "platformTabNotReady" });
      },
    );
    return true;
  });

  function publish(message) {
    const job = jobs.get(message.jobId);
    if (!job) return;
    if (message.type === BG.PLATFORM_JOB_DONE) removeJob(message.jobId);
    job.port.postMessage({ type: "ciw.event", name: message.type, payload: message });
  }

  tabs.onRemoved.addListener((tabId) => {
    for (const [jobId, job] of jobs) {
      if (job.tabId === tabId) publish({ type: BG.PLATFORM_JOB_DONE, jobId, ok: false, error: "platformTabNotReady" });
    }
  });

  return (message, sender) => {
    if (message.type !== BG.PLATFORM_JOB_DONE && message.type !== EVENTS.RUN_PROGRESS) return;
    if (sender.tab?.id != null && sender.tab.id === jobs.get(message.jobId)?.tabId && sender.frameId === 0) publish(message);
  };
}
