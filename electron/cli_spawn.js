import { spawn } from "node:child_process";

const WINDOWS_SHIM = /\.(?:cmd|bat)$/i;

/**
 * Node on Windows cannot execute a `.cmd`/`.bat` shim directly: `spawn`
 * throws EINVAL unless it goes through the shell. npm installs CLIs such as
 * codex as `.cmd` shims, so every CLI launch has to know this.
 */
export function requiresWindowsShell(bin, platform = process.platform) {
  return platform === "win32" && WINDOWS_SHIM.test(String(bin ?? ""));
}

/**
 * Spawn a CLI binary portably.
 *
 * The arguments are static/trusted by contract: on Windows the `.cmd` shim is
 * executed through `cmd.exe`, so never pass user text in `args`. Callers that
 * need to hand over a prompt should write it to stdin instead.
 */
export function spawnCli(bin, args = [], options = {}, spawnImpl = spawn) {
  const { platform, ...spawnOptions } = options;
  if (!requiresWindowsShell(bin, platform ?? process.platform)) {
    return spawnImpl(bin, args, spawnOptions);
  }
  const command = /\s/.test(String(bin)) ? `"${bin}"` : bin;
  return spawnImpl(command, args, { ...spawnOptions, shell: true });
}
