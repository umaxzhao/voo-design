# DeepSeek Harness plugin market publication

Published 2026-12-07 from this checkout. The DSH market is a format-1 JSON
index; DSH ships no central registry, so a publisher hosts an index and users
add it under **Plugins → Discover → Add index source**.

## Published artifacts

| Artifact | Location |
| --- | --- |
| Bundle + index repository | <https://github.com/umaxzhao/dsh-voo> |
| Market index | <https://raw.githubusercontent.com/umaxzhao/dsh-voo/main/index.json> |
| Pinned install commit | `b4bc27a89a46580eaae3d1da9e3c71f5c48cfa52` |
| Package | `voo` 1.0.0 (`dsh.bundle`, `engines.dsh >=0.2.1-rc.3`, MIT) |
| Source of the bundle | `plugins/voo` in this repository |
| dshopen submission | <https://github.com/polang233/dsh-plugin-index/issues/1027> |

`index.json` was validated with the installed
`@deepseek-ai/dsh-plugin-market-index` parser (DSH 0.2.2-rc.5):
`parseMarketIndex` accepted the document and `marketInstallTarget` produced
`git+https://github.com/umaxzhao/dsh-voo.git#b4bc27a89a46580eaae3d1da9e3c71f5c48cfa52`.
The raw index and icon answer `HTTP 200` directly (no redirect).

## What changed in the bundle

- `scripts/build-agent-plugin.mjs` gained a `market` mode. The default portable
  connector is unchanged (baked path, for `link:` installs).
- The market patch has no build-time absolute path. Its `mcp-voo` row declares
  `inject: [profileContext]` and resolves
  `ctx.get('profileContext').dir + '/node_modules/voo/scripts/mcp-server.mjs'`
  with `cwd` set to the profile directory.
- The market manifest removes `private`, adds `engines.dsh`, `repository`,
  `homepage`, `author`, and bundles `ws` so a Git install needs no registry
  install step and runs no build script.
- `scripts/build-dsh-market.mjs` builds the bundle and writes `index.json`
  pinned to a supplied commit.
- `tests/unit/dsh_market_bundle.test.js` covers the manifest, patch, index,
  icon and tool discovery.

## Verification performed

1. `npx vitest run tests/unit/dsh_market_bundle.test.js` — 6 passed.
2. `npx vitest run tests/unit/dsh_connector_plugin.test.js` — 8 passed
   (the default connector is unchanged).
3. Built the market bundle, committed it as `b4bc27a8`, regenerated
   `index.json` against that commit, committed it as `6da1395`, and pushed
   `main` to `umaxzhao/dsh-voo`.
4. Installed the pinned Git spec into a fresh profile with pnpm
   (`git+https://github.com/umaxzhao/dsh-voo.git#b4bc27a8…`). The installed
   package resolved to the pnpm store, shipped `node_modules/ws`, and declared
   the DSH range.
5. Booted that profile with the installed DSH 0.2.2-rc.5 runtime on macOS
   arm64. The profile started `node .../node_modules/voo/scripts/mcp-server.mjs`
   as a child process, served the editor panel on loopback, and started the
   model bridge on its configured port. This proves the portable MCP row
   resolved inside the installing profile rather than from a build path.
6. Enabled `@deepseek-ai/dsh-experimental-plugin-market-bundle` in the Desktop
   profile through `plugin_manager` (`application: applied`) and added the
   index source to `~/.dsh/profiles/desktop/cordis.patch.yml`
   (`plugin-market.indexes`). The previous file is backed up beside it as
   `cordis.patch.yml.bak-voo-market-*`.

## Known limits and pending listings

- **Market UI not visually verified.** The Desktop Web UI requires its session
  token, which this session cannot read. The index, parser result, and a real
  Git install were verified instead; the Discover card rendering and one-click
  install still need a human check in the running Desktop window (restart the
  app if the new index source is not picked up by HMR).
- **awesome-dsh-plugin / dsh-market not submitted yet.** Their CI requires the
  target GitHub repository to be at least one day old; `umaxzhao/dsh-voo` was
  created 2026-12-07T15:15Z. The entry to submit later is
  `data/plugins/umaxzhao__dsh-voo.yml` with category `ui`, `dsh-plugin` topic
  already set.
- **dsh.so** auto-indexes repositories carrying the `dsh-plugin` topic; the
  crawl had not picked the new repository up as of this audit.
- **No npm publish.** The market entry uses a Git source, so no npm name was
  claimed and no registry credential was used.
- **Reproduction caveat.** `node scripts/build-agent-plugin.mjs` fails in this
  checkout when importing the tool catalog because the installed
  `lucide-react` 1.59.0 no longer exports `__iconData`. Vitest transforms that
  module, so the market tests pass. The published artifact was built with a
  temporary resolution shim. This is a pre-existing dependency/source
  mismatch, not part of the market change.

## Rebuild and republish

```sh
node --import ./tmp/voo-build-tools/register.mjs -e "
  import('./scripts/build-dsh-market.mjs').then(m => m.buildDshMarket({
    destination: '/abs/empty/dsh-voo',
    commit: '<40-hex artifact commit>',
  }))"
```

Commit the result to `umaxzhao/dsh-voo`, then regenerate `index.json` with the
new commit and bump the version. Do not reuse an existing version for changed
code.
