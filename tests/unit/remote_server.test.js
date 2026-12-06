import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import EventEmitter from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import {
  VOO_REMOTE_COLLAB_INFO_PATH,
  VOO_REMOTE_SERVER_MODE,
  VOO_REMOTE_SERVER_SERVICE,
  buildRemoteCollabWsUrl,
  buildRemoteShareUrl,
  normaliseRemoteServerUrl,
  parseCloudflareTunnelUrl,
  parseRemoteShareInput,
} from "../../src/shared/remote_server_contract.js";
import { createRemoteWsTransport } from "../../src/canvas/collab/remote_ws_transport.js";
import {
  createRemoteServerManager,
  listLanIpv4Addresses,
} from "../../electron/remote_server_manager.js";
import {
  disconnectRemoteServer,
  getActiveRemoteEngineEndpoint,
  getActiveRemoteServer,
  listRemoteServers,
  pairWithRemoteServer,
  removeRemoteServer,
} from "../../src/shared/remote_server_client.js";
import { discoverVooLocalEngine } from "../../src/shared/voo_engine_client.js";
import { localRequest } from "../../src/shared/local_transport.js";
import { VOO_LOCAL_ENGINE_SERVICE } from "../../src/shared/local_engine_contract.js";

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: (key) => map.delete(String(key)),
    clear: () => map.clear(),
  };
}

describe("remote_server_contract", () => {
  it("normalizes server URLs and rejects invalid schemes", () => {
    expect(normaliseRemoteServerUrl("192.168.1.10:4188/")).toBe("http://192.168.1.10:4188");
    expect(normaliseRemoteServerUrl("https://foo.trycloudflare.com/editor/")).toBe(
      "https://foo.trycloudflare.com",
    );
    expect(normaliseRemoteServerUrl("javascript:alert(1)")).toBe("");
  });

  it("parses full share links with remote_pair token or code", () => {
    const share = buildRemoteShareUrl("https://abc-123.trycloudflare.com", "secret-token-xyz");
    expect(share).toBe("https://abc-123.trycloudflare.com/?remote_pair=secret-token-xyz");
    expect(parseRemoteShareInput(share)).toEqual({
      url: "https://abc-123.trycloudflare.com",
      token: "secret-token-xyz",
      pairCode: "",
    });
    expect(
      parseRemoteShareInput("http://100.64.1.2:4188/?remote_code=ABCD-1234"),
    ).toEqual({
      url: "http://100.64.1.2:4188",
      token: "",
      pairCode: "ABCD-1234",
    });
  });

  it("extracts Cloudflare Quick Tunnel URLs from cloudflared output", () => {
    const stderr =
      "2026-12-06 INF +------------------------------------------------------------+\n" +
      "2026-12-06 INF |  https://quiet-river-42.trycloudflare.com                  |\n";
    expect(parseCloudflareTunnelUrl(stderr)).toBe("https://quiet-river-42.trycloudflare.com");
  });

  it("filters Tailscale CGNAT addresses out of LAN IP list", () => {
    const ips = listLanIpv4Addresses(() => ({
      lo0: [{ family: "IPv4", internal: true, address: "127.0.0.1" }],
      utun4: [{ family: "IPv4", internal: false, address: "100.88.12.3" }],
      en0: [{ family: "IPv4", internal: false, address: "192.168.1.42" }],
    }));
    expect(ips).toEqual(["192.168.1.42"]);
  });
});

describe("remote_server_manager + client end-to-end", () => {
  let tmpDistDir;
  let fakeEngineServer;
  let fakeEngineEndpoint;
  let manager;
  const fakeEngineToken = "local-engine-secret-token-123456";
  let lastEngineAuthHeader = null;

  beforeEach(async () => {
    globalThis.localStorage = createMemoryStorage();
    tmpDistDir = fs.mkdtempSync(path.join(os.tmpdir(), "voo-remote-dist-"));
    fs.writeFileSync(
      path.join(tmpDistDir, "index.html"),
      "<!doctype html><html><body>VOO Remote Web</body></html>",
    );

    // Fake loopback VOO Local Engine on ephemeral port
    fakeEngineServer = http.createServer((req, res) => {
      lastEngineAuthHeader = req.headers.authorization || null;
      if (req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, service: VOO_LOCAL_ENGINE_SERVICE, version: "0.1.0" }));
        return;
      }
      if (req.url === "/capabilities") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, capabilities: { image: true, llm: true }, runtimes: {} }));
        return;
      }
      if (req.url === "/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            ok: true,
            modelsRoot: "/Volumes/HostModels",
            models: [{ id: "flux-klein", installed: true, capability: "image" }],
          }),
        );
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((resolve) => fakeEngineServer.listen(0, "127.0.0.1", resolve));
    const addr = fakeEngineServer.address();
    fakeEngineEndpoint = `http://127.0.0.1:${addr.port}`;
    lastEngineAuthHeader = null;
  });

  afterEach(async () => {
    if (manager) {
      await manager.stop();
      manager = null;
    }
    if (fakeEngineServer) {
      await new Promise((resolve) => fakeEngineServer.close(resolve));
      fakeEngineServer = null;
    }
    if (tmpDistDir) {
      fs.rmSync(tmpDistDir, { recursive: true, force: true });
      tmpDistDir = null;
    }
  });

  it("serves web editor, enforces pairing auth, and routes all models to the host", async () => {
    manager = createRemoteServerManager({
      distDir: tmpDistDir,
      hostName: "Studio Mac mini",
      getLocalEngineManager: () => ({
        getStatus: async () => ({
          serving: true,
          endpoint: fakeEngineEndpoint,
          token: fakeEngineToken,
          models: [{ id: "flux-klein", installed: true }],
        }),
        ensureRunning: async () => ({
          serving: true,
          endpoint: fakeEngineEndpoint,
          token: fakeEngineToken,
        }),
      }),
      detectTailscale: async () => ({
        installed: true,
        available: true,
        ip: "100.77.88.99",
        dnsName: "studio-mini.tailnet.ts.net",
      }),
      detectCloudflared: async () => ({
        installed: false,
        available: false,
        binary: null,
      }),
    });

    const status = await manager.start({ mode: VOO_REMOTE_SERVER_MODE.LAN, port: 0 });
    expect(status.running).toBe(true);
    expect(status.pairCode).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(status.urls.tailscaleUrl).toBe(`http://studio-mini.tailnet.ts.net:${status.port}`);

    const baseUrl = `http://127.0.0.1:${status.port}`;

    // 1. Static web editor HTML is served directly
    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    expect(await htmlRes.text()).toContain("VOO Remote Web");

    // 2. Public info works
    const infoRes = await fetch(`${baseUrl}/api/voo-remote/info`);
    const info = await infoRes.json();
    expect(info.ok).toBe(true);
    expect(info.service).toBe(VOO_REMOTE_SERVER_SERVICE);
    expect(info.hostName).toBe("Studio Mac mini");

    // 3. Unauthenticated engine proxy is blocked with 401
    const unauthRes = await fetch(`${baseUrl}/api/voo-remote/engine/models`);
    expect(unauthRes.status).toBe(401);

    // 4. Wrong pair code is rejected
    const badPair = await pairWithRemoteServer({
      serverUrl: baseUrl,
      pairCode: "WRONG-CODE",
      fetch: globalThis.fetch,
    });
    expect(badPair.ok).toBe(false);
    expect(badPair.code).toBe("remoteServer.invalidPairCode");

    // 5. Valid pair code succeeds and activates remote server
    const goodPair = await pairWithRemoteServer({
      serverUrl: baseUrl,
      pairCode: status.pairCode,
      fetch: globalThis.fetch,
    });
    expect(goodPair.ok).toBe(true);
    expect(getActiveRemoteServer()?.name).toBe("Studio Mac mini");
    expect(getActiveRemoteEngineEndpoint()).toBe(`${baseUrl}/api/voo-remote/engine`);
    expect(listRemoteServers()).toHaveLength(1);

    // 6. discoverVooLocalEngine transparently routes to the paired host server
    const discovered = await discoverVooLocalEngine({ fetch: globalThis.fetch });
    expect(discovered.connected).toBe(true);
    expect(discovered.source).toBe("remote");
    expect(discovered.modelsRoot).toBe("/Volumes/HostModels");
    expect(discovered.models).toEqual([
      { id: "flux-klein", installed: true, capability: "image" },
    ]);
    expect(lastEngineAuthHeader).toBe(`Bearer ${fakeEngineToken}`);

    // 7. Non-paired external URLs are still blocked by localRequest
    await expect(
      localRequest("https://evil.example.com/api/voo-remote/engine/health", {
        fetch: globalThis.fetch,
      }),
    ).rejects.toThrow("localBackend.notLoopback");

    // 8. Regenerating pair code revokes old paired tokens
    await manager.regeneratePairCode();
    const afterRevoke = await fetch(`${baseUrl}/api/voo-remote/engine/health`, {
      headers: { Authorization: `Bearer ${goodPair.server.token}` },
    });
    expect(afterRevoke.status).toBe(401);

    // 9. Disconnect and remove
    disconnectRemoteServer();
    expect(getActiveRemoteServer()).toBeNull();
    removeRemoteServer(goodPair.server.id);
    expect(listRemoteServers()).toHaveLength(0);
  });

  it("spawns cloudflared tunnel in cloudflare mode and cleans up on stop", async () => {
    const killSpy = vi.fn();
    const fakeSpawn = vi.fn(() => {
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.killed = false;
      child.kill = () => {
        child.killed = true;
        killSpy();
      };
      setTimeout(() => {
        child.stderr.emit(
          "data",
          Buffer.from("INF | https://voo-demo-tunnel.trycloudflare.com |\n"),
        );
      }, 15);
      return child;
    });

    manager = createRemoteServerManager({
      distDir: tmpDistDir,
      hostName: "Tunnel Host",
      detectCloudflared: async () => ({
        installed: true,
        available: true,
        binary: "/opt/homebrew/bin/cloudflared",
      }),
      detectTailscale: async () => ({ installed: false, available: false }),
      spawnImpl: fakeSpawn,
    });

    const status = await manager.start({
      mode: VOO_REMOTE_SERVER_MODE.CLOUDFLARE,
      port: 0,
    });
    expect(status.running).toBe(true);
    expect(status.urls.cloudflareUrl).toBe("https://voo-demo-tunnel.trycloudflare.com");
    expect(status.urls.primaryUrl).toBe("https://voo-demo-tunnel.trycloudflare.com");
    expect(status.urls.shareUrl).toContain("https://voo-demo-tunnel.trycloudflare.com/?remote_pair=");
    expect(fakeSpawn).toHaveBeenCalledTimes(1);

    await manager.stop();
    expect(killSpy).toHaveBeenCalledTimes(1);
  });

  it("relays real-time collab messages and binary image frames between host and paired guest", async () => {
    manager = createRemoteServerManager({
      distDir: tmpDistDir,
      hostName: "Collab Host",
      detectCloudflared: async () => ({ installed: false, available: false }),
      detectTailscale: async () => ({ installed: false, available: false }),
    });

    const status = await manager.start({ mode: VOO_REMOTE_SERVER_MODE.LAN, port: 0 });
    await manager.setCollabMeta({ ownerKey: "mock-owner-key-123", access: "edit" });
    const baseUrl = `http://127.0.0.1:${status.port}`;
    const wsUrl = buildRemoteCollabWsUrl(baseUrl);
    expect(wsUrl).toBe(`ws://127.0.0.1:${status.port}/api/voo-remote/collab`);

    const hostReceived = [];
    const guestReceived = [];
    let resolveHostSawGuest;
    let resolveGuestGotBinary;
    let resolveHostGotText;
    const hostSawGuest = new Promise((r) => (resolveHostSawGuest = r));
    const guestGotBinary = new Promise((r) => (resolveGuestGotBinary = r));
    const hostGotText = new Promise((r) => (resolveHostGotText = r));

    const hostTransport = createRemoteWsTransport(
      status.collab.roomId,
      {
        connectionId: "host-peer",
        onPeer: (id) => {
          if (id === "guest-peer") resolveHostSawGuest();
        },
        onMessage: (_from, frame) => {
          hostReceived.push(frame);
          if (typeof frame === "string") resolveHostGotText();
        },
      },
      {
        url: wsUrl,
        token: status.collab.hostToken,
        initialAccess: "edit",
        WebSocketImpl: WebSocket,
      },
    );

    // Wait briefly for host socket to join before querying collab info
    await new Promise((r) => setTimeout(r, 40));

    // Pair guest and fetch collab/info
    const paired = await pairWithRemoteServer({
      serverUrl: baseUrl,
      pairCode: status.pairCode,
      fetch: globalThis.fetch,
    });
    expect(paired.ok).toBe(true);

    const infoRes = await fetch(`${baseUrl}${VOO_REMOTE_COLLAB_INFO_PATH}`, {
      headers: { Authorization: `Bearer ${paired.server.token}` },
    });
    const info = await infoRes.json();
    expect(info.ok).toBe(true);
    expect(info.active).toBe(true);
    expect(info.roomId).toBe(status.collab.roomId);
    expect(info.ownerKey).toBe("mock-owner-key-123");

    const guestTransport = createRemoteWsTransport(
      info.roomId,
      {
        connectionId: "guest-peer",
        onMessage: (_from, frame) => {
          guestReceived.push(frame);
          if (frame instanceof Uint8Array) resolveGuestGotBinary();
        },
      },
      {
        url: wsUrl,
        token: paired.server.token,
        WebSocketImpl: WebSocket,
      },
    );

    await hostSawGuest;

    // Guest sends edit op text to host; host sends binary image chunk to guest
    guestTransport.send("host-peer", JSON.stringify({ t: "op", op: "move" }));
    hostTransport.send("guest-peer", new Uint8Array([1, 2, 3, 4, 255]));

    await Promise.all([hostGotText, guestGotBinary]);

    expect(hostReceived).toEqual([JSON.stringify({ t: "op", op: "move" })]);
    expect(Array.from(guestReceived[0])).toEqual([1, 2, 3, 4, 255]);

    guestTransport.close();
    hostTransport.close();
  });
});
