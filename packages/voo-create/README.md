# voo-create

Connect **VOO Create** to **Claude Code**, **Codex**, and **Antigravity** over MCP, with the `/voo` command (Claude Code), the `$voo` skill (Codex), and all VOO Design Bot subagents (`voo-voo`, `voo-hex`, `voo-milo`, `voo-pip`, `voo-mint`, `voo-mono`, `voo-blue`).

## Quick install

```sh
npx -y voo-create install
```

This writes a self-contained stdio runtime to `~/.voo-create`, registers the `voo` MCP server, installs `/voo`, and adds the Design Bot subagents. Re-run the same command to upgrade; it replaces only voo-create files and entries.

Then open VOO Create (desktop app or `https://voo.run/editor/?mcp=1` for companion canvas mode) and invoke voo: `/voo` in Claude Code, `$voo` in Codex.

## Codex

Codex 0.173+ loads skills from `$CODEX_HOME/skills`. voo-create installs `$CODEX_HOME/skills/voo/SKILL.md`. Codex has no literal `/voo` command: invoke the skill as `$voo` or pick it from the `/skills` menu, while Claude Code uses `/voo`. The MCP server entry is written to `$CODEX_HOME/config.toml`.

## Standalone documents

When the server starts, it defaults to standalone mode, with no desktop app or browser canvas. A folder that contains exactly one `.voo` file opens that file; otherwise the current folder is the workspace and documents are created on demand, never eagerly. Set `VOO_MCP_DOCUMENT` to a document or workspace directory, or `VOO_MCP_MODE=connected` to keep the live canvas. The package includes the headless `voo-gpui-editor` engine for the platform it was built on; `VOO_MCP_ENGINE_BIN` overrides it.

## Uninstall

```sh
npx -y voo-create uninstall
```

Removes only the MCP entry, skills, commands, and runtime created by voo-create. Other MCP servers and settings are preserved.

## Windows and WSL

Paths with spaces stay separate argument-array entries. In WSL, install and run Codex in the same environment; VOO Create must be reachable at `127.0.0.1` (enable WSL mirrored networking when the app runs on Windows).
