import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createLocalEngineServer } from "../../electron/local_engine_server.js";
import {
  clearVooEngineAuthToken,
  resolveLocalEngineUnlimitedSvgEndpoint,
  setConnectedVooEngineEndpoint,
  setVooEngineAuthToken,
} from "../../src/shared/voo_engine_client.js";

const cleanups = [];

afterEach(async () => {
  setConnectedVooEngineEndpoint(null);
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    try {
      await fn();
    } catch {
      // ignore
    }
  }
});

describe("Unified Local Engine Unlimited-SVG integration", () => {
  it("proxies /v1/unlimited-svg/chat/completions with Bearer auth and resolves client endpoint", async () => {
    const upstream = http.createServer((req, res) => {
      if (req.method === "POST" && req.url === "/v1/chat/completions") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: { content: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' },
              },
            ],
          }),
        );
        return;
      }
      res.statusCode = 404;
      res.end();
    });
    await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    const upstreamAddr = upstream.address();
    const upstreamUrl = `http://127.0.0.1:${upstreamAddr.port}`;
    cleanups.push(() => new Promise((resolve) => upstream.close(() => resolve())));

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "voo-local-svg-"));
    cleanups.push(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

    const engine = createLocalEngineServer({
      port: 0,
      userDataDir: tmpRoot,
      env: {
        ...process.env,
        VOO_LOCAL_ENGINE_STATE_DIR: path.join(tmpRoot, "state"),
        VOO_LOCAL_ENGINE_MODELS_DIR: path.join(tmpRoot, "models"),
        VOO_UNLIMITED_SVG_ENDPOINT: upstreamUrl,
      },
    });
    const started = await engine.start();
    cleanups.push(() => engine.stop());

    // Without auth token -> 401.
    const unauth = await fetch(`${started.endpoint}/v1/unlimited-svg/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: "Unlimited-SVG", messages: [] }),
    });
    expect(unauth.status).toBe(401);

    // With Bearer token -> 200 proxied JSON.
    const ok = await fetch(`${started.endpoint}/v1/unlimited-svg/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${started.token}`,
      },
      body: JSON.stringify({ model: "Unlimited-SVG", messages: [] }),
    });
    expect(ok.status).toBe(200);
    const payload = await ok.json();
    expect(payload.choices[0].message.content).toContain("<svg");

    // Client helper resolves the unified endpoint when engine is connected and ready.
    setConnectedVooEngineEndpoint(started.endpoint);
    setVooEngineAuthToken(started.endpoint, started.token);
    cleanups.push(() => clearVooEngineAuthToken(started.endpoint));

    // Seed storageConfig with external endpoint so /models reports installed + runtimeReady.
    engine.setStorageConfig({ unlimitedSvgEndpoint: upstreamUrl });
    const resolved = await resolveLocalEngineUnlimitedSvgEndpoint();
    expect(resolved).toEqual({
      url: `${started.endpoint}/v1/unlimited-svg/chat/completions`,
      apiKey: started.token,
      model: "Unlimited-SVG",
    });
  });

  it("removes the standalone Unlimited-SVG settings card from SettingsLocalModels", () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), "src/canvas/components/settings_local_models.jsx"),
      "utf8",
    );
    expect(source).not.toContain("unlimited-svg-settings");
    expect(source).not.toContain("UnlimitedSvgSettings");
    expect(source).toContain("SettingsLocalEngine");
  });
});
