import { expect, it, vi } from "vitest";
import { requiresWindowsShell, spawnCli } from "../../electron/cli_spawn.js";

function fakeSpawn() {
  return vi.fn(() => ({ fake: true }));
}

it("detects Windows .cmd/.bat shims only on win32", () => {
  expect(requiresWindowsShell("C:\\npm\\codex.cmd", "win32")).toBe(true);
  expect(requiresWindowsShell("C:\\npm\\codex.CMD", "win32")).toBe(true);
  expect(requiresWindowsShell("C:\\npm\\codex.bat", "win32")).toBe(true);
  expect(requiresWindowsShell("C:\\npm\\codex.exe", "win32")).toBe(false);
  expect(requiresWindowsShell("/usr/local/bin/codex", "darwin")).toBe(false);
  expect(requiresWindowsShell("C:\\npm\\codex.cmd", "linux")).toBe(false);
});

it("spawns directly when no Windows shim is involved", () => {
  const spawnImpl = fakeSpawn();
  const options = { cwd: "/tmp", stdio: ["pipe", "pipe", "pipe"] };
  const child = spawnCli("/usr/local/bin/codex", ["app-server", "--stdio"], options, spawnImpl);
  expect(child).toEqual({ fake: true });
  expect(spawnImpl).toHaveBeenCalledWith("/usr/local/bin/codex", ["app-server", "--stdio"], options);
});

it("runs a .cmd shim through the shell on win32 without dropping spawn options", () => {
  const spawnImpl = fakeSpawn();
  const options = { platform: "win32", cwd: "C:\\work", stdio: ["pipe", "pipe", "pipe"], env: { A: "1" } };
  spawnCli("C:\\npm\\codex.cmd", ["app-server", "--stdio"], options, spawnImpl);
  expect(spawnImpl).toHaveBeenCalledWith(
    "C:\\npm\\codex.cmd",
    ["app-server", "--stdio"],
    { cwd: "C:\\work", stdio: ["pipe", "pipe", "pipe"], env: { A: "1" }, shell: true },
  );
});

it("quotes a shim path that contains spaces", () => {
  const spawnImpl = fakeSpawn();
  spawnCli("C:\\Program Files\\npm\\codex.cmd", ["mcp-server"], { platform: "win32" }, spawnImpl);
  expect(spawnImpl).toHaveBeenCalledWith(
    "\"C:\\Program Files\\npm\\codex.cmd\"",
    ["mcp-server"],
    { shell: true },
  );
});
