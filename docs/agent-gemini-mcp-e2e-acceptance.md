# E2E acceptance: agent drives Gemini Web, then MCP edits the result

Queued after the current Tauri IPC/status fix. Not run yet.

## Goal

The agent/voobot drives Gemini Web to generate content, the content returns to the VOO canvas, and an MCP client then reads, modifies, undoes and exports it.

## Cases

### A. Bitmap

1. Agent asks Gemini Web for a bitmap and it returns to the canvas.
2. MCP: `tools/list` → `inspect_layer_tree` → `find_layers` confirms an image layer.
3. MCP: `mutate_layer_layout` / `mutate_layer_style` → `undo` → `inspect_layer_tree` shows the original state.
4. MCP: `export_layers` / `capture_canvas` produce the artifact.

Claim only "bitmap" or "AI reconstruction". Never claim lossless layer decomposition.

### B. SVG / HTML / structured design

1. Agent asks Gemini Web for an editable design and the HTML/SVG returns through the HTML path.
2. MCP: `inspect_layer_tree` must show separate text and vector/shape nodes, not one image.
3. MCP: mutate text and a shape style → `undo` → inspect shows the original values.
4. MCP: `export_code` / `export_layers` produce editable output.

### C. Failure paths

Provider switch during a job, cancel, timeout, canvas disconnect/reconnect, a late result from the old job, and draft recovery. A late old result must not overwrite the new job.

## Pass rules

- Record exact layer ids, counts, property values and artifact hashes.
- A bitmap pass does not certify the SVG/HTML case and vice versa.
- Do not mark a case passed if the canvas was disconnected or the provider reply was not real.
- Real UI required; offline fixtures are supplementary only.

## MCP coverage gaps

The MCP catalog exposes canvas tools, but not:

- AI image generation (`generate_image`, `generate_image_web` are excluded).
- Agent planning (`update_plan`, `get_plan` are excluded).
- Web-provider/extension management (Gemini/ChatGPT tab routing, sign-in, extension install).
- Workspace/project file management (open, save, import/export ZIP, trash) - available through Tauri IPC, not MCP.
- Settings, account, billing, onboarding and app updates.
- Local engine/model lifecycle and GPU queue settings.
- Multiplayer/collaboration sessions and presence.

Do not describe the app as "all features controllable" over MCP; only the listed canvas tools are.
