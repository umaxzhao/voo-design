import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildDshMarket, createMarketIndex, MARKET_INDEX_FILE } from "../../scripts/build-dsh-market.mjs";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const directories = [];
const commit = "0123456789abcdef0123456789abcdef01234567";
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

async function temporaryDirectory(prefix) {
  const directory = await mkdtemp(path.join(tmpdir(), prefix));
  directories.push(directory);
  return directory;
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe("DeepSeek Harness market bundle", () => {
  it("declares a public, installable DSH bundle with the market engine range", async () => {
    const directory = await temporaryDirectory("voo-dsh-market-");
    const destination = path.join(directory, "dsh-voo");
    await buildDshMarket({ root: repoRoot, destination, commit, publishTimestamp: 1_800_000_000 });

    const manifest = JSON.parse(await readFile(path.join(destination, "package.json"), "utf8"));
    expect(manifest.name).toBe("voo");
    expect(manifest.version).toBe("1.0.0");
    expect(manifest.private).toBeUndefined();
    expect(manifest.engines).toEqual({ node: ">=18", dsh: ">=0.2.1-rc.3" });
    expect(manifest.dsh.bundle.patch).toBe("./cordis.patch.yml");
    expect(manifest.dsh.client.inject).toEqual(["@deepseek-ai/dsh-client-ui-sidebar-right"]);
    expect(manifest.dependencies).toEqual({ ws: expect.any(String) });
    expect(manifest.bundledDependencies).toEqual(["ws"]);
    expect(manifest.repository.url).toBe("https://github.com/umaxzhao/voo-design.git");
    expect(manifest.homepage).toBe("https://voo.run/");
    for (const file of [
      "scripts/mcp-server.mjs",
      "electron/mcp_server/stdio_server.js",
      "electron/mcp_server/tool_catalog.js",
      "src/shared/cli_bridge_protocol.js",
      "src/shared/cli_bridge_token.js",
      "lib/bridge-lite.js",
      "lib/model-bridge.js",
      "index.js",
      "client.js",
      "cordis.patch.yml",
      "icon.png",
    ]) await stat(path.join(destination, file));
  });

  it("resolves the MCP entry inside the installing profile instead of a baked path", async () => {
    const directory = await temporaryDirectory("voo-dsh-market-patch-");
    const destination = path.join(directory, "dsh-voo");
    await buildDshMarket({ root: repoRoot, destination, commit });

    const patch = await readFile(path.join(destination, "cordis.patch.yml"), "utf8");
    expect(patch).toContain("      inject: [profileContext]");
    expect(patch).toContain(
      `          - !!js "ctx.get('profileContext').dir + '/node_modules/voo/scripts/mcp-server.mjs'"`,
    );
    expect(patch).toContain(`        cwd: !!js "ctx.get('profileContext').dir"`);
    // The published copy must not carry this checkout or the build folder.
    expect(patch).not.toContain(repoRoot);
    expect(patch).not.toContain(destination);
    // Row names stay patch-relative so the Loader anchors them beside the
    // installed package.
    expect(patch).toContain("      name: './index.js'");
    expect(patch).toContain("      name: './lib/model-bridge.js'");
  });

  it("writes a format-1 index pinned to the artifact commit and its icon", async () => {
    const directory = await temporaryDirectory("voo-dsh-market-index-");
    const destination = path.join(directory, "dsh-voo");
    const result = await buildDshMarket({
      root: repoRoot,
      destination,
      commit,
      publishTimestamp: 1_800_000_000,
      sourceUrl: "https://github.com/example/dsh-voo",
    });
    const index = JSON.parse(await readFile(path.join(destination, MARKET_INDEX_FILE), "utf8"));
    expect(index).toEqual(result.index);
    expect(index.format).toBe(1);
    expect(index.title.en).toBe("VOO");
    expect(index.metadata.categories.design.title.en).toBe("Design and canvas");
    expect(index.plugins).toHaveLength(1);
    const [plugin] = index.plugins;
    expect(plugin.name).toBe("voo");
    expect(plugin.icon).toBe("icon.png");
    expect(plugin.metadata).toEqual({ category: "design", labels: ["mcp", "editor"] });
    expect(plugin.repository).toEqual({
      url: "https://github.com/umaxzhao/voo-design",
      directory: "plugins/voo",
    });
    expect(plugin.versions).toEqual([
      {
        version: "1.0.0",
        publishTimestamp: 1_800_000_000,
        source: { type: "git", url: "https://github.com/example/dsh-voo", commit },
        engines: { dsh: ">=0.2.1-rc.3" },
      },
    ]);

    const icon = await readFile(path.join(destination, plugin.icon));
    expect(icon.subarray(0, pngSignature.length).equals(pngSignature)).toBe(true);
    expect(icon.length).toBeLessThan(256 * 1024);
  });

  it("rejects an index without a full pinned commit", () => {
    expect(() => createMarketIndex({ commit: "abc" })).toThrow(/40-character commit/);
    expect(() => createMarketIndex({ commit: commit.toUpperCase() })).toThrow(/40-character commit/);
  });

  it("keeps the portable MCP catalog discoverable from the built folder", async () => {
    const directory = await temporaryDirectory("voo-dsh-market-tools-");
    const destination = path.join(directory, "dsh-voo");
    await buildDshMarket({ root: repoRoot, destination, commit });
    const frames = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(destination, "scripts/mcp-server.mjs")], {
        cwd: directory,
        env: { ...process.env, XDG_CONFIG_HOME: path.join(directory, "empty-config"), VOO_CLI_BRIDGE_TOKEN: "" },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let output = "";
      let errors = "";
      const timer = setTimeout(() => { child.kill(); reject(new Error("MCP discovery timed out")); }, 8000);
      child.stderr.on("data", data => { errors += data; });
      child.stdout.on("data", data => { output += data; });
      child.on("error", reject);
      child.on("exit", code => {
        clearTimeout(timer);
        if (code !== 0) reject(new Error(errors));
        else resolve(output.trim().split("\n").map(line => JSON.parse(line)));
      });
      for (const frame of [
        { id: 1, method: "initialize", params: {} },
        { id: 2, method: "tools/list" },
      ]) child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...frame }) + "\n");
      child.stdin.end();
    });
    expect(frames.find(frame => frame.id === 1).result.serverInfo.name).toBe("voo");
    const toolNames = frames.find(frame => frame.id === 2).result.tools.map(tool => tool.name);
    for (const name of ["voo_status", "build_layout", "capture_canvas", "upscale_image"]) {
      expect(toolNames).toContain(name);
    }
  }, 15000);

  it("documents the Discover install in the shipped README", async () => {
    const readme = await readFile(path.join(repoRoot, "plugins/voo/README.md"), "utf8");
    expect(readme).toContain("Discover");
    expect(readme).toContain("mcp__voo__*");
  });
});
