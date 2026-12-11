#!/usr/bin/env node
// Figma-alignment matrix for the canvas editor.
//
//   node scripts/canvas-perf/parity.mjs [--json=<path>] [--markdown=<path>] [--only=<id,id>]
//
// Each row pairs a canvas action with what Figma does and the real browser
// suite (tests/e2e/*.e2e.mjs) that exercises it on the running editor. The
// script runs those suites one at a time, records pass / fail / error with the
// captured output tail, and writes the matrix. A row without a suite is
// reported as unverified rather than assumed to work.
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The Figma behaviour each action should match, and where it is exercised. */
export const PARITY_ROWS = [
  {
    id: "select-hit",
    action: "Selection and hit testing, including overlapping layers",
    figma: "Click selects the topmost visible, unlocked layer under the pointer; Shift toggles; a marquee selects everything it touches.",
    suite: "marquee-zoom-pan",
  },
  {
    id: "double-click-group",
    action: "Double-click into a group / frame",
    figma: "Double-click enters the container and selects the child under the pointer; Escape exits one level.",
    suite: "group-enter-edit",
  },
  {
    id: "double-click-text",
    action: "Double-click a text layer",
    figma: "Double-click edits the text in place; empty space inside a frame creates a new text layer.",
    suite: "canvas-double-click",
  },
  {
    id: "multi-select-transform",
    action: "Multi-selection transform",
    figma: "A selection of N layers moves, resizes and rotates as one box, preserving relative offsets.",
    suite: "duplicate-selection-offset",
  },
  {
    id: "snap-align-guides",
    action: "Alignment snapping and smart guides",
    figma: "While dragging, edges and centres snap to peers and show red guides; Alt shows distance measurements.",
    suite: "editor-snapping",
  },
  {
    id: "alt-drag-duplicate",
    action: "Alt-drag duplicate",
    figma: "Option/Alt-drag leaves the original in place and drags a copy; one undo removes the copy.",
    suite: "alt-drag-duplicate-undo",
  },
  {
    id: "arrow-nudge",
    action: "Arrow-key nudge",
    figma: "Arrows move 1px, Shift+Arrows 10px; a burst of presses is one undo step.",
    suite: "nudge-undo-step",
  },
  {
    id: "group-ungroup",
    action: "Group / ungroup",
    figma: "Cmd/Ctrl+G groups, Cmd/Ctrl+Shift+G ungroups; both are single undo steps.",
    suite: "group-undo",
  },
  {
    id: "z-order",
    action: "Bring forward / send backward",
    figma: "Cmd/Ctrl+] and [ reorder inside the parent; the layer tree follows instantly.",
    suite: "shortcut-audit-reorder",
  },
  {
    id: "lock-hide",
    action: "Lock and hide",
    figma: "The eye hides, the lock (Cmd/Ctrl+Shift+L) locks; a locked layer cannot be selected or dragged on the canvas.",
    suite: "lock-batch-undo",
  },
  {
    id: "layer-tree-sync",
    action: "Layer tree and canvas stay in sync",
    figma: "Hover and selection travel both ways, and the tree keeps its scroll position without re-rendering on hover.",
    suite: "layer-canvas-hover",
  },
  {
    id: "canvas-context-menu",
    action: "Canvas right-click menu",
    figma: "Right-click on the canvas opens a context menu with paste, arrange, group and frame actions.",
    suite: "editor-context",
  },
  {
    id: "pan-zoom",
    action: "Pan and zoom",
    figma: "Space+drag, middle-drag and trackpad pan; wheel zooms around the pointer; empty-canvas left drag marquees.",
    suite: "canvas-pan-modes",
  },
];

function parseArgs(argv) {
  const options = { json: null, markdown: null, only: null, timeoutMs: 600000 };
  for (const arg of argv) {
    const [flag, ...rest] = arg.split("=");
    const value = rest.join("=");
    if (flag === "--json") options.json = value;
    else if (flag === "--markdown") options.markdown = value;
    else if (flag === "--only") options.only = new Set(value.split(","));
    else if (flag === "--timeout-ms") options.timeoutMs = Number(value);
    else throw new Error(`Unknown option: ${flag}`);
  }
  return options;
}

function runSuite(suite, timeoutMs) {
  return new Promise((resolveRun) => {
    const started = Date.now();
    const child = spawn(process.execPath, [`tests/e2e/${suite}.e2e.mjs`], { cwd: ROOT });
    let output = "";
    const capture = (chunk) => { output += chunk; if (output.length > 20000) output = output.slice(-20000); };
    child.stdout.on("data", capture);
    child.stderr.on("data", capture);
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolveRun({ code, signal, output, durationMs: Date.now() - started });
    });
  });
}

function tail(output, lines = 6) {
  const kept = output.split("\n").filter(line => line.trim()).slice(-lines);
  return kept.join("\n");
}

function renderMarkdown(rows, environment) {
  const lines = [
    "# Figma alignment matrix",
    "",
    `> Generated ${environment.generatedAt} by \`node scripts/canvas-perf/parity.mjs\` on ${environment.platform}/${environment.arch}, Node ${environment.node}.`,
    ">",
    "> Status is the result of the cited real-browser suite on the running editor, not a structural inspection. A failing row is a measured gap.",
    "",
    "| Action | Figma expectation | VOO evidence | VOO status |",
    "| --- | --- | --- | --- |",
  ];
  for (const row of rows) {
    const evidence = row.suite
      ? `\`tests/e2e/${row.suite}.e2e.mjs\`${row.durationMs ? ` (${(row.durationMs / 1000).toFixed(0)}s)` : ""}`
      : "no automated suite";
    const status = row.status === "pass" ? "matches" : row.status === "fail" ? "gap (suite fails)" : row.status === "timeout" ? "gap (suite timed out)" : "unverified";
    lines.push(`| ${row.action} | ${row.figma} | ${evidence} | ${status} |`);
  }
  const gaps = rows.filter(row => row.status !== "pass");
  lines.push("", "## Measured gaps", "");
  if (gaps.length === 0) lines.push("None of the checked actions failed.");
  for (const row of gaps) {
    lines.push(`### ${row.action}`, "", `Status: ${row.status}${row.suite ? ` (\`${row.suite}\`)` : ""}`, "");
    if (row.detail) lines.push("```", row.detail, "```", "");
  }
  return lines.join("\n") + "\n";
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const selected = PARITY_ROWS.filter(row => !options.only || options.only.has(row.id));
  if (!selected.length) throw new Error("No rows selected");
  const rows = [];
  for (const row of selected) {
    if (!row.suite) { rows.push({ ...row, status: "unverified" }); continue; }
    process.stdout.write(`Running ${row.suite} (${row.id})... `);
    const result = await runSuite(row.suite, options.timeoutMs);
    const status = result.signal === "SIGKILL" ? "timeout" : result.code === 0 ? "pass" : "fail";
    process.stdout.write(`${status}\n`);
    rows.push({ ...row, status, durationMs: result.durationMs, detail: status === "pass" ? "" : tail(result.output) });
  }
  const environment = {
    generatedAt: new Date().toISOString(),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
  };
  const payload = { schemaVersion: 1, environment, rows };
  if (options.json) {
    const target = resolve(ROOT, options.json);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(payload, null, 2)}\n`);
    process.stdout.write(`Wrote ${target}\n`);
  }
  const markdown = renderMarkdown(rows, environment);
  if (options.markdown) {
    const target = resolve(ROOT, options.markdown);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, markdown);
    process.stdout.write(`Wrote ${target}\n`);
  }
  process.stdout.write(`\n${markdown}\n`);
  if (rows.some(row => row.status === "fail" || row.status === "timeout")) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
