<p align="center">
  <img src="build/icon.png" width="128" height="128" alt="VOO Create App Icon" />
</p>

<h1 align="center">VOO Create</h1>

<p align="center"><strong>The free canvas powered by AI Bots</strong></p>
<p align="center">Drop a Bot onto your canvas. Everything it makes stays editable by hand.</p>

<p align="center">
  <a href="https://github.com/umaxzhao/voo-design/releases">Download app</a> ·
  <a href="https://voo.run/editor/">Try online</a> ·
  <a href="#connect-your-agent">Connect via MCP</a> ·
  <a href="docs/examples/README.md">Explore examples</a> ·
  <a href="https://voo.run/">Website</a>
</p>

```bash
npx -y voo-create install
```

<p align="center">Or install into <strong>Claude Code</strong>, <strong>Codex</strong>, or <strong>Antigravity</strong> and type <code>/voo</code>.</p>

![VOO Create editor interface with mint-green frame, dark layer tree, properties panel, Solaris Horizon poster canvas, and bottom-right Design Bot dock](docs/screenshots/voo-editor-real.png)

## Hand off the canvas

**Each Bot handles its own craft,** or build your own anytime.

| Bot | Role | What it does |
| :--- | :--- | :--- |
| **Voo** | Lead Bot | Handles layouts, posters, and UI out of the box. |
| **Blue** | Scene Director | Breaks ideas into clear shots and storyboards. |
| **Mono** | Studio Visuals | Runs local Flux renders and clean RMBG cutouts. |
| **Milo** | Art Director | Sets color and tone so pages stay cohesive. |
| **Pip** | Motion & Type | Tunes transitions and typography rhythm. |
| **Hex** | UI & Grid | Builds clean components and aligns grids. |
| **Mint** | Copywriter | Writes plain headlines and buttons without fluff. |
| **Custom** | New Bot | Add your own prompt, model, and MCP tools anytime. |

### Why VOO Create

| Drop and go | Three modes: Lightweight · Agent · Local | Creator Community & Design Systems |
| :--- | :--- | :--- |
| Drop any Design Bot onto the canvas or select a region — every generated layer stays editable by hand with real-time draft autosave. | Use browser companions, connect Claude Code / Codex / OpenCode / Antigravity & 20+ AI providers, or run local Qwen / Flux / RMBG / Hunyuan3D models. | Publish and remix Design Inspirations, 1-click Agent Skills, Prompts, and 300+ Design Styles with a live Stitch-style Design Board. |

Desktop releases cover macOS (Intel & Apple Silicon), Windows x64, and Linux x64. Beta2 macOS packages (macOS 12+) are Developer ID signed and notarized on both architectures; Windows packages remain unsigned. See the [release notes](https://github.com/umaxzhao/voo-design/releases) for checksums and details.

## SubQ Savant in VOO Create

VOO Create's design agent can inspect the canvas and make editable changes through its canvas tools. The **Test Model** option uses the public model ID `voo-trial`. The [trial proxy](scripts/opencode-trial-server.mjs) routes those requests to SubQ Savant 1.4 through OpenCode and adapts the format of canvas tool results for Savant.

- [Try the design agent in the live editor](https://voo.run/editor/). Open the Agent panel, select **Test Model**, and ask it to create or revise a design.
- In a separate long-context demo, the same trial endpoint processed a synthetic design archive in one request. It recovered three Checkout requirements placed at the start, middle, and end and turned them into a canvas change plan. The verified run used 56,624 input tokens and returned all three rules. This demo checks planning through the API. The live editor is where you can try editable canvas changes.

<details>
<summary>Reproduce the long-context demo</summary>

```python
import json
import random
from urllib.request import Request, urlopen

randomizer = random.Random(42)
rules = {
    0: "For Checkout, set the primary button label to Review order.",
    1200: "For Checkout, use #B2FFD6 for the focus ring.",
    2399: "For Checkout, set the mobile card padding to 24 px.",
}
archive = []
for index in range(2400):
    reference = randomizer.randrange(100000, 999999)
    screen = randomizer.choice(["Gallery", "Profile", "Library", "Calendar", "Search"])
    spacing = randomizer.randrange(4, 64)
    item = (
        f"Archive item {index}: canvas mockup {reference} for {screen}, "
        f"spacing {spacing} px. External archive only."
    )
    archive.append(rules.get(index, item))

prompt = (
    "Below is a synthetic design archive. Find the three Checkout rules, "
    "then give a concise canvas change plan.\n\n" + "\n".join(archive)
)
request = Request(
    "https://voo.run/v1/ai/opencode/chat/completions",
    data=json.dumps({
        "model": "voo-trial",
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": 1500,
    }).encode(),
    headers={"Content-Type": "application/json", "Authorization": "Bearer voo-trial"},
)
with urlopen(request, timeout=45) as response:
    result = json.load(response)

print("Input tokens:", result["usage"]["prompt_tokens"])
print(result["choices"][0]["message"]["content"])
```

</details>

## Made with VOO

Interfaces, posters and brand graphics. [Download the editable source files](docs/examples/README.md).

| Music discovery | F1 · Racing poster |
| --- | --- |
| ![Dark music discovery interface with lime accents and gradient album artwork](docs/screenshots/showcase-music.png) | ![Red open-wheel racing car and telemetry-inspired Monaco poster concept](docs/screenshots/showcase-f1.png) |
| [Music interface](docs/examples/music-discovery.voo) | [Racing poster](docs/examples/f1-grand-prix.voo) |

| PULSE · Dashboard | FORM · Typography |
| --- | --- |
| ![PULSE — a green analytics dashboard with metrics and a revenue chart](docs/screenshots/showcase-dashboard.png) | ![FORM — orange and black editorial typography poster](docs/screenshots/showcase-poster.png) |
| [Dashboard](docs/examples/pulse-dashboard.voo) | [Typography poster](docs/examples/form-poster.voo) |

These are visual design examples with editable text, shapes and layer structure. Their controls do not implement running applications.

## Connect your agent

Install the MCP connector and `/voo` Design Bot subagents into **Claude Code**, **Codex**, or **Antigravity**:

```bash
npx -y voo-create install
```

Keep VOO open (desktop app or `https://voo.run/editor/?mcp=1` for companion canvas mode) and type `/voo` in your editor to inspect, create, and edit the live canvas.

<details>
<summary>Manual / portable connector setup (Claude Code plugin & Codex MCP)</summary>

Build the portable connector into a new folder:

```bash
export VOO_PLUGIN_DIR=/absolute/new/voo-plugin
node scripts/build-agent-plugin.mjs "$VOO_PLUGIN_DIR"
```

**Claude Code plugin**

```bash
claude --plugin-dir "$VOO_PLUGIN_DIR"
```

**Codex through MCP**

```bash
codex mcp add voo -- node "$VOO_PLUGIN_DIR/scripts/mcp-server.mjs"
```

For the web editor, also run `npm run bridge`. Ask your agent to inspect the canvas or create a design. Requirements and details: [plugin guide](plugins/voo/README.md) · [MCP setup](docs/mcp-server.md).

</details>

<details>
<summary>Feature reference and development</summary>

## Features

### Editing
- **Vector and pixel layers**: rectangles, ellipses, paths drawn with the pen tool, text, images, groups and boolean operations.
- **Selection tools**: Figma-style marquee selection on empty canvas, lasso and magnetic lasso, with snapping, equal-gap distribution and alignment.
- **Pixel tools**: brush, eraser, paint and mask editing, with undo and redo. Brush stamps can be imported from Photoshop `.abr` files.
- **Transforms**: free transform, mesh transform and puppet warp.
- **Unified non-destructive effects**: collapsible Effects stack for adjustments, layer blur, background blur and noise with live-scrubbing numeric controls.
- **Text on path**, **auto layout**, and **keyframe motion timeline**, including layout constraints resolved on import.
- **Find and replace**, a **command palette**, **comments**, and a **history panel** with full undo/redo.
- **Real-time draft persistence**: automatic local draft snapshots flushed on hide, close, and tab switch so unsaved work reopens reliably.

### Design Systems & Community
- **Auto Design System (default)**: crafts tailored color, typography, icon, and component tokens per brief, alongside a live **Design Board** preview and 300+ built-in Design Styles.
- **Creator Community**: Instagram-style feed for publishing **Design Inspirations**, installable **Agent Skills**, and **Prompts** with likes, bookmarks, and comments.
- **Custom Design Bots**: customize avatar shape, color, eyes, role, and persona instructions alongside the 7 built-in specialist Bots.

### Local Engine & Remote Server
- **VOO Local Engine**: unified local runtime for on-device LLM (`llama-server`), image generation (`sd-server`), matting, repair, upscaling, and 3D (`Hunyuan3D-Swift`).
- **Remote Server sharing**: share your desktop machine's local models and live canvas collaboration over LAN, Tailscale, or Cloudflare Quick Tunnel from both Electron and Tauri desktop apps.

### Output
- **Code export** — turn a document (or a selection) into a standalone HTML page with Tailwind classes, a single React component, or semantic HTML + CSS.
- **Image export** to PNG, JPG, WebP, SVG, PDF, PSD and a standalone HTML page.

### File formats
- **`.voo`** is the native project format: it holds the document and its image data, and nothing is lost on save.
- **Round-trip saves** to SVG, `.fig` and PSD, with the per-format losses shown before saving.
- **Imports**: `.fig` files (decoded in a streaming worker with progress), PSD, SVG and `.abr` brush stamps.

### Local AI (on-device)
- **Background removal** with an on-device matting model (RMBG-1.4 or a smaller fallback you can pick in settings).
- **Upscaling** with Real-ESRGAN-style compact models.
- **AI repair and inpainting** with a LaMa model.

The models run locally through ONNX Runtime Web. See [AI models](#ai-models) below.

### Collaboration
- Real-time collaborative sessions over WebRTC (presence, rooms, stroke sync).

---

Use the canvas from Claude Code or Codex with the [MCP server](docs/mcp-server.md).

## Getting started

Requires Node.js 20+ and npm.

```bash
git clone https://github.com/umaxzhao/voo-design.git
cd voo-design
npm install
```

Run the web app:

```bash
npm run dev          # http://localhost:5173
```

Run the Tauri desktop app against the dev server in two terminals:

```bash
# Terminal 1 (from the repository root)
npm run dev

# Terminal 2
cd src-tauri
node ../node_modules/@tauri-apps/cli/tauri.js dev
```

All desktop clients (Windows/macOS/Linux) use Tauri 2 (`src-tauri/`). The web editor is Vite only; `npm run electron:dev` starts a historical Electron candidate and is not a client version.

Build the web app, or package the desktop app:

```bash
npm run build
npm run build:offline   # web build with the opt-in offline app shell
npm run electron:build
```

> The `predev`/`prebuild` hooks copy the ONNX Runtime and CanvasKit WASM
> binaries from `node_modules` into `public/`, so they exist for the first dev
> or build run without an extra manual step.

---

## Scripts

| Command | What it does |
| :--- | :--- |
| `npm run dev` | Vite dev server for the web editor (port 5173) |
| `npm run electron:dev` | Historical Electron candidate; not the Tauri desktop app |
| `npm run build` / `npm run preview` | Production web build / serve it |
| `npm run build:offline` | Web build with the opt-in offline app shell (`VOO_OFFLINE_SHELL=1`); see [docs/offline-app-shell.md](docs/offline-app-shell.md) |
| `npm run electron:build` | Production build plus `electron-builder --dir` (output in `release/`) |
| `npm test` | Unit tests (vitest, run once) |
| `npm run test:watch` | Unit tests in watch mode |
| `npm run lint:design` | Design-token / visual-language lint over the source tree |
| `npm run bridge` | Start the local CLI bridge (`ws://127.0.0.1:4179`) |

`npm run lint:design` accepts individual paths (`node scripts/check-design.mjs src/foo.jsx`) and a `--staged` flag for staged-content checks. Every finding states the correct replacement, so the linter output itself teaches the design rules — see [docs/contributing.md](docs/contributing.md).

---

## Design agent and local CLI agents

The **agent panel** is a tool-calling chat that can inspect the layer tree and apply transactional canvas mutations (geometry, styling, text, auto layout) with visual focus feedback, undo/redo synchronization, and image generation placed on the canvas. Two ways to power it:

- **A provider model** configured in agent settings (API key, base URL, model, separate text and image models).
- **Local CLI agents installed on your machine** — Claude Code, OpenAI Codex, OpenCode, Antigravity — run in a restricted mode that exposes only VOO's canvas tools. From the desktop app they run directly; from a browser tab they run through the **local CLI bridge**:

```bash
npm run bridge       # ws://127.0.0.1:4179 for the web editor to reach local CLIs
```

DeepSeek Harness connects as an external MCP client instead of a managed session.
Build the portable connector, install it as the Harness plugin with
`dsh plugin --profile desktop add "link:<connector-folder>"`, and restart Harness. The first-run agent
step detects the app bundle and the installed plugin and guides the install when
either is missing. The same plugin also serves the Harness profile's model as a
local OpenAI-compatible endpoint (`http://127.0.0.1:4399/v1`): pick
“DeepSeek Harness models” in the first-run API row, fetch the models and use
them as the in-app Agent model. See
[docs/mcp-server.md](docs/mcp-server.md#portable-connectors) and
[plugins/voo/README.md](plugins/voo/README.md).

Details: [docs/agents.md](docs/agents.md).

---

## Testing

```bash
npm test             # unit tests (vitest)
npm run lint:design  # design-token lint
```

---

## AI models

**Desktop installers** include U²-NetP for background removal, LaMa FP16 and INT8 for AI repair, and the general and anime Real-ESRGAN models for upscaling. These tools load their weights from the application on first use, including with an empty profile and no network connection. Content-aware fill and spot healing use built-in pixel algorithms. Unlimited-SVG uses a separately configured inference service.

The standard desktop build downloads image model assets on demand from `voo.run/editor/models`. Settings → Image editing models lets users choose the background removal model and manage downloads.

Set `VOO_BUNDLE_MODELS=1` when running `npm run release:build -- <platform> <arch>` to build the **Full Models** installers. Keep the variable set for standalone `verify:package` checks on that edition. The build verifies each catalog asset by size and SHA-256 and includes its license. To build offline, place the pinned files beside their respective manifests. The desktop Release workflow also offers a `full_models` dispatch input for Actions installers and evidence. [Desktop models](vendor/desktop-models/manifest.json) · [Upscaling weights](vendor/client-models/manifest.json)

- **Web builds**: `npm run build` omits weights while retaining other public runtime assets. Models load when a feature is used, from a separately hosted `models/` beside the app first, then `VITE_MODEL_BASE_URL` (default `https://voo.run/editor/models`); valid downloads are cached by the browser. Use `VOO_BUNDLE_MODELS=1 npm run build` only for an explicitly bundled build.
- The current deployment supplies RMBG background removal and the two LaMa repair weights. The three upscaler weights still require licensed provisioning; they are not included or verified here. See [independent weight deployment](docs/deploy-la.md).

To serve models from your own host, create a `.env` file:

```bash
VITE_MODEL_BASE_URL=https://your-host.example/models
```

Each model keeps its own license. Check it before you redistribute the model or use it commercially. For example, the background-removal model `rmbg-1.4` is listed under the `bria-rmbg-1.4` license in [`src/canvas/editor/matting_models.js`](src/canvas/editor/matting_models.js).

---

## Architecture overview

The editor is React on top of a document store, rendered through a Skia/CanvasKit WASM scene renderer, with an Electron layer that adds file dialogs, workspace folders and local CLI sessions. The full breakdown lives in [docs/architecture.md](docs/architecture.md).

| Path | Contents |
| :--- | :--- |
| `src/canvas/editor/` | Editor engine, tools, rendering, export and AI pipelines |
| `src/canvas/components/` | React UI: toolbars, panels, layers, dialogs |
| `src/canvas/store/` | Project I/O, save formats, folders, image cache |
| `src/canvas/agent/` | Design agent loop, canvas tools, chat streaming |
| `src/canvas/figma/` | `.fig` reader/writer, Figma-to-VOO import pipeline |
| `src/shared/` | Shared code: i18n, providers, persistence contracts, CLI agent catalog |
| `electron/` | Electron main and preload processes, CLI agent sessions, CLI bridge |
| `design/` | Design tokens and the lint rules behind `npm run lint:design` |
| `vendor/voo-canvas-core/` | Skia scene renderer, included as a local package |
| `tests/unit/` | Unit tests |

</details>

---

[Website](https://voo.run/) · [Documentation](docs/README.md) · [Contributing](docs/contributing.md) · [MIT License](LICENSE) · [Third-party notices](NOTICE) · [Contact](mailto:hello@voo.run)

VOO-authored code is licensed under MIT. Bundled third-party material retains its respective licenses; see [NOTICE](NOTICE).
