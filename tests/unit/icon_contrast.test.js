import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * Icon-only controls must use neutral-400 or brighter on the dark surfaces.
 * These pairs pin the audited spots: the old idle class is gone and the new
 * one is present. Text-only neutral-500 uses are deliberately not listed.
 */
const FIXED = [
  // Batch 1: welcome dashboard, browser drawer, image editor, vector row.
  [
    "src/canvas/components/browser_drawer/browser-drawer-view.jsx",
    "ify-center rounded-md text-neutral-500 transition-colors hove",
    "ify-center rounded-md text-neutral-400 transition-colors hove",
  ],
  [
    "src/canvas/components/image_editor.jsx",
    "d-r-md bg-neutral-900 text-neutral-500 outline-none transitio",
    "d-r-md bg-neutral-900 text-neutral-400 outline-none transitio",
  ],
  [
    "src/canvas/components/image_editor.jsx",
    "d-l-md bg-neutral-900 text-neutral-500 outline-none transitio",
    "d-l-md bg-neutral-900 text-neutral-400 outline-none transitio",
  ],
  [
    "src/canvas/components/vector_row.jsx",
    '"text-neutral-200" : "text-neutral-500"',
    '"text-neutral-200" : "text-neutral-400"',
  ],
  [
    "src/canvas/components/welcome_dashboard/welcome_file_collection.jsx",
    '"text-neutral-100" : "text-neutral-500 hover:text-neutral-400"',
    '"text-neutral-100" : "text-neutral-400 hover:text-neutral-200"',
  ],
  [
    "src/canvas/components/welcome_dashboard/welcome_file_collection.jsx",
    'sName="p-1 rounded-xl text-neutral-500 hover:text-white hover',
    'sName="p-1 rounded-xl text-neutral-400 hover:text-white hover',
  ],
  [
    "src/canvas/components/welcome_dashboard/welcome_prompt_composer.jsx",
    'achment")} className="text-neutral-500 transition-colors hove',
    'achment")} className="text-neutral-400 transition-colors hove',
  ],
  [
    "src/canvas/components/welcome_dashboard/welcome_sidebar.jsx",
    "rink-0 rounded-lg p-1 text-neutral-500 hover:bg-neutral-700 h",
    "rink-0 rounded-lg p-1 text-neutral-400 hover:bg-neutral-700 h",
  ],
  // Batch 2: agent panel and storyboard review.
  [
    "src/canvas/components/agent-panel/agent_panel_view.jsx",
    "ify-center rounded-lg text-neutral-500 transition-colors hove",
    "ify-center rounded-lg text-neutral-400 transition-colors hove",
  ],
  [
    "src/canvas/components/agent-panel/agent_session_history.jsx",
    "ify-center rounded-lg text-neutral-500 transition-colors hove",
    "ify-center rounded-lg text-neutral-400 transition-colors hove",
  ],
  [
    "src/canvas/components/agent-panel/assistant_message_copy.jsx",
    "ify-center rounded-md text-neutral-500 transition-colors hove",
    "ify-center rounded-md text-neutral-400 transition-colors hove",
  ],
  [
    "src/canvas/components/agent-panel/design_bot_menu.jsx",
    'ned ? "text-white" : "text-neutral-500 hover:text-neutral-200',
    'ned ? "text-white" : "text-neutral-400 hover:text-neutral-200',
  ],
  [
    "src/canvas/components/storyboard_review.jsx",
    "ify-center rounded-md text-neutral-500 hover:bg-white/10 hove",
    "ify-center rounded-md text-neutral-400 hover:bg-white/10 hove",
  ],
];

const source = (file) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

describe("icon-only control contrast", () => {
  it("keeps the audited icon buttons on neutral-400 or brighter", () => {
    for (const [file, before, after] of FIXED) {
      const text = source(file);
      expect(text, `${file} still contains ${before}`).not.toContain(before);
      expect(text, `${file} lost ${after}`).toContain(after);
    }
  });
});
