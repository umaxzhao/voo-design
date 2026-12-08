import { describe, expect, it, vi } from "vitest";
import { handleLinkFrame } from "../../src/content/desktop_link.js";
import { LINK } from "../../src/shared/messages.js";
import { ensurePlatformTab, routePlatformJob, waitForTabLoad } from "../../src/content/platform_router.js";

function fakeTabs(initial = []) {
  const tabs = [...initial];
  let nextId = 10;
  return {
    tabs,
    async query({ url } = {}) {
      if (!url) return [...tabs];
      const prefixes = [url].flat().map((pattern) => pattern.replace(/\*$/, ""));
      return tabs.filter((tab) => prefixes.some((prefix) => tab.url.startsWith(prefix)));
    },
    async update(id, patch) {
      const tab = tabs.find((item) => item.id === id);
      Object.assign(tab, patch);
      return tab;
    },
    async create({ url, active }) {
      const tab = { id: nextId, url, active };
      nextId += 1;
      tabs.push(tab);
      return tab;
    },
    async sendMessage(id, message) {
      const tab = tabs.find((item) => item.id === id);
      tab.messages = tab.messages || [];
      tab.messages.push(message);
      return { ok: true };
    },
  };
}

describe("platform router", () => {
  it("reuses an open ChatGPT tab instead of creating another", async () => {
    const tabs = fakeTabs([{ id: 3, url: "https://chatgpt.com/c/abc" }]);
    const found = await ensurePlatformTab(tabs, "chatgpt");
    expect(found).toEqual({ tabId: 3, created: false });
    expect(tabs.tabs).toHaveLength(1);
  });

  it("reuses a ChatGPT tab on the legacy domain", async () => {
    const tabs = fakeTabs([{ id: 4, url: "https://chat.openai.com/c/old" }]);
    expect(await ensurePlatformTab(tabs, "chatgpt")).toEqual({ tabId: 4, created: false });
    expect(tabs.tabs).toHaveLength(1);
  });

  it("opens only one tab for simultaneous requests when no provider tab exists", async () => {
    const tabs = fakeTabs();
    const results = await Promise.all([ensurePlatformTab(tabs, "gemini"), ensurePlatformTab(tabs, "gemini")]);
    expect(results.map(({ tabId }) => tabId)).toEqual([10, 10]);
    expect(tabs.tabs).toHaveLength(1);
  });

  it("restores a missing content script and delivers to the existing conversation without a new tab", async () => {
    const tabs = fakeTabs([{ id: 3, url: "https://chatgpt.com/c/abc" }]);
    let attached = false;
    const deliver = tabs.sendMessage;
    tabs.sendMessage = async (...args) => {
      if (!attached) throw new Error("Could not establish connection. Receiving end does not exist.");
      return deliver(...args);
    };
    const injectContentScript = vi.fn(async () => { attached = true; });
    await routePlatformJob({ platform: "chatgpt", jobId: "existing", envelope: { method: "chat.generate" } }, tabs, {
      injectContentScript, sleep: async () => {},
    });
    expect(injectContentScript).toHaveBeenCalledOnce();
    expect(injectContentScript).toHaveBeenCalledWith(3);
    expect(tabs.tabs).toHaveLength(1);
    expect(tabs.tabs[0].messages[0].jobId).toBe("existing");
  });

  it("creates one window for the provider when Chrome is running without a window", async () => {
    const tabs = fakeTabs();
    const windows = {
      getAll: vi.fn(async () => []),
      create: vi.fn(async ({ url, focused }) => ({ tabs: [await tabs.create({ url, active: focused })] })),
    };
    await expect(ensurePlatformTab(tabs, "gemini", { windows })).resolves.toEqual({ tabId: 10, created: true });
    expect(windows.create).toHaveBeenCalledWith({ url: "https://gemini.google.com/app", focused: true, type: "normal" });
    expect(tabs.tabs).toHaveLength(1);
  });

  it("opens Gemini when no tab exists and delivers the job", async () => {
    const tabs = fakeTabs();
    const reply = await routePlatformJob(
      {
        platform: "gemini",
        jobId: "job-7",
        envelope: { method: "chat.generate", payload: { prompt: "a lamp" } },
      },
      tabs,
    );
    expect(reply.ok).toBe(true);
    expect(tabs.tabs[0].url).toBe("https://gemini.google.com/app");
    expect(tabs.tabs[0].messages[0].jobId).toBe("job-7");
  });

  it("waits until a new tab finishes loading before delivering", async () => {
    const tabs = fakeTabs();
    let reads = 0;
    tabs.get = async (id) => {
      const tab = tabs.tabs.find((item) => item.id === id);
      reads += 1;
      tab.status = reads < 3 ? "loading" : "complete";
      return tab;
    };
    let clock = 0;
    await waitForTabLoad(tabs, (await tabs.create({ url: "https://chatgpt.com/", active: true })).id, {
      sleep: async () => {},
      now: () => {
        clock += 100;
        return clock;
      },
    });
    expect(reads).toBeGreaterThanOrEqual(3);
  });

  it("acks a link.job and pongs a ping", async () => {
    const sent = [];
    const jobs = [];
    await handleLinkFrame(
      { type: LINK.JOB, id: 4, platform: "chatgpt", jobId: "j", envelope: { method: "chat.generate" } },
      {
        send: (message) => sent.push(message),
        routeJob: async (frame) => jobs.push(frame.jobId),
      },
    );
    await handleLinkFrame({ type: LINK.PING }, { send: (message) => sent.push(message) });
    expect(jobs).toEqual(["j"]);
    expect(sent).toEqual([
      { type: LINK.ACK, id: 4, ok: true },
      { type: LINK.PONG },
    ]);
  });
});
