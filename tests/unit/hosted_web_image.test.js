import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { attachHostedWebImage } from "../../extension/hosted_web_image.js";
import { BG, BRIDGE_PORT_NAME, EVENTS, RPC } from "../../src/shared/messages.js";

function captureListener() {
  let listener;
  return { addListener: (callback) => { listener = callback; }, emit: (...args) => listener(...args) };
}

function fixture() {
  const runtime = {
    onConnectExternal: captureListener(),
    onMessageExternal: captureListener(),
    getManifest: () => ({ version: "0.2.1" }),
    getPlatformInfo: vi.fn(),
  };
  const tabs = {
    onRemoved: captureListener(),
    query: vi.fn(async () => []),
    update: vi.fn(async () => ({})),
    create: vi.fn(async () => ({ id: 42 })),
    sendMessage: vi.fn(async () => ({ ok: true })),
  };
  const relay = attachHostedWebImage({ runtime, tabs });
  const connect = (documentId) => {
    const sender = { url: "https://voo.run/editor/", origin: "https://voo.run", frameId: 0, documentId };
    const port = { name: BRIDGE_PORT_NAME, sender, postMessage: vi.fn(), onDisconnect: captureListener() };
    runtime.onConnectExternal.emit(port);
    const call = (message, from = sender) => new Promise((resolve) => {
      const pending = runtime.onMessageExternal.emit(message, from, resolve);
      if (pending !== true) resolve(undefined);
    });
    return { port, call, sender };
  };
  return { connect, relay, tabs };
}

describe("hosted web image extension", () => {
  it("allows the hosted editor to contact the installed extension", () => {
    const manifest = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    expect(manifest.externally_connectable?.matches ?? []).toContain("https://voo.run/*");
  });

  it.each([
    ["chatgpt", "https://chatgpt.com/"],
    ["gemini", "https://gemini.google.com/app"],
  ])("routes %s only for the requesting editor and returns the image", async (platform, url) => {
    const { connect, relay, tabs } = fixture();
    const { port, call, sender } = connect("editor-1");
    const sibling = connect("editor-2");
    expect(await call({ type: BG.EXTERNAL_PING })).toMatchObject({ ok: true, webImage: true });
    expect(await call({ type: BG.EXTERNAL_PING }, { ...sender, origin: "https://example.com" })).toBeUndefined();
    const jobId = "job-1";
    expect(await call({ type: BG.ROUTE_PLATFORM_REQUEST, platform, prompt: "a mint lamp", jobId })).toEqual({ ok: true });
    expect(tabs.create).toHaveBeenCalledWith({ url, active: true });
    expect(tabs.sendMessage).toHaveBeenCalledWith(42, expect.objectContaining({ jobId, method: RPC.GENERATE, payload: expect.objectContaining({ prompt: "a mint lamp" }) }));

    const progress = { type: EVENTS.RUN_PROGRESS, jobId, stage: "generating" };
    const done = { type: BG.PLATFORM_JOB_DONE, jobId, ok: true, result: { images: [{ dataUrl: "data:image/png;base64,AA" }] } };
    relay(done, { tab: { id: 99 }, frameId: 0 });
    expect(port.postMessage).not.toHaveBeenCalled();
    relay(progress, { tab: { id: 42 }, frameId: 0 });
    relay(done, { tab: { id: 42 }, frameId: 0 });
    relay(done, { tab: { id: 42 }, frameId: 0 });
    expect(port.postMessage.mock.calls.map(([event]) => event.payload)).toEqual([progress, done]);
    expect(sibling.port.postMessage).not.toHaveBeenCalled();
  });

  it("drops a late result from a cancelled job and keeps the new one", async () => {
    const { connect, relay } = fixture();
    const { port, call } = connect("editor-1");
    expect(await call({ type: BG.ROUTE_PLATFORM_REQUEST, platform: "chatgpt", prompt: "old", jobId: "old" })).toEqual({ ok: true });
    expect(await call({ type: BG.CANCEL_JOB, jobId: "old" })).toEqual({ ok: true });
    expect(await call({ type: BG.ROUTE_PLATFORM_REQUEST, platform: "gemini", prompt: "new", jobId: "new" })).toEqual({ ok: true });

    relay({ type: BG.PLATFORM_JOB_DONE, jobId: "old", ok: true, result: { images: [{ dataUrl: "data:image/png;base64,OLD" }] } }, { tab: { id: 42 }, frameId: 0 });
    expect(port.postMessage).not.toHaveBeenCalled();

    const progress = { type: EVENTS.RUN_PROGRESS, jobId: "new", stage: "generating" };
    relay(progress, { tab: { id: 42 }, frameId: 0 });
    expect(port.postMessage).toHaveBeenCalledTimes(1);
    expect(port.postMessage.mock.calls[0][0].payload).toEqual(progress);
  });

  it("returns an actionable error when the provider tab closes", async () => {
    const { connect, tabs } = fixture();
    const { call, port } = connect("editor-1");
    await call({ type: BG.ROUTE_PLATFORM_REQUEST, platform: "gemini", prompt: "a mint lamp", jobId: "job-1" });
    tabs.onRemoved.emit(42);
    expect(port.postMessage).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ ok: false, error: "platformTabNotReady" }) }));
  });
});
